// Run from the extension root after compiling (npm run compile): node test/johnson.test.js
// The Johnson counter template end to end through the real Flows code: lint, simulation checked against the golden output
// (and a deliberately wrong golden file failing), synthesis to 4 flip-flops with the QN feedback, equivalence, place and route
// to GDSII/OASIS, and physical verification. With sky130hd (KLayout batch binary, Magic, Netgen, sky130A PDK installed) DRC
// and LVS must all be clean; with physical.engine "orfs" (OpenROAD-flow-scripts checkout found) ORFS must route it too.
// Steps whose tools are missing are skipped and reported.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

class EventEmitter {
	constructor() { this.listeners = []; this.event = cb => { this.listeners.push(cb); return { dispose() { } }; }; }
	fire(v) { this.listeners.forEach(f => f(v)); }
	dispose() { }
}
const toolsDir = path.join(__dirname, '..', '..', '..', '..', '.tools');
const settings = {
	'tools.openroadPath': process.env.OPENROAD ?? path.join(toolsDir, 'bin', 'openroad'),
	'tools.klayoutPython': process.env.KLAYOUT_PYTHON ?? path.join(toolsDir, 'pyenv', 'bin', 'python'),
};
const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() { } }) };
const vscodeStub = {
	EventEmitter,
	workspace: { getConfiguration: () => ({ get: (k, d) => k in settings ? settings[k] : d }) },
	env: { appName: 'test', remoteName: undefined },
	version: '0.0.0',
	TreeItem: class { }, TreeItemCollapsibleState: {}, ThemeIcon: class { }, ThemeColor: class { }, MarkdownString: class { },
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
	return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };

const ext = path.join(__dirname, '..');
const { Flows, PNR_DIR, orfsSetup } = require(path.join(ext, 'out', 'flows'));
const { Tools, RunStore } = require(path.join(ext, 'out', 'engine'));
const { loadProject, scaffoldProject } = require(path.join(ext, 'out', 'project'));

const tools = new Tools(ext);
const flows = new Flows({ extensionPath: ext, tools, output: { append() { }, appendLine() { } }, publish() { } });
const skipped = [];

function project(edit) {
	// A space in the path, as macOS folders often have, must survive every tool (ORFS included).
	const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ss johnson-')), 'johnson counter');
	scaffoldProject(path.join(ext, 'templates', 'johnson'), dir, 'johnson_counter');
	if (edit) {
		const file = path.join(dir, 'silicon.json');
		const config = JSON.parse(fs.readFileSync(file, 'utf8'));
		edit(config);
		fs.writeFileSync(file, JSON.stringify(config, undefined, '\t'));
	}
	return new RunStore(loadProject(dir), 'test');
}

