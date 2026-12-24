// Run from the extension root: node --test test/home.test.js
// The Home page's pure helpers (media/home.js, SiliconHome): greeting, shortcuts, engine chips, Flip status, recent projects.
'use strict';
const test = require('node:test');
const assert = require('assert');
const Home = require('../media/home.js');

test('greeting by hour', () => {
	assert.deepStrictEqual([0, 4, 5, 11, 12, 17, 18, 23].map(Home.greeting),
		['Working late', 'Working late', 'Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening']);
});

test('shortcuts use the platform modifier', () => {
	const keys = p => Home.shortcuts(p).map(s => s.keys.join('+'));
	assert.deepStrictEqual(keys('darwin'), ['⌘+L', '⌘+I', '⇧+⌘+P', '⌘+P']);
	assert.deepStrictEqual(keys('linux'), ['Ctrl+L', 'Ctrl+I', 'Ctrl+Shift+P', 'Ctrl+P']);
	assert.deepStrictEqual(Home.shortcuts('darwin').map(s => s.command), ['siliconStudio.ai.focus', undefined, 'workbench.action.showCommands', 'workbench.action.quickOpen']);
});

test('engine chips in flow order with version or missing', () => {
	assert.strictEqual(Home.engines(undefined), undefined);
	const chips = Home.engines([
		{ name: 'vvp', mode: 'native', version: '13.0', detail: '' },
		{ name: 'yosys', mode: 'wasm', version: '0.70', detail: 'YoWASP' },
		{ name: 'openroad', mode: 'native', version: '', detail: '/x/openroad' },
		{ name: 'netgen', mode: 'unavailable', version: '', detail: 'netgen not found on PATH' },
	]);
	assert.deepStrictEqual(chips.map(c => [c.id, c.ok, c.version]), [
		['yosys', true, '0.70 · wasm'], ['iverilog', false, 'missing'], ['verilator', false, 'missing'], ['openroad', true, 'installed'],
		['klayout', false, 'missing'], ['magic', false, 'missing'], ['netgen', false, 'missing'],
	]);
	assert.strictEqual(chips[6].detail, 'netgen not found on PATH');
	assert.strictEqual(chips[1].detail, 'not detected');
});

test('chat models leave out embedding models', () => {
	assert.deepStrictEqual(Home.chatModels(['qwen3:4b-instruct', 'nomic-embed-text:latest', 'mxbai-embed-large', 'bge-m3', 'all-minilm', 'llama3.1:8b', '', null]), ['qwen3:4b-instruct', 'llama3.1:8b']);
});

test('Flip status for every Ollama state', () => {
	const s = ai => { const r = Home.flipStatus(ai); return [r.mood, r.tone, r.title, r.actions.join(',')]; };
	const endpoint = 'http://127.0.0.1:11434/';
	assert.deepStrictEqual(s(undefined), ['thinking', 'wait', 'Looking for Ollama…', '']);
	assert.deepStrictEqual(s({ state: 'disabled', endpoint }), ['sleeping', 'off', 'Flip is turned off', '']);
	assert.deepStrictEqual(s({ state: 'offline', endpoint }), ['sleeping', 'bad', 'Flip is asleep', 'install,retry']);
	assert.match(Home.flipStatus({ state: 'offline', endpoint }).detail, /at 127\.0\.0\.1:11434\./);
	assert.deepStrictEqual(s({ state: 'online', endpoint, models: ['nomic-embed-text'] }), ['worried', 'warn', 'No chat model yet', 'retry']);
	assert.deepStrictEqual(s({ state: 'online', endpoint, model: 'phi3:medium', models: ['qwen3:4b-instruct'] }), ['worried', 'warn', 'Model not installed', 'model,retry']);
	const ok = Home.flipStatus({ state: 'online', endpoint, model: '', models: ['qwen3:4b-instruct', 'llama3.1:8b', 'nomic-embed-text'] });
	assert.deepStrictEqual([ok.mood, ok.tone, ok.detail, ok.actions.join(',')], ['idle', 'ok', '2 chat models · automatic choice', 'model,ask']);
	assert.strictEqual(Home.flipStatus({ state: 'online', endpoint, model: 'llama3.1:8b', models: ['llama3.1:8b'] }).detail, '1 chat model · llama3.1:8b');
	// a bare name means :latest, as Flip itself resolves it (pickModel)
	assert.deepStrictEqual(s({ state: 'online', endpoint, model: 'llama3.2', models: ['llama3.2:latest'] }), ['idle', 'ok', 'Flip is online', 'model,ask']);
	// an Ollama on another machine is not on-device: say where it runs
	assert.strictEqual(Home.flipStatus({ state: 'online', endpoint: 'http://10.0.0.7:11434', model: '', models: ['qwen3:4b-instruct'] }).detail, '1 chat model · automatic choice · on 10.0.0.7:11434, not this computer');
	assert.strictEqual(Home.flipStatus({ state: 'online', endpoint: 'http://localhost:11434', model: '', models: ['qwen3:4b-instruct'] }).detail, '1 chat model · automatic choice');
});

test('recent projects: unique, newest first, at most 6, home shortened', () => {
	const list = [
		{ path: '/Users/me/designs/pwm', silicon: true },
		{ path: '/Users/me/designs/pwm', silicon: true },
		{ path: '/Users/me', silicon: false },
		{ path: '/Volumes/x/johnson/', silicon: true },
		{ path: 'C:\\work\\uart', silicon: false },
		{ path: '/a/b', silicon: false }, { path: '/c/d' }, { path: '/e/f' }, { path: '/g/h' },
		{ nope: 1 }, null,
	];
	assert.deepStrictEqual(Home.recentProjects(list, '/Users/me'), [
		{ path: '/Users/me/designs/pwm', name: 'pwm', dir: '~/designs', silicon: true },
		{ path: '/Users/me', name: 'me', dir: '/Users', silicon: false },
		{ path: '/Volumes/x/johnson/', name: 'johnson', dir: '/Volumes/x', silicon: true },
		{ path: 'C:\\work\\uart', name: 'uart', dir: 'C:\\work', silicon: false },
		{ path: '/a/b', name: 'b', dir: '/a', silicon: false },
		{ path: '/c/d', name: 'd', dir: '/c', silicon: false },
	]);
	assert.deepStrictEqual(Home.recentProjects([{ path: '/top' }], '').map(r => r.dir), ['/']);
	assert.deepStrictEqual(Home.recentProjects(undefined, '/Users/me'), []);
	assert.strictEqual(Home.tildify('/Users/meow/x', '/Users/me'), '/Users/meow/x');
	assert.strictEqual(Home.tildify('/Users/me', '/Users/me'), '~');
});
