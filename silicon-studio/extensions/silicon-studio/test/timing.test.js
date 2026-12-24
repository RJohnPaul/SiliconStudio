// Run from the extension root after compiling (npm run compile): node --test test/timing.test.js
// The Timing Explorer: src/timing.ts (nice steps, slack histogram, OpenSTA JSON paths, the model, Flip's path text), then,
// when OpenROAD is installed, the PWM template at a 0.3 ns clock through synthesis (post-synthesis STA) and place and route
// (signoff STA): both write timing_paths.json, and the model agrees with the OpenSTA metrics of the same run.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');
const { test } = require('node:test');

const ext = path.join(__dirname, '..');
const { niceStep, slackHistogram, toPath, timingModel, parseTiming, pathText, timingFacts, violatedChecks } = require(path.join(ext, 'out', 'timing'));

test('niceStep: 1, 2 or 5 times a power of ten', () => {
	assert.deepStrictEqual([0.0043, 0.01, 0.013, 0.3, 0.7, 7, 120, 0, -1].map(niceStep), [0.005, 0.01, 0.02, 0.5, 1, 10, 200, 1, 1]);
});

test('slackHistogram: zero is a bin edge, tones by slack, every endpoint counted once', () => {
	const slacks = [-0.0696, -0.068, -0.0601, -0.047, -0.038, -0.021, -0.001, 0.046, 0.087, 0.103];
	const hg = slackHistogram(slacks, 0.03);
	assert.strictEqual(hg.step, 0.01);
	assert.deepStrictEqual(hg.bins.map(b => [b.lo, b.count, b.tone]), [
		[-0.07, 3, 'bad'], [-0.06, 0, 'bad'], [-0.05, 1, 'bad'], [-0.04, 1, 'bad'], [-0.03, 1, 'bad'], [-0.02, 0, 'bad'], [-0.01, 1, 'bad'],
		[0, 0, 'warn'], [0.01, 0, 'warn'], [0.02, 0, 'warn'], [0.03, 0, 'ok'], [0.04, 1, 'ok'], [0.05, 0, 'ok'], [0.06, 0, 'ok'], [0.07, 0, 'ok'],
		[0.08, 1, 'ok'], [0.09, 0, 'ok'], [0.1, 1, 'ok'],
	]);
	assert.deepStrictEqual([hg.ticks, hg.countMax, hg.countTicks], [[-0.06, -0.04, -0.02, 0, 0.02, 0.04, 0.06, 0.08, 0.1], 3, [0, 1, 2, 3]]);
	// One value (or all equal): a single padded bin; nothing: no histogram; the maximum lands in the last bin.
	assert.deepStrictEqual(slackHistogram([7.824, 7.824], 1).bins.reduce((n, b) => n + b.count, 0), 2);
	assert.strictEqual(slackHistogram([], 1), undefined);
	const edge = slackHistogram([0, 1, 2], 0.1, 2);
	assert.deepStrictEqual(edge.bins.map(b => [b.lo, b.hi, b.count]), [[0, 1, 1], [1, 2, 1], [2, 3, 1]]);
	// Thousands of endpoints stay around the target bin count.
	const many = Array.from({ length: 4000 }, (_, i) => Math.sin(i) * 0.8 + 0.2);
	const big = slackHistogram(many, 0.1);
	assert.ok(big.bins.length >= 12 && big.bins.length <= 40, String(big.bins.length));
	assert.strictEqual(big.bins.reduce((n, b) => n + b.count, 0), 4000);
});

