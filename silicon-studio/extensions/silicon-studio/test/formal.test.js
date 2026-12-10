// Run from the extension root after compiling (npm run compile): node --test test/formal.test.js
// Formal verification: src/formal.ts (yosys scripts, the log parser on real yosys 0.70 logs in test/fixtures/formal),
// then, when yosys is installed, the Johnson counter template proven for real, a buggy copy with a counterexample,
// a bounded check and a design without assertions.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { test } = require('node:test');

const ext = path.join(__dirname, '..');
const fixtures = path.join(__dirname, 'fixtures', 'formal');
const fixture = name => fs.readFileSync(path.join(fixtures, name), 'utf8');
const { formalScript, cexScript, parseFormalLog, parseAsserts, failingAsserts, fixCexVcd, assertExpr, srcOf } = require(path.join(ext, 'out', 'formal'));
const { parseVcd } = require(path.join(ext, 'media', 'vcd.js'));

const options = { top: 'johnson_counter', files: ['inputs/rtl/johnson_counter.v'], incs: ['inputs/rtl'], defines: ['-DWIDTH=4'], params: { N: 3 }, mode: 'prove', depth: 16, vcd: 'outputs/cex.vcd' };

test('formalScript: prove (k-induction, checked from cycle 1) and bmc', () => {
	assert.deepStrictEqual(formalScript(options), [
		'read_verilog -formal -sv -DFORMAL -DWIDTH=4 -Iinputs/rtl inputs/rtl/johnson_counter.v',
		'chparam -set N 3 johnson_counter',
		'prep -flatten -top johnson_counter',
		'async2sync',
		'dffunmap',
		'sat -tempinduct -prove-asserts -set-assumes -maxsteps 16 -dump_vcd outputs/cex.vcd -show-ports johnson_counter',
	]);
	assert.strictEqual(formalScript({ ...options, mode: 'bmc', params: undefined }).at(-1), 'sat -seq 16 -prove-asserts -set-assumes -dump_vcd outputs/cex.vcd -show-ports johnson_counter');
});

test('cexScript: names the check and enable signals, bounded to the counterexample', () => {
	const asserts = parseAsserts(fixture('cex.log'));
	assert.deepStrictEqual(cexScript(options, asserts, 9).slice(5), [
		'cd johnson_counter',
		'rename $logic_and$bug.v:36$40_Y \\formal_assert1_ok',
		'rename $assert$bug.v:36$35_EN \\formal_assert1_en',
		'rename $eq$bug.v:28$11_Y \\formal_assert2_ok',
		'rename $assert$bug.v:32$27_EN \\formal_assert2_en',
		'rename $logic_or$bug.v:28$25_Y \\formal_assert3_ok',
		'cd ..',
		'sat -seq 9 -prove-asserts -set-assumes -dump_vcd outputs/cex.vcd -show-public johnson_counter',
	]);
});

test('srcOf: yosys cell and wire names to source locations', () => {
	assert.deepStrictEqual(srcOf('$assert$inputs/rtl/a.v:36$33_EN'), { file: 'inputs/rtl/a.v', line: 36 });
	assert.deepStrictEqual(srcOf('$eq$a.v:12.9-12.20$4_Y'), { file: 'a.v', line: 12 });
	assert.deepStrictEqual(srcOf('$flatten\\u.$ne$inputs/rtl/cnt.v:4$5_Y'), { file: 'inputs/rtl/cnt.v', line: 4 });
	assert.strictEqual(srcOf('\\ok'), undefined);
});

test('parseFormalLog: proven, counterexample, bounded, no assertions (real yosys logs)', () => {
	const summary = (name, mode = 'prove') => {
		const r = parseFormalLog(fixture(`${name}.log`), mode, 16);
		return [r.outcome, r.steps, r.asserts.length];
	};
	assert.deepStrictEqual(summary('proven'), ['proven', 1, 3]);
	assert.deepStrictEqual(summary('cex'), ['failed', 9, 3]);
	assert.deepStrictEqual(summary('step1'), ['failed', 1, 1]);
	assert.deepStrictEqual(summary('bounded'), ['bounded', 16, 1]);
	assert.deepStrictEqual(summary('none'), ['none', undefined, 0]);
	assert.deepStrictEqual(summary('bmc-cex', 'bmc'), ['failed', 16, 3]);
	assert.deepStrictEqual(summary('bmc-pass', 'bmc'), ['bounded', 16, 3]);
	assert.deepStrictEqual(parseAsserts(fixture('proven.log')).map(a => [a.file, a.line, a.enable]), [
		['jc.v', 36, '$assert$jc.v:36$33_EN'], ['jc.v', 32, '$assert$jc.v:32$25_EN'], ['jc.v', 28, "1'1"],
	]);
	assert.strictEqual(parseFormalLog('ERROR: syntax error\n', 'prove', 16).outcome, 'error');
});

