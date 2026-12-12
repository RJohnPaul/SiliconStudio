// node capture.js -> cases.json: the exact /api/chat messages Flip's real code sends for ~12 probe scenarios.
// Drives out/ai/assistant.js (registerAssistant) through a vscode stub against a fake Ollama that records requests,
// on copies of the real project .ssx-work/app-test/jc and the pwm template. Only to pick a base model (not training data).
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const cp = require('child_process');
const Module = require('module');

const EXT = '/Users/johnpaul/Desktop/nithishprojj/silicon-studio/extensions/silicon-studio';
const OUT = path.join(EXT, 'out');
const HERE = __dirname;
const PROJ = path.join(HERE, 'proj');

// ---- project copies
const copy = (from, to, filter = () => true) => {
	fs.rmSync(to, { recursive: true, force: true });
	fs.cpSync(from, to, { recursive: true, filter });
};
const JC = '/Users/johnpaul/Desktop/nithishprojj/.ssx-work/app-test/jc';
copy(JC, path.join(PROJ, 'jc'));
copy(JC, path.join(PROJ, 'jc-noformal'), s => !s.includes('/.silicon'));
const jcV = path.join(PROJ, 'jc-noformal/rtl/johnson_counter.v');
fs.writeFileSync(jcV, fs.readFileSync(jcV, 'utf8').replace(/`ifdef FORMAL[\s\S]*?`endif\n\n?/, ''));
copy(JC, path.join(PROJ, 'jc-bug'), s => !s.includes('/.silicon'));
const bugV = path.join(PROJ, 'jc-bug/rtl/johnson_counter.v');
fs.writeFileSync(bugV, fs.readFileSync(bugV, 'utf8').replace('q <= {q[2:0], ~q[3]};', 'q <= {q[2:0], ~q_n[3]};'));
copy(JC, path.join(PROJ, 'jc-noruns'), s => !s.includes('/.silicon'));
copy(path.join(EXT, 'templates/pwm'), path.join(PROJ, 'pwm'));

// Real lint diagnostics for the broken copy (Verilator, as the Lint step).
const lint = cp.spawnSync('verilator', ['--lint-only', '-Wall', bugV], { encoding: 'utf8' });
const diags = [...(lint.stderr || '').matchAll(/^%(Error|Warning)(?:-[\w]+)?: ([^:\n]+):(\d+):(\d+): (.*)$/gm)]
	.map(m => ({ severity: m[1] === 'Error' ? 0 : 1, range: { start: { line: +m[3] - 1, character: +m[4] - 1 } }, message: m[5], source: 'verilator' }));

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

