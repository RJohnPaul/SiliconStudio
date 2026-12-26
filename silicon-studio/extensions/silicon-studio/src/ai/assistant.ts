/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip, the on-device AI assistant (Ollama): the chat view in the secondary side bar
 *  (media/assistant.js draws it), its commands, the status bar item and the chat history.
 *  The page posts 'ready', 'send', 'stop', 'action' and code-block requests; the extension answers with
 *  'state' (everything), 'stream' (the reply being written), 'context' (editor chips) and 'focus'.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { designReference } from '../designs';
import { parseModules } from '../newProject';
import { page } from '../panels';
import type { StudioServices } from '../services';
import { coversFile, charBudget, fitHistory, formatProject } from './context';
import { Attachment, diagnosticsAttachment, EDITOR_CHARS, fileAttachment, fileLabel, firstModule, moduleSource, projectFacts, runAttachment, runState, selectionAttachment, selectionLabel, signoffAttachment, timingAttachment } from './gather';
import { BOLT, CORE, installTapeout } from './tapeout';
import { reportsFor } from './reports';
import { registerInlineEdit } from './inlineEdit';
import { chat, DEFAULT_PULL, FLIP_MODEL, listModels, ModelInfo, OllamaError, pickModel, remoteHost } from './ollama';
import { attachment, helpText, parseSlash, pathInstruction, SLASH, slashInstruction, SYSTEM, timingGuide, yosysFormalFixups } from './prompts';

const VIEW = 'siliconStudio.flip';
const HISTORY_KEY = 'siliconStudio.flip.history';
const HISTORY_MAX = 40;
const OLLAMA_DOWNLOAD = 'https://ollama.com/download';

/** The Modelfile of Flip's own model when this build ships it (models/flip), else undefined. */
export function bundledFlipModel(extensionPath: string): string | undefined {
	const file = path.join(extensionPath, 'models', 'flip', 'Modelfile');
	return fs.existsSync(file) ? file : undefined;
}
const REPROBE_MS = 15000;
/** Buttons an answer may offer, by slash command. */
const ACTIONS: Record<string, { label: string; command: string; icon: string }[]> = {
	assert: [{ label: 'Run Formal Verification', command: 'siliconStudio.formal', icon: 'verified' }],
	timing: [{ label: 'Open Timing Explorer', command: 'siliconStudio.timing.open', icon: 'graph-line' }],
	tb: [{ label: 'Run Simulation', command: 'siliconStudio.simulate', icon: 'play' }],
	sdc: [{ label: 'Open Timing Explorer', command: 'siliconStudio.timing.open', icon: 'graph-line' }],
	signoff: [{ label: 'Run Physical Verification', command: 'siliconStudio.verify', icon: 'shield' }],
};
const ALLOWED_COMMANDS = new Set(Object.values(ACTIONS).flat().map(a => a.command));

interface Target { uri: string; range: [number, number, number, number]; original: string }

interface Message {
	id: string;
	role: 'user' | 'assistant' | 'status';
	text: string;
	/** user: what the model read (instruction + attachments) */
	content?: string;
	chips?: string[];
	thinking?: string;
	model?: string;
	tps?: number;
	error?: { kind: string; text: string };
	stopped?: boolean;
	streaming?: boolean;
	/** status: state of the flow step it reports */
	state?: 'running' | 'passed' | 'failed';
	/** assistant: where Replace Selection writes */
	target?: Target;
	actions?: { label: string; command: string; icon: string }[];
}

interface AiState {
	state: 'checking' | 'online' | 'offline' | 'disabled' | 'nomodel';
	endpoint: string;
	model?: string;
	models: ModelInfo[];
	error?: string;
}

interface SendOptions {
	useFile?: boolean;
	useSelection?: boolean;
	/** shown instead of the typed text */
	title?: string;
	/** extra plain-text context (siliconStudio.ai.ask) */
	context?: string;
}

const settings = () => {
	const c = vscode.workspace.getConfiguration('siliconStudio.ai');
	return {
		enabled: c.get<boolean>('enabled', true),
		endpoint: c.get<string>('endpoint', 'http://127.0.0.1:11434') || 'http://127.0.0.1:11434',
		model: c.get<string>('model', ''),
		temperature: c.get<number>('temperature', 0.2),
		contextWindow: c.get<number>('contextWindow', 8192),
	};
};

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const LANGUAGE_OF: Record<string, string> = { v: 'verilog', sv: 'systemverilog', vh: 'verilog', svh: 'systemverilog', sdc: 'tcl', xdc: 'tcl', sh: 'shellscript', bash: 'shellscript', zsh: 'shellscript', py: 'python', js: 'javascript', ts: 'typescript', text: 'plaintext', txt: 'plaintext' };

