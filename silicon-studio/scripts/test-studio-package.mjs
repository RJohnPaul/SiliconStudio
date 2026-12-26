/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
// Run with Node 24 and the path to the actual installed editor executable.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const exe = resolve(process.argv[2]);
const resources = process.platform === 'darwin' ? '../Resources' : 'resources';
const ext = join(dirname(exe), resources, 'app/extensions/silicon-studio');
const { createDesign } = createRequire(import.meta.url)(join(ext, 'out/designs.js'));
const work = mkdtempSync(join(tmpdir(), 'Studio smoke '));
const project = join(work, 'arbiter');
const probe = join(work, 'probe');
mkdirSync(probe);
createDesign(project, 'smoke', 'arbiter', 4, 10, 'nangate45');
writeFileSync(join(probe, 'package.json'), JSON.stringify({
	name: 'studio-smoke', version: '1.0.0', publisher: 'local', engines: { vscode: '^1.100.0' }
}));
writeFileSync(join(probe, 'index.js'), `
const vscode = require('vscode');
exports.run = async () => {
	const studio = vscode.extensions.getExtension('vscode.silicon-studio');
	if (!studio) { throw new Error('Studio extension missing'); }
	await studio.activate();
	const timing = require(require('path').join(studio.extensionPath, 'out/timing.js'));
	if (timing.timingBackend() !== 'rust-wasm') { throw new Error('Packaged Rust timing kernel unavailable'); }
	const chart = timing.slackHistogram(Array.from({length:5000}, (_, i) => i % 2 ? -1 : 1), 0.1);
	const failing = chart.bins.filter(b => b.tone === 'bad').reduce((n,b) => n + b.count, 0);
	if (failing !== 2500) { throw new Error('Unexpected Rust histogram result'); }
	console.log('Rust timing kernel passed in the editor extension host');
	await vscode.commands.executeCommand('siliconStudio.home');
	await vscode.commands.executeCommand('siliconStudio.learn.focus');
	await vscode.commands.executeCommand('siliconStudio.simulate');
	await vscode.commands.executeCommand('siliconStudio.synthesize');
};`);
const result = spawnSync(exe, ['--user-data-dir=' + join(work, 'profile'), '--extensions-dir=' + join(work, 'extensions'),
	'--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-telemetry',
	'--extensionDevelopmentPath=' + probe, '--extensionTestsPath=' + join(probe, 'index.js'), project],
{ timeout: 120000, stdio: 'inherit' });
if (result.error) { throw result.error; }
assert.equal(result.status, 0);
const records = readdirSync(project, { recursive: true }).filter(f => f.endsWith('run.json')).map(f => JSON.parse(readFileSync(join(project, f))));
for (const kind of ['sim', 'synth']) {
	const record = records.find(r => r.kind === kind);
	assert.equal(record?.status, 'passed', record?.summary ?? 'Missing ' + kind + ' in ' + work);
	console.log(kind, record.summary);
}
rmSync(work, { recursive: true, force: true, maxRetries: 3 });
