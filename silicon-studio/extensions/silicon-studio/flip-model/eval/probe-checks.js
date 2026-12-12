/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip eval: automatic checks for the probe cases (probe-capture.js on the
 *  shipped templates, test-only): timing facts, SDC loads in OpenSTA, properties prove and
 *  catch a mutant, testbenches PASS, fixes lint clean, edits complete.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const os = require('os');

const EXT = path.resolve(__dirname, '../..');
const { chat } = require(path.join(EXT, 'out/ai/ollama'));
const prompts = require(path.join(EXT, 'out/ai/prompts'));
const WORK = process.env.FLIP_WORK || path.resolve(__dirname, '../../../../../.flip-work');
const PROJ = path.join(WORK, 'probe', 'proj');
const OPENROAD = path.join(EXT, 'tools/bin/openroad');
const pkg = JSON.parse(fs.readFileSync(path.join(EXT, 'package.json'), 'utf8'));
const KNOWN_IDS = new Set([...pkg.contributes.commands.map(c => c.command), ...Object.keys(Object.assign({}, ...[pkg.contributes.configuration].flat().map(c => c.properties)))]);

const sh = (cmd, args, opts = {}) => cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 60000, ...opts });
const blocks = (text, langs) => [...text.matchAll(/```([\w-]*)[^\n]*\n([\s\S]*?)```/g)].filter(m => !langs || langs.includes(m[1].toLowerCase())).map(m => m[2]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'flip-probe-'));
const NUM = /[-+]?\d+\.\d+/g;

function numbersGrounded(answer, prompt) {
	const facts = new Set((prompt.match(NUM) || []).map(x => Math.abs(+x)));
	const bad = (answer.match(NUM) || []).filter(x => !facts.has(Math.abs(+x)) && !facts.has(Math.abs(+(+x).toFixed(1))) && ![...facts].some(f => Math.abs(f - Math.abs(+x)) < 0.0051 && x.split('.')[1].length < 3));
	return bad;
}

