// Run from the extension root after compiling: node --test test/newProject.test.js
// Projects from the user's own Verilog: ports parsed, top found, and the generated testbench simulates with iverilog.
'use strict';
const assert = require('assert');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const test = require('node:test');
const { parseModules, createProject } = require('../out/newProject');

test('parses ANSI (parameterized) and non-ANSI ports', () => {
	const mods = parseModules(`module alu #(parameter W = 4) (input wire clk_i, input rst_ni, input [W-1:0] a, b, output reg [2*W-1:0] y);
endmodule
// module fake (input x);
module old(a, q); input [7:0] a; output q; endmodule`);
	assert.deepStrictEqual(mods.map(m => [m.name, m.ports.map(p => `${p.direction}:${p.name}:${p.width}`)]), [
		['alu', ['input:clk_i:1', 'input:rst_ni:1', 'input:a:4', 'input:b:4', 'output:y:8']],
		['old', ['input:a:8', 'output:q:1']],
	]);
});

test('multi-file design: top found, config follows the design, generated testbench simulates', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-new-'));
	const rtl = path.join(__dirname, '..', 'templates', 'pwm', 'rtl');
	const { config, open } = createProject(path.join(dir, 'p'), { name: 'mine', rtlFiles: fs.readdirSync(rtl).map(f => path.join(rtl, f)) });
	const root = path.join(dir, 'p');
	assert.deepStrictEqual([config.top, config.sources, config.testbench.top, config.equivalence, open], ['pwm', ['rtl'], 'pwm_tb', { reset: 'rst', resetActiveLow: false }, 'rtl/pwm.v']);
	assert.match(fs.readFileSync(path.join(root, 'constraints/pwm.sdc'), 'utf8'), /create_clock -name clk -period 10 \[get_ports clk\]/);
	const iverilog = ['/opt/homebrew/bin/iverilog', '/usr/local/bin/iverilog'].find(f => fs.existsSync(f));
	if (iverilog) {
		const files = [...fs.readdirSync(path.join(root, 'rtl')).map(f => `rtl/${f}`), 'tb/pwm_tb.v'];
		childProcess.execFileSync(iverilog, ['-g2012', '-o', 'sim.vvp', '-s', 'pwm_tb', ...files], { cwd: root });
		const out = childProcess.execFileSync(path.join(path.dirname(iverilog), 'vvp'), ['-n', 'sim.vvp'], { cwd: root, encoding: 'utf8' });
		assert.match(out, /t=\d+ en=. duty=.. out=./);
	}
	fs.rmSync(dir, { recursive: true, force: true });
});

test('empty project gets a starter design', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-new-'));
	const { config } = createProject(dir, { name: 'blank', top: 'blinky' });
	assert.deepStrictEqual([config.top, config.sources, config.constraints], ['blinky', ['rtl'], ['constraints/blinky.sdc']]);
	fs.rmSync(dir, { recursive: true, force: true });
});
