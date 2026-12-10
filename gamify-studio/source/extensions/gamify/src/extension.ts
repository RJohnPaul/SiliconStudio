/*---------------------------------------------------------------------------------------------
 *  Gamify Studio — turns the Silicon Studio flow into a game for learning chip design: a lesson
 *  campaign checked by the real tools, XP and levels, daily quests, streaks and achievements.
 *  It only observes Silicon Studio (the run.json record of each run in <project>/.silicon/runs) and
 *  calls its commands; it never changes Silicon Studio's behaviour.
 *--------------------------------------------------------------------------------------------*/

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { ACHIEVEMENTS, Celebration, dayOf, Game, Lesson, levelOf, newProgress, Progress, Run } from './progress';

const STATE_KEY = 'gamify.progress';
const LESSON_FILE = '.gamify.json';
const HDL_LANGUAGES = new Set(['verilog', 'systemverilog', 'tcl']);

type FromWebview =
	| { type: 'ready' }
	| { type: 'startLesson'; id: string }
	| { type: 'revealSolution'; id: string }
	| { type: 'openHub'; tab?: string }
	| { type: 'continue' }
	| { type: 'command'; id: 'openCockpit' | 'showLesson' | 'setupTools' | 'newProject' };

export function activate(context: vscode.ExtensionContext): void {
	const lessons: Lesson[] = JSON.parse(fs.readFileSync(path.join(context.extensionPath, 'lessons', 'catalog.json'), 'utf8'));
	const loaded = context.globalState.get<Progress>(STATE_KEY);
	const progress = loaded?.version === 1 ? loaded : newProgress(new Date());
	const game = new Game(progress, lessons);
	const media = vscode.Uri.joinPath(context.extensionUri, 'media');

	const statusItem = vscode.window.createStatusBarItem('gamify.status', vscode.StatusBarAlignment.Left, 100);
	statusItem.name = 'Gamify Studio';
	statusItem.command = 'gamify.openHub';
	context.subscriptions.push(statusItem);

	let hub: vscode.WebviewPanel | undefined;
	let log: vscode.WebviewView | undefined;
	let pendingTab: string | undefined;

	const config = () => vscode.workspace.getConfiguration('gamify');
	const lessonsFolder = () => (config().get<string>('lessonsFolder', '') || path.join(os.homedir(), 'Gamify Studio Lessons')).replace(/^~(?=\/|$)/, os.homedir());
	const lessonDir = (l: Lesson) => path.join(lessonsFolder(), l.id);

	/** The lesson the open folder plays, from its .gamify.json. */
	function lessonOf(root: string | undefined): Lesson | undefined {
		if (!root) {
			return undefined;
		}
		try {
			const id = JSON.parse(fs.readFileSync(path.join(root, LESSON_FILE), 'utf8')).lesson;
			return lessons.find(l => l.id === id);
		} catch {
			return undefined;
		}
	}
	const workspaceRoot = () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;

	function save(): void {
		context.globalState.update(STATE_KEY, progress);
		render();
	}

	function nextLesson(): Lesson | undefined {
		return lessons.find(l => !progress.lessons[l.id]);
	}

	function viewState(): unknown {
		const lv = levelOf(progress.xp);
		const current = lessonOf(workspaceRoot());
		return {
			profile: { ...lv, xp: progress.xp, streak: progress.stats.streak, bestStreak: progress.stats.bestStreak },
			lessons: lessons.map(l => ({
				...l,
				status: progress.lessons[l.id] ? 'done' : game.unlocked(l) ? 'available' : 'locked',
				flawless: !!progress.lessons[l.id]?.flawless,
				completedAt: progress.lessons[l.id]?.at,
				started: fs.existsSync(lessonDir(l)),
				current: current?.id === l.id,
			})),
			next: nextLesson()?.id,
			current: current?.id,
			daily: { ...progress.daily, resetsAt: (() => { const d = new Date(); d.setHours(24, 0, 0, 0); return d.toISOString(); })() },
			achievements: ACHIEVEMENTS.map(a => ({ ...a, unlockedAt: progress.achievements[a.id] })),
			stats: { runs: progress.stats.runs, saves: progress.stats.saves, daysActive: progress.stats.days.length, lessonsDone: Object.keys(progress.lessons).length, lessonsTotal: lessons.length },
			feed: progress.feed.slice(0, 25),
		};
	}

	function render(): void {
		const lv = levelOf(progress.xp);
		const streak = progress.stats.streak > 0 ? `$(flame) ${progress.stats.streak}  ` : '';
		statusItem.text = `${streak}$(star-full) Lv ${lv.level} · ${lv.into}/${lv.span} XP`;
		statusItem.tooltip = new vscode.MarkdownString(`**${lv.title}** — level ${lv.level}\n\n${progress.xp} XP total, ${lv.next} XP to level ${lv.level + 1}\n\n${Object.keys(progress.achievements).length}/${ACHIEVEMENTS.length} achievements · ${Object.keys(progress.lessons).length}/${lessons.length} lessons\n\nClick to open the Quest Hub`);
		statusItem.show();
		const message = { type: 'state', state: viewState() };
		hub?.webview.postMessage(message);
		log?.webview.postMessage(message);
	}

	function celebrate(list: Celebration[]): void {
		if (!list.length) {
			return;
		}
		save();
		if (!config().get<boolean>('celebrations', true)) {
			return;
		}
		for (const c of list) {
			hub?.webview.postMessage({ type: 'celebrate', celebration: c });
			log?.webview.postMessage({ type: 'celebrate', celebration: c });
		}
		// One notification per batch: the most important celebration.
		const order: Celebration['kind'][] = ['lesson', 'level', 'achievement', 'daily'];
		const top = [...list].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0];
		const more = list.length > 1 ? ` (+${list.length - 1} more)` : '';
		const actions = top.kind === 'lesson' && nextLesson() ? ['Next Lesson', 'Quest Hub'] : ['Quest Hub'];
		vscode.window.showInformationMessage(`🏆 ${top.title} — ${top.detail}${more}`, ...actions).then(a => {
			if (a === 'Next Lesson') {
				vscode.commands.executeCommand('gamify.continue');
			} else if (a) {
				showHub(top.kind === 'achievement' ? 'achievements' : undefined);
			}
		});
	}

	function page(webview: vscode.Webview, mode: 'hub' | 'log'): string {
		const nonce = crypto.randomBytes(16).toString('base64');
		const uri = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, f));
		return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; font-src ${webview.cspSource}; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('codicons/codicon.css')}"><link rel="stylesheet" href="${uri('hub.css')}">