(async () => {
	const t = await tools.resolve();
	const store = project(c => { c.physical.engine = 'builtin'; });
	const run = (kind, opts) => flows.run(store, kind, token, opts);

	const lint = await run('lint');
	assert.strictEqual(lint.status, 'passed', lint.summary);

	// The golden output decides the simulation verdict (the testbench itself prints no PASS/FAIL).
	const sim = await run('sim');
	assert.deepStrictEqual([sim.status, sim.metrics.golden.matched, sim.metrics.golden.expected], ['passed', true, 10], sim.summary);
	assert.match(fs.readFileSync(path.join(store.runDir(sim.id), 'outputs', 'console.txt'), 'utf8'), /^Time=16000 \| Reset=0 \| Q=0001$/m);
	const expected = path.join(store.project.root, 'tb', 'johnson_counter.expected');
	const good = fs.readFileSync(expected, 'utf8');
	fs.writeFileSync(expected, good.replace('Q=1111', 'Q=1011'));
	const bad = await run('sim');
	assert.deepStrictEqual([bad.status, bad.metrics.golden.firstDifference], ['failed', { line: 4, expected: 'Time=46000 | Reset=0 | Q=1011', actual: 'Time=46000 | Reset=0 | Q=1111' }], bad.summary);
	fs.writeFileSync(expected, good);
	await run('sim');

	// Synthesis: four reset flip-flops in a chain, the last one's QN feeding the first one's D (the textbook Johnson counter).
	const synth = await run('synth');
	assert.strictEqual(synth.status, 'passed', synth.summary);
	const netlist = JSON.parse(fs.readFileSync(path.join(store.runDir(synth.id), 'outputs', 'netlist.json'), 'utf8')).modules.johnson_counter;
	const cells = Object.values(netlist.cells);
	const flops = cells.filter(c => c.type === 'DFFR_X1');
	assert.strictEqual(flops.length, 4);
	const q = netlist.ports.q.bits;
	const byQ = new Map(flops.map(f => [f.connections.Q[0], f]));
	assert.deepStrictEqual([1, 2, 3].map(i => byQ.get(q[i]).connections.D[0]), [q[0], q[1], q[2]], 'q[i] = q[i-1] after a clock');
	assert.strictEqual(byQ.get(q[0]).connections.D[0], byQ.get(q[3]).connections.QN[0], 'q[0] = ~q[3] through QN');
	assert.ok(fs.existsSync(path.join(store.runDir(synth.id), 'outputs', 'generic.json')), 'logic (generic gate) netlist for the schematic');

	const equiv = await run('equiv', { basedOn: synth });
	assert.strictEqual(equiv.status, 'passed', equiv.summary);

	if (t.openroad.mode !== 'native') {
		skipped.push('place and route (no openroad)');
	} else {
		const pnr = await run('pnr', { basedOn: synth, pnr: {} });
		assert.strictEqual(pnr.status, 'passed', pnr.summary);
		const dir = path.join(store.runDir(pnr.id), PNR_DIR);
		assert.ok(['6_final.gds', '6_final.oas', '6_final.spef'].every(f => fs.existsSync(path.join(dir, f))));
		const fin = pnr.metrics.stages.finish;
		assert.ok(fin.setup_ws_ns > 0 && fin.ir_drop_vdd_worst_mv > 0 && fin.power_vcd_total_mw > 0, JSON.stringify(fin));
		assert.strictEqual(pnr.metrics.pnr.vcdScope, 'johnson_counter_tb/uut');

		const verify = await run('verify', { basedOn: pnr });
		const drc = verify.metrics.checks.find(c => c.name === 'DRC');
		if (t.klayoutApp.mode === 'native') {
			assert.deepStrictEqual([verify.status, drc.status], ['inconclusive', 'passed'], verify.summary);   // nangate45 has no LVS deck
		} else {
			skipped.push('KLayout DRC (no klayout executable)');
		}

		const sky = project(c => { c.physical.platform = 'sky130hd'; c.physical.utilization = 40; c.physical.engine = 'builtin'; });
		if (t.klayoutApp.mode === 'native' && t.magic.mode === 'native' && t.netgen.mode === 'native') {
			const skyRun = (kind, opts) => flows.run(sky, kind, token, opts);
			await skyRun('sim');
			const skySynth = await skyRun('synth');
			const skyPnr = await skyRun('pnr', { basedOn: skySynth, pnr: {} });
			assert.strictEqual(skyPnr.status, 'passed', skyPnr.summary);
			const skyVerify = await skyRun('verify', { basedOn: skyPnr });
			const checks = skyVerify.metrics.checks.map(c => `${c.name} ${c.engine.split(' ')[0]} ${c.status}`);
			if (checks.some(c => /unavailable/.test(c))) {
				skipped.push(`part of sky130hd verification (${checks.join(', ')})`);
			} else {
				assert.deepStrictEqual([skyVerify.status, checks], ['passed', ['DRC KLayout passed', 'LVS KLayout passed', 'DRC Magic passed', 'LVS Magic passed']], skyVerify.summary);
			}
		} else {
			skipped.push('sky130hd DRC/LVS (needs klayout, magic and netgen)');
		}

		if (orfsSetup(t).ok) {
			const orfs = project(c => { c.physical.engine = 'orfs'; });
			const orfsRun = (kind, opts) => flows.run(orfs, kind, token, opts);
			const orfsSynth = await orfsRun('synth');
			const orfsPnr = await orfsRun('pnr', { basedOn: orfsSynth, pnr: {} });
			assert.deepStrictEqual([orfsPnr.status, orfsPnr.metrics.engine, orfsPnr.metrics.stages.route.drc_violations], ['passed', 'orfs', 0], orfsPnr.summary);
			assert.ok(fs.existsSync(path.join(orfs.runDir(orfsPnr.id), PNR_DIR, '6_final.gds')));
		} else {
			skipped.push(`OpenROAD-flow-scripts (${orfsSetup(t).detail})`);
		}
	}
	console.log(`johnson.test.js: all checks passed${skipped.length ? `; skipped: ${skipped.join('; ')}` : ''}`);
})().catch(e => {
	console.error(e);
	process.exit(1);
});
