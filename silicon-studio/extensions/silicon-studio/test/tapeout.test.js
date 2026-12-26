'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pickModel } = require('../out/ai/ollama');
const { BOLT, CORE, downloadCore, parts } = require('../out/ai/tapeout');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('Automatic prefers Bolt, explicit Core and legacy Tapeout still work', () => {
	const models = ['tapeout:latest', 'tapeout-core:latest', 'tapeout-bolt:latest'];
	assert.equal(pickModel(models), models[2]);
	assert.equal(pickModel(models, CORE), models[1]);
	assert.equal(pickModel(models, BOLT), models[2]);
	assert.equal(pickModel(models, 'tapeout'), models[0]);
	assert.equal(pickModel(models.slice(0,2)), models[1]);
});

test('Core fails closed on modified or missing release parts', async t => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'core-test-'));
	t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
	const requests = [];
	const get = async url => {
		requests.push(path.basename(url));
		return new Response('invalid bytes');
	};
	const read = (file, fetch) => downloadCore(path.join(dir,file), new AbortController().signal, () => {}, fetch);
	await assert.rejects(read('changed', get), /checksum mismatch/);
	assert.deepEqual(requests, parts);
	await assert.rejects(read('missing', async () => new Response(null, {status:404})), /404/);
});
