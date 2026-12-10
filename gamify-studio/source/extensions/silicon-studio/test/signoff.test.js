// Run from the extension root after compiling (npm run compile): node test/signoff.test.js
// Signoff analyses of the finish stage on a 4-bit Johnson counter (nangate45) through the real Flows code:
// simulation-activity (VCD) power, PDNSim IR drop / EM, and def2gds.py --oas (skips if openroad is missing).
'use strict';
const assert = require('assert');
const cp = require('child_process');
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
const { Flows, PNR_DIR } = require(path.join(ext, 'out', 'flows'));
const { Tools, RunStore } = require(path.join(ext, 'out', 'engine'));
const { loadProject } = require(path.join(ext, 'out', 'project'));

const log = process.env.VERBOSE ? (t => process.stdout.write(t)) : () => { };
const flows = new Flows({ extensionPath: ext, tools: new Tools(ext), output: { append: log, appendLine: t => log(t + '\n') }, publish() { } });
const run = (store, kind, opts) => flows.run(store, kind, token, opts);

const project = {
	'silicon.json': JSON.stringify({
		name: 'johnson_counter', top: 'johnson_counter', sources: ['rtl'],
		testbench: { sources: ['tb/johnson_counter_tb.v'], top: 'johnson_counter_tb' },
		constraints: ['constraints/johnson_counter.sdc'],
		physical: { platform: 'nangate45', utilization: 30, aspectRatio: 1, coreMargin: 2 },
	}),
	'rtl/johnson_counter.v': `module johnson_counter (input wire clk, input wire rst, output reg [3:0] q);
always @(posedge clk or posedge rst) begin
    if (rst) q <= 4'b0000;
    else q <= {q[2:0], ~q[3]};
end
endmodule
`,
	'tb/johnson_counter_tb.v': `\`timescale 1ns/1ps
module johnson_counter_tb;
reg clk;
reg rst;
wire [3:0] q;
johnson_counter uut (.clk(clk), .rst(rst), .q(q));
always #5 clk = ~clk;
initial begin
    $dumpfile("johnson_counter.vcd");
    $dumpvars(0, johnson_counter_tb);
    clk = 0;
    rst = 1;
    #10;
    rst = 0;
    repeat (10) begin
        @(posedge clk);
        #1;
        $display("Time=%0t | Reset=%b | Q=%b", $time, rst, q);
    end
    $finish;
end
endmodule
`,
	'constraints/johnson_counter.sdc': 'create_clock -name clk -period 10 [get_ports clk]\nset_input_delay 2 -clock clk [get_ports rst]\nset_output_delay 2 -clock clk [get_ports q]\n',
};

(async () => {
	if (!fs.existsSync(settings['tools.openroadPath'])) {
		console.log('signoff.test.js: skipped (openroad not found; set OPENROAD=/path/to/openroad)');
		return;
	}
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss signoff-'));
	for (const [file, text] of Object.entries(project)) {
		fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
		fs.writeFileSync(path.join(dir, file), text);
	}
	const store = new RunStore(loadProject(dir), 'test');

	// The simulation VCD feeds the finish stage (scope johnson_counter_tb/uut).
	const sim = await run(store, 'sim');
	assert.match(String(sim.metrics.waveform), /\.vcd$/, `no VCD from the testbench: ${sim.summary}`);
	const synth = await run(store, 'synth');
	assert.strictEqual(synth.status, 'passed', synth.summary);
	const pnr = await run(store, 'pnr', { basedOn: synth, pnr: {} });
	assert.strictEqual(pnr.status, 'passed', pnr.summary);
	const fin = pnr.metrics.stages.finish;
	const keys = ['power_vcd_total_mw', 'power_vcd_internal_mw', 'power_vcd_switching_mw', 'power_vcd_leakage_mw', 'vcd_annotated_pins', 'vcd_annotated_pct',
		'supply_voltage_v', 'ir_drop_vdd_worst_mv', 'ir_drop_vdd_avg_mv', 'ir_drop_vdd_worst_pct', 'ir_drop_vss_worst_mv', 'ir_drop_vss_avg_mv', 'em_vdd_max_current_ua'];
	for (const key of keys) {
		assert.strictEqual(typeof fin[key], 'number', `${key}: ${fin[key]}`);
	}
	// Ports keep their RTL names through P&R: clk, rst and q[3:0] at least.
	assert.ok(fin.vcd_annotated_pins >= 6 && fin.power_vcd_total_mw > 0, JSON.stringify(fin));
	assert.strictEqual(fin.supply_voltage_v, 1.1);
	assert.ok(fin.ir_drop_vdd_worst_mv > 0 && fin.ir_drop_vdd_worst_mv < fin.supply_voltage_v * 100, `IR drop ${fin.ir_drop_vdd_worst_mv} mV`);
	assert.ok(fin.ir_drop_vss_worst_mv > 0 && fin.ir_drop_vdd_avg_mv <= fin.ir_drop_vdd_worst_mv);
	const out = path.join(store.runDir(pnr.id), PNR_DIR);
	for (const f of ['finish_power_vcd.rpt', 'finish_ir_drop.rpt', 'finish_ir_drop_map.csv']) {
		assert.ok(fs.existsSync(path.join(out, 'reports', f)), `missing reports/${f}`);
	}
	assert.match(fs.readFileSync(path.join(out, 'reports', 'finish_ir_drop.rpt'), 'utf8'), /EM analysis/);

	// --oas writes a readable OASIS and leaves the GDSII byte-identical to the flow's.
	const python = settings['tools.klayoutPython'];
	const gds = path.join(dir, 'check.gds');
	const oas = path.join(dir, 'check.oas');
	const merge = cp.spawnSync(python, [path.join(ext, 'flow', 'def2gds.py'), '--platform-tcl-json', path.join(ext, 'platforms', 'nangate45', 'platform.json'),
		'--def', path.join(out, '6_final.def'), '--out', gds, '--top', 'johnson_counter', '--oas', oas], { encoding: 'utf8' });
	assert.strictEqual(merge.status, 0, merge.stdout + merge.stderr);
	assert.ok(fs.readFileSync(gds).equals(fs.readFileSync(path.join(out, '6_final.gds'))), '--oas changed the GDSII');
	const read = cp.spawnSync(python, ['-c', 'import sys, klayout.db as db\nl = db.Layout()\nl.read(sys.argv[1])\nt = l.top_cell()\nprint(t.name, sum(1 for _ in t.each_inst()))', oas], { encoding: 'utf8' });
	assert.match(read.stdout, /^johnson_counter [1-9]\d*$/m, read.stdout + read.stderr);

	console.log(`signoff.test.js: all checks passed — VCD power ${fin.power_vcd_total_mw.toPrecision(3)} mW (vectorless ${fin.power_total_mw.toPrecision(3)} mW, `
		+ `${fin.vcd_annotated_pins} pins = ${fin.vcd_annotated_pct.toFixed(1)}% annotated), IR drop VDD ${fin.ir_drop_vdd_worst_mv} mV worst / ${fin.ir_drop_vdd_avg_mv} mV avg `
		+ `(${fin.ir_drop_vdd_worst_pct.toPrecision(2)}% of ${fin.supply_voltage_v} V), VSS ${fin.ir_drop_vss_worst_mv} mV, EM max ${fin.em_vdd_max_current_ua} uA, OASIS ${fs.statSync(oas).size} B`);
})().catch(e => { console.error(e); process.exit(1); });