// A real OpenSTA report_checks -format json path (PWM at 0.3 ns after place and route), trimmed to four pins.
const CHECK = {
	type: 'check', path_group: 'clk', path_type: 'max', startpoint: '_158_/Q', endpoint: '_163_/D', source_clock: 'clk', source_clock_edge: 'rise',
	source_clock_path: [{ instance: '', cell: 'pwm', pin: 'clk', arrival: 0 }, { instance: '_158_', cell: 'DFF_X1', pin: '_158_/CK', net: 'clknet_1_1__leaf_clk', arrival: 5.744e-11 }],
	source_path: [
		{ instance: '_158_', cell: 'DFF_X1', pin: '_158_/Q', net: 'count[1]', x: 1.2e-5, y: 4.3e-6, arrival: 1.594e-10, capacitance: 3.1e-15, slew: 2.014e-11 },
		{ instance: '_145_', cell: 'HA_X1', pin: '_145_/A', net: 'count[1]', arrival: 1.596e-10, slew: 2.014e-11 },
		{ instance: '_145_', cell: 'HA_X1', pin: '_145_/CO', net: '_000_', arrival: 2.012e-10, capacitance: 2.2e-15, slew: 1.5e-11 },
		{ instance: '_163_', cell: 'DFF_X1', pin: '_163_/D', net: '_000_', arrival: 2.1e-10, slew: 1.5e-11 },
	],
	target_clock: 'clk', data_arrival_time: 2.1e-10, required_time: 1.4e-10, slack: -7e-11,
};
const RAW = {
	version: 1, stage: 'finish', clocks: [{ name: 'clk', period_ns: 0.3 }],
	metrics: { setup_ws_ns: -0.07, setup_tns_ns: -0.09, setup_violations: 2, hold_ws_ns: 0.049, hold_tns_ns: 0, hold_violations: 0, fmax_mhz: 2705 },
	setup: { checks: [CHECK] }, hold: { checks: [] }, fanout: { 'count[1]': 3, _000_: 2 },
	endpoints: [['_163_/D', -0.07], ['_165_/D', -0.02], ['out', 0.2]],
};

test('toPath: ns, stage increments from the launch clock, fanout on drivers, logic levels', () => {
	const p = toPath(CHECK, 'setup', RAW.fanout);
	const r3 = v => +v.toFixed(4);
	assert.deepStrictEqual({ ...p, stages: undefined, slack: r3(p.slack), arrival: r3(p.arrival), required: r3(p.required), launch: r3(p.launch) }, {
		kind: 'setup', startpoint: '_158_/Q', endpoint: '_163_/D', group: 'clk', launchClock: 'clk', captureClock: 'clk',
		slack: -0.07, arrival: 0.21, required: 0.14, levels: 1, launch: 0.0574, stages: undefined,
	});
	assert.deepStrictEqual(p.stages.map(s => [s.pin, s.instance, s.fanout, r3(s.incr), r3(s.arrival)]), [
		['_158_/Q', '_158_', 3, 0.102, 0.1594], ['_145_/A', '_145_', undefined, 0.0002, 0.1596], ['_145_/CO', '_145_', 2, 0.0416, 0.2012], ['_163_/D', '_163_', undefined, 0.0088, 0.21],
	]);
	assert.strictEqual(+p.stages[0].cap.toFixed(3), 3.1);
	// An input port startpoint is not a logic level; ideal clocks launch at 0.
	const fromPort = toPath({ ...CHECK, source_clock_path: undefined, source_path: [{ instance: '', cell: 'pwm', pin: 'en', net: 'en', arrival: 5e-11, capacitance: 1e-15 }, ...CHECK.source_path.slice(1)] }, 'setup');
	assert.deepStrictEqual([fromPort.levels, fromPort.launch, +fromPort.stages[0].incr.toFixed(3)], [1, 0, 0.05]);
});

