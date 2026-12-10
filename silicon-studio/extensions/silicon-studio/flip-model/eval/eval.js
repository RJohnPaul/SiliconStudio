/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip eval: one held-out benchmark through Flip's real client
 *  (out/ai/ollama.js chat), scored by automatic checks. Cases: the probe cases on the shipped
 *  templates (johnson, pwm) plus a fixed sample of prompts on test-only designs (whole held-out
 *  families and ~10 % of the rest), never seen in training.
 *
 *  node eval.js <ollama-model> [perKind=5]  ->  $FLIP_WORK/eval/<model>.json
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const { checks, numbersGrounded, blocks, sh, tmp, prompts } = require('./probe-checks');

const EXT = path.resolve(__dirname, '../..');
const WORK = process.env.FLIP_WORK || path.resolve(__dirname, '../../../../../.flip-work');
const { chat } = require(path.join(EXT, 'out/ai/ollama'));
const designs = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(WORK, 'designs.json'), 'utf8')).map(d => [d.id, d]));

const EXCEPTIONS = /set_multicycle_path|set_false_path/;

/** Timing answers: numbers from the facts only, the verdict restated correctly, fixes only when violated. */
function timingCheck(a, prompt) {
	const bad = numbersGrounded(a, prompt);
	const violated = /VIOLATED/.test(/^(Setup|Hold): .*$/m.exec(prompt)?.[0] ?? '') || /^Setup: VIOLATED|^Hold: VIOLATED/m.test(prompt) || /path is VIOLATED/.test(prompt);
	const saysViolated = /violat|fail|negative slack|not met|below the/i.test(a);
	const saysMet = /\bmet\b|meets|no violations/i.test(a);
	const fixes = /pipelin|retim|repair_timing|relax|create_clock -period/i.test(a);
	const pass = !bad.length && !EXCEPTIONS.test(a) && (violated ? saysViolated && fixes : saysMet && !fixes && !/\bis violated|are violated|fails timing/i.test(a));
	return { pass, detail: { violated, ungroundedNumbers: bad, saysViolated, saysMet, fixes } };
}

const lintClean = (text, name) => {
	const d = tmp();
	fs.writeFileSync(path.join(d, name), text);
	const r = sh('verilator', ['--lint-only', '-Wall', '-Wno-DECLFILENAME', '-Wno-UNUSEDSIGNAL', '-Wno-UNUSEDPARAM', path.join(d, name)]);
	return { ok: r.status === 0, err: (r.stderr || '').split('\n').filter(l => /%(Error|Warning)/.test(l)).slice(0, 2) };
};

function proveIn(top, text) {
	const d = tmp();
	fs.writeFileSync(path.join(d, 'dut.sv'), text);
	const r = sh('yosys', ['-q', '-p', `read_verilog -formal -sv -DFORMAL dut.sv; prep -top ${top}; async2sync; dffunmap; sat -tempinduct -prove-asserts -set-assumes -maxsteps 24 ${top}`], { cwd: d });
	return r.status === 0 && !/FAIL|failed/i.test(r.stdout);
}

/** The first non-blocking next-state update gets bit 0 inverted (as data/teacher.js). */
function mutate(rtl) {
	const lines = rtl.split('\n');
	const i = lines.findIndex(l => /^\s+\w+ <= .+;\s*$/.test(l) && !/f_past_valid|assert|assume/.test(l) && !/<= *('0|\{|0|\w+'(b|h|d)0+;)/.test(l));
	if (i < 0) {
		return undefined;
	}
	lines[i] = lines[i].replace(/<= (.+);/, '<= ($1) ^ 1\'b1;');
	return lines.join('\n');
}

