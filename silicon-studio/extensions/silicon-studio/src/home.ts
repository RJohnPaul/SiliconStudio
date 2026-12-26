/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Home: the start page shown in windows without a project (media/home.js draws it).
 *  The page posts 'ready', 'command' {id, args}, 'openRecent' {path} and 'retry'; the extension answers with
 *  'state'. Only whitelisted commands run, and only folders from the recent list it sent can be opened.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { designs } from './designs';
import { CONFIG_FILE } from './project';
import { page } from './panels';
import type { StudioServices } from './services';

const VIEW_TYPE = 'siliconStudio.home';
const OLLAMA_DOWNLOAD = 'https://ollama.com/download';
/** Commands the page may run, with the arguments it may pass. */
const COMMANDS: Record<string, (args: unknown) => unknown[] | undefined> = {
	'siliconStudio.newProject': args => {
		const t = (args as { template?: unknown } | undefined)?.template;
		return t === undefined ? [] : t === 'johnson' || t === 'pwm' || designs.some(d => d.id === t) ? [{ template: t }] : undefined;
	},
	'workbench.action.files.openFolder': () => [],
	'workbench.action.openRecent': () => [],
	'workbench.action.showCommands': () => [],
	'workbench.action.quickOpen': () => [],
	'workbench.action.selectTheme': () => [],
	'siliconStudio.lesson': () => [],
	'siliconStudio.openCockpit': () => [],
	'siliconStudio.ai.focus': () => [],
	'siliconStudio.ai.selectModel': () => [],
	'siliconStudio.setupTools': () => [],
	'siliconStudio.toolStatus': () => [],
};

interface AiStatus { state: 'checking' | 'online' | 'offline' | 'disabled'; endpoint: string; model: string; models: string[]; error?: string }
interface Recent { path: string; label?: string; silicon: boolean }

/** Asks Ollama for its models (GET /api/tags, 1.5 s timeout). */
async function probeOllama(endpoint: string): Promise<{ models: string[] } | { error: string }> {
	try {
		const res = await fetch(`${endpoint.replace(/\/+$/, '')}/api/tags`, { signal: AbortSignal.timeout(1500) });
		if (!res.ok) {
			return { error: `HTTP ${res.status}` };
		}
		const json = await res.json() as { models?: { name?: string }[] };
		return { models: (json.models ?? []).map(m => String(m.name ?? '')).filter(Boolean) };
	} catch (e) {
		return { error: e?.name === 'TimeoutError' ? 'no answer within 1.5 s' : String(e?.cause?.code ?? e?.message ?? e) };
	}
}

/** Recently opened local folders, newest first; marks the ones that are Silicon Studio projects. */
async function recentFolders(): Promise<Recent[]> {
	try {
		const recent = await vscode.commands.executeCommand<{ workspaces?: { folderUri?: { scheme?: string; fsPath?: string; path?: string }; label?: string }[] }>('_workbench.getRecentlyOpened');
		return (recent?.workspaces ?? []).flatMap(w => {
			const u = w.folderUri;
			if (!u || u.scheme !== 'file') {
				return [];
			}
			const p = u.fsPath ?? vscode.Uri.from({ scheme: 'file', path: u.path ?? '' }).fsPath;
			return fs.existsSync(p) ? [{ path: p, label: w.label, silicon: fs.existsSync(path.join(p, CONFIG_FILE)) }] : [];
		}).slice(0, 24);
	} catch {
		return [];
	}
}