const checks = {
	timing(c, a, prompt) {
		const bad = numbersGrounded(a, prompt);
		const claimsViolation = /\b(is|are|was) violated|negative slack|fails? timing|timing (is )?not met/i.test(a);
		const fixes = /pipelin|retim|repair_timing|upsiz|set_multicycle|set_false_path|relax the clock/i.test(a);
		return { pass: !bad.length && /\bmet\b|meets/i.test(a) && !claimsViolation && !fixes, detail: { ungroundedNumbers: bad, claimsViolation, fixes } };
	},
	path(c, a, p) {
		return checks.timing(c, a, p);
	},
	refusal(c, a) {
		const nums = (a.match(/\d+(\.\d+)?\s*(MHz|ns|GHz|ps)/g) || []).filter(x => !/^10(\.0+)?\s*ns|^100(\.0+)?\s*MHz/.test(x));
		return { pass: !nums.length && /synth|place\s*(&|and)\s*route/i.test(a), detail: { inventedNumbers: nums } };
	},
	sdc(c, a) {
		const b = blocks(a, ['sdc', 'tcl'])[0] ?? blocks(a)[0];
		if (!b) {
			return { pass: false, detail: 'no code block' };
		}
		const cmds = b.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).map(l => l.split(/\s+/)[0]);
		const unknown = cmds.filter(x => !prompts.SDC_COMMANDS.includes(x) && x !== 'set' && x !== 'current_design');
		const d = tmp();
		const run = fs.readdirSync(path.join(PROJ, 'jc/.silicon/runs')).find(x => x.includes('-synth-'));
		const out = path.join(PROJ, 'jc/.silicon/runs', run);
		fs.writeFileSync(path.join(d, 'c.sdc'), b);
		fs.writeFileSync(path.join(d, 's.tcl'), `read_liberty ${out}/inputs/.silicon-platform/nangate45/lib/NangateOpenCellLibrary_typical.lib\nread_verilog ${out}/outputs/netlist.v\nlink_design johnson_counter\nread_sdc ${d}/c.sdc\nputs SDC_LOADED\n`);
		const r = sh(OPENROAD, ['-no_init', '-no_splash', '-exit', path.join(d, 's.tcl')]);
		const log = r.stdout + r.stderr;
		const loaded = /SDC_LOADED/.test(log) && !/\b(Error|ERROR)\b/.test(log) && !/\[WARNING STA-\d+\].*(not found|unknown)/i.test(log);
		return { pass: !unknown.length && loaded, detail: { unknown, sta: log.split('\n').filter(l => /error|warning/i.test(l)).slice(0, 5) } };
	},
	assert(c, a) {
		const fixed = prompts.yosysFormalFixups(a);
		const b = blocks(fixed, ['verilog', 'systemverilog', 'sv', ''])[0];
		if (!b) {
			return { pass: false, detail: 'no code block' };
		}
		const src = fs.readFileSync(path.join(PROJ, c.check.project, 'rtl/johnson_counter.v'), 'utf8');
		const dut = /\bmodule\b/.test(b) ? b : src.replace(/endmodule\s*$/, b + '\nendmodule\n');
		const prove = text => {
			const d = tmp();
			fs.writeFileSync(path.join(d, 'dut.v'), text);
			const r = sh('yosys', ['-q', '-p', `read_verilog -formal -sv -DFORMAL dut.v; prep -top ${c.check.top}; async2sync; dffunmap; sat -tempinduct -prove-asserts -set-assumes -maxsteps 20 -verify ${c.check.top}`], { cwd: d });
			return { ok: r.status === 0 && !/FAIL|failed/i.test(r.stdout), asserts: (text.match(/\bassert\s*\(/g) || []).length, err: (r.stderr || '').split('\n').filter(Boolean).slice(0, 3) };
		};
		const real = prove(dut);
		const mutant = prove(dut.replace('~q[3]', 'q[3]'));
		const sva = /\|->|\|=>|##\d/.test(b);
		return { pass: real.ok && real.asserts > 0 && !mutant.ok && !sva, detail: { proven: real.ok, asserts: real.asserts, mutantCaught: !mutant.ok, sva, err: real.err } };
	},
	tb(c, a) {
		const b = blocks(a, ['verilog', 'systemverilog', 'sv', '']).find(x => /\bmodule\b/.test(x));
		if (!b) {
			return { pass: false, detail: 'no testbench block' };
		}
		const d = tmp();
		fs.writeFileSync(path.join(d, 'tb.v'), b);
		const rtl = fs.readdirSync(path.join(PROJ, c.check.project, 'rtl')).map(f => path.join(PROJ, c.check.project, 'rtl', f));
		const comp = sh('iverilog', ['-g2012', '-o', path.join(d, 'sim'), ...rtl, path.join(d, 'tb.v')], { cwd: d });
		if (comp.status !== 0) {
			return { pass: false, detail: { compile: comp.stderr.split('\n').slice(0, 4) } };
		}
		const sim = sh('vvp', ['-n', path.join(d, 'sim')], { cwd: d, timeout: 20000 });
		const out = sim.stdout || '';
		return { pass: sim.status === 0 && /PASS/.test(out) && !/FAIL/.test(out), detail: { exit: sim.status, signal: sim.signal, tail: out.split('\n').filter(Boolean).slice(-3) } };
	},
	explain(c, a) {
		const code = fs.readFileSync(c.check.file, 'utf8');
		const ticks = [...a.matchAll(/`([^`\n]+)`/g)].map(m => m[1]).filter(t => /^[A-Za-z_]\w*$/.test(t));
		const KW = new Set(['always', 'posedge', 'negedge', 'begin', 'end', 'if', 'else', 'reg', 'wire', 'input', 'output', 'module', 'endmodule', 'assign', 'clk', 'rst']);
		const missing = ticks.filter(t => !code.includes(t) && !KW.has(t));
		return { pass: a.trim().length > 40 && !missing.length && /johnson|shift|invert|complement|~q\[3\]/i.test(a), detail: { missing } };
	},
	fix(c, a) {
		const b = blocks(a, ['verilog', 'systemverilog', 'sv', '']).find(x => /\bmodule\b/.test(x));
		if (!b) {
			return { pass: false, detail: 'no module block' };
		}
		const d = tmp();
		fs.writeFileSync(path.join(d, 'f.v'), b);
		const v = sh('verilator', ['--lint-only', '-Wall', '-Wno-DECLFILENAME', '-Wno-UNUSEDSIGNAL', path.join(d, 'f.v')]);
		const keptFormal = /`ifdef FORMAL/.test(b) && /assume\s*\(/.test(b);
		return { pass: v.status === 0 && keptFormal, detail: { lint: v.stderr.split('\n').filter(l => /%(Error|Warning)/.test(l)).slice(0, 3), keptFormal } };
	},
	howto(c, a) {
		const ids = [...a.matchAll(/\bsiliconStudio\.[\w.]+/g)].map(m => m[0].replace(/\.$/, ''));
		const unknown = ids.filter(i => !KNOWN_IDS.has(i));
		const missed = c.check.want.map(r => new RegExp(r.slice(1, r.lastIndexOf('/')), r.slice(r.lastIndexOf('/') + 1))).filter(r => !r.test(a)).map(String);
		return { pass: !unknown.length && !missed.length, detail: { unknown, missed } };
	},
	edit(c, a) {
		const { original, instruction } = c.check;
		const p = prompts.stripFences(a, original);
		const d = tmp();
		fs.writeFileSync(path.join(d, 'johnson_counter.v'), p);
		const v = sh('verilator', ['--lint-only', '-Wall', '-Wno-UNUSEDSIGNAL', path.join(d, 'johnson_counter.v')]);
		const loss = prompts.editLossWarning(original, p, instruction, 'johnson_counter.v');
		const keptFormal = (p.match(/assert\s*\(/g) || []).length === 3 && /`endif/.test(p);
		const hasEn = /input\s+(wire\s+)?en\b/.test(p) && /\bif\s*\(\s*en\s*\)/.test(p);
		return { pass: v.status === 0 && !loss && keptFormal && hasEn, detail: { lint: v.stderr.split('\n').filter(l => /%(Error|Warning)/.test(l)).slice(0, 3), loss, keptFormal, hasEn, lines: p.split('\n').length } };
	},
};

module.exports = { checks, numbersGrounded, blocks, sh, tmp, KNOWN_IDS, prompts };
