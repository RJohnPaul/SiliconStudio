/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset, step 2: prompts from Flip's real code (capture.js) on every
 *  design from designs.json, answers from answers.js, each one checked. Variants per design:
 *  a tight clock (violated setup, real synthesis + STA), a copy without runs (refusals), a copy
 *  without the formal block (/assert), lint mutants (/fix) and Edit with Flip transforms.
 *  Writes $FLIP_WORK/dataset/{gen-train,gen-test}.jsonl ({ id, kind, design, messages }).
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WORK, sh, pool } = require('./designs');
const C = require('./capture');
const A = require('./answers');
const lib = require('../corpus/lib');

const DS = path.join(WORK, 'dataset');
const VARIANTS = path.join(WORK, 'variants');
const pkg = require('../../package.json');
const schema = require('../../schemas/silicon.schema.json');

const copyProject = (from, to, keepRuns) => {
	fs.rmSync(to, { recursive: true, force: true });
	fs.cpSync(from, to, { recursive: true, filter: s => keepRuns || !s.includes(`${path.sep}.silicon`) });
	return to;
};
const stripFormal = text => text.replace(/\n`ifdef FORMAL[\s\S]*?`endif\n/, '\n');
const formalOf = text => /`ifdef FORMAL[\s\S]*?`endif/.exec(text)?.[0];

/** Verilator lint like the Lint step; returns diagnostics in the vscode shape assistant.ts reads. */
function lintDiags(file) {
	const r = sh('verilator', ['--lint-only', '-Wall', '-Wno-DECLFILENAME', '-Wno-UNUSEDSIGNAL', '-Wno-UNUSEDPARAM', file]);
	const diags = [...(r.stderr || '').matchAll(/^%(Error|Warning)(?:-[\w]+)?: ([^:\n]+):(\d+):(\d+): (.*)$/gm)]
		.map(m => ({ severity: m[1] === 'Error' ? 0 : 1, range: { start: { line: +m[3] - 1, character: +m[4] - 1 }, end: { line: +m[3] - 1, character: +m[4] } }, message: m[5], source: 'verilator' }));
	return { ok: r.status === 0, diags };
}

