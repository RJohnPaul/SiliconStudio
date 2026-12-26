/* Copyright (c) Microsoft Corporation. Licensed under the MIT License. */
import { readFileSync, statSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const root = realpathSync(process.argv[2]);
const src = resolve(import.meta.dirname, '../extensions/silicon-studio');
for (const dir of ['out', 'scripts', 'media', 'lessons']) {
	for (const file of readdirSync(join(src, dir), { recursive: true })) {
		const name = join(dir, file);
		if (!statSync(join(src, name)).isFile() || file.endsWith('.map')) { continue; }
		assert(readFileSync(join(root, name)).equals(readFileSync(join(src, name))), 'Stale packaged file ' + name);
	}
}
for (const file of ['out/designs.js', 'out/extension.js', 'platforms/nangate45/platform.json', 'platforms/sky130hd/platform.json',
	'resources/tapeout/Core.Modelfile', 'resources/tapeout/LICENSE', 'templates/johnson/silicon.json', 'templates/pwm/silicon.json', 'resources/yowasp-runner.mjs', 'node_modules/@yowasp/yosys/gen/yosys.core.wasm']) {
	assert(statSync(join(root, file)).size > 0, file);
}
const require = createRequire(join(root, 'package.json'));
for (const name of ['netlistsvg', 'yazl']) {
	assert(require.resolve(name).startsWith(join(root, 'node_modules')), name);
}
const wasm = 'resources/timing.wasm';
assert(readFileSync(join(root, wasm)).equals(readFileSync(join(src, wasm))), 'Stale Rust kernel');
const timing = require(join(root, 'out/timing.js'));
assert.equal(timing.timingBackend(), 'rust-wasm');
const chart = timing.slackHistogram(Array.from({length:5000}, (_, i) => i % 2 ? -1 : 1), 0.1);
assert.equal(chart.bins.filter(b => b.tone === 'bad').reduce((n,b) => n+b.count, 0), 2500);
const model = join(root, 'models/flip');
if (readdirSync(root).includes('models')) {
	assert.equal(statSync(join(model, 'tapeout.gguf')).size, 1107404800, 'Incomplete Tapeout 2.0 file');
	assert.match(readFileSync(join(model, 'Modelfile'), 'utf8'), /FROM .\/tapeout.gguf/);
}
console.log('Verified Silicon Studio payload', root);
