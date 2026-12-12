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
const { WORK, sh, pool, families } = require('./designs');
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
		const i = lines.findIndex(l => /(<=|^\s*assign\b).*;\s*$/.test(l) && !/assert|assume|f_past_valid/.test(l));
		if (i < 0) {
			return undefined;
		}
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

/** Single-edit mutants for the /tb check: the first one that still compiles must make the testbench FAIL. */
const TB_MUTANTS = [[/\+ 1'b1/, "+ 2'd2"], [/ \^ /, ' & '], [/ & /, ' | '], [/ \| /, ' & '], [/ \+ /, ' - '], [/ - /, ' + '], [/ == /, ' != '], [/ < /, ' > '], [/<= 1'b1;/, "<= 1'b0;"],
	[/~/, ''], [/'d0:/, "'d1:"], [/= \^/, '= &'], [/&& !/, '&& '], [/!(\w+) && /, '$1 && '], [/, (\w+)\};/, ', ~$1};'], [/<= \{(\w+), /, '<= {~$1, '],
	[/\[WIDTH-1\]\}/, '[WIDTH-2]}'], [/\{(\w+)\[0\], /, '{$1[1], ']];

/** Icarus run of a testbench against RTL text: 'pass', 'fail' or 'error' (does not compile or does not finish). */
function runTb(d, rtlText, tbText) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-tb-'));
	fs.writeFileSync(path.join(dir, path.basename(d.rtlFile)), rtlText);
	fs.writeFileSync(path.join(dir, 'tb.v'), tbText);
	const c = sh('iverilog', ['-g2012', '-o', 'sim', path.basename(d.rtlFile), 'tb.v'], { cwd: dir });
	const r = c.status === 0 ? sh('vvp', ['-n', 'sim'], { cwd: dir, timeout: 30000 }) : undefined;
	fs.rmSync(dir, { recursive: true, force: true });
	if (!r || r.status !== 0) {
		return 'error';
	}
	return /FAIL/.test(r.stdout) ? 'fail' : /PASS/.test(r.stdout) ? 'pass' : 'error';
}

/**
 * /tb: a self-contained testbench whose expected values come from the design generator's reference model (the same
 * model that produced the project's own testbench). Kept only if it PASSes on the design and FAILs on a mutant.
 */
/** The reference-model testbench text for a design, or undefined when the RTL is not the generator's. */
function refTb(d, rtl) {
	return tbOf(d, rtl)?.tb.text;
}

function tbOf(d, rtl) {
	const family = families.find(f => f.family === d.family);
	if (!family) {
		return undefined;
	}
	const design = { id: d.id, family: d.family, ...family.gen(lib.rngOf(`flip:${d.id}`)) };
	if (design.files[d.rtlFile] === undefined || stripFormal(design.files[d.rtlFile]) !== rtl) {
		return undefined;
	}
	const rng = lib.rngOf(`tb:${d.id}`);
	const n = Math.min(design.cycles ?? 40, design.clock ? 20 : 12);
	return { design, tb: lib.testbench(design, lib.simulate(design, lib.randomStimulus(design, rng, n, design.dist ?? {})), { inline: true }) };
}

function tbAnswer(d, rtl) {
	const ref = tbOf(d, rtl);
	if (!ref) {
		return undefined;
	}
	const { design, tb } = ref;
	if (runTb(d, rtl, tb.text) !== 'pass') {
		return undefined;
	}
	const caught = TB_MUTANTS.some(([re, to]) => {
		const mutant = rtl.replace(re, to);
		return mutant !== rtl && runTb(d, mutant, tb.text) === 'fail';
	});
	if (!caught) {
		return undefined;
	}
	const how = design.clock
		? `drives ${tb.n} vectors (reset first), one per clock, and checks every output one edge later`
		: `applies ${tb.n} input vectors and checks every output after each one settles`;
	const note = A.pickOf(`${d.id}tb`)([
		`It ${how} against values computed from a reference model of \`${d.top}\`, printing a FAIL line per mismatch and PASS at the end.`,
		`The testbench ${how}; expected values come from a reference model of \`${d.top}\`, and it ends with PASS or FAIL.`,
	]);
	return `\`\`\`verilog\n${tb.text}\n\`\`\`\n${note}`;
}

const paramsOf = rtl => [...rtl.matchAll(/parameter\s+(?:int\s+)?(\w+)\s*=\s*([^,\n)]+)/g)].map(m => [m[1], m[2].trim()]);
const portLine = (d, p) => {
	const what = p.role === 'clk' ? 'clock, rising edge'
		: p.role === 'rst' && d.reset ? `${d.reset.sync ? 'synchronous' : 'asynchronous'} active-${d.reset.activeLow ? 'low' : 'high'} reset`
			: p.comment;
	return `- ${p.name}: ${p.dir}${p.w > 1 ? `, ${p.w} bits` : ''}${what ? ` (${what})` : ''}`;
};