test('timingModel: summary from the OpenSTA metrics, fmax from the period and WNS, histogram of endpoints', () => {
	const m = timingModel(RAW);
	assert.deepStrictEqual({ ...m.summary, fmaxMhz: Math.round(m.summary.fmaxMhz) }, {
		wns: -0.07, tns: -0.09, failing: 2, endpoints: 3, holdWs: 0.049, holdTns: 0, holdFailing: 0, fmaxMhz: 2703, periodNs: 0.3, clock: 'clk',
	});
	assert.deepStrictEqual([m.setup.length, m.hold.length, m.histogram.warnNs], [1, 0, 0.03]);
	// Without metrics (or with unconstrained nulls) the summary comes from the endpoints.
	const bare = timingModel({ ...RAW, metrics: { setup_ws_ns: null }, clocks: [] });
	assert.deepStrictEqual([bare.summary.wns, +bare.summary.tns.toFixed(3), bare.summary.failing, bare.summary.fmaxMhz, bare.histogram.warnNs], [-0.07, -0.09, 2, undefined, 0.1]);
	const empty = parseTiming('{"version": 1, "clocks": [], "metrics": {}, "setup": {"checks": []}, "hold": {"checks": []}, "fanout": {}, "endpoints": []}');
	assert.deepStrictEqual([empty.summary.endpoints, empty.histogram, empty.setup], [0, undefined, []]);
});

test('pathText: the plain-text table Flip receives', () => {
	const text = pathText(toPath(CHECK, 'setup', RAW.fanout), 'Signoff');
	assert.strictEqual(text, [
		'Setup path (Signoff): _158_/Q -> _163_/D (group clk, clock clk -> clk)',
		'Slack -0.070 ns (VIOLATED): required 0.140 ns, arrival 0.210 ns; 1 logic level; launch clock latency 0.057 ns',
		'Times in ns.',
		'Pin       Cell    Net       Fanout   Incr  Arrival   Slew',
		'_158_/Q   DFF_X1  count[1]       3  0.102    0.159  0.020',
		'_145_/A   HA_X1   count[1]          0.000    0.160  0.020',
		'_145_/CO  HA_X1   _000_          2  0.042    0.201  0.015',
		'_163_/D   DFF_X1  _000_             0.009    0.210  0.015',
		'Largest delays: _158_/Q DFF_X1 0.102 ns, _145_/CO HA_X1 0.042 ns, _163_/D DFF_X1 0.009 ns.',
	].join('\n'));
});

test('timingFacts: verdict lines a small model cannot misread, then the worst paths', () => {
	const head = (m, opts = { paths: false }) => timingFacts(m, opts).split('\n');
	// Setup violated (RAW), hold met.
	const bad = timingModel(RAW);
	assert.deepStrictEqual(head(bad), [
		'Setup: VIOLATED, worst slack -0.070 ns, TNS -0.090 ns, 2 of 3 endpoints fail.',
		'Hold: MET, no violations, worst slack +0.049 ns.',
		'Clock clk: period 0.300 ns, target 3333.3 MHz.',
		'Fmax: 2702.7 MHz, BELOW the 3333.3 MHz target.',
		'Minimum clock period that meets setup: 0.370 ns (now 0.300 ns).',
	]);
	assert.deepStrictEqual(violatedChecks(bad), ['setup']);
	// Paths: a violated check lists its failing paths (one here) with the stages that cost the most.
	const text = timingFacts(bad, { source: 'signoff' });
	assert.ok(text.includes(`\nWorst setup path:\n${pathText(bad.setup[0], 'signoff')}`) && text.includes('\nLargest delays: _158_/Q DFF_X1 0.102 ns, _145_/CO HA_X1 0.042 ns, _163_/D DFF_X1 0.009 ns.'), text);
	assert.ok(!text.includes('hold path'));
	// Up to three failing paths, worst first; a met check shows only its worst path.
	const many = { ...bad, setup: [0.05, -0.01, -0.07, -0.03, -0.02].map(s => ({ ...bad.setup[0], slack: s })), hold: [0.2, 0.1].map(s => ({ ...bad.setup[0], kind: 'hold', slack: s })) };
	const lines = timingFacts(many).split('\n');
	assert.deepStrictEqual([lines.filter(l => /^Slack /.test(l)).map(l => l.split(' ')[1]), lines.filter(l => /worst .*paths?:$/i.test(l))],
		[['-0.070', '-0.030', '-0.020', '0.100'], ['The 3 worst failing setup paths:', 'Worst hold path:']]);
	// Everything met (the Johnson counter after place and route).
	const met = { summary: { wns: 7.817, tns: 0, failing: 0, endpoints: 12, holdWs: 0.061, holdTns: 0, holdFailing: 0, fmaxMhz: 458.07, periodNs: 10, clock: 'clk' }, setup: [], hold: [] };
	assert.deepStrictEqual(head(met), [
		'Setup: MET on all 12 endpoints, no violations, worst slack +7.817 ns.',
		'Hold: MET, no violations, worst slack +0.061 ns.',
		'Clock clk: period 10.000 ns, target 100 MHz.',
		'Fmax: 458.1 MHz, above the 100 MHz target (4.58x).',
	]);
	assert.deepStrictEqual([violatedChecks(met), timingFacts(met)], [[], head(met).join('\n')]);
	// Hold violated, setup met.
	const hold = { ...met, summary: { ...met.summary, holdWs: -0.012, holdTns: -0.02, holdFailing: 2 } };
	assert.deepStrictEqual([head(hold)[1], violatedChecks(hold)], ['Hold: VIOLATED, worst slack -0.012 ns, TNS -0.020 ns, 2 endpoints fail.', ['hold']]);
	// No hold data; no endpoints and no clock at all.
	assert.strictEqual(head({ ...met, summary: { ...met.summary, holdWs: undefined, holdTns: undefined, holdFailing: undefined } })[1], 'Hold: no data.');
	const empty = parseTiming('{"version": 1, "clocks": [], "metrics": {}, "setup": {"checks": []}, "hold": {"checks": []}, "fanout": {}, "endpoints": []}');
	assert.deepStrictEqual([timingFacts(empty), violatedChecks(empty)], ['Setup: no data.\nHold: no data.\nClock: none constrained.', []]);
});