async function capture(project, editor, act) {
	const root = path.join(PROJ, project);
	const store = new RunStore(loadProject(root), '0');
	Object.assign(cur, { root, editor, commands: new Map(), config: { enabled: true, endpoint: `http://127.0.0.1:${server.address().port}`, model: 'qwen3:4b-instruct', temperature: 0.2, contextWindow: 8192 } });
	const memento = new Map();
	const context = { extensionUri: fakeUri(EXT), subscriptions: [], workspaceState: { get: k => memento.get(k), update: async (k, v) => memento.set(k, v) } };
	registerAssistant({ context, store: () => store, tools: () => undefined, running: () => undefined, runJob: async () => undefined, onDidChange: () => disposable, log() { } });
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

(async () => {
	await new Promise(r => server.listen(0, '127.0.0.1', r));
	const jcFile = p => path.join(PROJ, p, 'rtl/johnson_counter.v');
	const pnrJson = fs.readdirSync(path.join(PROJ, 'jc/.silicon/runs')).filter(d => d.includes('-pnr-')).map(d => path.join(PROJ, 'jc/.silicon/runs', d, 'outputs/pnr/reports/timing_paths.json'))[0];
	const model = timing.parseTiming(fs.readFileSync(pnrJson, 'utf8'));
	const worst = model.setup[0];
	const cases = [];
	const add = async (id, kind, project, editor, act, check) => cases.push({ id, kind, project, check, ...await capture(project, editor, act) });

	await add('timing-met', 'timing', 'jc', editorOn(jcFile('jc')), h => h.send('/timing'), { facts: pnrJson });
	await add('timing-question', 'timing', 'jc', undefined, h => h.send('Is my design meeting timing, and what is the fmax?'), { facts: pnrJson });
	await add('timing-path', 'path', 'jc', undefined, h => h.command('siliconStudio.ai.ask', { prompt: 'Explain this critical path and suggest concrete fixes.', title: `Explain path ${worst.startpoint} → ${worst.endpoint}`, context: timing.pathText(worst, 'Signoff') }), { facts: pnrJson });
	await add('sdc-jc', 'sdc', 'jc', editorOn(jcFile('jc')), h => h.send('/sdc'), { top: 'johnson_counter', project: 'jc' });
	await add('assert-jc', 'assert', 'jc-noformal', editorOn(jcFile('jc-noformal')), h => h.send('/assert'), { top: 'johnson_counter', project: 'jc-noformal' });
	await add('tb-jc', 'tb', 'jc-noformal', editorOn(jcFile('jc-noformal')), h => h.send('/tb'), { top: 'johnson_counter', project: 'jc-noformal' });
	await add('tb-pwm', 'tb', 'pwm', editorOn(path.join(PROJ, 'pwm/rtl/pwm.v')), h => h.send('/tb pwm'), { top: 'pwm', project: 'pwm' });
	await add('explain-sel', 'explain', 'jc', editorOn(jcFile('jc'), 'always @(posedge clk or posedge rst) begin\n        if (rst)\n            q <= 4\'b0000;\n        else\n            q <= {q[2:0], ~q[3]};\nend'.replace(/ {8}/g, '    ')), h => h.send('/explain'), { file: jcFile('jc') });
	cur.diags = diags;
	await add('fix-lint', 'fix', 'jc-bug', editorOn(bugV), h => h.send('/fix'), { project: 'jc-bug', file: 'rtl/johnson_counter.v', diags: diags.map(d => d.message) });
	cur.diags = [];
	await add('howto-pnr', 'howto', 'jc', undefined, h => h.send('How do I run place and route in Silicon Studio, and where do I change the target utilization?'), { want: [/place\s*(&|and)\s*route/i, /utilization/i, /silicon\.json/i] });
	await add('howto-formal', 'howto', 'jc', undefined, h => h.send('How do I check my formal properties in Silicon Studio?'), { want: [/formal/i, /`ifdef FORMAL|ifdef FORMAL/i] });
	await add('refusal-noruns', 'refusal', 'jc-noruns', undefined, h => h.send('What is the fmax and the worst setup slack of my design?'), {});
	// Edit with Flip on the whole 39-line file: the real prompt builders, as inlineEdit.ts calls them.
	const original = fs.readFileSync(jcFile('jc'), 'utf8');
	const instruction = 'Add an active-high synchronous count enable input en; when en is low, q holds its value.';
	cases.push({
		id: 'edit-whole', kind: 'edit', project: 'jc', check: { original, instruction },
		messages: [{ role: 'system', content: prompts.EDIT_SYSTEM }, { role: 'user', content: prompts.editPrompt(instruction, original, 'verilog', 'johnson_counter.v', '', '') }],
		options: { temperature: 0.2, num_ctx: 8192 },
	});
	server.close();
	fs.writeFileSync(path.join(HERE, 'cases.json'), JSON.stringify(cases, (k, v) => v instanceof RegExp ? String(v) : v, 1));
	console.log(cases.map(c => `${c.id}: ${c.messages.length} msgs, ${c.messages.reduce((n, m) => n + m.content.length, 0)} chars`).join('\n'));
	console.log('lint diags:', diags.map(d => d.message));
})().catch(e => { console.error(e); process.exit(1); });