/** write: a natural-language spec (generator description + ports) answered with the generator's RTL, which the reference testbench passes. */
function writeExample(d, rtl) {
	const lang = d.ext === 'sv' ? 'SystemVerilog' : 'Verilog';
	const pick = A.pickOf(`${d.id}write`);
	const params = paramsOf(rtl);
	const spec = [
		pick([`Write a ${lang} module \`${d.top}\`.`, `Write synthesizable ${lang} for a module called \`${d.top}\`.`, `I need RTL for \`${d.top}\` in ${lang}.`, `Generate a ${lang} module named \`${d.top}\` from this spec.`]),
		'', d.description.replace(/`/g, ''),
		...params.length ? ['', `Parameters: ${params.map(([n, v]) => `${n} = ${v}`).join(', ')}.`] : [],
		'', 'Ports:', ...d.ports.map(p => portLine(d, p)),
	].join('\n');
	const ref = refTb(d, rtl);
	if (!ref || runTb(d, rtl, ref) !== 'pass') {
		return undefined;
	}
	const file = `rtl/${d.top}.${d.ext}`;
	const note = A.pickOf(`${d.id}writen`)([
		`Save it as \`${file}\`, then run **Lint** and **Simulate**. \`/tb\` writes a self-checking testbench for it and \`/assert\` adds formal properties.`,
		`Put it in \`${file}\` and run **Lint**, then **Synthesize**. Ask \`/tb\` for a self-checking testbench.`,
		`${d.clock ? `Clocked logic uses non-blocking assignments and a single clock, \`${d.clock}\`.` : 'It is purely combinational, so every output is assigned on every path (no latches).'} Save it as \`${file}\` and run **Lint** and **Simulate**.`,
	]);
	return { spec, answer: `\`\`\`${lang.toLowerCase()}\n${rtl.trim()}\n\`\`\`\n\n${note}` };
}

/** inst: an instantiation template with declared signals; it must elaborate in Verilator with the design, width-clean. */
function instAnswer(d, rtl) {
	const sv = d.ext === 'sv';
	const params = paramsOf(rtl);
	const w = Math.max(...d.ports.map(p => p.name.length));
	const decl = d.ports.map(p => `${sv ? 'logic' : 'wire '}${p.w > 1 ? ` [${p.w - 1}:0]` : ''} ${p.name};`);
	const conns = d.ports.map((p, i) => `\t.${p.name.padEnd(w)} (${p.name})${i < d.ports.length - 1 ? ',' : ''}`);
	const head = params.length
		? [`${d.top} #(`, ...params.map(([n, v], i) => `\t.${n}(${v})${i < params.length - 1 ? ',' : ''}`), `) u_${d.top} (`]
		: [`${d.top} u_${d.top} (`];
	const code = [...decl, '', ...head, ...conns, ');'].join('\n');
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-inst-'));
	fs.writeFileSync(path.join(dir, path.basename(d.rtlFile)), rtl);
	fs.writeFileSync(path.join(dir, 'top.sv'), `module flip_inst_top;\n${code}\nendmodule\n`);
	const r = sh('verilator', ['--lint-only', '-Wall', '-Wno-DECLFILENAME', '-Wno-UNUSEDSIGNAL', '-Wno-UNDRIVEN', '-Wno-UNUSEDPARAM', '--top-module', 'flip_inst_top', path.basename(d.rtlFile), 'top.sv'], { cwd: dir });
	fs.rmSync(dir, { recursive: true, force: true });
	if (r.status !== 0) {
		return undefined;
	}
	const note = params.length
		? `Change ${params.map(([n]) => A.tick(n)).join(' and ')} in the \`#( )\` list to resize it; the signal widths above match the defaults.`
		: 'The signal widths above match the ports.';
	return `\`\`\`${sv ? 'systemverilog' : 'verilog'}\n${code}\n\`\`\`\n${note}`;
}