test('failingAsserts: first failing cycle and the assertions failing in it', () => {
	const asserts = parseAsserts(fixture('cex.log'));
	assert.deepStrictEqual(failingAsserts(fixture('cex.cex.log'), asserts), { step: 9, failed: [0, 2] });
	// bmc: the trace runs to the depth, the failure is still found at cycle 9.
	assert.deepStrictEqual(failingAsserts(fixture('bmc-cex.cex.log'), parseAsserts(fixture('bmc-cex.log'))), { step: 9, failed: [0, 2] });
	// A failure in the very first cycle (prove mode checks cycle 1).
	assert.deepStrictEqual(failingAsserts(fixture('step1.cex.log'), parseAsserts(fixture('step1.log'))), { step: 1, failed: [0] });
	assert.deepStrictEqual(failingAsserts('', asserts), { failed: [] });
});

test('fixCexVcd: cycle k at time k, readable names, no yosys-internal signals', () => {
	const raw = [
		'$scope module \\t $end', '$var wire 4 v0 _auto_async2sync.cc_253_execute_54 $end', '$var wire 1 v1 \\q $end', '$upscope $end',
		'$enddefinitions $end', '$dumpvars', '#0', 'b0000 v0', '0v1', '$end', '1v1', 'b0001 v0', '#2', '0v1', '#3',
	].join('\n');
	const fixed = fixCexVcd(raw);
	assert.ok(!fixed.includes('v0') && fixed.includes('$var wire 1 v1 q $end'), fixed);
	const vcd = parseVcd(fixed);
	const q = [...vcd.signals.values()].find(s => s.name === 'q');
	assert.ok(q, 'q is parsed');
	assert.strictEqual(vcd.signals.size, 1);
	assert.ok(/\$end\n#1\n1v1/.test(fixed), fixed);
});

test('assertExpr: the asserted condition, also across lines', () => {
	const src = fs.readFileSync(path.join(ext, 'templates', 'johnson', 'rtl', 'johnson_counter.v'), 'utf8');
	const line = src.split('\n').findIndex(l => l.includes('assert(q == 4\'b0000 ||')) + 1;
	assert.strictEqual(assertExpr(src, line), "q == 4'b0000 || q == 4'b0001 || q == 4'b0011 || q == 4'b0111 || q == 4'b1111 || q == 4'b1110 || q == 4'b1100 || q == 4'b1000");
	assert.strictEqual(assertExpr('always @(*) if (rst) assert(q == 0); // reset\n', 1), 'q == 0');
	assert.strictEqual(assertExpr('wire a;\n', 1), undefined);
});

// --- end to end with the real yosys ---------------------------------------------------------------

const vscodeStub = {
	EventEmitter: class { constructor() { this.event = () => ({ dispose() { } }); } fire() { } dispose() { } },
	workspace: { getConfiguration: () => ({ get: (_k, d) => d }) },
	env: { appName: 'test', remoteName: undefined },
	version: '0.0.0',
	TreeItem: class { }, TreeItemCollapsibleState: {}, ThemeIcon: class { }, ThemeColor: class { }, MarkdownString: class { },
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
	return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
const { Flows } = require(path.join(ext, 'out', 'flows'));
const { Tools, RunStore } = require(path.join(ext, 'out', 'engine'));
const { loadProject, validateProject, inputFiles } = require(path.join(ext, 'out', 'project'));

const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() { } }) };
const published = [];
const flows = new Flows({ extensionPath: ext, tools: new Tools(ext), output: { append() { }, appendLine() { } }, publish: (_p, _ctx, messages) => published.push(messages) });

