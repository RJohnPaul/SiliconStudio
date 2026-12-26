/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — extension entry point: project discovery, job queue, commands, diagnostics.
 *--------------------------------------------------------------------------------------------*/

import * as childProcess from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { registerAssistant } from './ai/assistant';
import { exportBundle } from './bundle';
import { Cockpit } from './cockpit';
import type { CockpitTab, ShellKind } from './cockpitProtocol';
import { toolArgs, toolPath } from './wsl';
import { createDesign, designs } from './designs';
import { ToolMessage } from './diagnostics';
import { OPTIONAL_TOOLS, RunContext, RunRecord, RunStore, ToolInfo, ToolName, Tools, USER_TOOLS } from './engine';
import { Flows, NETLIST_INPUT, orfsSetup, physicalDigest, PNR_CHECKPOINT, PNR_DIR, PNR_STAGES, PnrOptions, PnrStage, UserError } from './flows';
import { registerLearn } from './learn';
import { registerHome } from './home';
import { createProject, parseModules } from './newProject';
import { listPlatforms, loadPlatform } from './physicalSynth';
import { Panels } from './panels';
import { CONFIG_FILE, declaredModules, loadProject, Project, RunKind, scaffoldProject, validateProject } from './project';
import type { StudioServices } from './services';
import type { ShellLaunch } from './shellSession';
import { registerVerilogLanguage } from './verilogLang';
import { FlowProvider, HierarchyProvider, KIND_LABEL, latestPnr, PNR_LABEL, RunsProvider, timeAgo, Workspace } from './views';

const ACTIVE_LABEL: Record<RunKind, string> = { lint: 'Linting', sim: 'Simulating', synth: 'Synthesizing', equiv: 'Checking equivalence', pnr: 'Placing and routing', verify: 'Verifying the layout', formal: 'Proving properties' };
type JobOptions = { scratch?: boolean; basedOn?: RunRecord; reproduce?: RunRecord; pnr?: PnrOptions };
const SHELLS: Record<ShellKind, { name: string; script: string; prompt: string }> = {
	dc: { name: 'DC Shell', script: 'dc_shell.tcl', prompt: 'dc_shell> ' },
	icc2: { name: 'ICC2 Shell', script: 'icc2_shell.tcl', prompt: 'icc2_shell> ' },
	pt: { name: 'PrimeTime Shell', script: 'pt_shell.tcl', prompt: 'pt_shell> ' },
};
/** Project templates under templates/: folder, default project name, file opened after scaffolding. */
const TEMPLATES: (vscode.QuickPickItem & { dir: string; name: string; open: string })[] = [
	{ label: 'Johnson counter', detail: '4-bit Johnson counter: testbench with a golden output file, SDC, nangate45 place and route', dir: 'johnson', name: 'johnson_counter', open: 'rtl/johnson_counter.v' },
	{ label: 'PWM generator', detail: 'Multi-file PWM design with a self-checking testbench, SDC and three floorplan scenarios', dir: 'pwm', name: 'pwm', open: 'rtl/pwm.v' },
];

