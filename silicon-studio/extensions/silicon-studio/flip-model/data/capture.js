/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset: the exact /api/chat request Flip's real code sends. Drives
 *  out/ai/assistant.js (registerAssistant) through a vscode stub against a fake Ollama that
 *  records requests (prompt parity: prompts are never re-implemented here).
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const Module = require('module');

const EXT = path.resolve(__dirname, '../..');
const OUT = path.join(EXT, 'out');

// ---- vscode stub (from test/ai.test.js, plus a real workspace root)
const cur = { root: '', editor: undefined, diags: [] };
const disposable = { dispose() { } };
const fakeUri = p => ({ scheme: 'file', path: p, fsPath: p, toString: () => 'file://' + p });
const vscodeStub = {
	Uri: { joinPath: (u, ...p) => fakeUri(path.join(u.path, ...p)), parse: s => fakeUri(s.replace(/^file:\/\//, '')), file: fakeUri, from: o => fakeUri(o.path) },
	StatusBarAlignment: { Right: 2 }, ConfigurationTarget: { Global: 1 }, QuickPickItemKind: { Separator: -1 }, ProgressLocation: { Notification: 15 },
	ThemeIcon: class { }, EventEmitter: class { constructor() { this.event = () => disposable; } fire() { } dispose() { } },
	Range: class { constructor(...a) { this.a = a; } }, Position: class { }, WorkspaceEdit: class { replace() { } },
	window: {
		get activeTextEditor() { return cur.editor; },
		createStatusBarItem: () => ({ show() { }, hide() { }, dispose() { } }),
		createTerminal: () => ({ show() { }, sendText() { } }),
		registerWebviewViewProvider: (_id, p) => { cur.provider = p; return disposable; },
		onDidChangeActiveTextEditor: () => disposable, onDidChangeTextEditorSelection: () => disposable,
		showInformationMessage: async () => undefined, showWarningMessage: async () => undefined, showErrorMessage: async () => undefined,
	},
	workspace: {
		getConfiguration: () => ({ get: (k, d) => cur.config[k] ?? d, update: async () => { } }),
		onDidChangeConfiguration: () => disposable, onDidCloseTextDocument: () => disposable,
		registerTextDocumentContentProvider: () => disposable, textDocuments: [],
		asRelativePath: u => path.relative(cur.root, typeof u === 'string' ? u : u.fsPath),
	},
	languages: { getDiagnostics: () => cur.diags },
	commands: {
		registerCommand: (id, f) => { cur.commands.set(id, f); return disposable; },
		executeCommand: async (id, ...a) => cur.commands.has(id) ? cur.commands.get(id)(...a) : undefined,
	},
	env: { openExternal: async () => { }, clipboard: { writeText: async () => { } } },
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
	return request === 'vscode' ? 'vscode-probe-stub' : resolve.call(this, request, ...rest);
};
require.cache['vscode-probe-stub'] = { id: 'vscode-probe-stub', filename: 'vscode-probe-stub', loaded: true, exports: vscodeStub };
const { registerAssistant } = require(path.join(OUT, 'ai/assistant'));
const { RunStore } = require(path.join(OUT, 'engine'));
const { loadProject } = require(path.join(OUT, 'project'));
const prompts = require(path.join(OUT, 'ai/prompts'));
const timing = require(path.join(OUT, 'timing'));

function editorOn(file, from = 0, to = 0) {
	const text = fs.readFileSync(file, 'utf8');
	if (typeof from === 'string') {
		const i = text.indexOf(from);
		[from, to] = [i, i + from.length];
	}
	const pos = off => {
		const before = text.slice(0, off).split('\n');
		return { line: before.length - 1, character: before[before.length - 1].length };
	};
	const offsetAt = p => text.split('\n').slice(0, p.line).reduce((n, l) => n + l.length + 1, 0) + p.character;
	const document = {
		uri: fakeUri(file), fileName: file, isUntitled: false, isClosed: false, languageId: 'verilog', version: 1, lineCount: text.split('\n').length,
		getText: r => r ? text.slice(offsetAt(r.start), offsetAt(r.end)) : text, offsetAt,
	};
	return { document, selection: { isEmpty: from === to, start: pos(from), end: pos(to) } };
}

// ---- fake Ollama that records chat requests
let captured;
const server = http.createServer((req, res) => {
	let body = '';
	req.on('data', d => body += d).on('end', () => {
		if (req.url === '/api/tags') {
			res.end(JSON.stringify({ models: [{ name: 'qwen3:4b-instruct' }] }));
			return;
		}
		captured = JSON.parse(body);
		res.end(JSON.stringify({ message: { content: 'ok' }, done: true, eval_count: 1, eval_duration: 1e6 }) + '\n');
	});
});

async function capture(project, editor, act, diags = []) {
	cur.diags = diags;
	const root = project;
	const store = new RunStore(loadProject(root), '0');
	Object.assign(cur, { root, editor, commands: new Map(), config: { enabled: true, endpoint: `http://127.0.0.1:${server.address().port}`, model: 'qwen3:4b-instruct', temperature: 0.2, contextWindow: 8192 } });
	const memento = new Map();
	const context = { extensionUri: fakeUri(EXT), subscriptions: [], workspaceState: { get: k => memento.get(k), update: async (k, v) => memento.set(k, v) } };
	registerAssistant({ context, store: () => store, tools: () => undefined, running: () => undefined, runJob: async kind => store.list().find(r => r.kind === kind), onDidChange: () => disposable, log() { } });
	let onMessage;
	const sent = [];
	cur.provider.resolveWebviewView({
		webview: { cspSource: 'csp', asWebviewUri: u => u, postMessage: m => sent.push(m), onDidReceiveMessage: f => { onMessage = f; return disposable; } },
		onDidChangeVisibility: () => disposable, onDidDispose: () => disposable, visible: true,
	});
	await onMessage({ type: 'ready' });
	for (let i = 0; i < 300 && !sent.some(m => m.type === 'state' && m.ai?.state === 'online'); i++) {
		await new Promise(r => setTimeout(r, 10));
	}
	captured = undefined;
	await act({ send: (text, o = {}) => onMessage({ type: 'send', text, ...o }), command: (id, a) => cur.commands.get(id)(a) });
	context.subscriptions.forEach(s => s.dispose());
	const local = sent.filter(m => m.type === 'state').pop()?.messages?.filter(m => m.role === 'assistant').pop()?.text;
	if (!captured) {
		throw new Error(`${project}: no chat request (answered locally: ${local})`);
	}
	return { messages: captured.messages, options: captured.options };
}


let started;
function start() {
	started ??= new Promise(r => server.listen(0, '127.0.0.1', r));
	return started;
}

module.exports = { capture, editorOn, start, stop: () => server.close(), prompts, timing, RunStore, loadProject };