// ---- real flow -------------------------------------------------------------------------------------------

const toolsDir = path.join(ext, '..', '..', '..', '.tools');
const openroad = process.env.OPENROAD ?? path.join(toolsDir, 'bin', 'openroad');

test('PWM at 0.3 ns: post-synthesis and signoff timing_paths.json', { skip: !fs.existsSync(openroad) && 'openroad not found (set OPENROAD)' }, async () => {
	class EventEmitter {
		constructor() { this.listeners = []; this.event = cb => { this.listeners.push(cb); return { dispose() { } }; }; }
		fire(v) { this.listeners.forEach(f => f(v)); }
		dispose() { }
	}
	const settings = { 'tools.openroadPath': openroad, 'tools.klayoutPython': process.env.KLAYOUT_PYTHON ?? path.join(toolsDir, 'pyenv', 'bin', 'python') };
	const vscodeStub = {
		EventEmitter, workspace: { getConfiguration: () => ({ get: (k, d) => k in settings ? settings[k] : d }) }, env: { appName: 'test' }, version: '0.0.0',
		TreeItem: class { }, TreeItemCollapsibleState: {}, ThemeIcon: class { }, ThemeColor: class { }, MarkdownString: class { },
	};
	const resolve = Module._resolveFilename;
	Module._resolveFilename = function (request, ...rest) {
		return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
	};
	require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
	const { Flows, PNR_DIR } = require(path.join(ext, 'out', 'flows'));
	const { Tools, RunStore } = require(path.join(ext, 'out', 'engine'));
	const { loadProject } = require(path.join(ext, 'out', 'project'));

	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss timing-'));
	fs.cpSync(path.join(ext, 'templates', 'pwm'), dir, { recursive: true });
	const sdc = path.join(dir, 'constraints', 'pwm.sdc');
	fs.writeFileSync(sdc, fs.readFileSync(sdc, 'utf8').replace(/-period [\d.]+/, '-period 0.3').replace(/_delay +[\d.]+/g, '_delay 0.05'));
	const config = JSON.parse(fs.readFileSync(path.join(dir, 'silicon.json'), 'utf8'));
	config.physical.engine = 'builtin';
	fs.writeFileSync(path.join(dir, 'silicon.json'), JSON.stringify(config));
	const store = new RunStore(loadProject(dir), 'test');
	const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() { } }) };
	const flows = new Flows({ extensionPath: ext, tools: new Tools(ext), output: { append() { }, appendLine() { } }, publish() { } });

	const check = (file, metrics) => {
		const m = parseTiming(fs.readFileSync(file, 'utf8'));
		assert.ok(m.setup.length >= 5 && m.hold.length >= 5 && m.summary.endpoints >= 9, JSON.stringify(m.summary));
		assert.ok(m.summary.wns < 0 && m.summary.failing > 0, 'a 0.3 ns clock is too fast for the PWM counter');
		assert.strictEqual(+m.summary.wns.toFixed(4), +metrics.setup_ws_ns.toFixed(4));
		// The worst listed path is the worst endpoint, and its stages add up to its arrival.
		assert.ok(Math.abs(m.setup[0].slack - m.summary.wns) < 0.001);
		const p = m.setup[0];
		assert.ok(Math.abs(p.launch + p.stages.reduce((n, s) => n + s.incr, 0) - p.arrival) < 1e-6);
		assert.ok(p.levels > 0 && p.stages.some(s => s.fanout > 0));
		assert.strictEqual(m.histogram.bins.reduce((n, b) => n + b.count, 0), m.summary.endpoints);
		assert.ok(pathText(p).includes('(VIOLATED)'));
		return m;
	};

	const synth = await flows.run(store, 'synth', token);
	assert.strictEqual(synth.status, 'passed', synth.summary);
	assert.match(synth.summary, /setup slack -\d+\.\d+ ns \(ideal clocks\)/);
	const pre = check(path.join(store.runDir(synth.id), 'outputs', 'sta', 'timing_paths.json'), synth.metrics.sta);
	assert.strictEqual(pre.setup[0].launch, 0, 'ideal clocks before clock tree synthesis');

	const pnr = await flows.run(store, 'pnr', token, { basedOn: synth, pnr: {} });
	assert.ok(pnr.metrics.stages.finish, pnr.summary);
	const post = check(path.join(store.runDir(pnr.id), PNR_DIR, 'reports', 'timing_paths.json'), pnr.metrics.stages.finish);
	assert.ok(post.setup[0].launch > 0, 'propagated clocks after clock tree synthesis');
	fs.rmSync(dir, { recursive: true, force: true });
});