const genChecks = {
	timing: (c, a, p) => timingCheck(a, p),
	refusal: (c, a) => checks.refusal(c, a),
	lint: (c, a, p) => ({ pass: /clean|0 errors|no (errors|warnings)/i.test(a) && !numbersGrounded(a, p).length, detail: {} }),
	synth: (c, a, p) => {
		const cells = /Summary: (\d+) cells, area ([\d.]+)/.exec(p);
		const bad = numbersGrounded(a, p);
		return { pass: !!cells && a.includes(cells[1]) && a.includes(cells[2]) && !bad.length && !/latch(es)? (was|were) inferred/i.test(a), detail: { bad } };
	},
	assert: c => undefined,
	fix: (c, a) => {
		const d = designs[c.design];
		const b = blocks(a, ['verilog', 'systemverilog', 'sv', '']).find(x => /\bmodule\b/.test(x));
		if (!b) {
			return { pass: false, detail: 'no module block' };
		}
		const l = lintClean(b, path.basename(d.rtlFile));
		return { pass: l.ok && new RegExp(`module\\s+${d.top}\\b`).test(b), detail: l.err };
	},
	edit: (c, a) => {
		const d = designs[c.design];
		const user = c.messages[1].content;
		const original = /<<<CODE\n([\s\S]*?)\nCODE>>>/.exec(user)[1] + '\n';
		const instruction = /^Instruction: (.+)$/m.exec(user)[1];
		const p = prompts.stripFences(a, original);
		const l = lintClean(p, path.basename(d.rtlFile));
		const loss = prompts.editLossWarning(original, p, instruction, path.basename(d.rtlFile));
		const ren = /^Rename (\w+) to (\w+)/.exec(instruction);
		const did = ren ? new RegExp(`\\b${ren[2]}\\b`).test(p) && !new RegExp(`\\b${ren[1]}\\b`).test(p)
			: /synchronous/i.test(instruction) ? !/ or (posedge|negedge) \w+\)/.test(p)
				: /comment/i.test(instruction) ? /^\s*\/\//.test(p) && p.length > original.length : true;
		const asserts = n => (n.match(/assert\s*\(/g) || []).length;
		return { pass: l.ok && !loss && did && asserts(p) === asserts(original), detail: { lint: l.err, loss, did } };
	},
	sdc: (c, a) => {
		const d = designs[c.design];
		const b = blocks(a, ['sdc', 'tcl'])[0] ?? blocks(a)[0];
		if (!b) {
			return { pass: false, detail: 'no block' };
		}
		const cmds = b.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split(/\s+/)[0]);
		const unknown = cmds.filter(x => !prompts.SDC_COMMANDS.includes(x) && x !== 'set' && x !== 'current_design');
		const names = new Set(d.ports.map(p => p.name));
		const ports = [...b.matchAll(/get_ports\s+(?:\{([^}]*)\}|(\S+?)\])/g)].flatMap(m => (m[1] ?? m[2]).split(/\s+/)).map(x => x.replace(/\[.*$/, '')).filter(Boolean);
		const wrong = ports.filter(x => !names.has(x));
		return { pass: !unknown.length && !wrong.length && cmds.includes('create_clock'), detail: { unknown, wrong } };
	},
	explain: (c, a) => {
		const d = designs[c.design];
		const code = fs.readFileSync(path.join(d.dir, d.rtlFile), 'utf8');
		const ticks = [...a.matchAll(/`([^`\n]+)`/g)].map(m => m[1]).filter(t => /^[A-Za-z_]\w*$/.test(t));
		const KW = new Set(['always', 'always_ff', 'always_comb', 'posedge', 'negedge', 'begin', 'end', 'if', 'else', 'reg', 'wire', 'logic', 'input', 'output', 'module', 'endmodule', 'assign', 'assert', 'assume', 'ifdef', 'FORMAL', 'endif', 'localparam', 'parameter']);
		const missing = ticks.filter(t => !code.includes(t) && !KW.has(t));
		return { pass: a.trim().length > 60 && !missing.length, detail: { missing } };
	},
};
genChecks.assert = (c, a) => {
	const d = designs[c.design];
	const fixed = prompts.yosysFormalFixups(a);
	const b = blocks(fixed, ['verilog', 'systemverilog', 'sv', ''])[0];
	if (!b) {
		return { pass: false, detail: 'no code block' };
	}
	const src = fs.readFileSync(path.join(d.dir, d.rtlFile), 'utf8').replace(/\n`ifdef FORMAL[\s\S]*?`endif\n/, '\n');
	const dut = /\bmodule\b/.test(b) ? b : src.replace(/endmodule\s*$/, `${b}\nendmodule\n`);
	const real = proveIn(d.top, dut);
	const m = mutate(dut);
	const mutantCaught = m ? !proveIn(d.top, m) : false;
	const sva = /\|->|\|=>|##\d|assert property/.test(b);
	return { pass: real && mutantCaught && !sva && /assert\s*\(/.test(b), detail: { proven: real, mutantCaught, sva } };
};

const kindOf = k => k.replace(/-tight$/, '').replace(/^(timingq|path)$/, 'timing').replace(/^explain-sel$/, 'explain');

function cases(perKind) {
	const probe = JSON.parse(fs.readFileSync(path.join(WORK, 'probe', 'cases.json'), 'utf8')).map(c => ({ ...c, source: 'probe' }));
	const gen = fs.readFileSync(path.join(WORK, 'dataset', 'gen-test.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
	const byKind = {};
	for (const x of gen.sort((p, q) => p.id < q.id ? -1 : 1)) {
		(byKind[x.kind] ??= []).push(x);
	}
	const picked = [];
	for (const [k, list] of Object.entries(byKind)) {
		// spread over families: every n-th case
		const step = Math.max(1, Math.floor(list.length / perKind));
		for (let i = 0; i < list.length && picked.filter(p => p.kind === k).length < perKind; i += step) {
			const x = list[i];
			picked.push({ id: x.id, kind: k, design: x.design, source: 'gen', messages: x.messages.slice(0, -1), options: { temperature: 0.2, num_ctx: 8192 } });
		}
	}
	return [...probe, ...picked];
}

(async () => {
	const [model, perKindArg] = process.argv.slice(2);
	const list = cases(+(perKindArg ?? 5));
	fs.mkdirSync(path.join(WORK, 'eval'), { recursive: true });
	const results = [];
	for (const c of list) {
		const t0 = Date.now();
		let res;
		try {
			res = await chat({ endpoint: 'http://127.0.0.1:11434', model, messages: c.messages, temperature: c.options.temperature, numCtx: c.options.num_ctx, idleMs: 300000 });
		} catch (e) {
			res = { answer: '', error: e.message };
		}
		const prompt = c.messages.map(m => m.content).join('\n');
		let score;
		try {
			score = !res.answer ? { pass: false, detail: res.error ?? 'empty' } : c.source === 'probe' ? checks[c.kind](c, res.answer, prompt) : genChecks[kindOf(c.kind)](c, res.answer, prompt);
		} catch (e) {
			score = { pass: false, detail: `check error: ${e.message}` };
		}
		const r = { id: c.id, kind: c.source === 'probe' ? c.kind : kindOf(c.kind), source: c.source, pass: score.pass, detail: score.detail, seconds: (Date.now() - t0) / 1000, tps: res.tokensPerSecond, tokens: res.evalCount, answer: res.answer };
		results.push(r);
		console.log(`${model} ${c.id}: ${r.pass ? 'PASS' : 'fail'} ${r.seconds.toFixed(1)}s ${r.pass ? '' : JSON.stringify(r.detail).slice(0, 200)}`);
	}
	const byKind = {};
	for (const r of results) {
		const k = byKind[r.kind] ??= { pass: 0, n: 0 };
		k.n++;
		k.pass += r.pass ? 1 : 0;
	}
	const summary = { model, passed: results.filter(r => r.pass).length, total: results.length, byKind, medianSeconds: results.map(r => r.seconds).sort((p, q) => p - q)[results.length >> 1], meanTps: results.reduce((n, r) => n + (r.tps ?? 0), 0) / results.length };
	fs.writeFileSync(path.join(WORK, 'eval', `${model.replace(/[^\w.-]/g, '_')}.json`), JSON.stringify({ summary, results }, null, 1));
	console.log(JSON.stringify(summary, null, 1));
})();
