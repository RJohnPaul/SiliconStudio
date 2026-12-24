/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { designs, createDesign, designReference } = require('../out/designs');
for (const { id } of designs) {
	for (const width of [2, 7, 32]) {
		test(id + ' at width ' + width, t => {
			const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'Studio design '));
			t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
			const create = () => createDesign(cwd, 'example', id, width, 3, 'sky130hd');
			const rtl = create();
			const source = fs.readFileSync(path.join(cwd, rtl), 'utf8');
			assert.match(designReference(source, id, 'review'), /synchronous/);
			const plan = designReference(source.replace(/\n/g, '\r\n'), id, 'testplan');
			assert.match(plan, /Expected/);
			if (id === 'arbiter') { assert.match(plan, /request=3 .*grant=1/); }
			assert.equal(designReference(source.replace('posedge', 'negedge'), id, 'review'), undefined);
			assert.throws(create, /already exists/);
			const cfg = JSON.parse(fs.readFileSync(path.join(cwd, 'silicon.json')));
			assert.equal(cfg.physical.platform, 'sky130hd');
			assert.match(fs.readFileSync(path.join(cwd, cfg.constraints[0]), 'utf8'), /-period 3 /);
			const run = (tool, ...args) => execFileSync(tool, args, { cwd, timeout: 20000, encoding: 'utf8' });
			run('iverilog', '-g2012', '-o', 'sim', rtl, ...cfg.testbench.sources);
			assert.match(run('vvp', 'sim'), /PASS/);
			run('yosys', '-q', '-p', 'read_verilog ' + rtl + '; synth -top ' + id + '; check -assert');
		});
	}
}