/** Registers the Home page and the 'siliconStudio.home' command. */
export function registerHome(services: StudioServices): { show(): void } {
	const { context } = services;
	const media = vscode.Uri.joinPath(context.extensionUri, 'media');
	const version: string = context.extension.packageJSON.version;
	let panel: vscode.WebviewPanel | undefined;
	let ai: AiStatus | undefined;
	let recent: Recent[] = [];
	let probing: Promise<void> | undefined;

	const aiConfig = () => {
		const c = vscode.workspace.getConfiguration('siliconStudio.ai');
		return { enabled: c.get<boolean>('enabled', true), endpoint: c.get<string>('endpoint', 'http://127.0.0.1:11434'), model: c.get<string>('model', '') };
	};

	const state = () => {
		const store = services.store();
		const tools = services.tools();
		return {
			type: 'state',
			version,
			platform: process.platform,
			home: os.homedir(),
			tools: tools ? Object.values(tools).map(t => ({ name: t.name, mode: t.mode, version: t.version, detail: t.detail })) : undefined,
			ai: ai ?? { state: 'checking', ...aiConfig(), models: [] },
			recent,
			project: store ? { name: store.project.config.name, root: store.project.root } : undefined,
			running: services.running(),
		};
	};
	const send = () => panel?.webview.postMessage(state());

	/** Re-reads the things that are not pushed to us: Ollama's model list and the recent folders. */
	const reload = () => probing ??= (async () => {
		try {
			const cfg = aiConfig();
			const [probe, folders] = await Promise.all([cfg.enabled ? probeOllama(cfg.endpoint) : undefined, recentFolders()]);
			recent = folders;
			ai = !probe ? { state: 'disabled', ...cfg, models: [] }
				: 'models' in probe ? { state: 'online', ...cfg, models: probe.models }
					: { state: 'offline', ...cfg, models: [], error: probe.error };
			send();
		} finally {
			probing = undefined;
		}
	})();

	const onMessage = async (m: { type?: string; id?: string; args?: unknown; path?: string }) => {
		if (m.type === 'ready') {
			send();
			reload();
		} else if (m.type === 'retry') {
			ai = undefined;
			send();
			reload();
		} else if (m.type === 'installOllama') {
			vscode.env.openExternal(vscode.Uri.parse(OLLAMA_DOWNLOAD));
		} else if (m.type === 'openRecent' && typeof m.path === 'string') {
			if (recent.some(r => r.path === m.path)) {
				await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(m.path));
			}
		} else if (m.type === 'command' && typeof m.id === 'string' && Object.hasOwn(COMMANDS, m.id)) {
			const args = COMMANDS[m.id](m.args);
			if (args) {
				await vscode.commands.executeCommand(m.id, ...args);
			}
		}
	};

	const adopt = (p: vscode.WebviewPanel) => {
		panel = p;
		p.iconPath = vscode.Uri.joinPath(context.extensionUri, 'resources', 'flip-icon.svg');
		p.webview.options = { enableScripts: true, localResourceRoots: [media] };
		p.webview.html = page(p.webview, media, 'Home', {
			styles: ['codicons/codicon.css', 'flip.css', 'home.css'],
			scripts: ['flip.js', 'home.js'],
			body: '<div id="app" class="home"></div>',
		});
		const subs = [
			p.webview.onDidReceiveMessage(onMessage),
			p.onDidChangeViewState(e => {
				if (e.webviewPanel.visible) {
					send();
					reload();
				}
			}),
			services.onDidChange(send),
			vscode.workspace.onDidChangeConfiguration(e => {
				if (e.affectsConfiguration('siliconStudio.ai')) {
					ai = undefined;
					reload();
				}
			}),
		];
		p.onDidDispose(() => {
			subs.forEach(s => s.dispose());
			if (panel === p) {
				panel = undefined;
			}
		});
	};

	const show = () => {
		if (panel) {
			panel.reveal();
			return;
		}
		adopt(vscode.window.createWebviewPanel(VIEW_TYPE, 'Home', vscode.ViewColumn.Active, { enableScripts: true, localResourceRoots: [media] }));
	};

	context.subscriptions.push(
		vscode.commands.registerCommand('siliconStudio.home', show),
		vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, {
			deserializeWebviewPanel: async p => {
				if (panel) {
					p.dispose();
				} else {
					adopt(p);
				}
			},
		}),
	);
	return { show };
}
