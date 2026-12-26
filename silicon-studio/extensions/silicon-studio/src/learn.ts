import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import { randomUUID } from 'crypto';
import { Lesson, passedLesson } from './course';
import type { RunRecord } from './engine';

export function registerLearn(context: vscode.ExtensionContext, project: () => string | undefined) {
	const base = path.join(context.extensionPath, 'lessons');
	const lessons: Lesson[] = JSON.parse(fs.readFileSync(path.join(base, 'catalog.json'), 'utf8'));
	const folder = (lesson: Lesson) => path.join(os.homedir(), 'Silicon Learn', lesson.id);
	const current = () => lessons.find(l => folder(l) === project());
	const done = (l: Lesson) => context.globalState.get<boolean>('learn.' + l.id, false);
	const next = () => lessons.find(l => !done(l));
	const changed = new vscode.EventEmitter<void>();
	const chapters = [...new Set(lessons.map(l => l.chapter))];
	const members = (chapter: number) => lessons.filter(l => l.chapter === chapter);
	const view = vscode.window.createTreeView<number | Lesson>('siliconStudio.learn', {
		treeDataProvider: {
			onDidChangeTreeData: changed.event,
			getChildren: item => item === undefined ? chapters : typeof item === 'number' ? members(item) : [],
			getTreeItem(item) {
				if (typeof item === 'number') {
					const group = members(item);
					const count = group.filter(done).length;
					const earned = count === group.length;
					const row = new vscode.TreeItem(group[0].chapterTitle, item === (current() ?? next())?.chapter ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed);
					row.iconPath = new vscode.ThemeIcon(earned ? 'verified-filled' : 'book');
					row.description = earned ? 'Badge earned' : count + '/' + group.length;
					return row;
				}
				const row = new vscode.TreeItem(item.id.slice(0, 2) + '  ' + item.title);
				row.description = done(item) ? 'Passed' : item === current() ? 'In progress' : item === next() ? 'Next' : '';
				row.tooltip = item.objective + '\n' + item.goalText;
				row.iconPath = new vscode.ThemeIcon(done(item) ? 'pass-filled' : 'circle-outline');
				row.command = { command: 'siliconStudio.lesson', title: 'Open task', arguments: [item.id] };
				return row;
			},
		},
	});
	function refresh() {
		view.description = lessons.filter(done).length + ' / ' + lessons.length;
		changed.fire();
	}
	async function open(lesson: Lesson | undefined) {
		if (!lesson) {
			await vscode.commands.executeCommand('siliconStudio.learn.focus');
			return;
		}
		const root = folder(lesson);
		if (!fs.existsSync(root)) {
			await fs.promises.mkdir(root, { recursive: true });
			await fs.promises.cp(path.join(base, lesson.id), root, { recursive: true, errorOnExist: true, force: false, filter: file => path.basename(file) !== 'solution' });
			const config = path.join(root, 'silicon.json');
			const data = JSON.parse(await fs.promises.readFile(config, 'utf8'));
			await fs.promises.writeFile(config, JSON.stringify({ ...data, id: randomUUID() }, null, 2) + '\n');
		}
		if (!fs.existsSync(path.join(root, 'silicon.json'))) {
			throw new Error('Missing silicon.json in ' + root + '. Move the incomplete folder aside and retry.');
		}
		if (current() !== lesson) {
			await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(root), { forceNewWindow: false });
			return;
		}
		await vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.file(path.join(root, 'LESSON.md')));
		if (lesson.goal === 'sim') {
			await vscode.window.showTextDocument(vscode.Uri.file(path.join(root, lesson.rtl)), { viewColumn: vscode.ViewColumn.Beside, preview: false });
		}
	}
	context.subscriptions.push(changed, view,
		vscode.commands.registerCommand('siliconStudio.lesson', (id?: string) => open(id ? lessons.find(l => l.id === id) : current() ?? next())),
		vscode.commands.registerCommand('siliconStudio.solution', async () => {
			const lesson = current();
			if (!lesson) {
				return vscode.window.showInformationMessage('Open a Silicon Learn task first.');
			}
			return vscode.window.showTextDocument(vscode.Uri.file(path.join(base, lesson.id, 'solution', path.basename(lesson.rtl))), { viewColumn: vscode.ViewColumn.Beside });
		}),
	);
	refresh();
	return {
		start() {
			if (current()) {
				refresh();
				vscode.commands.executeCommand('siliconStudio.learn.focus');
				vscode.commands.executeCommand('siliconStudio.lesson');
			}
		},
		async record(root: string, run: RunRecord) {
			const lesson = current();
			if (!lesson || folder(lesson) !== root || done(lesson) || !passedLesson(lesson.goal, run)) {
				return;
			}
			await context.globalState.update('learn.' + lesson.id, true);
			refresh();
			const badge = members(lesson.chapter).every(done) ? ' · ' + lesson.chapterTitle + ' badge earned' : '';
			const following = next();
			vscode.window.showInformationMessage(lesson.title + ' passed' + badge, following ? 'Next task' : 'View badges').then(action => {
				if (action) {
					vscode.commands.executeCommand('siliconStudio.lesson', following?.id ?? 'overview');
				}
			});
		},
	};
}