test('large endpoint reports avoid argument limits and ignore non-finite samples', () => {
	const endpoints = Array.from({ length: 250000 }, (_, i) => ['D' + i, i ? 1 : -0.5]);
	endpoints.push(['unknown', NaN]);
	const model = timingModel({ endpoints });
	assert.strictEqual(model.summary.wns, -0.5);
	assert.strictEqual(model.summary.endpoints, 250000);
	assert.strictEqual(model.histogram.bins.reduce((sum, b) => sum + b.count, 0), 250000);
	assert.strictEqual(slackHistogram([NaN, Infinity], 0.1), undefined);
});

test('Rust histogram matches the TypeScript fallback at boundaries and on repeated calls', () => {
	const timing = require('../out/timing');
	assert.strictEqual(timing.timingBackend(), 'rust-wasm');
	const vm = require('node:vm');
	const fallback = { exports: {} };
	vm.runInNewContext(fs.readFileSync(path.join(ext, 'out/timing.js'), 'utf8'), fallback);
	assert.strictEqual(fallback.exports.timingBackend(), 'typescript');
	for (const n of [1023, 1024, 5000, 262144, 262145, 1024]) {
		for (const data of [Array(n).fill(0.125), Array(n).fill(NaN),
			Array.from({length:n}, (_,i) => i%67 ? ((i*7919)%10007-2000)/1000 : Infinity)]) {
			assert.strictEqual(JSON.stringify(timing.slackHistogram(data, 1)), JSON.stringify(fallback.exports.slackHistogram(data, 1)));
		}
	}
});