function johnson(edit) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-formal-'));
	fs.cpSync(path.join(ext, 'templates', 'johnson'), dir, { recursive: true });
	edit?.(dir);
	return new RunStore(loadProject(dir), 'test');
}
const editFile = (dir, rel, change) => fs.writeFileSync(path.join(dir, rel), change(fs.readFileSync(path.join(dir, rel), 'utf8')));
const RTL = 'rtl/johnson_counter.v';

test('validation and inputs of the formal section', () => {
	const store = johnson(dir => editFile(dir, 'silicon.json', t => JSON.stringify({ ...JSON.parse(t), formal: { depth: 0, mode: 'proof', top: '1x', defines: ['A B', 'B=x\\', 'C={x}', 'D=1'], files: ['formal/missing.sv'] } })));
	assert.deepStrictEqual(validateProject(store.project, 'formal').map(i => i.message), [
		'formal.depth must be a whole number of cycles between 1 and 1000',
		'formal.mode must be "prove" or "bmc"',
		'Invalid formal.top module name: 1x',
		'Invalid formal.defines entry "A B" (NAME or NAME=value)',
		'Invalid formal.defines entry "B=x\\\\" (NAME or NAME=value)',
		'Invalid formal.defines entry "C={x}" (NAME or NAME=value)',
		'Formal property file not found: formal/missing.sv',
	]);
	const ok = johnson();
	assert.deepStrictEqual(validateProject(ok.project, 'formal'), []);
	assert.deepStrictEqual(inputFiles(ok.project.root, ok.project.config, 'formal'), ['rtl/johnson_counter.v', 'silicon.json']);
});

test('global defines reject the characters generated scripts cannot carry', () => {
	const store = johnson(dir => editFile(dir, 'silicon.json', t => JSON.stringify({ ...JSON.parse(t), defines: { OK: 1, FLAG: true, BS: 'x\\', BR: '{x}', SEMI: 'a;b' } })));
	assert.deepStrictEqual(validateProject(store.project, 'synth').map(i => i.message).filter(m => m.startsWith('Invalid define')), [
		'Invalid define BS=x\\',
		'Invalid define BR={x}',
		'Invalid define SEMI=a;b',
	]);
});

