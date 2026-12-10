// Run from the extension root after compiling (npm run compile): node test/cockpit.test.js
// The cockpit's pure helpers (silicon.json patches, SDC clock edits, Tcl completeness, DRC report parsing, golden output) and a
// GUI shell session driving the real dc_shell on the Johnson counter (skipped without a native yosys).
'use strict';
const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Module = require('module');

const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
	return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: { EventEmitter: class { }, workspace: { getConfiguration: () => ({ get: (_k, d) => d }) } } };

const ext = path.join(__dirname, '..');
const { deepMerge, setSdcPeriod } = require(path.join(ext, 'out', 'cockpit'));
const { compareGolden, instanceOf, parseLyrdb, simulationOutput } = require(path.join(ext, 'out', 'flows'));
const { ShellSession, tclComplete } = require(path.join(ext, 'out', 'shellSession'));

// silicon.json patches: objects merge, arrays and scalars replace, null deletes.
assert.deepStrictEqual(
	deepMerge({ top: 'a', physical: { platform: 'nangate45', dieArea: [0, 0, 9, 9], scenarios: [{ name: 'x' }] }, synthesis: { flatten: true } },
		{ physical: { dieArea: null, utilization: 40, scenarios: [] }, synthesis: { abcGoal: 'area' }, testbench: { top: 'tb' } }),
	{ top: 'a', physical: { platform: 'nangate45', utilization: 40, scenarios: [] }, synthesis: { flatten: true, abcGoal: 'area' }, testbench: { top: 'tb' } });

// Clock period edits: a literal period, a period through a variable, and no clock.
assert.deepStrictEqual([
	setSdcPeriod('# c\ncreate_clock -name clk -period 10 [get_ports clk]\nset_input_delay 2 -clock clk [all_inputs]\n', 4.5),
	setSdcPeriod('set clk_period 8.0\ncreate_clock -period $clk_period [get_ports clk]\n', 2),
	setSdcPeriod('set_load 1 [all_outputs]\n', 3),
], ['# c\ncreate_clock -name clk -period 4.5 [get_ports clk]\nset_input_delay 2 -clock clk [all_inputs]\n', 'set clk_period 2\ncreate_clock -period $clk_period [get_ports clk]\n', undefined]);

assert.deepStrictEqual(['report_timing -max_paths 2', 'set x {a [b}', 'puts "a{"', 'set a {b', 'set a [b', 'puts "x'].map(tclComplete), [true, true, true, false, false, false]);

// KLayout report databases: quoted dotted category names, multiplicity, descriptions.
const lyrdb = `<report-database><categories><category><name>'M1.1'</name><description>M1 width &lt; 0.07</description><categories/></category>
<category><name>V1</name><description>via</description><categories/></category></categories><cells/><items>
<item><tags/><category>'M1.1'</category><cell>top</cell><visited>false</visited><multiplicity>1</multiplicity></item>
<item><tags/><category>'M1.1'</category><cell>top</cell><visited>false</visited><multiplicity>2</multiplicity></item>
<item><tags/><category>V1</category><cell>top</cell><visited>false</visited><multiplicity>1</multiplicity></item></items></report-database>`;
assert.deepStrictEqual(parseLyrdb(lyrdb), { total: 4, details: [{ rule: 'M1.1', count: 3, description: 'M1 width < 0.07' }, { rule: 'V1', count: 1, description: 'via' }] });

// Golden output: simulator chatter is dropped; the first differing line is reported.
const out = simulationOutput('VCD info: dumpfile x.vcd opened for output.\nTime=16000 | Q=0001  \n\ntb.v:38: $finish called at 106000 (1ps)\n');
assert.deepStrictEqual([out, compareGolden('e', 'Time=16000 | Q=0001\n', out).matched, compareGolden('e', 'Time=16000 | Q=0010\nx\n', out)],
	[['Time=16000 | Q=0001'], true, { file: 'e', matched: false, expected: 2, compared: 0, firstDifference: { line: 1, expected: 'Time=16000 | Q=0010', actual: 'Time=16000 | Q=0001' } }]);
assert.deepStrictEqual([instanceOf('johnson_counter', 'johnson_counter uut (.clk(clk));'), instanceOf('pwm', 'pwm #(.WIDTH(WIDTH)) dut (\n.clk(clk));'), instanceOf('pwm', '// pwm x (\n')], ['uut', 'dut', undefined]);

// A GUI shell session: one command at a time, outputs split at the prompt, errors flagged, the session survives them.
const yosys = ['/opt/homebrew/bin/yosys', '/usr/local/bin/yosys'].find(f => fs.existsSync(f)) ?? (cp.spawnSync('which', ['yosys'], { encoding: 'utf8' }).stdout.trim() || undefined);
if (!yosys) {
	console.log('cockpit.test.js: helper checks passed; shell session skipped (no yosys)');
	process.exit(0);
}
const openroad = [process.env.OPENROAD, path.join(ext, '..', '..', '..', '.tools', 'bin', 'openroad')].find(f => f && fs.existsSync(f));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss cockpit-'));
fs.cpSync(path.join(ext, 'templates', 'johnson'), dir, { recursive: true });
const statuses = [];
const session = new ShellSession(() => ({
	command: yosys, args: ['-q', '-c', path.join(ext, 'shells', 'dc_shell.tcl')], cwd: dir, prompt: 'dc_shell> ',
	env: { SILICON_PLATFORM_TCL: path.join(ext, 'platforms', 'nangate45', 'platform.tcl'), SILICON_OPENROAD: openroad ?? '' },
}), status => statuses.push(status));
(async () => {
	const results = [];
	for (const command of ['analyze -format verilog {rtl/johnson_counter.v}', 'elaborate johnson_counter', 'create_clock -name clk -period 10 [get_ports clk]', 'compile_ultra', 'report_area', 'no_such_command', 'set x {open', 'report_qor']) {
		results.push(await session.exec(command));
	}
	// Restart: the old process's exit must not touch the new session.
	session.stop();
	await session.start();
	await new Promise(r => setTimeout(r, 500));
	const after = await session.exec('man compile_ultra');
	assert.deepStrictEqual([after.ok, session.state], [true, 'ready'], after.output);
	session.stop();
	// report_qor's timing section needs OpenROAD (OpenSTA); without it the report says so and is flagged as an error.
	assert.deepStrictEqual(results.map(r => r.ok), [true, true, true, true, true, false, false, !!openroad]);
	assert.match(results[3].output, /compile_ultra finished: 5 cells, total cell area 21\.812/);
	assert.match(results[4].output, /Number of sequential cells:\s+4/);
	assert.match(results[6].output, /incomplete command/);
	assert.deepStrictEqual(statuses.slice(0, 3), ['starting', 'ready', 'busy']);
	console.log('cockpit.test.js: all checks passed');
})().catch(e => {
	session.stop();
	console.error(e);
	process.exit(1);
});