export function registerAssistant(services: StudioServices): void {
	const { context } = services;
	const media = vscode.Uri.joinPath(context.extensionUri, 'media');
	let view: vscode.WebviewView | undefined;
	let ready = false;
	let ai: AiState = { state: 'checking', endpoint: settings().endpoint, models: [] };
	const bundled = bundledFlipModel(context.extensionUri.fsPath);
	let probing: Promise<void> | undefined;
	let abort: AbortController | undefined;
	let stepRunning = false;
	let lastEditor: vscode.TextEditor | undefined = vscode.window.activeTextEditor;
	let messages: Message[] = (context.workspaceState.get<Message[]>(HISTORY_KEY) ?? []).map(m => ({
		...m,
		streaming: undefined,
		state: m.state === 'running' ? 'failed' : m.state,
		text: m.state === 'running' ? `${m.text} (interrupted)` : m.text,
	}));

	const post = (msg: unknown) => {
		if (view && ready) {
			view.webview.postMessage(msg);
		}
	};
	const save = () => context.workspaceState.update(HISTORY_KEY, messages.filter(m => !m.streaming).slice(-HISTORY_MAX));

	// ---- state for the page --------------------------------------------------------------------

	const editor = () => lastEditor && !lastEditor.document.isClosed ? lastEditor : undefined;

	const pageState = () => {
		const store = services.store();
		const runs = runState(store);
		return {
			type: 'state',
			platform: process.platform,
			ai: { state: ai.state, endpoint: ai.endpoint, remote: remoteHost(ai.endpoint) || undefined, model: ai.model, error: ai.error, modelCount: ai.models.length, bundled: !!bundled },
			busy: !!abort,
			commands: SLASH,
			project: store && { name: store.project.config.name, top: store.project.config.top, failing: runs.failing, allPassed: runs.allPassed, lintFailed: runs.lintFailed, hasTiming: runs.hasTiming },
			messages: messages.map(({ content: _c, target, ...m }) => ({ ...m, canReplace: !!target })),
		};
	};
	const sendState = () => post(pageState());

	const contextChips = () => {
		const e = editor();
		return {
			type: 'context',
			file: e && { label: fileLabel(e.document), language: e.document.languageId },
			selection: e && !e.selection.isEmpty ? { label: selectionLabel(e) } : undefined,
		};
	};
	let chipTimer: NodeJS.Timeout | undefined;
	const sendChips = () => {
		clearTimeout(chipTimer);
		chipTimer = setTimeout(() => post(contextChips()), 120);
	};

	// ---- Ollama status -------------------------------------------------------------------------

	const status = vscode.window.createStatusBarItem('siliconStudio.flip', vscode.StatusBarAlignment.Right, 1000);
	status.name = 'Flip';
	status.command = 'siliconStudio.ai.focus';
	const updateStatus = () => {
		const s = settings();
		if (!s.enabled) {
			status.hide();
			return;
		}
		status.text = abort ? '$(loading~spin) Flip' : '$(silicon-flip) Flip';
		status.tooltip = {
			online: `Flip is online · ${ai.model} (${remoteHost(ai.endpoint) ? `Ollama on ${remoteHost(ai.endpoint)}` : 'on-device'})`,
			nomodel: bundled ? `Flip is awake, but its model isn't installed yet. Install ${FLIP_MODEL} from the Flip panel.` : `Flip is awake, but Ollama has no chat model. Pull one, e.g. ollama pull ${DEFAULT_PULL}`,
			offline: `Flip is asleep — Ollama isn't answering at ${ai.endpoint}`,
			checking: 'Flip is waking up…',
			disabled: 'Flip is turned off',
		}[ai.state];
		status.show();
	};

	const probe = () => probing ??= (async () => {
		const s = settings();
		try {
			if (!s.enabled) {
				ai = { state: 'disabled', endpoint: s.endpoint, models: [] };
				return;
			}
			const models = await listModels(s.endpoint);
			const model = pickModel(models.map(m => m.name), s.model);
			ai = { state: model ? 'online' : 'nomodel', endpoint: s.endpoint, model, models };
		} catch (e) {
			ai = { state: 'offline', endpoint: s.endpoint, models: [], error: e.message };
		} finally {
			probing = undefined;
			updateStatus();
			sendState();
		}
	})();

	/** A model to chat with; probes Ollama first when it is not known to be online. */
	const resolveModel = async (): Promise<string> => {
		if (ai.state !== 'online') {
			await probe();
		}
		if (ai.state === 'disabled') {
			throw new OllamaError('other', 'Flip is turned off (siliconStudio.ai.enabled).');
		}
		if (ai.state === 'nomodel') {
			throw new OllamaError('model', bundled ? `Flip's model isn't installed yet. Run: ollama create ${FLIP_MODEL} (the Install button does it).` : `Ollama has no chat model yet. Run: ollama pull ${DEFAULT_PULL}`);
		}
		if (ai.state !== 'online' || !ai.model) {
			throw new OllamaError('offline', `Ollama isn't answering at ${ai.endpoint}.`);
		}
		return ai.model;
	};

	const reprobe = setInterval(() => {
		if (view?.visible && (ai.state === 'offline' || ai.state === 'checking') && !probing) {
			probe();
		}
	}, REPROBE_MS);

	// ---- chat ----------------------------------------------------------------------------------

	let streamTimer: NodeJS.Timeout | undefined;
	const streamUpdate = (m: Message) => {
		streamTimer ??= setTimeout(() => {
			streamTimer = undefined;
			post({ type: 'stream', id: m.id, text: m.text, thinking: m.thinking });
		}, 40);
	};

	const push = (m: Omit<Message, 'id'>): Message => {
		const msg = { id: newId(), ...m };
		messages.push(msg);
		return msg;
	};

	const finish = () => {
		abort = undefined;
		save();
		updateStatus();
		sendState();
	};

	/** Asks the model to answer the last user message. */
	const respond = async (user: Message, actions?: Message['actions'], target?: Target, fixup?: (answer: string) => string) => {
		const reply = push({ role: 'assistant', text: '', streaming: true, target, actions });
		abort = new AbortController();
		updateStatus();
		sendState();
		try {
			const model = await resolveModel();
			reply.model = model;
			const s = settings();
			const history = messages.filter(m => m !== user && m !== reply && !m.error && !m.stopped && (m.role === 'user' || (m.role === 'assistant' && m.text)))
				.map(m => ({ role: m.role as 'user' | 'assistant', content: m.content ?? m.text }));
			const system = `${SYSTEM}\n\nProject facts:\n${formatProject(projectFacts(services))}`;
			const res = await chat({
				endpoint: s.endpoint, model, temperature: s.temperature, numCtx: s.contextWindow, signal: abort.signal,
				messages: fitHistory(system, history, user.content ?? user.text, charBudget(s.contextWindow)),
				onUpdate: (answer, thinking) => {
					reply.text = answer;
					reply.thinking = thinking || undefined;
					streamUpdate(reply);
				},
			});
			reply.text = fixup ? fixup(res.answer) : res.answer;
			reply.thinking = res.thinking || undefined;
			reply.tps = res.tokensPerSecond;
			if (res.truncated) {
				reply.error = { kind: 'other', text: 'Generation reached the token limit. The answer may be incomplete. Ask for a smaller section.' };
				reply.actions = undefined;
				reply.target = undefined;
			} else if (!res.answer.trim()) {
				reply.error = { kind: 'other', text: 'Flip had nothing to say. Try rephrasing, or choose another model.' };
			}
		} catch (e) {
			if (abort?.signal.aborted) {
				reply.stopped = true;
			} else {
				reply.error = { kind: e instanceof OllamaError ? e.kind : 'other', text: e.message };
				if (e instanceof OllamaError && e.kind === 'offline') {
					ai = { ...ai, state: 'offline', error: e.message };
				}
			}
		} finally {
			reply.streaming = false;
			clearTimeout(streamTimer);
			streamTimer = undefined;
			finish();
			// New Chat may have cleared the conversation while this answer was being written.
			if (messages.includes(reply)) {
				post({ type: 'done', id: reply.id, ok: !reply.error && !reply.stopped });
			}
		}
	};

	const answerLocally = (display: string, chips: string[], text: string) => {
		push({ role: 'user', text: display, chips });
		push({ role: 'assistant', text });
		save();
		sendState();
	};

	/** Runs a flow step from the chat and reports it in a status line; resolves with the run. */
	const runStep = async (kind: 'lint' | 'synth') => {
		const label = kind === 'lint' ? 'Lint' : 'Synthesis';
		const line = push({ role: 'status', text: `Running ${label}…`, state: 'running' });
		const ac = abort = new AbortController();
		stepRunning = true;
		updateStatus();
		sendState();
		const run = await services.runJob(kind).catch(() => undefined);
		stepRunning = false;
		abort = undefined;
		line.state = run?.status === 'passed' ? 'passed' : 'failed';
		line.text = ac.signal.aborted ? `${label} stopped.` : run ? `${label} ${run.status} — ${run.summary}` : `${label} could not start (another job is running, or the project has configuration errors).`;
		save();
		sendState();
		// Stop during the step cancels the job and skips the explanation.
		return ac.signal.aborted ? undefined : run;
	};

	const send = async (text: string, opts: SendOptions = {}) => {
		text = text.trim();
		if (!text || abort) {
			return;
		}
		const slash = parseSlash(text);
		const display = opts.title ?? text;
		const ed = editor();
		const store = services.store();
		const attach: Attachment[] = [];
		const selection = ed && opts.useSelection !== false ? selectionAttachment(ed) : undefined;
		let instruction = text;
		let target: Target | undefined;
		// Replace Selection only when the model saw all of it (the attachment is cut at EDITOR_CHARS).
		const useSelectionTarget = () => {
			const s = ed?.selection;
			if (ed && s && selection && ed.document.getText(s).length <= EDITOR_CHARS) {
				target = { uri: ed.document.uri.toString(), range: [s.start.line, s.start.character, s.end.line, s.end.character], original: ed.document.getText(s) };
			}
		};
		const needProject = () => {
			if (!store) {
				answerLocally(display, [], 'Open a Silicon Studio project (a folder with **silicon.json**) first — this command works on the project and its runs.');
			}
			return store;
		};

		if (slash) {
			const { name } = slash;
			let rest = slash.rest;
			let module: string | undefined;
			let violated: ('setup' | 'hold')[] | undefined;
			if (name === 'status') {
				const s = needProject();
				if (s) {
					const facts = runState(s).facts;
					answerLocally(display, [], facts.length ? 'Latest saved runs (may predate edits)\n\n' + facts.map(r => `- **${r.label}** · ${r.status} · ${r.summary}`).join('\n') : 'No saved runs yet.');
				}
				return;
			}
			if (name === 'help') {
				answerLocally(display, [], helpText());
				return;
			}
			if (name === 'explain') {
				if (selection) {
					attach.push(selection);
					useSelectionTarget();
				} else if (ed) {
					attach.push(fileAttachment(ed));
				}
			} else if (name === 'fix') {
				if (!ed) {
					answerLocally(display, [], 'Open the file to fix first, then run `/fix` again.');
					return;
				}
				attach.push(selection ?? fileAttachment(ed, EDITOR_CHARS * 2));
				const problems = diagnosticsAttachment(ed.document);
				if (problems) {
					attach.push(problems);
				}
				if (selection) {
					useSelectionTarget();
				}
			} else if (name === 'review' || name === 'testplan' || name === 'tb' || name === 'assert' || name === 'sdc') {
				const word = /^([A-Za-z_][\w$]*)\b\s*/.exec(rest);
				const edModule = ed && /verilog/.test(ed.document.languageId) ? firstModule(ed.document.getText()) : undefined;
				const candidates = [word?.[1], name === 'assert' || name === 'review' || name === 'testplan' ? edModule : undefined, store?.project.config.top, edModule].filter((m): m is string => !!m);
				for (const c of candidates) {
					const src = moduleSource(store, c);
					if (src) {
						module = c;
						if (name === 'review' || name === 'testplan') {
							const reference = designReference(src.text, c, name);
							if (reference && (!rest || rest.trim() === c)) {
								answerLocally(display, [vscode.workspace.asRelativePath(src.file)], reference);
								return;
							}
							if (reference) { attach.push({ label: c, text: reference }); }
						}
						const ports = parseModules(src.text).find(m => m.name === c)?.ports;
						if (ports?.length) {
							attach.push({ label: c, text: 'Declared ports of ' + c + ' (verify parameter ranges against source):\n' +
								ports.map(p => [p.direction, p.range, p.name].filter(Boolean).join(' ')).join('\n').slice(0, 1600) });
						}
						attach.push({ label: vscode.workspace.asRelativePath(src.file), text: attachment(`Source of ${c} (${vscode.workspace.asRelativePath(src.file)})`, src.text.length > EDITOR_CHARS * 2 ? src.text.slice(0, EDITOR_CHARS * 2) : src.text, 'verilog') });
						if (c === word?.[1]) {
							rest = rest.slice(word[0].length);
						}
						break;
					}
				}
				if (!module && (name === 'review' || name === 'testplan')) {
					answerLocally(display, [], vscode.l10n.t('Open a Verilog module or specify a project module name.'));
					return;
				}
				if (name === 'sdc' && store) {
					for (const f of (store.project.config.constraints ?? [])) {
						try {
							attach.push({ label: f, text: attachment(`Existing constraints ${f}`, fs.readFileSync(store.project.abs(f), 'utf8').slice(0, 3000), 'tcl') });
						} catch {
							// a directory or a missing file
						}
					}
				}
				if (!module && ed) {
					attach.push(fileAttachment(ed));
				}
			} else if (name === 'timing' || name === 'slack') {
				const s = needProject();
				if (!s) {
					return;
				}
				const t = timingAttachment(s);
				if (!t) {
					answerLocally(display, [], 'There are no timing results yet. Run **Synthesis** and then **Place & Route**, and ask me again.');
					return;
				}
				if (t.unchecked) {
					answerLocally(display, [t.label], t.unchecked);
					return;
				}
				if (name === 'slack') {
					answerLocally(display, [t.label], t.text);
					return;
				}
				attach.push(t);
				violated = t.violated;
			} else if (name === 'signoff') {
				const s = needProject();
				if (!s) {
					return;
				}
				const v = signoffAttachment(s);
				if (!v) {
					answerLocally(display, [], 'There are no physical verification results yet. Run **Place & Route**, then **Physical Verification** (DRC/LVS), and ask me again.');
					return;
				}
				attach.push(v);
			} else if (name === 'lint' || name === 'synth') {
				const s = needProject();
				if (!s) {
					return;
				}
				const user = push({ role: 'user', text: display, chips: [] });
				sendState();
				const run = await runStep(name);
				if (!run) {
					return;
				}
				user.content = `${slashInstruction(name, rest, {})}\n\n${attachment(`${name === 'lint' ? 'Lint' : 'Synthesis'} result`, runAttachment(s, run))}`;
				user.chips = [run.id];
				await respond(user);
				return;
			}
			instruction = slashInstruction(name, rest, { module, file: ed && fileLabel(ed.document), selection: !!selection, violated });
		} else {
			if (selection) {
				attach.push(selection);
				useSelectionTarget();
			}
			if (ed && opts.useFile !== false && !(selection && coversFile(ed.document.offsetAt(ed.selection.start), ed.document.offsetAt(ed.selection.end), ed.document.getText().length, EDITOR_CHARS))) {
				attach.push(fileAttachment(ed, selection ? EDITOR_CHARS / 2 : EDITOR_CHARS));
			}
			// A question about timing gets the facts /timing uses: from the run summaries alone qwen3:4b called a better
			// slack "worsening" and invented `opensta -c …`.
			const reports = !opts.context && store ? reportsFor(text) : [];
			const t = store && reports.includes('timing') ? timingAttachment(store) : undefined;
			if (t) {
				// first: a small context window cuts the message from its end
				attach.unshift(t.unchecked ? { label: t.label, text: `### Timing\n${t.unchecked}` } : t);
				if (t.violated) {
					instruction = `${text}\n\n${timingGuide(t.violated)}`;
				}
			}
			const v = store && reports.includes('signoff') ? signoffAttachment(store) : undefined;
			if (v) {
				attach.unshift(v);
			}
			for (const kind of reports) {
				if (store && kind !== 'timing' && kind !== 'signoff') {
					const run = store.latest(kind);
					if (run) {
						attach.unshift({ label: run.id, text: attachment('Latest ' + kind + ' run', runAttachment(store, run)) });
					}
				}
			}
		}
		if (opts.context) {
			attach.push({ label: opts.title ?? 'Context', text: attachment(opts.title ?? 'Context', opts.context) });
			// A timing path: its verdict decides whether fixes are wanted (small models invent violations).
			const guide = pathInstruction(opts.context, projectFacts(services)?.clockNs);
			if (guide) {
				instruction = `${instruction}\n${guide}`;
			}
		}
		const user = push({
			role: 'user',
			text: display,
			chips: [...new Set(attach.map(a => a.label))],
			content: [instruction, ...attach.map(a => a.text)].join('\n\n'),
		});
		await respond(user, slash && ACTIONS[slash.name], target, slash?.name === 'assert' ? yosysFormalFixups : undefined);
	};

	const stop = () => {
		abort?.abort();
		if (stepRunning) {
			vscode.commands.executeCommand('siliconStudio.cancelJob');
		}
	};

	const newChat = () => {
		stop();
		messages = [];
		save();
		sendState();
		post({ type: 'focus' });
	};

	// ---- code block actions --------------------------------------------------------------------

	const insertAtCursor = async (code: string) => {
		const ed = editor();
		if (!ed) {
			return newFile(code, '');
		}
		// Edit through the editor showTextDocument returns: the remembered one is disposed once its tab was hidden.
		const shown = await vscode.window.showTextDocument(ed.document, ed.viewColumn);
		await shown.edit(b => b.replace(shown.selection, code));
	};

	const replaceSelection = async (id: string, code: string) => {
		const t = messages.find(m => m.id === id)?.target;
		if (!t) {
			return;
		}
		const doc = await vscode.workspace.openTextDocument(vscode.Uri.parse(t.uri));
		const range = new vscode.Range(...t.range);
		if (doc.getText(range) !== t.original) {
			vscode.window.showWarningMessage(`The selected code in ${fileLabel(doc)} changed since you asked, so Flip did not replace it. Use Insert at Cursor instead.`);
			return;
		}
		const edit = new vscode.WorkspaceEdit();
		edit.replace(doc.uri, range, code.endsWith('\n') || !t.original.endsWith('\n') ? code : `${code}\n`);
		if (await vscode.workspace.applyEdit(edit)) {
			await vscode.window.showTextDocument(doc, { selection: new vscode.Range(range.start, range.start) });
		}
	};

	const newFile = async (code: string, lang: string) => {
		const known = await vscode.languages.getLanguages();
		const id = LANGUAGE_OF[lang.toLowerCase()] ?? lang.toLowerCase();
		const doc = await vscode.workspace.openTextDocument({ content: code, language: known.includes(id) ? id : 'plaintext' });
		await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.One });
	};

	const onMessage = async (m: { type?: string; text?: string; title?: string; model?: string; useFile?: boolean; useSelection?: boolean; code?: string; lang?: string; id?: string; href?: string; command?: string }) => {
		switch (m.type) {
			case 'ready':
				ready = true;
				sendState();
				post(contextChips());
				if (ai.state !== 'online') {
					probe();
				}
				break;
			case 'send':
				if (typeof m.text === 'string') {
					await send(m.text, { useFile: m.useFile, useSelection: m.useSelection, title: typeof m.title === 'string' && m.title ? m.title.slice(0, 200) : undefined });
				}
				break;
			case 'stop': stop(); break;
			case 'newChat': newChat(); break;
			case 'retry':
				ai = { ...ai, state: 'checking' };
				sendState();
				probe();
				break;
			case 'enable': await vscode.workspace.getConfiguration('siliconStudio.ai').update('enabled', true, vscode.ConfigurationTarget.Global); break;
			case 'installOllama': await vscode.env.openExternal(vscode.Uri.parse(OLLAMA_DOWNLOAD)); break;
			case 'pullModel': {
				// Flip's own model is not in the Ollama library: it is created from the copy this build ships.
				const name = typeof m.model === 'string' && /^\w[\w.:/-]{0,79}$/.test(m.model) ? m.model : bundled ? FLIP_MODEL : DEFAULT_PULL;
				if (name === FLIP_MODEL && bundled) {
					await installFlipModel();
					break;
				}
				const t = vscode.window.createTerminal({ name: 'Flip · ollama pull', iconPath: new vscode.ThemeIcon('silicon-flip') });
				t.show();
				// Only a plain model name reaches the shell.
				t.sendText(`ollama pull ${name}`);
				break;
			}
			case 'settings': await vscode.commands.executeCommand('workbench.action.openSettings', 'siliconStudio.ai'); break;
			case 'selectModel': await vscode.commands.executeCommand('siliconStudio.ai.selectModel'); break;
			case 'copy':
				if (typeof m.code === 'string') {
					await vscode.env.clipboard.writeText(m.code);
				}
				break;
			case 'insert':
				if (typeof m.code === 'string') {
					await insertAtCursor(m.code);
				}
				break;
			case 'replace':
				if (typeof m.code === 'string' && typeof m.id === 'string') {
					await replaceSelection(m.id, m.code);
				}
				break;
			case 'newFile':
				if (typeof m.code === 'string') {
					await newFile(m.code, typeof m.lang === 'string' ? m.lang : '');
				}
				break;
			case 'link':
				if (typeof m.href === 'string' && /^https?:\/\//i.test(m.href)) {
					await vscode.env.openExternal(vscode.Uri.parse(m.href));
				}
				break;
			case 'command':
				if (typeof m.command === 'string' && ALLOWED_COMMANDS.has(m.command)) {
					await vscode.commands.executeCommand(m.command);
				}
				break;
		}
	};

	// ---- view ----------------------------------------------------------------------------------

	const provider: vscode.WebviewViewProvider = {
		resolveWebviewView: v => {
			view = v;
			ready = false;
			v.webview.options = { enableScripts: true, localResourceRoots: [media] };
			v.webview.html = page(v.webview, media, 'Flip', {
				styles: ['codicons/codicon.css', 'flip.css', 'assistant.css'],
				scripts: ['flip.js', 'assistant.js'],
				body: '<div id="app" class="fl"></div>',
			});
			const subs = [
				v.webview.onDidReceiveMessage(onMessage),
				v.onDidChangeVisibility(() => {
					if (v.visible && ai.state !== 'online') {
						probe();
					}
				}),
			];
			v.onDidDispose(() => {
				subs.forEach(s => s.dispose());
				if (view === v) {
					view = undefined;
					ready = false;
				}
			});
		},
	};

	const reveal = async () => {
		await vscode.commands.executeCommand(`${VIEW}.focus`);
	};

	let installing = false;
	const installFlipModel = async (name: typeof CORE | typeof BOLT = BOLT) => {
		const { endpoint } = settings();
		if (!bundled || remoteHost(endpoint)) {
			vscode.window.showInformationMessage('Install Tapeout from a bundled Studio build connected to local Ollama.');
			return;
		}
		if (installing) {
			return;
		}
		installing = true;
		try {
			await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Installing ' + name, cancellable: true }, async (progress, token) => {
				const controller = new AbortController();
				const listener = token.onCancellationRequested(() => controller.abort());
				let previous = 0;
				try {
					await installTapeout(name, path.dirname(bundled), context.globalStorageUri.fsPath, endpoint, controller.signal, bytes => {
						if (bytes - previous > 10000000) {
							progress.report({ message: Math.floor(bytes / 1e6) + ' MB downloaded' });
							previous = bytes;
						}
					});
				} finally {
					listener.dispose();
				}
			});
			if (settings().endpoint === endpoint) {
				await vscode.workspace.getConfiguration('siliconStudio.ai').update('model', name, vscode.ConfigurationTarget.Global);
				await probe();
			}
		} catch (e) {
			if (e.name !== 'AbortError') {
				vscode.window.showErrorMessage('Could not install ' + name + '. ' + e.message.slice(0, 400));
			}
		} finally {
			installing = false;
		}
	};

	const selectModel = async () => {
		const s = settings();
		let models: ModelInfo[];
		try {
			models = await listModels(s.endpoint);
		} catch (e) {
			vscode.window.showErrorMessage(`Flip can't list models: ${e.message}`);
			return;
		}
		const current = pickModel(models.map(m => m.name), s.model);
		const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;
		type Item = vscode.QuickPickItem & { value?: string; install?: typeof CORE | typeof BOLT };
		const items: Item[] = [];
		const paired = new Set<string>();
		for (const name of [BOLT, CORE] as const) {
			const installed = models.find(m => m.name === name || m.name === name + ':latest');
			if (!installed && (!bundled || remoteHost(s.endpoint))) {
				continue;
			}
			const bolt = name === BOLT;
			if (installed) {
				paired.add(installed.name);
			}
			items.push({
				label: (installed ? installed.name === current ? '$(check) ' : '' : '$(cloud-download) Install ') + (bolt ? 'Tapeout Bolt' : 'Tapeout Core'),
				description: bolt ? '1.7B · Fast' : '4B · Advanced',
				detail: (bolt ? 'Quick RTL and report questions' : 'Deeper design and verification questions') + ' · ' + (installed ? gb(installed.size) : bolt ? 'Included in Studio' : 'Download 2.5 GB from GitHub'),
				value: installed?.name, install: installed ? undefined : name,
			});
		}
		items.push({ label: 'Automatic', description: s.model ? '' : 'now ' + (current ?? 'none'), detail: 'Prefer Bolt, then Core, then other installed models', value: '' });
		items.push({ label: 'Other Ollama models', kind: vscode.QuickPickItemKind.Separator });
		for (const m of models.filter(m => !paired.has(m.name))) {
			items.push({ label: (m.name === current ? '$(check) ' : '') + m.name, description: [m.parameterSize, m.family, m.quantization].filter(Boolean).join(' · '), detail: gb(m.size), value: m.name });
		}
		if (!models.length && !bundled) {
			items.push({ label: 'Pull ' + DEFAULT_PULL, value: undefined });
		}
		const pick = await vscode.window.showQuickPick(items, { title: "Flip's Model", placeHolder: `Ollama at ${s.endpoint}`, matchOnDescription: true });
		if (!pick) {
			return;
		}
		if (pick.install) {
			await installFlipModel(pick.install);
			return;
		}
		if (pick.value === undefined) {
			await onMessage({ type: 'pullModel', model: pick.value });
			return;
		}
		await vscode.workspace.getConfiguration('siliconStudio.ai').update('model', pick.value, vscode.ConfigurationTarget.Global);
	};

	context.subscriptions.push(
		status,
		{ dispose: () => { clearInterval(reprobe); clearTimeout(chipTimer); clearTimeout(streamTimer); stop(); } },
		vscode.window.registerWebviewViewProvider(VIEW, provider, { webviewOptions: { retainContextWhenHidden: true } }),
		vscode.window.onDidChangeActiveTextEditor(e => {
			if (e && (e.document.uri.scheme === 'file' || e.document.uri.scheme === 'untitled' || e.document.uri.scheme === 'vscode-remote')) {
				lastEditor = e;
				sendChips();
			}
		}),
		vscode.window.onDidChangeTextEditorSelection(e => {
			if (e.textEditor === lastEditor) {
				sendChips();
			}
		}),
		vscode.workspace.onDidCloseTextDocument(d => {
			if (lastEditor?.document === d) {
				lastEditor = undefined;
				sendChips();
			}
		}),
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('siliconStudio.ai')) {
				probe();
			}
		}),
		services.onDidChange(sendState),
		vscode.commands.registerCommand('siliconStudio.ai.focus', async () => {
			await reveal();
			post({ type: 'focus', attachSelection: true });
		}),
		vscode.commands.registerCommand('siliconStudio.ai.newChat', async () => {
			await reveal();
			newChat();
		}),
		vscode.commands.registerCommand('siliconStudio.ai.explainSelection', async () => {
			if (vscode.window.activeTextEditor) {
				lastEditor = vscode.window.activeTextEditor;
			}
			await reveal();
			await send('/explain');
		}),
		vscode.commands.registerCommand('siliconStudio.ai.selectModel', selectModel),
		vscode.commands.registerCommand('siliconStudio.ai.installModel', selectModel),
		vscode.commands.registerCommand('siliconStudio.ai.ask', async (arg?: { prompt?: unknown; context?: unknown; title?: unknown }) => {
			if (typeof arg?.prompt !== 'string' || !arg.prompt.trim()) {
				return;
			}
			await reveal();
			if (abort) {
				vscode.window.showInformationMessage('Flip is still answering. Stop it or wait, then ask again.');
				return;
			}
			await send(arg.prompt, {
				context: typeof arg.context === 'string' && arg.context.trim() ? arg.context : undefined,
				title: typeof arg.title === 'string' && arg.title.trim() ? arg.title : undefined,
				// A question from another feature carries its own context; the open file would only distract.
				useFile: false,
				useSelection: false,
			});
		}),
	);
	registerInlineEdit(context, { settings, model: resolveModel });
	updateStatus();
	probe();
}
