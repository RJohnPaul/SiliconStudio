/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip corpus: drives the extension's real flow code (EXT/out) through a
 *  minimal 'vscode' stub, as test/flows.test.js does, so run records match what users see.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const EXT = path.join(__dirname, '..', '..');
const settings = {
	// The same tool locations test/pnr.test.js uses (bundled OpenROAD, KLayout Python module).
	'tools.openroadPath': path.join(EXT, 'tools', 'bin', 'openroad'),
	'tools.klayoutPython': path.join(EXT, 'tools', 'pyenv', 'bin', 'python'),
	jobTimeoutSeconds: 600,
};

class EventEmitter {
	constructor() {
		this.event = () => ({ dispose() { } });
	}
	fire() { }
	dispose() { }
}
const vscodeStub = {
	EventEmitter,
	workspace: { getConfiguration: () => ({ get: (k, d) => k in settings ? settings[k] : d }) },
	env: { appName: 'flip-corpus', remoteName: undefined },
	version: '0.0.0',
	TreeItem: class { }, TreeItemCollapsibleState: {}, ThemeIcon: class { }, ThemeColor: class { }, MarkdownString: class { },
};
if (!require.cache['vscode-stub']) {
	const resolve = Module._resolveFilename;
	Module._resolveFilename = function (request, ...rest) {
		return request === 'vscode' ? 'vscode-stub' : resolve.call(this, request, ...rest);
	};
	require.cache['vscode-stub'] = { id: 'vscode-stub', filename: 'vscode-stub', loaded: true, exports: vscodeStub };
}

const { Flows, PNR_DIR } = require(path.join(EXT, 'out', 'flows'));
const { Tools, RunStore } = require(path.join(EXT, 'out', 'engine'));
const { loadProject } = require(path.join(EXT, 'out', 'project'));

const token = { isCancellationRequested: false, onCancellationRequested: () => ({ dispose() { } }) };
const flows = new Flows({ extensionPath: EXT, tools: new Tools(EXT), output: { append() { }, appendLine() { } }, publish() { } });

/** A RunStore for the project in `dir` (silicon.json re-read each time, so edits between runs apply). */
const storeOf = dir => new RunStore(loadProject(dir), 'flip-corpus');

/** Runs one flow step; a UserError (refused before the run starts) becomes { status: 'refused', summary }. */
async function run(dir, kind, opts = {}) {
	const store = storeOf(dir);
	try {
		return await flows.run(store, kind, token, opts);
	} catch (e) {
		return { kind, status: 'refused', summary: e.message };
	}
}

module.exports = { EXT, PNR_DIR, run, storeOf, flows, settings };