test('end to end: the Johnson counter template is proven, a bug gives a counterexample', async t => {
	const tools = await new Tools(ext).resolve();
	if (tools.yosys.mode === 'unavailable') {
		t.skip('yosys is not installed');
		return;
	}
	// 1. The template's three properties hold forever.
	const store = johnson();
	const proven = await flows.run(store, 'formal', token);
	assert.strictEqual(proven.status, 'passed', proven.summary);
	assert.strictEqual(proven.summary, '3 assertions proven by induction (k=1)');
	assert.deepStrictEqual(proven.metrics.formal, { result: 'proven', mode: 'prove', depth: 16, top: 'johnson_counter', steps: 1, assertions: 3, failed: [] });

	// 2. 1100 → 1001 breaks the Johnson sequence after reset: counterexample at cycle 9 (reset in cycle 1, released in 2).
	const bug = johnson(dir => editFile(dir, RTL, s => s.replace("q <= {q[2:0], ~q[3]};", "q <= (q == 4'b1100) ? 4'b1001 : {q[2:0], ~q[3]};")));
	const failed = await flows.run(bug, 'formal', token);
	const f = failed.metrics.formal;
	const src = fs.readFileSync(path.join(bug.project.root, RTL), 'utf8').split('\n');
	const lineOf = text => src.findIndex(l => l.includes(text)) + 1;
	assert.strictEqual(failed.status, 'failed');
	assert.deepStrictEqual([f.result, f.steps, f.cex], ['failed', 9, 'outputs/cex.vcd']);
	assert.deepStrictEqual(f.failed.map(x => [x.file, x.line]).sort((a, b) => a[1] - b[1]), [[RTL, lineOf("assert(q == 4'b0000 ||")], [RTL, lineOf('assert(changed')]]);
	assert.ok(f.failed.every(x => x.expr), JSON.stringify(f.failed));
	assert.match(failed.summary, /^Assertion failed at cycle 9 \(johnson_counter\.v:\d+\) and 1 more$/);
	// Problems entries at the assertion lines; the counterexample is a VCD the waveform viewer reads.
	assert.deepStrictEqual(published.at(-1).map(m => [m.severity, m.file, m.line]).sort((a, b) => a[2] - b[2]), f.failed.map(x => ['error', `inputs/${x.file}`, x.line]).sort((a, b) => a[2] - b[2]));
	const vcd = parseVcd(fs.readFileSync(path.join(bug.runDir(failed.id), 'outputs', 'cex.vcd'), 'utf8'));
	const names = [...vcd.signals.values()].map(s => s.name);
	assert.ok(['q', 'rst', 'clk', 'formal_assert1_ok'].every(n => names.includes(n)), names.join());
	assert.strictEqual(failed.metrics.waveform, 'outputs/cex.vcd');

	// 3. bmc: same bug, a counterexample within the bound; the fixed template has no counterexample in 16 cycles.
	editFile(bug.project.root, 'silicon.json', t => JSON.stringify({ ...JSON.parse(t), formal: { depth: 16, mode: 'bmc' } }));
	const bmc = await flows.run(new RunStore(loadProject(bug.project.root), 'test'), 'formal', token);
	// (any trace of up to 16 cycles: the solver may hold reset longer than the shortest counterexample does)
	assert.strictEqual(bmc.status, 'failed');
	assert.ok(bmc.metrics.formal.steps >= 9 && bmc.metrics.formal.steps <= 16, String(bmc.metrics.formal.steps));
	editFile(store.project.root, 'silicon.json', t => JSON.stringify({ ...JSON.parse(t), formal: { depth: 16, mode: 'bmc' } }));
	const bounded = await flows.run(new RunStore(loadProject(store.project.root), 'test'), 'formal', token);
	assert.deepStrictEqual([bounded.status, bounded.summary], ['passed', 'No counterexample in 16 cycles (bounded check)']);

	// 4. Without properties: inconclusive with a hint.
	const none = johnson(dir => editFile(dir, RTL, s => s.replace(/`ifdef FORMAL[\s\S]*`endif\n/, '')));
	const empty = await flows.run(none, 'formal', token);
	assert.strictEqual(empty.status, 'inconclusive');
	assert.match(empty.summary, /^No assertions found in johnson_counter: .*\/assert$/);

	// 5. A syntax error is reported, not mistaken for a proof.
	const broken = johnson(dir => editFile(dir, RTL, s => s.replace('assume(rst);', 'assume(rst')));
	const error = await flows.run(broken, 'formal', token);
	assert.deepStrictEqual([error.status, error.metrics.formal.result], ['failed', 'error']);
	assert.match(error.summary, /^Formal check could not run: /);
});

test('end to end: a wrapper top in formal.files over a hierarchy, assertions in an include and in a submodule', async t => {
	const tools = await new Tools(ext).resolve();
	if (tools.yosys.mode === 'unavailable') {
		t.skip('yosys is not installed');
		return;
	}
	const store = johnson(dir => {
		fs.mkdirSync(path.join(dir, 'formal'));
		fs.writeFileSync(path.join(dir, 'formal', 'ftop.sv'), 'module ftop(input clk, input rst);\nwire [3:0] q;\njohnson_counter u(.clk(clk), .rst(rst), .q(q));\nreg pv = 0;\nalways @(posedge clk) pv <= 1;\nalways @(*) if (!pv) assume(rst);\n`include "props.vh"\nendmodule\n');
		// 0000 → 0001 → 0011 → 0111: q reaches 0111 in cycle 5 (reset in cycle 1).
		fs.writeFileSync(path.join(dir, 'formal', 'props.vh'), '// properties\nalways @(*) if (pv) assert(q != 4\'b0111);\n');
		editFile(dir, 'silicon.json', s => JSON.stringify({ ...JSON.parse(s), formal: { top: 'ftop', files: ['formal'] } }));
	});
	const r = await flows.run(store, 'formal', token);
	assert.deepStrictEqual([r.status, r.metrics.formal.result, r.metrics.formal.assertions], ['failed', 'failed', 4], r.summary);
	assert.deepStrictEqual(r.metrics.formal.failed.map(x => [x.file, x.line, x.expr]), [['formal/props.vh', 2, "q != 4'b0111"]]);
	assert.strictEqual(r.metrics.formal.steps, 5);
	assert.deepStrictEqual(published.at(-1).map(m => [m.file, m.line]), [['inputs/formal/props.vh', 2]]);
});