<title>Quest Hub</title></head><body data-mode="${mode}"><div id="app"></div><canvas id="confetti"></canvas>
<script nonce="${nonce}" src="${uri('hub.js')}"></script></body></html>`;
	}

	async function onMessage(msg: FromWebview): Promise<void> {
		switch (msg.type) {
			case 'ready':
				render();
				if (pendingTab) {
					hub?.webview.postMessage({ type: 'tab', tab: pendingTab });
					pendingTab = undefined;
				}
				return;
			case 'startLesson':
				return startLesson(lessons.find(l => l.id === msg.id));
			case 'revealSolution':
				return revealSolution(lessons.find(l => l.id === msg.id));
			case 'openHub':
				return showHub(msg.tab);
			case 'continue':
				await vscode.commands.executeCommand('gamify.continue');
				return;
			case 'command': {
				const command = { openCockpit: 'siliconStudio.openCockpit', showLesson: 'gamify.showLesson', setupTools: 'siliconStudio.setupTools', newProject: 'siliconStudio.newProject' }[msg.id];
				if (command) {
					await vscode.commands.executeCommand(command);
				}
				return;
			}
		}
	}

	function showHub(tab?: string): void {
		if (!hub) {
			hub = vscode.window.createWebviewPanel('gamify.hub', 'Quest Hub', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] });
			hub.iconPath = vscode.Uri.joinPath(context.extensionUri, 'resources', 'trophy.svg');
			hub.webview.html = page(hub.webview, 'hub');
			hub.webview.onDidReceiveMessage(m => onMessage(m as FromWebview));
			hub.onDidDispose(() => { hub = undefined; });
			pendingTab = tab;
		} else {
			hub.reveal();
			if (tab) {
				hub.webview.postMessage({ type: 'tab', tab });
			}
		}
	}

	/** Copies a lesson project (without its solution) to the lessons folder and opens it. */
	async function startLesson(lesson: Lesson | undefined): Promise<void> {
		if (!lesson) {
			return;
		}
		if (!game.unlocked(lesson) && !progress.lessons[lesson.id]) {
			const a = await vscode.window.showWarningMessage(`"${lesson.title}" unlocks when you finish the lesson before it. Start it anyway?`, 'Start Anyway');
			if (!a) {
				return;
			}
		}
		const dir = lessonDir(lesson);
		if (!fs.existsSync(dir)) {
			fs.mkdirSync(path.dirname(dir), { recursive: true });
			fs.cpSync(path.join(context.extensionPath, 'lessons', lesson.id), dir, { recursive: true, filter: src => !src.includes(`${path.sep}solution`) });
			const configFile = path.join(dir, 'silicon.json');
			const silicon = JSON.parse(fs.readFileSync(configFile, 'utf8'));
			silicon.id = crypto.randomUUID();
			fs.writeFileSync(configFile, JSON.stringify(silicon, undefined, '\t') + '\n');
			fs.writeFileSync(path.join(dir, LESSON_FILE), JSON.stringify({ lesson: lesson.id }, undefined, '\t') + '\n');
		}
		if (workspaceRoot() === dir) {
			await showLesson();
			return;
		}
		await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir), { forceNewWindow: false });
	}

	async function revealSolution(lesson: Lesson | undefined): Promise<void> {
		if (!lesson) {
			return;
		}
		if (!progress.lessons[lesson.id]) {
			const a = await vscode.window.showWarningMessage(`Reveal the solution of "${lesson.title}"? You still get the lesson XP when you pass, but not the Flawless bonus.`, { modal: true }, 'Reveal');
			if (!a) {
				return;
			}
			if (!progress.revealed.includes(lesson.id)) {
				progress.revealed.push(lesson.id);
				save();
			}
		}
		const file = path.join(context.extensionPath, 'lessons', lesson.id, 'solution', path.basename(lesson.rtl));
		await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true, viewColumn: vscode.ViewColumn.Beside });
	}

	async function showLesson(): Promise<void> {
		const root = workspaceRoot();
		const lesson = lessonOf(root);
		if (!root || !lesson) {
			showHub('campaign');
			return;
		}
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(root, 'LESSON.md')));
		if (lesson.goal === 'sim') {
			await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, lesson.rtl)), { viewColumn: vscode.ViewColumn.Beside, preview: false });
		}
	}

	// ---- events ---------------------------------------------------------------------------------

	const pending = new Map<string, NodeJS.Timeout>();
	function onRunFile(uri: vscode.Uri): void {
		clearTimeout(pending.get(uri.fsPath));
		pending.set(uri.fsPath, setTimeout(() => {
			pending.delete(uri.fsPath);
			let run: Run;
			try {
				run = JSON.parse(fs.readFileSync(uri.fsPath, 'utf8'));
			} catch {
				return;
			}
			// <project>/.silicon/runs/<id>/run.json
			const root = path.dirname(path.dirname(path.dirname(path.dirname(uri.fsPath))));
			celebrate(game.run(run, root, lessonOf(root)?.id, new Date()));
		}, 300));
	}
	const watcher = vscode.workspace.createFileSystemWatcher('**/.silicon/runs/*/run.json');
	context.subscriptions.push(
		watcher,
		watcher.onDidCreate(onRunFile),
		watcher.onDidChange(onRunFile),
		vscode.workspace.onDidSaveTextDocument(doc => {
			if (HDL_LANGUAGES.has(doc.languageId) && !doc.uri.fsPath.includes(`${path.sep}.silicon${path.sep}`)) {
				const out = game.save(new Date());
				if (out.length) {
					celebrate(out);
				} else {
					save();
				}
			}
		}),
		vscode.window.registerWebviewViewProvider('gamify.questLog', {
			resolveWebviewView: view => {
				log = view;
				view.webview.options = { enableScripts: true, localResourceRoots: [media] };
				view.webview.html = page(view.webview, 'log');
				view.webview.onDidReceiveMessage(m => onMessage(m as FromWebview));
				view.onDidDispose(() => { log = undefined; });
			},
		}, { webviewOptions: { retainContextWhenHidden: true } }),
		{ dispose: () => pending.forEach(t => clearTimeout(t)) },
	);

	// ---- commands -------------------------------------------------------------------------------

	const command = (id: string, handler: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, async (...args: any[]) => {
		try {
			await handler(...args);
		} catch (e) {
			vscode.window.showErrorMessage(`Gamify Studio: ${e.message}`);
		}
	}));
	command('gamify.openHub', (tab?: string) => showHub(typeof tab === 'string' ? tab : undefined));
	command('gamify.showLesson', () => showLesson());
	command('gamify.continue', () => {
		const next = nextLesson();
		if (next) {
			return startLesson(next);
		}
		vscode.window.showInformationMessage('Campaign complete: you cleared every lesson. Daily quests and achievements keep going!');
		return showHub('achievements');
	});
	command('gamify.startLesson', async () => {
		const pick = await vscode.window.showQuickPick(lessons.map((l, i) => ({
			label: `${progress.lessons[l.id] ? '$(pass-filled)' : game.unlocked(l) ? '$(circle-large-outline)' : '$(lock)'} ${i + 1}. ${l.title}`,
			description: `Chapter ${l.chapter}: ${l.chapterTitle} · ${l.xp} XP`,
			detail: l.objective,
			lesson: l,
		})), { title: 'Gamify Studio Campaign', placeHolder: 'Pick a lesson' });
		if (pick) {
			await startLesson(pick.lesson);
		}
	});
	command('gamify.resetProgress', async () => {
		const a = await vscode.window.showWarningMessage('Reset all XP, achievements, streaks and lesson progress? Lesson folders on disk are kept.', { modal: true }, 'Reset');
		if (a) {
			Object.assign(progress, newProgress(new Date()));
			game.unlock('first-steps', [], new Date());
			save();
		}
	});

	// ---- startup ----------------------------------------------------------------------------------

	const startup: Celebration[] = [];
	game.touchDay(new Date(), startup);
	game.unlock('first-steps', startup, new Date());
	if (progress.daily.day !== dayOf(new Date())) {
		game.touchDay(new Date(), startup);
	}
	render();
	celebrate(startup);
	context.globalState.update(STATE_KEY, progress);

	const root = workspaceRoot();
	if (config().get<boolean>('openHubOnStartup', true)) {
		if (lessonOf(root)) {
			vscode.commands.executeCommand('siliconStudio.openCockpit').then(() => showLesson(), () => showLesson());
		} else if (root && fs.existsSync(path.join(root, 'silicon.json'))) {
			vscode.commands.executeCommand('siliconStudio.openCockpit');
		} else if (!root) {
			showHub();
		}
	}
	vscode.commands.executeCommand('workbench.view.extension.gamify');
}

export function deactivate(): void { }