export function activate(context: vscode.ExtensionContext): void {
	const version: string = context.extension.packageJSON.version;
	const channel = vscode.window.createOutputChannel('Silicon Studio', 'log');
	const tools = new Tools(context.extensionPath);
	// Waveform value changes go into silicon.json (testbench.forces / clocks) and the design is simulated again.
	const panels = new Panels(context.extensionUri, async edits => {
		const s = requireStore();
		const raw = JSON.parse(fs.readFileSync(s.project.configPath, 'utf8'));
		if (!raw.testbench) {
			throw new UserError('The project has no testbench to apply value changes to.');
		}
		for (const key of ['forces', 'clocks'] as const) {
			if (edits[key].length) {
				raw.testbench[key] = edits[key];
			} else {
				delete raw.testbench[key];
			}
		}
		fs.writeFileSync(s.project.configPath, JSON.stringify(raw, undefined, '\t') + '\n');
		await loadStore(s.project.root);
		const run = await runJob('sim');
		if (!run?.metrics?.waveform) {
			if (run) {
				notify(run);
			}
			return false;
		}
		panels.showWaveform(requireStore(), run);
		return true;
	});
	const problems = new Map<string, vscode.DiagnosticCollection>();
	const statusItem = vscode.window.createStatusBarItem('siliconStudio.status', vscode.StatusBarAlignment.Left, 50);
	statusItem.name = 'Silicon Studio';
	context.subscriptions.push(channel, statusItem);
	// Job output goes to the output channel and to the cockpit's live log.
	const output = {
		append: (text: string) => { channel.append(text); cockpit.appendLog(text); },
		appendLine: (text: string) => { channel.appendLine(text); cockpit.appendLog(text + '\n'); },
		show: (preserveFocus?: boolean) => channel.show(preserveFocus),
	};

	let store: RunStore | undefined;
	let toolInfo: Record<ToolName, ToolInfo> | undefined;
	let current: { kind: RunKind; cts: vscode.CancellationTokenSource; title: string; startedAt: string } | undefined;
	let queue: Promise<unknown> = Promise.resolve();
	let scratchLintQueued = false;

	const ws: Workspace = { store: () => store, tools: () => toolInfo, running: () => current?.kind };
	const cockpit = new Cockpit({
		extensionUri: context.extensionUri,
		extensionPath: context.extensionPath,
		store: () => store,
		tools: () => toolInfo,
		extraTools: () => {
			const orfs = orfsSetup(toolInfo);
			return [{ name: 'orfs', mode: orfs.ok ? 'native' : 'unavailable', version: orfs.version ? orfs.version.slice(0, 7) : orfs.mode, detail: orfs.detail }];
		},
		running: () => current && { kind: current.kind, title: current.title, startedAt: current.startedAt },
		shellLaunch: kind => shellLaunch(kind),
		physicalEngines: () => [
			{ id: 'auto', label: 'Automatic (OpenROAD-flow-scripts when installed)', available: toolInfo?.openroad.mode === 'native', detail: orfsSetup(toolInfo).ok ? 'Floorplan to routing in OpenROAD-flow-scripts, signoff in Silicon Studio' : 'OpenROAD-flow-scripts not found: the built-in OpenROAD scripts run' },
			{ id: 'builtin', label: 'Silicon Studio OpenROAD scripts', available: toolInfo?.openroad.mode === 'native', detail: toolInfo?.openroad.mode === 'native' ? `OpenROAD ${toolInfo.openroad.version}` : 'openroad is not installed' },
			(() => {
				const orfs = orfsSetup(toolInfo);
				return { id: 'orfs' as const, label: `OpenROAD-flow-scripts (${orfs.mode})`, available: orfs.ok, detail: orfs.detail };
			})(),
		],
		reload: () => loadStore(store?.project.root),
	});
	context.subscriptions.push(cockpit);
	// Code -> schematic cross-probing: the open schematic highlights the cells of the cursor line.
	let selectionTimer: NodeJS.Timeout | undefined;
	context.subscriptions.push(vscode.window.onDidChangeTextEditorSelection(e => {
		clearTimeout(selectionTimer);
		selectionTimer = setTimeout(() => panels.editorSelection(e.textEditor), 150);
	}));
	const flowView = new FlowProvider(ws);
	const runsView = new RunsProvider(ws);
	const hierarchyView = new HierarchyProvider(ws);
	context.subscriptions.push(
		vscode.window.createTreeView('siliconStudio.flow', { treeDataProvider: flowView }),
		vscode.window.createTreeView('siliconStudio.runs', { treeDataProvider: runsView }),
		vscode.window.createTreeView('siliconStudio.hierarchy', { treeDataProvider: hierarchyView }),
	);

	let refreshTimer: NodeJS.Timeout | undefined;
	// Feature modules (Home, Flip, language) listen to this instead of the run store directly.
	const changed = new vscode.EventEmitter<void>();
	context.subscriptions.push(changed);
	const refresh = () => {
		clearTimeout(refreshTimer);
		refreshTimer = setTimeout(() => {
			flowView.refresh();
			runsView.refresh();
			hierarchyView.refresh();
			cockpit.refresh();
			updateStatus();
			changed.fire();
		}, 100);
	};

	function updateStatus(): void {
		if (current) {
			statusItem.text = `$(sync~spin) ${ACTIVE_LABEL[current.kind]}…`;
			statusItem.tooltip = 'Silicon Studio job running — click to cancel';
			statusItem.command = 'siliconStudio.cancelJob';
		} else if (store) {
			const yosys = toolInfo?.yosys;
			statusItem.text = `$(circuit-board) ${store.project.config.name} · top ${store.project.config.top || '?'}`;
			statusItem.tooltip = new vscode.MarkdownString(`**Silicon Studio** — ${store.project.root}\n\nYosys: ${yosys ? `${yosys.version || 'unavailable'} (${yosys.mode})` : 'detecting…'}\n\nClick to open the Silicon Studio cockpit`);
			statusItem.command = 'siliconStudio.openCockpit';
		}
		statusItem[store || current ? 'show' : 'hide']();
	}

	async function detectTools(): Promise<void> {
		toolInfo = await tools.resolve();
		for (const t of Object.values(toolInfo)) {
			output.appendLine(`[engine] ${t.name}: ${t.mode}${t.version ? ` — ${t.version}` : ''} (${t.detail})`);
		}
		refresh();
		detectedAt = Date.now();
	}
	// Engines installed outside the app (a Terminal) show up when the window is focused again.
	let detectedAt = 0;
	context.subscriptions.push(vscode.window.onDidChangeWindowState(state => {
		if (state.focused && toolInfo && Date.now() - detectedAt > 30_000 && (Object.values(toolInfo).some(t => t.mode === 'unavailable') || !orfsSetup(toolInfo).ok)) {
			tools.invalidate();
			detectTools();
		}
	}));

	async function findProjectRoot(): Promise<string | undefined> {
		for (const folder of vscode.workspace.workspaceFolders ?? []) {
			if (fs.existsSync(path.join(folder.uri.fsPath, CONFIG_FILE))) {
				return folder.uri.fsPath;
			}
		}
		const found = await vscode.workspace.findFiles(`**/${CONFIG_FILE}`, '**/{node_modules,.silicon,exports}/**', 10);
		const active = vscode.window.activeTextEditor?.document.uri.fsPath;
		const roots = found.map(u => path.dirname(u.fsPath)).sort((a, b) => a.length - b.length);
		return roots.find(r => active?.startsWith(r + path.sep)) ?? roots[0];
	}

	async function loadStore(root?: string): Promise<void> {
		root ??= await findProjectRoot();
		let project: Project | undefined;
		if (root) {
			try {
				project = loadProject(root);
			} catch (e) {
				vscode.window.showErrorMessage(`Silicon Studio: ${e.message}`, 'Open silicon.json').then(a => a && vscode.window.showTextDocument(vscode.Uri.file(path.join(root!, CONFIG_FILE))));
			}
		}
		if (store && (!project || project.root !== store.project.root)) {
			store.dispose();
			store = undefined;
			cockpit.projectChanged();
		}
		if (project) {
			const previous = store;
			store = new RunStore(project, version);
			if (!current) {
				store.markInterrupted();
			}
			previous?.dispose();
			store.onDidChange(refresh);
		}
		vscode.commands.executeCommand('setContext', 'siliconStudio.hasProject', !!store);
		refresh();
		// Silicon Studio opens into its own views: the cockpit for a project, Home in a window without one.
		if (!cockpitShown) {
			const config = vscode.workspace.getConfiguration('siliconStudio');
			if (store && config.get<boolean>('cockpit.openOnStartup', true)) {
				cockpitShown = true;
				// Flip opens in the right side bar the first time a project opens in this workspace. Once the user closes
				// it, it stays closed: VS Code remembers the side bar per workspace.
				if (!context.workspaceState.get<boolean>('siliconStudio.flipIntroduced') && config.get<boolean>('ai.enabled', true)) {
					context.workspaceState.update('siliconStudio.flipIntroduced', true);
					vscode.commands.executeCommand('siliconStudio.flip.focus');
				}
				cockpit.show();
				vscode.commands.executeCommand('workbench.view.extension.siliconStudio');
			} else if (!store && !vscode.workspace.workspaceFolders?.length && config.get<boolean>('home.openOnStartup', true)) {
				cockpitShown = true;
				home?.show();
				vscode.commands.executeCommand('workbench.view.extension.siliconStudio');
			}
		}
	}
	let cockpitShown = false;
	let home: { show(): void } | undefined;

	function requireStore(): RunStore {
		if (!store) {
			throw new UserError('No Silicon Studio project is open. Run "Silicon Studio: New Project…" or open a folder containing silicon.json.');
		}
		return store;
	}

	// ---- diagnostics (Problems panel) -------------------------------------------------------

	/**
	 * Maps a tool-reported path to a file. Paths are relative to where the tool ran (yosys: the run directory,
	 * the others: its inputs/ snapshot). Snapshot files of the live project map back to the project; anything
	 * else (generated files, reproductions and equivalence checks of older snapshots) stays in the run.
	 */
	function toUri(project: Project, ctx: RunContext, m: ToolMessage): vscode.Uri {
		if (!m.file) {
			return vscode.Uri.file(project.configPath);
		}
		const abs = path.resolve(m.tool === 'yosys' ? ctx.dir : ctx.inputsDir, m.file);
		const rel = path.relative(ctx.inputsDir, abs);
		if (rel.startsWith('..') || path.isAbsolute(rel) || rel === NETLIST_INPUT || ctx.source.root !== project.root) {
			return vscode.Uri.file(abs);
		}
		return vscode.Uri.file(path.join(project.root, rel));
	}

	function publish(project: Project, ctx: RunContext, messages: ToolMessage[]): void {
		const key = ctx.run.kind;
		let collection = problems.get(key);
		if (!collection) {
			collection = vscode.languages.createDiagnosticCollection(`silicon-studio-${key}`);
			problems.set(key, collection);
			context.subscriptions.push(collection);
		}
		collection.clear();
		const byFile = new Map<string, { uri: vscode.Uri; list: vscode.Diagnostic[] }>();
		for (const m of messages) {
			const uri = toUri(project, ctx, m);
			const line = Math.max(0, (m.line ?? 1) - 1);
			const col = Math.max(0, (m.column ?? 1) - 1);
			const range = new vscode.Range(line, m.column ? col : 0, m.endLine ? m.endLine - 1 : line, m.endColumn ?? (m.column ? col + 1 : 1000));
			const severity = m.severity === 'error' ? vscode.DiagnosticSeverity.Error : m.severity === 'warning' ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information;
			const diagnostic = new vscode.Diagnostic(range, m.message, severity);
			diagnostic.source = m.tool;
			if (m.code) {
				diagnostic.code = m.code;
			}
			const entry = byFile.get(uri.toString()) ?? { uri, list: [] };
			entry.list.push(diagnostic);
			byFile.set(uri.toString(), entry);
		}
		for (const { uri, list } of byFile.values()) {
			collection.set(uri, list);
		}
	}

	const flows = new Flows({ extensionPath: context.extensionPath, tools, output, publish });

	// ---- job queue ----------------------------------------------------------------------------

	/** Queues a run; jobs execute one at a time and never block the UI (PRD 11, 13). */
	function runJob(kind: RunKind, opts: JobOptions = {}): Promise<RunRecord | undefined> {
		const job = queue.then(() => {
			// A save after this point needs a new snapshot, so allow the next on-save lint to queue.
			if (opts.scratch) {
				scratchLintQueued = false;
			}
			return execute(kind, opts);
		});
		queue = job.catch(() => undefined);
		return job;
	}

	async function execute(kind: RunKind, opts: JobOptions): Promise<RunRecord | undefined> {
		const cts = new vscode.CancellationTokenSource();
		try {
			const s = requireStore();
			const pnrLabel = opts.pnr && [opts.pnr.scenario && `scenario ${opts.pnr.scenario}`, opts.pnr.fromStage && `from ${opts.pnr.fromStage}`, opts.pnr.stopAfter && `through ${opts.pnr.stopAfter}`].filter(Boolean).join(', ');
			current = { kind, cts, title: `${ACTIVE_LABEL[kind]}${pnrLabel ? ` (${pnrLabel})` : ''}`, startedAt: new Date().toISOString() };
			vscode.commands.executeCommand('setContext', 'siliconStudio.jobRunning', true);
			refresh();
			const title = `${current.title}${opts.reproduce ? ` (reproducing ${opts.reproduce.id})` : ''}…`;
			const result = await vscode.window.withProgress({ location: opts.scratch ? vscode.ProgressLocation.Window : vscode.ProgressLocation.Notification, title, cancellable: !opts.scratch }, (_progress, token) => {
				token.onCancellationRequested(() => cts.cancel());
				return flows.run(s, kind, cts.token, opts);
			});
			if (!opts.scratch && !opts.reproduce) {
				learn.record(s.project.root, result).catch(e => output.appendLine(String(e)));
			}
			return result;
		} catch (e) {
			if (!opts.scratch) {
				const actions = e instanceof UserError && store ? ['Open silicon.json'] : [];
				vscode.window.showErrorMessage(e instanceof UserError ? e.message : `Silicon Studio: ${kind} failed unexpectedly: ${e.message}`, ...actions).then(a => {
					if (a && store) {
						vscode.window.showTextDocument(vscode.Uri.file(store.project.configPath));
					}
				});
			}
			output.appendLine(`[error] ${e.stack ?? e.message}`);
			return undefined;
		} finally {
			current = undefined;
			cts.dispose();
			vscode.commands.executeCommand('setContext', 'siliconStudio.jobRunning', false);
			refresh();
		}
	}

	function notify(run: RunRecord, actions: string[] = []): Thenable<string | undefined> {
		const text = `${KIND_LABEL[run.kind]} ${run.status}: ${run.summary}`;
		const all = [...actions, 'Show Log'];
		const shown = run.status === 'passed'
			? vscode.window.showInformationMessage(text, ...all)
			: run.status === 'inconclusive' || run.status === 'cancelled'
				? vscode.window.showWarningMessage(text, ...all)
				: vscode.window.showErrorMessage(text, ...all);
		return shown.then(a => {
			if (a === 'Show Log') {
				openLog(run);
			}
			return a;
		});
	}

	function openLog(run: RunRecord): void {
		const s = requireStore();
		const log = run.steps.at(-1)?.log ?? 'run.json';
		vscode.window.showTextDocument(vscode.Uri.file(path.join(s.runDir(run.id), log)), { preview: true });
	}

	/** Commands receive a run id, a tree node from the Runs/Flow views, or nothing (→ latest of kind). */
	function resolveRun(arg: unknown, kind?: RunKind, predicate?: (r: RunRecord) => boolean): RunRecord | undefined {
		const s = requireStore();
		const node = arg as { run?: RunRecord; kind?: RunKind } | undefined;
		const id = typeof arg === 'string' ? arg : node?.run?.id;
		if (id) {
			return s.get(id);
		}
		const k = node?.kind && node.kind in KIND_LABEL ? node.kind : kind;
		return k ? s.latest(k, predicate) : s.list()[0];
	}

	/** True for a run id or a Run History run node (title-bar actions receive whatever row has focus). */
	function isRunArg(arg: unknown): boolean {
		return typeof arg === 'string' || !!(arg as { run?: RunRecord } | undefined)?.run;
	}

	async function pickRun(placeHolder: string, filter: (r: RunRecord) => boolean = () => true): Promise<RunRecord | undefined> {
		const runs = requireStore().list().filter(r => r.status !== 'running' && filter(r));
		if (!runs.length) {
			vscode.window.showInformationMessage('No matching runs yet.');
			return undefined;
		}
		const picked = await vscode.window.showQuickPick(runs.map(r => ({
			label: `${KIND_LABEL[r.kind]} — ${r.status}`,
			description: `${timeAgo(r.startedAt)} · ${r.id}`,
			detail: r.summary,
			run: r,
		})), { placeHolder, matchOnDescription: true, matchOnDetail: true });
		return picked?.run;
	}

	async function synthesizeAndReport(): Promise<RunRecord | undefined> {
		const run = await runJob('synth');
		if (run) {
			if (run.status === 'passed') {
				panels.showSynthesisReport(requireStore(), run);
			}
			notify(run, run.status === 'passed' ? ['Open Schematic', 'Open Netlist'] : []).then(a => {
				if (a === 'Open Schematic') {
					panels.showSchematic(requireStore(), run, 'gate');
				} else if (a === 'Open Netlist') {
					openNetlist(run);
				}
			});
		}
		return run;
	}

	function openNetlist(run: RunRecord): void {
		const file = path.join(requireStore().runDir(run.id), 'outputs', 'netlist.v');
		if (fs.existsSync(file)) {
			vscode.window.showTextDocument(vscode.Uri.file(file));
		} else {
			vscode.window.showWarningMessage(`Run ${run.id} has no netlist.`);
		}
	}

	async function simulateAndShow(silent = false): Promise<RunRecord | undefined> {
		const run = await runJob('sim');
		if (run) {
			const open = vscode.workspace.getConfiguration('siliconStudio').get<boolean>('openWaveformAfterSimulation', true);
			if (run.metrics?.waveform && open && run.status !== 'error' && run.status !== 'cancelled') {
				panels.showWaveform(requireStore(), run);
			}
			if (!silent) {
				notify(run, run.metrics?.waveform ? ['Open Waveform'] : []).then(a => a === 'Open Waveform' && panels.showWaveform(requireStore(), run));
			}
		}
		return run;
	}

	/** Formal verification; a counterexample can be opened in the waveform viewer from the notification. */
	async function formalAndNotify(silent = false): Promise<RunRecord | undefined> {
		const run = await runJob('formal');
		if (run && !silent) {
			const result = (run.metrics?.formal as { result?: string } | undefined)?.result;
			notify(run, run.metrics?.waveform ? ['Open Counterexample'] : result === 'none' ? ['Write Properties with Flip'] : []).then(a => {
				if (a === 'Open Counterexample') {
					panels.showWaveform(requireStore(), run);
				} else if (a === 'Write Properties with Flip') {
					vscode.commands.executeCommand('siliconStudio.ai.ask', { prompt: '/assert', title: `Write formal properties for ${requireStore().project.config.formal?.top ?? requireStore().project.config.top}` });
				}
			});
		}
		return run;
	}

	async function equivalence(): Promise<RunRecord | undefined> {
		const s = requireStore();
		const synth = s.latest('synth', r => r.status === 'passed');
		if (!synth) {
			const a = await vscode.window.showWarningMessage('Equivalence checking needs a synthesized netlist.', 'Synthesize Now');
			if (a) {
				const run = await synthesizeAndReport();
				return run?.status === 'passed' ? equivalence() : undefined;
			}
			return undefined;
		}
		return runJob('equiv', { basedOn: synth });
	}

	// ---- commands -----------------------------------------------------------------------------

	const command = (id: string, handler: (...args: any[]) => unknown) => context.subscriptions.push(vscode.commands.registerCommand(id, async (...args: any[]) => {
		try {
			await handler(...args);
		} catch (e) {
			vscode.window.showErrorMessage(e instanceof UserError ? e.message : `Silicon Studio: ${e.message}`);
		}
	}));

	command('siliconStudio.newProject', async (opts?: { template?: string }) => {
		type Choice = vscode.QuickPickItem & { kind?: vscode.QuickPickItemKind; source?: 'files' | 'empty'; template?: typeof TEMPLATES[number]; design?: typeof designs[number] };
		// { template } (from Home) skips the first question.
		const preset = TEMPLATES.find(t => t.dir === opts?.template);
		const design = designs.find(d => d.id === opts?.template);
		const choice: Choice | undefined = design ? { label: design.label, design } : preset ? { label: preset.label, template: preset } : await vscode.window.showQuickPick<Choice>([
			{ label: '$(file-code) From My Verilog Files…', detail: 'Pick your .v/.sv files: top module, testbench, SDC and silicon.json are generated from the design\'s ports', source: 'files' },
			{ label: '$(new-file) Empty Project', detail: 'Starter module, testbench, SDC and silicon.json named after your top module', source: 'empty' },
			{ label: 'Examples', kind: vscode.QuickPickItemKind.Separator },
			...designs.map(d => ({ label: d.label, detail: d.detail, design: d })),
			...TEMPLATES.map(t => ({ label: `$(book) ${t.label}`, detail: t.detail, template: t })),
		], { title: 'New Silicon Studio Project', placeHolder: 'Start from your own design or an example' });
		if (!choice) {
			return;
		}
		const folder = vscode.workspace.workspaceFolders?.[0];
		let rtlFiles: string[] | undefined;
		let testbenchFiles: string[] | undefined;
		let top: string | undefined;
		if (choice.source === 'files') {
			const picked = await vscode.window.showOpenDialog({ canSelectMany: true, canSelectFiles: true, canSelectFolders: false, defaultUri: folder?.uri, filters: { 'Verilog / SystemVerilog': ['v', 'sv', 'vh', 'svh'] }, openLabel: 'Use as Design Sources', title: 'Select the Design (RTL) Files' });
			if (!picked?.length) {
				return;
			}
			const modules = picked.flatMap(u => parseModules(fs.readFileSync(u.fsPath, 'utf8')).map(m => ({ ...m, file: u.fsPath })));
			if (!modules.length) {
				throw new UserError('No Verilog module found in the selected files.');
			}
			// Files whose modules have no ports are testbenches: offer them as such.
			const tbs = [...new Set(modules.filter(m => !m.ports.length).map(m => m.file))];
			rtlFiles = picked.map(u => u.fsPath).filter(f => !tbs.includes(f));
			const designModules = modules.filter(m => m.ports.length);
			if (designModules.length > 1) {
				const pick = await vscode.window.showQuickPick(designModules.map(m => ({ label: m.name, description: path.basename(m.file), detail: m.ports.map(p => `${p.direction} ${p.range}${p.name}`).join(', ') })), { title: 'Top Module', placeHolder: 'Which module is the top of the design?' });
				if (!pick) {
					return;
				}
				top = pick.label;
			} else {
				top = designModules[0]?.name;
			}
			const tbChoice = await vscode.window.showQuickPick([
				...(tbs.length ? [{ label: `$(check) Use ${tbs.map(f => path.basename(f)).join(', ')}`, id: 'found' }] : []),
				{ label: '$(sparkle) Generate a Testbench', detail: 'Clock, reset and random stimulus for every input, prints the outputs and dumps a waveform', id: 'generate' },
				{ label: '$(folder-opened) Choose My Testbench Files…', id: 'choose' },
			], { title: 'Testbench', placeHolder: 'How should the design be simulated?' });
			if (!tbChoice) {
				return;
			}
			if (tbChoice.id === 'found') {
				testbenchFiles = tbs;
			} else if (tbChoice.id === 'choose') {
				const tb = await vscode.window.showOpenDialog({ canSelectMany: true, defaultUri: picked[0], filters: { 'Verilog / SystemVerilog': ['v', 'sv'] }, openLabel: 'Use as Testbench', title: 'Select the Testbench Files' });
				if (!tb?.length) {
					return;
				}
				testbenchFiles = tb.map(u => u.fsPath);
			}
		} else if (choice.source === 'empty') {
			top = await vscode.window.showInputBox({ title: 'New Silicon Studio Project', prompt: 'Top module name', value: 'my_design', validateInput: v => /^[A-Za-z_]\w*$/.test(v) ? undefined : 'A Verilog identifier: letters, digits and "_"' });
			if (!top) {
				return;
			}
		}
		const name = await vscode.window.showInputBox({
			title: 'New Silicon Studio Project',
			prompt: choice.template ? `Project name (the ${choice.template.label.toLowerCase()} example with RTL, testbench, constraints and silicon.json is created)` : 'Project name',
			value: choice.design?.id ?? choice.template?.name ?? top ?? 'my_design',
			validateInput: v => /^[A-Za-z_][\w-]*$/.test(v) ? undefined : 'Use letters, digits, "_" or "-"',
		});
		if (!name) {
			return;
		}
		let width = 8, period = 10, platform = 'nangate45';
		if (choice.design) {
			const numeric = (prompt: string, value: number, min: number, max: number) => vscode.window.showInputBox({
				title: choice.label, prompt, value: String(value),
				validateInput: v => /^\d+$/.test(v) && +v >= min && +v <= max ? undefined : vscode.l10n.t('Enter a whole number from {0} to {1}', min, max),
			});
			const bits = await numeric(choice.design.id === 'arbiter' ? vscode.l10n.t('Request lanes') : vscode.l10n.t('Data width in bits'), 8, 2, 32);
			if (!bits) { return; }
			const ns = await numeric(vscode.l10n.t('Clock period in ns for simulation and timing constraints'), 10, 1, 1000);
			if (!ns) { return; }
			const pdk = await vscode.window.showQuickPick(listPlatforms(context.extensionPath), { title: vscode.l10n.t('Target platform') });
			if (!pdk) { return; }
			width = +bits;
			period = +ns;
			platform = pdk;
		}
		let dir: string | undefined;
		if (folder && !fs.existsSync(path.join(folder.uri.fsPath, CONFIG_FILE))) {
			const where = await vscode.window.showQuickPick([
				{ label: `$(folder) Current folder`, description: folder.uri.fsPath, dir: folder.uri.fsPath },
				{ label: `$(new-folder) New subfolder "${name}"`, description: path.join(folder.uri.fsPath, name), dir: path.join(folder.uri.fsPath, name) },
				{ label: '$(folder-opened) Choose another location…', dir: '' },
			], { placeHolder: 'Where should the project be created?' });
			if (!where) {
				return;
			}
			dir = where.dir || undefined;
		}
		if (!dir) {
			const parent = await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: 'Create Project Here', title: 'Select Parent Folder' });
			if (!parent?.[0]) {
				return;
			}
			dir = path.join(parent[0].fsPath, name);
		}
		if (fs.existsSync(path.join(dir, CONFIG_FILE))) {
			throw new UserError(`${dir} already contains a ${CONFIG_FILE}.`);
		}
		let open: string;
		if (choice.design) {
			open = createDesign(dir, name, choice.design.id, width, period, platform);
		} else if (choice.template) {
			scaffoldProject(path.join(context.extensionPath, 'templates', choice.template.dir), dir, name);
			open = choice.template.open;
		} else {
			open = createProject(dir, { name, top, rtlFiles, testbenchFiles }).open;
		}
		const inWorkspace = vscode.workspace.workspaceFolders?.some(f => dir === f.uri.fsPath || dir!.startsWith(f.uri.fsPath + path.sep));
		if (inWorkspace) {
			await loadStore(dir);
			await vscode.window.showTextDocument(vscode.Uri.file(path.join(dir, open)));
			vscode.commands.executeCommand('workbench.view.extension.siliconStudio');
			cockpit.show('overview');
		} else {
			await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir));
		}
	});

	command('siliconStudio.lint', async () => {
		const run = await runJob('lint');
		if (run) {
			notify(run, run.diagnostics.errors + run.diagnostics.warnings ? ['Show Problems'] : []).then(a => a === 'Show Problems' && vscode.commands.executeCommand('workbench.actions.view.problems'));
		}
	});
	command('siliconStudio.simulate', () => simulateAndShow());
	command('siliconStudio.synthesize', () => synthesizeAndReport());
	command('siliconStudio.formal', () => formalAndNotify());
	command('siliconStudio.equivalence', async () => {
		const run = await equivalence();
		if (run) {
			notify(run);
		}
	});

	command('siliconStudio.runFlow', async () => {
		const s = requireStore();
		const steps: string[] = [];
		const lint = await runJob('lint');
		steps.push(`lint ${lint?.status ?? 'not run'}`);
		if (lint?.status === 'passed') {
			let simOk = true;
			if (s.project.config.testbench) {
				const sim = await simulateAndShow(true);
				steps.push(`simulation ${sim?.status ?? 'not run'}`);
				simOk = sim?.status === 'passed' || sim?.status === 'inconclusive';
			}
			// Formal runs when silicon.json configures it; a counterexample stops the flow like a failing testbench.
			if (simOk && s.project.config.formal) {
				const formal = await formalAndNotify(true);
				steps.push(`formal ${formal?.status ?? 'not run'}`);
				simOk = formal?.status === 'passed' || formal?.status === 'inconclusive';
			}
			if (simOk) {
				const synth = await runJob('synth');
				steps.push(`synthesis ${synth?.status ?? 'not run'}`);
				if (synth?.status === 'passed') {
					const eq = await runJob('equiv', { basedOn: synth });
					steps.push(`equivalence ${eq?.status ?? 'not run'}`);
					if (s.project.config.physical && eq?.status !== 'failed') {
						const pnr = await runJob('pnr', { basedOn: synth, pnr: {} });
						steps.push(`place & route ${pnr?.status ?? 'not run'}`);
						if (pnr && fs.existsSync(path.join(s.runDir(pnr.id), PNR_DIR, '6_final.gds'))) {
							const verify = await runJob('verify', { basedOn: pnr });
							steps.push(`physical verification ${verify?.status ?? 'not run'}`);
						}
						cockpit.show('signoff');
					} else {
						cockpit.show('synth');
					}
				}
			}
		}
		// Verification of a platform without an LVS deck is inconclusive, which does not stop the flow.
		const ok = steps.every(x => /passed$/.test(x) || x === 'physical verification inconclusive');
		const text = `Flow ${ok ? 'complete' : 'stopped'}: ${steps.join(' → ')}`;
		(ok ? vscode.window.showInformationMessage(text, 'Export Bundle') : vscode.window.showWarningMessage(text, 'Show Runs')).then(a => {
			if (a === 'Export Bundle') {
				vscode.commands.executeCommand('siliconStudio.exportBundle');
			} else if (a) {
				vscode.commands.executeCommand('siliconStudio.runs.focus');
			}
		});
	});

	command('siliconStudio.showWaveform', async (arg?: unknown) => {
		const run = resolveRun(arg, 'sim', r => !!r.metrics?.waveform) ?? await pickRun('Select a simulation run', r => r.kind === 'sim' && !!r.metrics?.waveform);
		if (run) {
			panels.showWaveform(requireStore(), run);
		}
	});
	command('siliconStudio.showSchematic', async (arg?: unknown, view?: 'gate' | 'logic' | 'rtl') => {
		const run = resolveRun(arg, 'synth', r => r.status === 'passed');
		if (!run || run.kind !== 'synth') {
			throw new UserError('No synthesis run with a netlist yet — run "Silicon Studio: Synthesize" first.');
		}
		if (!view) {
			const pick = await vscode.window.showQuickPick([
				{ label: 'Gate-level netlist', description: 'standard cells after technology mapping', view: 'gate' as const },
				{ label: 'Logic', description: 'technology-independent gates and flip-flops, one per bit', view: 'logic' as const },
				{ label: 'RTL', description: 'elaborated design before synthesis (word-level)', view: 'rtl' as const },
			], { placeHolder: 'Which schematic?' });
			view = pick?.view;
		}
		if (view) {
			await panels.showSchematic(requireStore(), run, view);
		}
	});
	command('siliconStudio.showReport', async (arg?: unknown) => {
		const run = resolveRun(arg, 'synth') ?? await pickRun('Select a synthesis run', r => r.kind === 'synth');
		if (run?.kind === 'synth') {
			panels.showSynthesisReport(requireStore(), run);
		} else if (run) {
			openLog(run);
		}
	});
	command('siliconStudio.openNetlist', (arg?: unknown) => {
		const run = resolveRun(arg, 'synth', r => r.status === 'passed');
		if (!run) {
			throw new UserError('No synthesized netlist yet — run "Silicon Studio: Synthesize" first.');
		}
		openNetlist(run);
	});
	command('siliconStudio.openRunLog', async (arg?: unknown) => {
		const run = (isRunArg(arg) ? resolveRun(arg) : undefined) ?? await pickRun('Select a run');
		if (run) {
			openLog(run);
		}
	});
	command('siliconStudio.revealRun', (arg?: unknown) => {
		const run = resolveRun(arg);
		if (run) {
			vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(path.join(requireStore().runDir(run.id), 'run.json')));
		}
	});
	command('siliconStudio.compareRuns', async (arg?: unknown) => {
		const first = (isRunArg(arg) ? resolveRun(arg) : undefined) ?? await pickRun('Select the first run (A)');
		if (!first) {
			return;
		}
		const second = await pickRun(`Compare ${first.id} with…`, r => r.id !== first.id && r.kind === first.kind);
		if (second) {
			const [a, b] = first.startedAt <= second.startedAt ? [first, second] : [second, first];
			panels.showComparison(a, b);
		}
	});
	command('siliconStudio.reproduceRun', async (arg?: unknown) => {
		const original = (isRunArg(arg) ? resolveRun(arg) : undefined) ?? await pickRun('Select a run to reproduce from its recorded inputs');
		if (!original) {
			return;
		}
		const run = await runJob(original.kind, { reproduce: original, basedOn: original.basedOn ? requireStore().get(original.basedOn) : undefined });
		if (run?.reproduction) {
			const msg = run.reproduction.identical
				? `Reproduced ${original.id}: same status (${run.status}) and all ${run.reproduction.compared} outputs identical.`
				: `Reproduction of ${original.id} differs: ${run.reproduction.differences.join('; ')}`;
			(run.reproduction.identical ? vscode.window.showInformationMessage(msg, 'Compare') : vscode.window.showWarningMessage(msg, 'Compare')).then(a => a && panels.showComparison(original, run));
		}
	});
	command('siliconStudio.exportBundle', async () => {
		const s = requireStore();
		const result = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Exporting handoff bundle…' }, () => exportBundle(s, version));
		const rel = path.relative(s.project.root, result.file);
		const msg = `Exported ${result.files} files to ${rel}${result.warnings.length ? ` — ${result.warnings.length} warning(s): ${result.warnings.join(' ')}` : ''}`;
		const show = result.warnings.length ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
		show(msg, 'Reveal').then(a => a && vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(result.file)));
	});
	command('siliconStudio.selectTop', async (name?: unknown) => {
		const s = requireStore();
		const modules = declaredModules(s.project);
		// the "Set as Top" code lens passes the module name
		const picked = typeof name === 'string' && modules.includes(name) ? { label: name } : await vscode.window.showQuickPick(modules.map(m => ({ label: m, description: m === s.project.config.top ? 'current top' : undefined })), { placeHolder: 'Select the top-level module' });
		if (picked && picked.label !== s.project.config.top) {
			const config = JSON.parse(fs.readFileSync(s.project.configPath, 'utf8'));
			config.top = picked.label;
			fs.writeFileSync(s.project.configPath, JSON.stringify(config, undefined, '\t') + '\n');
			await loadStore(s.project.root);
		}
	});
	command('siliconStudio.validateConfig', () => {
		const s = requireStore();
		const kinds: RunKind[] = ['lint', 'sim', 'synth'];
		const issues = [...new Map(kinds.flatMap(k => validateProject(s.project, k)).map(i => [i.message, i])).values()];
		if (!issues.length) {
			vscode.window.showInformationMessage(`${CONFIG_FILE} is valid: lint, simulation and synthesis can run.`);
			return;
		}
		output.appendLine(`\n[config] ${issues.length} issue(s) in ${s.project.configPath}:`);
		issues.forEach(i => output.appendLine(`  ${i.severity}: ${i.message}`));
		output.show(true);
		const errors = issues.filter(i => i.severity === 'error').length;
		vscode.window[errors ? 'showErrorMessage' : 'showWarningMessage'](`${CONFIG_FILE}: ${errors} error(s), ${issues.length - errors} warning(s) — see the Silicon Studio output.`);
	});
	command('siliconStudio.toolStatus', async () => {
		tools.invalidate();
		await detectTools();
		const items = Object.values(toolInfo!).map(t => ({
			label: `${t.mode === 'unavailable' ? (OPTIONAL_TOOLS.includes(t.name) ? '$(circle-slash)' : '$(error)') : t.mode === 'wasm' ? '$(globe)' : '$(check)'} ${t.name}`,
			description: t.mode === 'unavailable' ? `unavailable${OPTIONAL_TOOLS.includes(t.name) ? ' (optional)' : ''}` : `${t.mode === 'wasm' ? 'WebAssembly (local, no install)' : 'native'} · ${t.version}`,
			detail: t.detail,
		}));
		vscode.window.showQuickPick(items, { title: 'Silicon Studio Engines', placeHolder: 'Execution environment used for jobs (configure under Settings › Silicon Studio)' });
	});
	command('siliconStudio.cancelJob', () => current?.cts.cancel());
	command('siliconStudio.refresh', async () => {
		tools.invalidate();
		await Promise.all([detectTools(), loadStore()]);
	});
	command('siliconStudio.openProjectConfig', () => vscode.window.showTextDocument(vscode.Uri.file(requireStore().project.configPath)));
	command('siliconStudio.openCockpit', (tab?: CockpitTab, shell?: ShellKind) => cockpit.show(typeof tab === 'string' ? tab : undefined, shell));
	command('siliconStudio.timing.open', () => cockpit.show('timing'));
	command('siliconStudio.verify', async () => {
		const s = requireStore();
		const pnr = latestPnr(s, r => fs.existsSync(path.join(s.runDir(r.id), PNR_DIR, '6_final.gds')));
		if (!pnr) {
			const a = await vscode.window.showWarningMessage('Physical verification checks a GDSII file: run place and route through signoff first.', 'Run Place & Route');
			if (a) {
				await runPnr({});
			}
			return;
		}
		const run = await runJob('verify', { basedOn: pnr });
		if (run) {
			notify(run, ['Open Cockpit']).then(a => a && cockpit.show('signoff'));
		}
	});

	// ---- physical implementation (OpenROAD) ---------------------------------------------------

	/** The synthesis run place and route starts from; offers to synthesize when it is missing or for another platform. */
	async function synthForPnr(): Promise<RunRecord | undefined> {
		const s = requireStore();
		const platform = s.project.config.physical?.platform;
		if (!platform) {
			const a = await vscode.window.showWarningMessage('Place and route needs a platform: add "physical": { "platform": "nangate45" } (or "sky130hd") to silicon.json.', 'Open silicon.json');
			if (a) {
				vscode.window.showTextDocument(vscode.Uri.file(s.project.configPath));
			}
			return undefined;
		}
		const synth = s.latest('synth', r => r.status === 'passed');
		if (synth && synth.metrics?.platform === platform) {
			return synth;
		}
		const a = await vscode.window.showWarningMessage(`Place and route needs a netlist synthesized for ${platform}.`, 'Synthesize Now');
		if (!a) {
			return undefined;
		}
		const run = await runJob('synth');
		return run?.status === 'passed' ? run : undefined;
	}

	async function runPnr(o: PnrOptions): Promise<RunRecord | undefined> {
		const synth = await synthForPnr();
		if (!synth) {
			return undefined;
		}
		const run = await runJob('pnr', { basedOn: synth, pnr: o });
		if (run) {
			const done = PNR_STAGES.filter(st => (run.metrics?.stages as Record<string, unknown> | undefined)?.[st]);
			const last = done[done.length - 1] as PnrStage | undefined;
			notify(run, ['Open Report', ...(last ? ['Open Layout'] : [])]).then(a => {
				if (a === 'Open Report') {
					panels.showPhysicalReport(requireStore(), run);
				} else if (a === 'Open Layout' && last) {
					showLayout(run, last);
				}
			});
		}
		return run;
	}

	function stageArg(arg: unknown): PnrStage | undefined {
		const stage = typeof arg === 'string' ? arg : (arg as { stage?: string } | undefined)?.stage;
		return PNR_STAGES.includes(stage as PnrStage) ? stage as PnrStage : undefined;
	}

	async function pickStage(placeHolder: string, stages: readonly PnrStage[] = PNR_STAGES): Promise<PnrStage | undefined> {
		const pick = await vscode.window.showQuickPick(stages.map(st => ({ label: PNR_LABEL[st], stage: st })), { placeHolder });
		return pick?.stage;
	}

	function checkpointStages(run: RunRecord): PnrStage[] {
		const dir = path.join(requireStore().runDir(run.id), PNR_DIR);
		return PNR_STAGES.filter(st => fs.existsSync(path.join(dir, PNR_CHECKPOINT[st])));
	}

	async function showLayout(run: RunRecord, stage: PnrStage): Promise<void> {
		const s = requireStore();
		const json = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Loading ${PNR_LABEL[stage].toLowerCase()} layout…`, cancellable: true },
			(_p, token) => flows.exportLayout(s, run, stage, token));
		panels.showLayout(s, run, stage, json);
	}

	async function pnrRunArg(arg: unknown): Promise<RunRecord | undefined> {
		const run = (isRunArg(arg) ? resolveRun(arg) : undefined) ?? latestPnr(requireStore());
		if (!run || run.kind !== 'pnr') {
			throw new UserError('No place-and-route run yet — run "Silicon Studio: Run Place & Route" first.');
		}
		return run;
	}

	command('siliconStudio.pnr.run', () => runPnr({}));
	command('siliconStudio.pnr.runTo', async (arg?: unknown) => {
		const stage = stageArg(arg) ?? await pickStage('Run place and route through which stage?');
		if (stage) {
			await runPnr({ stopAfter: stage });
		}
	});
	command('siliconStudio.pnr.resume', async (arg?: unknown) => {
		const s = requireStore();
		const stage = stageArg(arg) ?? await pickStage('Re-run place and route starting at which stage?', PNR_STAGES.slice(1));
		if (!stage) {
			return;
		}
		const previous = PNR_STAGES[PNR_STAGES.indexOf(stage) - 1];
		const synth = await synthForPnr();
		if (!synth) {
			return;
		}
		// Only a checkpoint of the current netlist with unchanged physical settings may be reused.
		const config = s.project.config;
		const current = (r: RunRecord) => {
			try {
				return r.metrics?.physicalDigest === physicalDigest(config, (r.metrics?.scenario as string | undefined) ?? '');
			} catch {
				return false;
			}
		};
		const fromRun = latestPnr(s, r => r.basedOn === synth.id && current(r) && checkpointStages(r).includes(previous));
		if (!fromRun) {
			throw new UserError(`No run of the current netlist and floorplan has a ${PNR_LABEL[previous].toLowerCase()} checkpoint; run place and route from the floorplan.`);
		}
		await runPnr({ fromStage: stage, fromRun, scenario: (fromRun.metrics?.scenario as string | undefined) ?? '' });
	});
	command('siliconStudio.pnr.explore', async () => {
		const s = requireStore();
		let scenarios = s.project.config.physical?.scenarios ?? [];
		if (!s.project.config.physical) {
			await synthForPnr();
			return;
		}
		if (!scenarios.length) {
			const a = await vscode.window.showInformationMessage('No floorplan scenarios are defined. Add three example scenarios (low/high utilization, wide aspect ratio) to silicon.json?', 'Add Examples');
			if (!a) {
				return;
			}
			const config = JSON.parse(fs.readFileSync(s.project.configPath, 'utf8'));
			config.physical.scenarios = [
				{ name: 'util30-square', utilization: 30, aspectRatio: 1 },
				{ name: 'util55-square', utilization: 55, aspectRatio: 1 },
				{ name: 'util40-wide', utilization: 40, aspectRatio: 0.5 },
			];
			fs.writeFileSync(s.project.configPath, JSON.stringify(config, undefined, '\t') + '\n');
			await loadStore(s.project.root);
			scenarios = config.physical.scenarios;
		}
		const picked = await vscode.window.showQuickPick(scenarios.map(sc => ({
			label: sc.name,
			description: [sc.utilization !== undefined && `${sc.utilization}% util`, sc.aspectRatio !== undefined && `aspect ${sc.aspectRatio}`, sc.dieArea && `die ${sc.dieArea.join(' ')}`].filter(Boolean).join(' · '),
			picked: true,
		})), { canPickMany: true, placeHolder: 'Scenarios to compare' });
		if (!picked?.length) {
			return;
		}
		const depth = await vscode.window.showQuickPick([
			{ label: 'Through placement', description: 'fast: floorplan, power grid, placement', stage: 'place' as PnrStage },
			{ label: 'Through routing', description: 'adds clock tree and routing (DRC, wirelength)', stage: 'route' as PnrStage },
			{ label: 'Full flow', description: 'adds parasitic extraction, signoff timing, power and GDSII', stage: 'finish' as PnrStage },
		], { placeHolder: 'How far should each scenario run?' });
		if (!depth) {
			return;
		}
		const synth = await synthForPnr();
		if (!synth) {
			return;
		}
		const runs: RunRecord[] = [];
		for (const sc of picked) {
			const run = await runJob('pnr', { basedOn: synth, pnr: { scenario: sc.label, stopAfter: depth.stage } });
			if (run) {
				runs.push(run);
			}
		}
		if (runs.length) {
			panels.showScenarioComparison(s, runs);
		}
	});
	command('siliconStudio.pnr.selectScenario', async () => {
		const s = requireStore();
		const scenarios = s.project.config.physical?.scenarios ?? [];
		const picked = await vscode.window.showQuickPick([
			{ label: 'default', description: 'the physical section itself', name: undefined as string | undefined },
			...scenarios.map(sc => ({ label: sc.name, description: sc.name === s.project.config.physical?.activeScenario ? 'active' : '', name: sc.name as string | undefined })),
		], { placeHolder: 'Floorplan scenario used by Run Place & Route' });
		if (!picked || !s.project.config.physical) {
			return;
		}
		const config = JSON.parse(fs.readFileSync(s.project.configPath, 'utf8'));
		if (picked.name) {
			config.physical.activeScenario = picked.name;
		} else {
			delete config.physical.activeScenario;
		}
		fs.writeFileSync(s.project.configPath, JSON.stringify(config, undefined, '\t') + '\n');
		await loadStore(s.project.root);
	});
	command('siliconStudio.pnr.layout', async (arg?: unknown, stageName?: string) => {
		const run = await pnrRunArg(arg);
		const available = checkpointStages(run!);
		const stage = stageArg(stageName) ?? (available.length === 1 ? available[0] : await pickStage('Which stage?', available));
		if (stage) {
			await showLayout(run!, stage);
		}
	});
	command('siliconStudio.pnr.report', async (arg?: unknown) => panels.showPhysicalReport(requireStore(), (await pnrRunArg(arg))!));
	command('siliconStudio.pnr.revealGds', async (arg?: unknown) => {
		const run = await pnrRunArg(arg);
		const gds = path.join(requireStore().runDir(run!.id), PNR_DIR, '6_final.gds');
		if (!fs.existsSync(gds)) {
			throw new UserError(`Run ${run!.id} did not write a GDSII file.`);
		}
		vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(gds));
	});
	command('siliconStudio.pnr.gui', async (arg?: unknown, stageName?: string) => {
		const run = await pnrRunArg(arg);
		const available = checkpointStages(run!);
		const stage = stageArg(stageName) ?? available[available.length - 1];
		const openroad = (await tools.resolve()).openroad;
		if (!stage || openroad.mode === 'unavailable') {
			throw new UserError(openroad.mode === 'unavailable' ? 'openroad is not installed.' : 'This run has no checkpoint to open.');
		}
		const dir = path.join(requireStore().runDir(run!.id), PNR_DIR);
		const script = path.join(dir, `gui_${stage}.tcl`);
		fs.writeFileSync(script, `read_db {${toolPath(openroad, path.join(dir, PNR_CHECKPOINT[stage]))}}\n`);
		const child = childProcess.spawn(openroad.command, toolArgs(openroad, ['-gui', '-no_init', '-no_splash', script], dir, openroad.linuxCommand ? { QT_QPA_PLATFORM: 'xcb' } : {}), { cwd: dir, detached: true, stdio: 'ignore' });
		child.unref();
		vscode.window.setStatusBarMessage(`Opening ${PNR_LABEL[stage]} in the OpenROAD GUI…`, 5000);
	});

	function runSetup(shellPath: string, shellArgs: string[]) {
		const terminal = vscode.window.createTerminal({ name: 'Silicon Studio Setup', shellPath, shellArgs, cwd: context.extensionPath, iconPath: new vscode.ThemeIcon('tools') });
		const listener = vscode.window.onDidCloseTerminal(async closed => {
			if (closed !== terminal) { return; }
			listener.dispose();
			tools.invalidate();
			await detectTools();
			if (closed.exitStatus?.code === 3010) {
				vscode.window.showInformationMessage(vscode.l10n.t('Restart Windows to finish WSL setup. Verification resumes at sign-in.'));
			} else if (closed.exitStatus?.code === 0) {
				vscode.window.showInformationMessage(vscode.l10n.t('Setup finished. Check Engine Status for available tools.'));
			} else {
				vscode.window.showWarningMessage(vscode.l10n.t('Setup stopped before completion. Check the terminal output and retry Set Up Tools.'));
			}
		});
		context.subscriptions.push(listener);
		terminal.show();
	}

	function windowsSetup(component: string) {
		runSetup('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'RemoteSigned', '-File', path.join(context.extensionPath, 'scripts', 'setup-eda-tools.ps1'), '-Component', component]);
	}

	command('siliconStudio.setupTools', async () => {
		if (process.platform === 'win32') {
			const choice = await vscode.window.showQuickPick([
				{ label: 'RTL to GDSII', detail: 'Install or verify the bundled WSL 2 tools with a complete PWM run.', id: 'Flow' },
				{ label: 'Flip runtime', detail: 'Install Ollama and load Tapeout (2.1 GB download if needed)', id: 'Flip' },
			], { title: vscode.l10n.t('Set Up Silicon Studio Tools') });
			if (choice) { windowsSetup(choice.id); }
			return;
		}
		const script = path.join(context.extensionPath, 'scripts', 'setup-eda-tools.sh');
		const brew = ['/opt/homebrew/bin/brew', '/usr/local/bin/brew'].some(b => fs.existsSync(b));
		if (!brew) {
			const a = await vscode.window.showWarningMessage('Setting up the tools needs Homebrew. Install it from brew.sh (one Terminal command), then run Set Up Tools again.', 'Open brew.sh');
			if (a) {
				vscode.env.openExternal(vscode.Uri.parse('https://brew.sh'));
			}
			return;
		}
		// Fresh detection first, so only what is really missing is offered.
		tools.invalidate();
		await detectTools();
		const t = toolInfo!;
		const orfs = orfsSetup(t);
		const missing = new Set<string>();
		const need = (cond: boolean, ...steps: string[]) => cond && steps.forEach(s => missing.add(s));
		need(['yosys', 'iverilog', 'vvp', 'verilator', 'make'].some(n => t[n as ToolName].mode !== 'native'), 'brew');
		need(t.klayout.mode !== 'native', 'brew', 'pyklayout');
		need(t.openroad.mode !== 'native', 'openroad');
		need(t.klayoutApp.mode !== 'native', 'brew', 'klayout');
		need(t.magic.mode !== 'native', 'brew', 'magic', 'pdk');
		need(t.netgen.mode !== 'native', 'brew', 'netgen', 'pdk');
		need(!fs.existsSync(path.join(USER_TOOLS, '..', 'pdks', 'sky130A')), 'brew', 'pdk');
		need(!orfs.ok && orfs.mode === 'local', 'orfs');
		const order = ['brew', 'pyklayout', 'openroad', 'klayout', 'magic', 'netgen', 'pdk', 'orfs'];
		const steps = order.filter(s => missing.has(s));
		const choice = await vscode.window.showQuickPick([
			...(steps.length ? [{ label: `$(cloud-download) Install Missing Engines`, detail: `Steps: ${steps.join(', ')}`, steps }] : []),
			{ label: '$(tools) Install or Repair Everything', detail: 'Every step; whatever is already installed is kept. KLayout, Magic and Netgen build from source (10–15 minutes the first time).', steps: [] as string[] },
		], { title: 'Set Up Silicon Studio Tools', placeHolder: steps.length ? `${steps.length} step${steps.length === 1 ? '' : 's'} needed for the missing engines` : 'All engines are installed' });
		if (!choice) {
			return;
		}
		runSetup('/bin/bash', [script, ...choice.steps]);
	});

	/** Creates the per-user KLayout Python environment used for the GDSII merge, in a visible terminal. */
	command('siliconStudio.setupKlayout', async () => {
		const ok = await vscode.window.showInformationMessage(vscode.l10n.t('Install Python and KLayout for GDSII export?'), { modal: true }, vscode.l10n.t('Install'));
		if (!ok) { return; }
		if (process.platform === 'win32') {
			windowsSetup('Flow');
		} else {
			runSetup('/bin/bash', [path.join(context.extensionPath, 'scripts', 'setup-eda-tools.sh'), 'pyklayout']);
		}
	});

	// ---- Synopsys-style shells (DC / ICC2 / PrimeTime) ------------------------------------------

	/** How a shell starts: the engine (yosys or openroad), its shell script and the platform environment. */
	function shellLaunch(kind: ShellKind, script?: string): ShellLaunch {
		const t = toolInfo;
		const tool = kind === 'dc' ? t?.yosys : t?.openroad;
		if (!tool || tool.mode !== 'native') {
			throw new UserError(`${SHELLS[kind].name} needs a native ${kind === 'dc' ? 'yosys' : 'openroad'} installation.`);
		}
		const physical = store?.project.config.physical;
		let platformTcl = '';
		if (physical?.platform) {
			try {
				platformTcl = path.join(loadPlatform(context.extensionPath, physical.platform).dir, 'platform.tcl');
			} catch {
				// the shell still starts; libraries can be set with set_app_var / create_lib
			}
		}
		const shellScript = path.join(context.extensionPath, 'shells', SHELLS[kind].script);
		const cwd = store?.project.root;
		const env = {
			SILICON_PLATFORM_TCL: platformTcl,
			SILICON_OPENROAD: t?.openroad.mode === 'native' ? t.openroad.linuxCommand ?? t.openroad.command : '',
			SILICON_PYTHON: t?.klayout.mode === 'native' ? t.klayout.linuxCommand ?? t.klayout.command : '',
			SILICON_FLOW_DIR: path.join(context.extensionPath, 'flow'),
			SILICON_INTERACTIVE: '1',
			SILICON_SCRIPT: script ?? '',
		};
		const args = kind === 'dc' ? ['-q', '-c', shellScript] : ['-no_init', '-no_splash', shellScript];
		return { command: tool.command, args: toolArgs(tool, args, cwd, env), cwd, prompt: SHELLS[kind].prompt, env };
	}

	function shellOptions(kind: ShellKind, script?: string): vscode.TerminalOptions {
		const l = shellLaunch(kind, script);
		return {
			name: SHELLS[kind].name,
			shellPath: l.command,
			shellArgs: l.args,
			cwd: l.cwd,
			iconPath: new vscode.ThemeIcon(kind === 'dc' ? 'circuit-board' : kind === 'icc2' ? 'layout' : 'watch'),
			env: l.env,
		};
	}

	// The shell commands open the cockpit's GUI shells; the terminal "+" menu still offers them as terminals.
	for (const kind of Object.keys(SHELLS) as ShellKind[]) {
		command(`siliconStudio.shell.${kind}`, async () => {
			toolInfo = await tools.resolve();
			cockpit.show('shells', kind);
		});
		context.subscriptions.push(vscode.window.registerTerminalProfileProvider(`siliconStudio.${kind}Shell`, {
			provideTerminalProfile: async () => {
				await detectTools();
				return new vscode.TerminalProfile(shellOptions(kind));
			},
		}));
	}
	command('siliconStudio.shell.terminal', async () => {
		const picked = await vscode.window.showQuickPick((Object.keys(SHELLS) as ShellKind[]).map(k => ({ label: SHELLS[k].name, shell: k })), { placeHolder: 'Open which shell in a terminal?' });
		if (picked) {
			toolInfo = await tools.resolve();
			vscode.window.createTerminal(shellOptions(picked.shell)).show();
		}
	});
	command('siliconStudio.shell.runScript', async (uri?: vscode.Uri) => {
		const file = uri?.fsPath ?? vscode.window.activeTextEditor?.document.uri.fsPath;
		if (!file || !/\.(tcl|sdc)$/i.test(file)) {
			throw new UserError('Open a .tcl script to run it in a shell.');
		}
		await vscode.window.activeTextEditor?.document.save();
		const guess: ShellKind = /icc2|pnr|place|route|floorplan/i.test(path.basename(file)) ? 'icc2' : /pt|sta|timing/i.test(path.basename(file)) ? 'pt' : 'dc';
		const kinds = (Object.keys(SHELLS) as ShellKind[]).sort((x, y) => (x === guess ? -1 : y === guess ? 1 : 0));
		const items: (vscode.QuickPickItem & { shell?: ShellKind; terminal?: boolean })[] = [
			...kinds.map(k => ({ label: SHELLS[k].name, description: 'cockpit', shell: k })),
			...kinds.map(k => ({ label: `${SHELLS[k].name} in a terminal`, shell: k, terminal: true })),
		];
		const picked = await vscode.window.showQuickPick(items, { placeHolder: `Run ${path.basename(file)} in…` });
		if (!picked?.shell) {
			return;
		}
		toolInfo = await tools.resolve();
		if (picked.terminal) {
			vscode.window.createTerminal(shellOptions(picked.shell, file)).show();
		} else {
			await cockpit.runInShell(picked.shell, `source {${file}}`);
		}
	});

	// ---- events -------------------------------------------------------------------------------

	let lintTimer: NodeJS.Timeout | undefined;
	const configWatcher = vscode.workspace.createFileSystemWatcher(`**/${CONFIG_FILE}`);
	context.subscriptions.push(
		configWatcher,
		configWatcher.onDidChange(() => loadStore(store?.project.root)),
		configWatcher.onDidCreate(() => loadStore()),
		configWatcher.onDidDelete(() => loadStore()),
		vscode.workspace.onDidChangeWorkspaceFolders(() => loadStore()),
		vscode.workspace.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration('siliconStudio.tools') || e.affectsConfiguration('siliconStudio.yosys')) {
				tools.invalidate();
				detectTools();
			}
		}),
		vscode.workspace.onDidSaveTextDocument(doc => {
			const s = store;
			if (!s || !doc.uri.fsPath.startsWith(s.project.root + path.sep) || doc.uri.fsPath.includes(`${path.sep}.silicon${path.sep}`)) {
				return;
			}
			refresh();
			const hdl = doc.languageId === 'verilog' || doc.languageId === 'systemverilog';
			if (hdl && vscode.workspace.getConfiguration('siliconStudio').get<boolean>('lintOnSave', true)) {
				clearTimeout(lintTimer);
				lintTimer = setTimeout(() => {
					if (!scratchLintQueued) {
						scratchLintQueued = true;
						runJob('lint', { scratch: true });
					}
				}, 400);
			}
		}),
		{ dispose: () => { clearTimeout(lintTimer); clearTimeout(refreshTimer); store?.dispose(); } },
	);

	// ---- feature modules ----------------------------------------------------------------------

	const services: StudioServices = {
		context,
		store: () => store,
		tools: () => toolInfo,
		running: () => current?.kind,
		runJob: kind => runJob(kind),
		onDidChange: changed.event,
		log: line => output.appendLine(line),
	};
	const learn = registerLearn(context, () => store?.project.root);
	home = registerHome(services);
	registerAssistant(services);
	registerVerilogLanguage(services);

	detectTools();
	loadStore();
	learn.start();
}

export function deactivate(): void { }