/** identity: what Flip runs on. Only trained into Tapeout, so the answer is true wherever it is said. */
const IDENTITY = [
	['Which model are you?', 'What model powers Flip?', 'What LLM is this?'],
	['Are you ChatGPT?', 'Is this GPT or Claude?', 'Are you running in the cloud?'],
	['Is this Qwen?', 'What is Tapeout based on?', 'What architecture is your model?'],
	['Who made you?', 'What is Tapeout?', 'Tell me about yourself.'],
	['Which version of Tapeout is this?', 'What version are you?', 'What is new in Tapeout 2.0?'],
];
const IDENTITY_ANSWER = [
	'I\'m Flip, Silicon Studio\'s assistant, running on **Tapeout 2.0**: a 1.7B-parameter model fine-tuned for chip design (RTL, testbenches, SDC, synthesis, timing, formal, and DRC/LVS signoff with \`/signoff\`) on the Qwen3-1.7B architecture.',
	'',
	'Built for Silicon Studio by RJohnPaul. It runs locally through Ollama, so your design never leaves this Mac. Numbers I quote come from your runs; I don\'t make them up.',
].join('\n');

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
	const commandText = {};
	for (const c of pkg.contributes.commands.filter(x => x.command.startsWith('siliconStudio.') && !/\.ai\.(ask|explain)/.test(x.command))) {
		const title = c.title.replace(/…$/, '');
		const verb = /^New /.test(title) ? `create a ${lower(title)}` : /^(Run|Open|Show|New|Check|Synthesize|Export|Clean|Set|Select|Install|Pull|Reveal|Compare|Reproduce|Cancel|Generate|Toggle|Ask|Edit|Start|Stop|Refresh)/.test(title) ? lower(title) : `use “${title}”`;
		const a = [`Open the Command Palette (⇧⌘P) and run **${c.category ? `${c.category}: ` : ''}${c.title}** (\`${c.command}\`).${keys[c.command] ? ` Shortcut: ${keys[c.command]}.` : ''}`];
		if (c.command === 'siliconStudio.formal') {
			a.push('It proves the properties inside the `` `ifdef FORMAL `` block of the top module (yosys reads the sources with `-DFORMAL`); `/assert` writes such a block for the open file.');
		}
		commandText[c.command] = [verb, a.join('\n')];
		// Every phrasing, not one picked per command: with a single phrasing the model invented command ids.
		for (const q of [`How do I ${verb} in Silicon Studio?`, `How can I ${verb}?`, `Where is ${title}?`]) {
			items.push([q, a.join('\n')]);
		}
	}
	for (const [k, p] of Object.entries(props).filter(([k]) => k.startsWith('siliconStudio.'))) {
		if (!p.description) {
			continue;
		}
		const desc = p.description.replace(/\.$/, '');
		const q = A.pickOf(k)([`Which setting controls this: ${lower(desc)}?`, `Where do I configure ${lower(desc.split(/[,(:]/)[0])}?`]);
		items.push([q, `Set \`${k}\` in Settings (⌘,). ${desc}.${p.default !== undefined && p.default !== '' ? ` Default: \`${JSON.stringify(p.default)}\`.` : ''}${p.enum ? ` Values: ${p.enum.map(v => `\`${v}\``).join(', ')}.` : ''}`]);
	}
	// A flow command together with the silicon.json setting that steers it.
	const SECTION_COMMAND = { synthesis: 'siliconStudio.synthesize', physical: 'siliconStudio.pnr.run', formal: 'siliconStudio.formal', lint: 'siliconStudio.lint', testbench: 'siliconStudio.simulate', verification: 'siliconStudio.verify', equivalence: 'siliconStudio.equivalence' };
	const fieldAnswers = [];
	const field = (pathName, p) => {
		if (!p.description) {
			return;
		}
		const desc = p.description.replace(/\.$/, '');
		const q = A.pickOf(pathName)([`How do I set ${lower(desc.split(/[.;(]/)[0])} for my project?`, `Where in silicon.json is ${pathName.split('.').pop()} configured?`]);
		const parts = pathName.split('.');
		const sample = parts.reduceRight((inner, key) => ({ [key]: inner }), p.default ?? (p.type === 'number' || p.type === 'integer' ? (p.minimum ?? 1) : p.type === 'boolean' ? true : p.enum ? p.enum[0] : '…'));
		const runAfter = pathName.startsWith('physical') ? ' Then run **Place & Route** again.' : pathName.startsWith('synthesis') ? ' Then run **Synthesize** again.' : pathName.startsWith('formal') ? ' Then click **Run Formal Verification**.' : '';
		const answer = `In the project's \`silicon.json\`, set \`${pathName}\`: ${lower(desc)}.\n\n\`\`\`json\n${JSON.stringify(sample, null, '\t')}\n\`\`\`\n${runAfter.trim()}`.trim();
		items.push([q, answer]);
		fieldAnswers.push([pathName, desc, answer]);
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
	for (const [pathName, desc, answer] of fieldAnswers) {
		const cmd = commandText[SECTION_COMMAND[pathName.split('.')[0]]];
		if (cmd) {
			const what = lower(desc.split(/[.;(]/)[0]).trim();
			items.push([`How do I ${cmd[0]}, and where do I change ${what}?`, `${cmd[1]}\n\n${answer.replace(/\n?Then (run|click) .*$/, '')}`]);
		}
	}
	const d = { id: 'howto', split: 'train' };
	for (const q of IDENTITY.flat()) {
		items.push([q, IDENTITY_ANSWER]);
	}
	for (const [q, a] of items) {
		const r = await C.capture(dir, undefined, h => h.send(q));
		examples.push({ id: `howto:${q}`, kind: IDENTITY.flat().includes(q) ? 'identity' : 'howto', design: 'howto', split: d.split, messages: [...r.messages, { role: 'assistant', content: a }] });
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
		// /tb on the same copy: the teacher never held up, so the answer is generated and checked (tbAnswer).
		const tb = tbAnswer(d, stripFormal(rtl));
		if (tb) {
			r = await C.capture(dir, C.editorOn(f), h => h.send(`/tb${A.pickOf(`${d.id}tbq`)(['', '', ` ${d.top}`])}`));
			add(d, 'tb', r, tb);
		}
		// write: the spec with no file open (nothing to copy from); inst: the file open, the template checked in Verilator.
		const w = writeExample(d, stripFormal(rtl));
		if (w) {
			r = await C.capture(dir, undefined, h => h.send(w.spec));
			add(d, 'write', r, w.answer);
		}
		const inst = instAnswer(d, stripFormal(rtl));
		if (inst) {
			r = await C.capture(dir, C.editorOn(f), h => h.send(A.pickOf(`${d.id}inst`)(['How do I instantiate this module?', `Give me an instantiation template for \`${d.top}\`.`, `Show me how to instantiate \`${d.top}\` in a parent module.`])));
			add(d, 'inst', r, inst);
		}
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
		// FLIP_FAMILIES=a,b: rebuild only those families and keep every other example already in gen-*.jsonl.
		const fams = process.env.FLIP_FAMILIES ? new Set(process.env.FLIP_FAMILIES.split(',')) : undefined;
		const rebuilt = new Set(designs.filter(d => !fams || fams.has(d.family)).map(d => d.id));
		// capture() shares one stub: designs run one at a time (synthesis of the tight variants dominates anyway).
		for (const d of designs.slice(0, only).filter(x => rebuilt.has(x.id))) {
			try {
				await perDesign(d);
			} catch (e) {
				console.log(`${d.id}: ${e.message}`, process.env.FLIP_STACK ? e.stack : "");
			}
			console.log(`${d.id}: ${examples.filter(x => x.design === d.id).length} examples`);
		}
		if (fams) {
			for (const split of ['train', 'test']) {
				const file = path.join(DS, `gen-${split}.jsonl`);
				const old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
				examples.unshift(...old.filter(x => !rebuilt.has(x.design)));
			}
		} else {
			await howtoExamples(designs.find(d => d.split === 'train').dir);
		}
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

module.exports = { lintDiags, ffBlock, stripFormal, formalOf, copyProject, tbAnswer, runTb, refTb, writeExample, instAnswer };
