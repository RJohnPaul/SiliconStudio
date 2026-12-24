/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
// Exercise the shipped flow before reporting successful setup. No workspace or editor required.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const Module = require('node:module');
const assert = require('node:assert/strict');
const root = path.dirname(__dirname);
const load = Module._load;
const vscode = {
	EventEmitter: class { event() { return { dispose() {} }; } fire() {} dispose() {} },
	workspace: { getConfiguration: () => ({ get: (key, fallback) => key === 'physical.threads' ? 2 : fallback }) },
	env: { appName: 'Silicon Studio Setup' }, version: '1.141.5',
};
Module._load = function (name, ...args) { return name === 'vscode' ? vscode : load.call(this, name, ...args); };
const { Tools, RunStore } = require('../out/engine');
const { Flows, PNR_DIR } = require('../out/flows');
const { loadProject } = require('../out/project');
const { linuxTools } = require('../out/wsl');
const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() {} }) };

async function verify() {
	const tools = new Tools(root);
	const detected = await tools.resolve();
	for (const name of Object.keys(linuxTools)) {
		const tool = detected[name];
		console.log(name, tool.detail, tool.version);
		assert.equal(tool.mode, 'native', 'Missing ' + name);
		if (process.platform === 'win32') { assert.equal(tool.linuxCommand, linuxTools[name]); }
	}
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Silicon setup '));
	console.log('Checking the supplied PWM design in', dir);
	fs.cpSync(path.join(root, 'templates', 'pwm'), dir, { recursive: true });
	const config = path.join(dir, 'silicon.json');
	const project = JSON.parse(fs.readFileSync(config));
	// Optional research sweep. Keep the synthesis parameter and simulation DUT in sync.
	if (process.env.STUDIO_PWM_BITS && !process.env.SILICON_SETUP_CHECK) {
		const bits = Number(process.env.STUDIO_PWM_BITS);
		assert.ok([4, 6, 8].includes(bits));
		project.parameters.WIDTH = bits;
		const bench = path.join(dir, 'tb', 'pwm_tb.v');
		const text = fs.readFileSync(bench, 'utf8');
		assert.match(text, /localparam WIDTH\s*= 4;/);
		fs.writeFileSync(bench, text.replace(/localparam WIDTH\s*= 4;/, `localparam WIDTH = ${bits};`));
		console.log('PWM width', bits);
	}
	project.physical.engine = 'builtin';
	project.physical.platform = process.argv[2] === 'sky130hd' ? 'sky130hd' : 'nangate45';
	project.verification = { drc: true, lvs: project.physical.platform === 'sky130hd', engine: 'klayout' };
	fs.writeFileSync(config, JSON.stringify(project));
	const store = new RunStore(loadProject(dir), '1.141.5');
	const flows = new Flows({ extensionPath: root, tools, output: { append() {}, appendLine() {} }, publish() {} });
	const run = async (kind, opts) => {
		console.log('Running', kind);
		const result = await flows.run(store, kind, token, opts);
		console.log(result.status, result.summary);
		assert.equal(result.status, 'passed', 'Check ' + store.runDir(result.id));
		return result;
	};
	await run('lint');
	await run('sim');
	const synth = await run('synth');
	await run('equiv', { basedOn: synth });
	const full = await run('pnr', { basedOn: synth, pnr: {} });
	const folder = path.join(store.runDir(full.id), PNR_DIR);
	for (const file of ['6_final.gds', '6_final.oas', '6_final.spef', '6_final.def']) {
		assert.ok(fs.statSync(path.join(folder, file)).size > 0, file);
	}
	assert.equal(full.metrics.stages.route.drc_violations, 0);
	assert.equal(typeof full.metrics.stages.finish.setup_ws_ns, 'number');
	JSON.parse(fs.readFileSync(await flows.exportLayout(store, full, 'route', token), 'utf8'));
	const verification = await flows.run(store, 'verify', token, { basedOn: full });
	console.log(verification.status, verification.summary);
	assert.equal(verification.status, 'passed', 'KLayout verification failed. Check ' + dir);
	console.log('Verified RTL to GDSII and layout export.');
	if (process.env.STUDIO_KEEP_TEST !== '1') { fs.rmSync(dir, { recursive: true, force: true }); }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