/** The first clocked always block (always line to its matching `end` at the same indentation). */
function ffBlock(text) {
	const lines = text.split('\n');
	const i = lines.findIndex(l => /^\s*always(_ff)?\s*@\(posedge/.test(l) && !/f_past_valid <=/.test(l));
	if (i < 0) {
		return undefined;
	}
	const ind = /^\s*/.exec(lines[i])[0];
	const j = lines.findIndex((l, k) => k > i && l === `${ind}end`);
	return j > i ? lines.slice(i, j + 1).join('\n') : undefined;
}

const examples = [];
const add = (d, kind, r, answer) => {
	if (!answer) {
		return;
	}
	examples.push({ id: `${d.id}:${kind}`, kind, design: d.id, split: d.split, messages: [...r.messages, { role: 'assistant', content: answer }] });
};

async function timingExamples(d, dir, tag) {
	const rtl = path.join(dir, d.rtlFile);
	const pick = A.pickOf(d.id + tag);
	let r = await C.capture(dir, C.editorOn(rtl), h => h.send('/timing'));
	add(d, `timing${tag}`, r, A.timingAnswer(r.messages.at(-1).content, d.id + tag));
	const q = pick(['Is my design meeting timing?', 'What is the fmax of this design?', 'Does it meet timing at the target clock?', 'What is the critical path?', 'How fast can this run?', 'Which path limits the clock frequency?', 'Is timing met, and what is the fmax?']);
	r = await C.capture(dir, undefined, h => h.send(q));
	if (/Setup: /.test(r.messages.at(-1).content)) {
		add(d, `timingq${tag}`, r, A.timingQuestionAnswer(q, r.messages.at(-1).content, d.id + tag));
	}
	// Ask Flip from the Timing tab: the worst setup path, as cockpit.ts sends it.
	const run = fs.readdirSync(path.join(dir, '.silicon/runs')).filter(x => x.includes('-synth-')).sort().pop();
	const model = C.timing.parseTiming(fs.readFileSync(path.join(dir, '.silicon/runs', run, 'outputs/sta/timing_paths.json'), 'utf8'));
	const worst = [...model.setup].sort((a, b) => a.slack - b.slack)[0];
	if (worst) {
		const context = C.timing.pathText(worst, 'Post-synthesis');
		const prompt = pick(['Explain this critical path and suggest concrete fixes.', 'Explain this timing path.', 'Why is this path slow, and what can I do?']);
		r = await C.capture(dir, undefined, h => h.command('siliconStudio.ai.ask', { prompt, title: `Explain path ${worst.startpoint} → ${worst.endpoint}`, context }));
		add(d, `path${tag}`, r, A.pathAnswer(context, model.summary.periodNs));
	}
}

/** A copy with a clock shorter than the critical path: real synthesis + STA say VIOLATED. */
async function tightVariant(d) {
	const run = fs.readdirSync(path.join(d.dir, '.silicon/runs')).filter(x => x.includes('-synth-')).sort().pop();
	const model = C.timing.parseTiming(fs.readFileSync(path.join(d.dir, '.silicon/runs', run, 'outputs/sta/timing_paths.json'), 'utf8'));
	if (!model.summary.fmaxMhz) {
		return undefined;
	}
	// I/O delays are 20 % of the period, so the logic alone is the minimum period less that share.
	const logic = 1000 / model.summary.fmaxMhz - 0.2 * model.summary.periodNs;
	if (!(logic > 0.05)) {
		return undefined;
	}
	const rng = lib.rngOf(`tight:${d.id}`);
	const period = +(logic / 0.6 * (0.45 + rng() * 0.4)).toFixed(3);
	const dir = copyProject(d.dir, path.join(VARIANTS, `${d.id}-tight`), false);
	const design = { ...d, ports: d.ports };
	fs.writeFileSync(path.join(dir, `constraints/${d.top}.sdc`), lib.sdc(design, period));
	const { run: flow } = require('../corpus/flow');
	await flow(dir, 'lint');
	const s = await flow(dir, 'synth');
	if (s.status !== 'passed') {
		return undefined;
	}
	const sta = path.join(dir, '.silicon/runs', fs.readdirSync(path.join(dir, '.silicon/runs')).filter(x => x.includes('-synth-')).sort().pop(), 'outputs/sta/timing_paths.json');
	return fs.existsSync(sta) && C.timing.violatedChecks(C.timing.parseTiming(fs.readFileSync(sta, 'utf8'))).length ? dir : undefined;
}

const MUTANTS = [
	['typo', (text, d) => {
		const out = d.ports.find(p => p.dir === 'output' && new RegExp(`\\b${p.name}\\s*<=`).test(text));
		if (!out) {
			return undefined;
		}
		const lines = text.split('\n');
		const i = lines.findIndex(l => new RegExp(`\\b${out.name}\\s*<=`).test(l) && !/`/.test(l));
		const bad = `${out.name}${A.pickOf(d.id)(['x', '_r', '1', 's'])}`;
		lines[i] = lines[i].replace(new RegExp(`\\b${out.name}(\\s*<=)`), `${bad}$1`);
		return { text: lines.join('\n'), ctx: { line: i + 1, bad, good: out.name } };
	}],
	['semicolon', text => {
		const lines = text.split('\n');
		const i = lines.findIndex(l => /<=.*;\s*$/.test(l) && !/assert|assume|f_past_valid/.test(l));
		lines[i] = lines[i].replace(/;\s*$/, '');
		return { text: lines.join('\n'), ctx: { line: i + 1 } };
	}],
	['blocking', (text, d) => {
		const lines = text.split('\n');
		const i = lines.findIndex(l => /^\s+\w+ <= /.test(l) && !/f_past_valid/.test(l));
		const name = /^\s+(\w+) <= /.exec(lines[i])?.[1];
		if (!name || !d.ports.some(p => p.name === name)) {
			return undefined;
		}
		lines[i] = lines[i].replace(' <= ', ' = ');
		return { text: lines.join('\n'), ctx: { line: i + 1, good: name } };
	}],
];

async function fixExamples(d) {
	const original = fs.readFileSync(path.join(d.dir, d.rtlFile), 'utf8');
	const kind = MUTANTS[parseInt(lib.sha(d.id).slice(0, 4), 16) % MUTANTS.length];
	const m = kind[1](original, d);
	if (!m) {
		return;
	}
	const dir = copyProject(d.dir, path.join(VARIANTS, `${d.id}-bug`), false);
	const file = path.join(dir, d.rtlFile);
	fs.writeFileSync(file, m.text);
	const { diags } = lintDiags(file);
	const near = diags.filter(x => Math.abs(x.range.start.line + 1 - m.ctx.line) <= 1);
	if (!near.length || !lintDiags(path.join(d.dir, d.rtlFile)).ok) {
		return;
	}
	const r = await C.capture(dir, C.editorOn(file), h => h.send('/fix'), diags);
	add(d, 'fix', r, A.fixAnswer(kind[0], m.ctx, original, d.ext === 'sv' ? 'systemverilog' : 'verilog'));
}

/** Edit with Flip: deterministic transforms of the whole file, checked by Verilator and editLossWarning. */
function editExamples(d) {
	const original = fs.readFileSync(path.join(d.dir, d.rtlFile), 'utf8');
	const lang = d.ext === 'sv' ? 'systemverilog' : 'verilog';
	const pick = A.pickOf(d.id + 'edit');
	const edits = [];
	const out = d.ports.find(p => p.dir === 'output' && p.w > 1);
	if (out) {
		const to = pick(['count', 'value', 'state', 'cnt']);
		if (!new RegExp(`\\b${to}\\b`).test(original)) {
			edits.push([`Rename ${out.name} to ${to} everywhere.`, original.replace(new RegExp(`\\b${out.name}\\b`, 'g'), to)]);
		}
	}
	if (d.reset && !d.reset.sync) {
		edits.push([pick(['Make the reset synchronous.', 'Change the reset to a synchronous reset.']), original.replace(/ or (posedge|negedge) \w+\)/, ')')]);
	}
	const first = d.description.replace(/`/g, '').split('. ')[0].replace(/\.$/, '');
	edits.push([pick(['Add a one-line comment above the module describing what it does.', 'Add a short header comment that says what this module does.']), `// ${first}.\n${original}`]);
	const res = [];
	for (const [instruction, edited] of edits) {
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-edit-'));
		const f = path.join(tmp, path.basename(d.rtlFile));
		fs.writeFileSync(f, edited);
		const ok = lintDiags(f).ok && !C.prompts.editLossWarning(original, edited, instruction, path.basename(d.rtlFile)) && edited !== original;
		fs.rmSync(tmp, { recursive: true, force: true });
		if (ok) {
			res.push({
				id: `${d.id}:edit:${res.length}`, kind: 'edit', design: d.id, split: d.split,
				messages: [{ role: 'system', content: C.prompts.EDIT_SYSTEM }, { role: 'user', content: C.prompts.editPrompt(instruction, original, lang, path.basename(d.rtlFile), '', '') }, { role: 'assistant', content: edited }],
			});
		}
	}
	examples.push(...res);
}

/** Questions about Silicon Studio itself, answered from package.json and the silicon.json schema. */
async function howtoExamples(dir) {
	const props = Object.assign({}, ...[pkg.contributes.configuration].flat().map(c => c.properties));
	const keys = Object.fromEntries((pkg.contributes.keybindings ?? []).map(k => [k.command, k.mac ?? k.key]));
	const items = [];
	for (const c of pkg.contributes.commands.filter(x => x.command.startsWith('siliconStudio.') && !/\.ai\.(ask|explain)/.test(x.command))) {
		const title = c.title.replace(/…$/, '');
		const verb = /^New /.test(title) ? `create a ${lower(title)}` : /^(Run|Open|Show|New|Check|Synthesize|Export|Clean|Set|Select|Install|Pull|Reveal|Compare|Reproduce|Cancel|Generate|Toggle|Ask|Edit|Start|Stop|Refresh)/.test(title) ? lower(title) : `use “${title}”`;
		const q = A.pickOf(c.command)([`How do I ${verb} in Silicon Studio?`, `How can I ${verb}?`, `Where is ${title}?`]);
		const a = [`Open the Command Palette (⇧⌘P) and run **${c.category ? `${c.category}: ` : ''}${c.title}** (\`${c.command}\`).${keys[c.command] ? ` Shortcut: ${keys[c.command]}.` : ''}`];
		items.push([q, a.join('\n')]);
	}
	for (const [k, p] of Object.entries(props).filter(([k]) => k.startsWith('siliconStudio.'))) {
		if (!p.description) {
			continue;
		}
		const desc = p.description.replace(/\.$/, '');
		const q = A.pickOf(k)([`Which setting controls this: ${lower(desc)}?`, `Where do I configure ${lower(desc.split(/[,(:]/)[0])}?`]);
		items.push([q, `Set \`${k}\` in Settings (⌘,). ${desc}.${p.default !== undefined && p.default !== '' ? ` Default: \`${JSON.stringify(p.default)}\`.` : ''}${p.enum ? ` Values: ${p.enum.map(v => `\`${v}\``).join(', ')}.` : ''}`]);
	}
	const field = (pathName, p) => {
		if (!p.description) {
			return;
		}
		const desc = p.description.replace(/\.$/, '');
		const q = A.pickOf(pathName)([`How do I set ${lower(desc.split(/[.;(]/)[0])} for my project?`, `Where in silicon.json is ${pathName.split('.').pop()} configured?`]);
		const parts = pathName.split('.');
		const sample = parts.reduceRight((inner, key) => ({ [key]: inner }), p.default ?? (p.type === 'number' || p.type === 'integer' ? (p.minimum ?? 1) : p.type === 'boolean' ? true : p.enum ? p.enum[0] : '…'));
		const runAfter = pathName.startsWith('physical') ? ' Then run **Place & Route** again.' : pathName.startsWith('synthesis') ? ' Then run **Synthesize** again.' : pathName.startsWith('formal') ? ' Then click **Run Formal Verification**.' : '';
		items.push([q, `In the project's \`silicon.json\`, set \`${pathName}\`: ${lower(desc)}.\n\n\`\`\`json\n${JSON.stringify(sample, null, '\t')}\n\`\`\`\n${runAfter.trim()}`.trim()]);
	};
	for (const [k, p] of Object.entries(schema.properties)) {
		if (p.type === 'object' && p.properties) {
			for (const [k2, p2] of Object.entries(p.properties)) {
				if (p2.type !== 'object' && p2.type !== 'array') {
					field(`${k}.${k2}`, p2);
				}
			}
		} else if (p.type !== 'object' && p.type !== 'array' && !k.startsWith('$')) {
			field(k, p);
		}
	}
	const d = { id: 'howto', split: 'train' };
	for (const [q, a] of items) {
		const r = await C.capture(dir, undefined, h => h.send(q));
		examples.push({ id: `howto:${q}`, kind: 'howto', design: 'howto', split: d.split, messages: [...r.messages, { role: 'assistant', content: a }] });
	}
}
const lower = s => s[0].toLowerCase() + s.slice(1);

async function perDesign(d) {
	const rtlPath = path.join(d.dir, d.rtlFile);
	const rtl = fs.readFileSync(rtlPath, 'utf8');
	let r = await C.capture(d.dir, C.editorOn(rtlPath), h => h.send('/explain'));
	add(d, 'explain', r, A.explainAnswer(d, rtl, false));
	const block = ffBlock(rtl);
	if (block) {
		r = await C.capture(d.dir, C.editorOn(rtlPath, block), h => h.send('/explain'));
		add(d, 'explain-sel', r, A.explainAnswer(d, rtl, true));
	}
	r = await C.capture(d.dir, C.editorOn(rtlPath), h => h.send('/sdc'));
	const sdcText = fs.readFileSync(path.join(d.dir, `constraints/${d.top}.sdc`), 'utf8');
	add(d, 'sdc', r, A.sdcAnswer(d, sdcText, true));
	r = await C.capture(d.dir, undefined, h => h.send('/lint'));
	add(d, 'lint', r, A.lintAnswer(r.messages.at(-1).content, d.id));
	r = await C.capture(d.dir, undefined, h => h.send('/synth'));
	add(d, 'synth', r, A.synthAnswer(r.messages.at(-1).content));
	await timingExamples(d, d.dir, '');
	const tight = await tightVariant(d);
	if (tight) {
		await timingExamples(d, tight, '-tight');
	}
	// /assert on a copy without the formal block; the answer is the generator's block, proven in designs.js.
	const formal = formalOf(rtl);
	if (formal) {
		const dir = copyProject(d.dir, path.join(VARIANTS, `${d.id}-noformal`), false);
		const f = path.join(dir, d.rtlFile);
		fs.writeFileSync(f, stripFormal(rtl));
		r = await C.capture(dir, C.editorOn(f), h => h.send(`/assert${A.pickOf(d.id)(['', '', ` ${d.top}`])}`));
		add(d, 'assert', r, A.assertAnswer(d, formal));
		if (lib.hashTest(`refuse:${d.id}`) || d.split === 'test' || parseInt(lib.sha(d.id).slice(4, 6), 16) < 90) {
			const q = A.pickOf(d.id + 'q')(['What is the fmax and the worst setup slack of my design?', 'Does my design meet timing?', 'What is the area of this design?', 'How many cells does it use?', 'What is the worst negative slack?']);
			r = await C.capture(dir, undefined, h => h.send(q));
			add(d, 'refusal', r, A.refusalAnswer(q, d.id));
		}
	}
	await fixExamples(d);
	editExamples(d);
}

if (require.main === module) {
	(async () => {
		await C.start();
		fs.mkdirSync(DS, { recursive: true });
		fs.mkdirSync(VARIANTS, { recursive: true });
		const designs = JSON.parse(fs.readFileSync(path.join(WORK, 'designs.json'), 'utf8'));
		const only = process.argv[2] ? +process.argv[2] : designs.length;
		// capture() shares one stub: designs run one at a time (synthesis of the tight variants dominates anyway).
		for (const d of designs.slice(0, only)) {
			try {
				await perDesign(d);
			} catch (e) {
				console.log(`${d.id}: ${e.message}`);
			}
			console.log(`${d.id}: ${examples.filter(x => x.design === d.id).length} examples`);
		}
		await howtoExamples(designs.find(d => d.split === 'train').dir);
		for (const split of ['train', 'test']) {
			fs.writeFileSync(path.join(DS, `gen-${split}.jsonl`), examples.filter(x => x.split === split).map(x => JSON.stringify(x)).join('\n') + '\n');
		}
		const by = {};
		examples.forEach(x => by[`${x.split}/${x.kind}`] = (by[`${x.split}/${x.kind}`] ?? 0) + 1);
		console.log(by);
		C.stop();
		process.exit(0);
	})().catch(e => {
		console.error(e);
		process.exit(1);
	});
}

module.exports = { lintDiags, ffBlock, stripFormal, formalOf, copyProject };
