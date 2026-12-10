/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — the cockpit: one webview panel that drives the whole flow with buttons and
 *  forms (media/cockpit.js). It edits silicon.json, runs the existing commands, and hosts the
 *  DC / ICC2 / PrimeTime shells as persistent sessions (src/shellSession.ts).
 *  Message types: src/cockpitProtocol.ts.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { CockpitState, CockpitTab, FromWebview, OpenTarget, RunSummary, ShellKind, ShellState, StepKind, TimingSource, ToolState, ToWebview, VerifyCheck } from './cockpitProtocol';
import { RunRecord, RunStore, ToolInfo, ToolName } from './engine';
import { PNR_CHECKPOINT, PNR_DIR, PNR_STAGES, PnrStage, sdcClock, simulationOutput, statTotals, UserError } from './flows';
import { areaByType, images, page } from './panels';
import { listPlatforms, loadPlatform } from './physicalSynth';
import { declaredModules, expandEntries, Project, ProjectConfig, rtlSources, RunKind, testbenchSources, validateProject } from './project';
import { ShellLaunch, ShellSession } from './shellSession';
import { parseTiming, pathText, TimingModel } from './timing';
import { latestPnr, PNR_LABEL, Staleness, stageHeadline } from './views';

export interface CockpitHost {
	readonly extensionUri: vscode.Uri;
	readonly extensionPath: string;
	store(): RunStore | undefined;
	tools(): Record<ToolName, ToolInfo> | undefined;
	/** Tools that no flow step requires but the cockpit lists (KLayout batch binary, Magic, Netgen, ORFS, Docker). */
	extraTools(): ToolState[];
	running(): { kind: RunKind; title: string; startedAt: string } | undefined;
	/** How to start a shell; throws UserError when its engine is unavailable. */
	shellLaunch(kind: ShellKind): ShellLaunch;
	physicalEngines(): CockpitState['physicalEngines'];
	/** Re-reads silicon.json. */
	reload(): Promise<void>;
}

const SHELL_PROMPT: Record<ShellKind, string> = { dc: 'dc_shell> ', icc2: 'icc2_shell> ', pt: 'pt_shell> ' };
const SHELL_ENGINE: Record<ShellKind, ToolName> = { dc: 'yosys', icc2: 'openroad', pt: 'openroad' };
const MAX_LOG_LINES = 500;

const RUN_COMMAND: Record<Extract<FromWebview, { type: 'run' }>['step'], string> = {
	lint: 'siliconStudio.lint', sim: 'siliconStudio.simulate', synth: 'siliconStudio.synthesize', equiv: 'siliconStudio.equivalence', formal: 'siliconStudio.formal',
	flow: 'siliconStudio.runFlow', verify: 'siliconStudio.verify', export: 'siliconStudio.exportBundle',
};

type Metrics = Record<string, unknown>;

/**
 * The timing_paths.json files the Timing tab (and Flip's /timing) read: post-synthesis STA of the latest passed
 * synthesis, signoff STA of the latest finished place and route. A file may not exist (older runs).
 */
export function timingRuns(store: RunStore): { id: TimingSource['id']; run: RunRecord; file: string; label: string; detail: string }[] {
	const synth = store.latest('synth', r => r.status === 'passed');
	const final = latestPnr(store, r => !!(r.metrics?.stages as Metrics | undefined)?.finish);
	const candidates: [TimingSource['id'], RunRecord | undefined, string, string, string][] = [
		['synth', synth, path.join('outputs', 'sta', 'timing_paths.json'), 'Post-synthesis', 'Synthesized netlist, ideal clocks, no wires'],
		['signoff', final, path.join(PNR_DIR, 'reports', 'timing_paths.json'), 'Signoff', 'After place and route, propagated clocks, extracted parasitics'],
	];
	return candidates.flatMap(([id, run, rel, label, detail]) => run ? [{ id, run, file: path.join(store.runDir(run.id), rel), label, detail }] : []);
}

/** The version number in a tool's version banner ("Icarus Verilog version 13.0 (stable)" -> "13.0"); the banner itself when it has none. */
export function shortVersion(banner: string): string {
	return /\d+\.\d+(?:\.\d+)*(?:[+-][\w.]+)?/.exec(banner)?.[0] ?? banner;
}

function num(m: Metrics | undefined, ...keys: string[]): number | undefined {
	for (const k of keys) {
		const v = m?.[k];
		if (typeof v === 'number' && isFinite(v)) {
			return v;
		}
	}
	return undefined;
}

function readText(file: string): string | undefined {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return undefined;
	}
}

function isObject(v: unknown): v is Record<string, unknown> {
	return !!v && typeof v === 'object' && !Array.isArray(v);
}

/** Objects merge, arrays and scalars replace, null deletes the key. */
export function deepMerge(target: Record<string, unknown>, patch: Record<string, unknown>): Record<string, unknown> {
	for (const [k, v] of Object.entries(patch)) {
		if (v === null) {
			delete target[k];
		} else if (isObject(v) && isObject(target[k])) {
			deepMerge(target[k] as Record<string, unknown>, v);
		} else {
			target[k] = v;
		}
	}
	return target;
}

/** Rewrites the period of the first create_clock in SDC text (or the variable it uses); undefined when there is none. */
export function setSdcPeriod(text: string, periodNs: number): string | undefined {
	const lines = text.split('\n');
	const i = lines.findIndex(l => /^\s*create_clock\b[^#]*-period\s+\S/.test(l));
	if (i < 0) {
		return undefined;
	}
	const value = String(+periodNs.toFixed(6));
	const m = /-period\s+(\$\{?(?<v>\w+)\}?|[\d.]+)/.exec(lines[i]);
	const variable = m?.groups?.v;
	if (variable) {
		const at = lines.findIndex(l => new RegExp(`^\\s*set\\s+${variable}\\s+[\\d.]+\\s*$`).test(l));
		if (at < 0) {
			return undefined;
		}
		lines[at] = lines[at].replace(/[\d.]+(\s*)$/, `${value}$1`);
	} else {
		lines[i] = lines[i].replace(/(-period\s+)[\d.]+/, `$1${value}`);
	}
	return lines.join('\n');
}

const layerCache = new Map<string, { layers: string[]; buffers: string[] }>();

/** Routing layers (tech LEF order) and clock buffer cells of a platform. */
function platformChoices(extensionPath: string, name: string | undefined): { layers: string[]; buffers: string[] } {
	if (!name) {
		return { layers: [], buffers: [] };
	}
	let cached = layerCache.get(name);
	if (!cached) {
		cached = { layers: [], buffers: [] };
		try {
			const p = loadPlatform(extensionPath, name);
			const lef = readText(p.techLef) ?? '';
			cached.layers = [...lef.matchAll(/^\s*LAYER\s+(?<name>\S+)\s*\n\s*TYPE\s+ROUTING\b/gm)].map(m => m.groups!.name);
			const cells = p.lib.flatMap(l => [...(readText(l) ?? '').matchAll(/^\s*cell\s*\(\s*"?(?<name>[\w$]+)"?\s*\)/gm)].map(m => m.groups!.name));
			cached.buffers = [...new Set(cells.filter(c => /clkbuf/i.test(c)))].sort();
		} catch {
			// an invalid platform shows no choices; the flow reports the problem
		}
		layerCache.set(name, cached);
	}
	return cached;
}

/** The cockpit panel (one per window). */
export class Cockpit implements vscode.Disposable {
	private panel: vscode.WebviewPanel | undefined;
	private ready = false;
	private timer: NodeJS.Timeout | undefined;
	private logTimer: NodeJS.Timeout | undefined;
	private log: string[] = [];
	private partial = '';
	private pendingLog: string[] = [];
	private readonly sessions = new Map<ShellKind, ShellSession>();
	private readonly shellStatus: Record<ShellKind, { status: ShellState['status']; detail?: string }> = { dc: { status: 'stopped' }, icc2: { status: 'stopped' }, pt: { status: 'stopped' } };
	private root: string | undefined;
	/** a tab asked for before the page was ready (sent on 'ready') */
	private pendingTab: Extract<ToWebview, { type: 'tab' }> | undefined;
	private readonly timingCache = new Map<string, { mtimeMs: number; model: TimingModel }>();

	constructor(private readonly host: CockpitHost) { }

	dispose(): void {
		clearTimeout(this.timer);
		clearTimeout(this.logTimer);
		this.sessions.forEach(s => s.stop());
		this.panel?.dispose();
	}

	get visible(): boolean {
		return !!this.panel;
	}

	/** Opens (or reveals) the cockpit, optionally on a tab. */
	show(tab?: CockpitTab, shell?: ShellKind): void {
		const media = vscode.Uri.joinPath(this.host.extensionUri, 'media');
		if (!this.panel) {
			this.panel = vscode.window.createWebviewPanel('siliconStudio.cockpit', 'Silicon Studio', vscode.ViewColumn.Active, {
				enableScripts: true,
				retainContextWhenHidden: true,
				localResourceRoots: this.resourceRoots(),
			});
			this.panel.iconPath = vscode.Uri.joinPath(this.host.extensionUri, 'resources', 'chip.svg');
			this.ready = false;
			this.panel.webview.html = page(this.panel.webview, media, 'Silicon Studio', { styles: ['codicons/codicon.css', 'cockpit.css', 'flip.css'], scripts: ['flip.js', 'cockpit.js'], body: '<div id="app"></div>' });
			this.panel.webview.onDidReceiveMessage(msg => this.onMessage(msg as FromWebview).catch(e => this.post({ type: 'error', message: e instanceof UserError ? e.message : `Silicon Studio: ${e.message}` })));
			this.panel.onDidDispose(() => { this.panel = undefined; this.ready = false; });
		}
		this.panel.reveal();
		if (tab) {
			if (this.ready) {
				this.post({ type: 'tab', tab, shell });
			} else {
				this.pendingTab = { type: 'tab', tab, shell };
			}
		}
	}

	private resourceRoots(): vscode.Uri[] {
		const store = this.host.store();
		this.root = store?.project.root;
		return [vscode.Uri.joinPath(this.host.extensionUri, 'media'), ...(store ? [vscode.Uri.file(store.project.stateDir)] : [])];
	}

	private post(message: ToWebview): void {
		if (this.panel && this.ready) {
			this.panel.webview.postMessage(message);
		}
	}

	/** Sends a fresh state soon (coalesces bursts of changes). */
	refresh(): void {
		if (!this.panel) {
			return;
		}
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.sendState(), 150);
	}

	private sendState(): void {
		if (!this.panel) {
			return;
		}
		if (this.root !== this.host.store()?.project.root) {
			this.panel.webview.options = { enableScripts: true, localResourceRoots: this.resourceRoots() };
		}
		this.post({ type: 'state', state: this.state() });
	}

	/** Job output (the Silicon Studio output channel), streamed to the log panel. */
	appendLog(text: string): void {
		const parts = (this.partial + text).split('\n');
		this.partial = parts.pop() ?? '';
		if (!parts.length) {
			return;
		}
		this.log.push(...parts);
		this.log.splice(0, Math.max(0, this.log.length - MAX_LOG_LINES));
		if (!this.panel) {
			return;
		}
		this.pendingLog.push(...parts);
		if (!this.logTimer) {
			this.logTimer = setTimeout(() => {
				this.logTimer = undefined;
				const lines = this.pendingLog.splice(0);
				this.post({ type: 'log', lines });
			}, 200);
		}
	}

	// ---- messages -------------------------------------------------------------------------------

	private async onMessage(msg: FromWebview): Promise<void> {
		switch (msg.type) {
			case 'ready':
				this.ready = true;
				this.sendState();
				if (this.pendingTab) {
					this.post(this.pendingTab);
					this.pendingTab = undefined;
				}
				return;
			case 'run':
				await vscode.commands.executeCommand(RUN_COMMAND[msg.step]);
				return;
			case 'pnr': {
				const command = { run: 'siliconStudio.pnr.run', runTo: 'siliconStudio.pnr.runTo', resume: 'siliconStudio.pnr.resume', explore: 'siliconStudio.pnr.explore' }[msg.action];
				await vscode.commands.executeCommand(command, msg.stage);
				return;
			}
			case 'cancel':
				await vscode.commands.executeCommand('siliconStudio.cancelJob');
				return;
			case 'saveConfig':
				await this.saveConfig(msg.patch);
				if (msg.then) {
					await this.onMessage(msg.then);
				}
				return;
			case 'open':
				await this.open(msg.target, msg.stage, msg.runId);
				return;
			case 'openPath':
				await this.openPath(msg.path, msg.line);
				return;
			case 'formal.ask': {
				const config = this.requireStore().project.config;
				await vscode.commands.executeCommand('siliconStudio.ai.ask', { prompt: '/assert', title: `Write formal properties for ${config.formal?.top ?? config.top}` });
				return;
			}
			case 'acceptGolden':
				await this.acceptGolden();
				return;
			case 'setClockPeriod':
				await this.setClockPeriod(msg.periodNs);
				return;
			case 'shell':
				return this.shellAction(msg.action, msg.shell);
			case 'shell.exec': {
				const session = this.session(msg.shell);
				const result = await session.exec(msg.command);
				this.post({ type: 'shell.result', shell: msg.shell, id: msg.id, command: msg.command, ...result });
				return;
			}
			case 'shell.save':
				await this.saveShellScript(msg.shell, msg.commands);
				return;
			case 'timing.reveal':
				await this.revealInstance(msg.source, msg.instance);
				return;
			case 'timing.ask': {
				const store = this.requireStore();
				const source = this.timingSources(store, new Staleness(store)).find(x => x.id === msg.source);
				const p = source?.[msg.kind === 'hold' ? 'hold' : 'setup'][msg.index];
				if (!source || !p) {
					throw new UserError('That timing path is no longer in the latest results.');
				}
				await vscode.commands.executeCommand('siliconStudio.ai.ask', {
					prompt: 'Explain this critical path and suggest concrete fixes.',
					title: `Explain path ${p.startpoint} → ${p.endpoint}`,
					context: pathText(p, source.label),
				});
				return;
			}
		}
	}

	private requireStore(): RunStore {
		const store = this.host.store();
		if (!store) {
			throw new UserError('No Silicon Studio project is open.');
		}
		return store;
	}

	private async saveConfig(patch: Record<string, unknown>): Promise<void> {
		const store = this.requireStore();
		const file = store.project.configPath;
		const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
		const before = JSON.parse(JSON.stringify(raw)) as ProjectConfig;
		const after = deepMerge(raw, patch) as unknown as ProjectConfig;
		const errors = (config: ProjectConfig) => {
			const project = new Project(store.project.root, { ...config, sources: config.sources ?? [] });
			const kinds: RunKind[] = ['lint', 'synth', ...(config.testbench ? ['sim' as RunKind] : []), ...(config.physical ? ['pnr' as RunKind] : [])];
			return new Set(kinds.flatMap(k => validateProject(project, k)).filter(i => i.severity === 'error').map(i => i.message));
		};
		const old = errors(before);
		const introduced = [...errors(after)].filter(m => !old.has(m));
		if (introduced.length) {
			throw new UserError(`Not saved: ${introduced.join(' ')}`);
		}
		fs.writeFileSync(file, JSON.stringify(after, undefined, '\t') + '\n');
		await this.host.reload();
	}

	private async open(target: OpenTarget, stage?: string, runId?: string): Promise<void> {
		const global: Partial<Record<OpenTarget, string>> = { newProject: 'siliconStudio.newProject', openFolder: 'workbench.action.files.openFolder', setupTools: 'siliconStudio.setupTools', engineStatus: 'siliconStudio.toolStatus' };
		if (global[target]) {
			await vscode.commands.executeCommand(global[target]!);
			return;
		}
		const store = this.requireStore();
		const synth = store.latest('synth', r => r.status === 'passed');
		const commands: Record<OpenTarget, () => Thenable<unknown> | void> = {
			'waveform': () => vscode.commands.executeCommand('siliconStudio.showWaveform', runId),
			'schematic-gate': () => vscode.commands.executeCommand('siliconStudio.showSchematic', runId ?? synth?.id, 'gate'),
			'schematic-logic': () => vscode.commands.executeCommand('siliconStudio.showSchematic', runId ?? synth?.id, 'logic'),
			'schematic-rtl': () => vscode.commands.executeCommand('siliconStudio.showSchematic', runId ?? synth?.id, 'rtl'),
			'netlist': () => vscode.commands.executeCommand('siliconStudio.openNetlist', runId ?? synth?.id),
			'synthReport': () => vscode.commands.executeCommand('siliconStudio.showReport', runId ?? store.latest('synth')?.id),
			'equivLog': () => vscode.commands.executeCommand('siliconStudio.openRunLog', runId ?? store.latest('equiv')?.id),
			'physicalReport': () => vscode.commands.executeCommand('siliconStudio.pnr.report', runId),
			'layout': () => vscode.commands.executeCommand('siliconStudio.pnr.layout', runId, stage),
			'openroadGui': () => vscode.commands.executeCommand('siliconStudio.pnr.gui', runId, stage),
			'revealGds': () => vscode.commands.executeCommand('siliconStudio.pnr.revealGds', runId),
			'config': () => vscode.commands.executeCommand('siliconStudio.openProjectConfig'),
			'runLog': () => vscode.commands.executeCommand('siliconStudio.openRunLog', runId),
			'sdc': () => {
				const sdc = expandEntries(store.project.root, store.project.config.constraints).files[0];
				if (!sdc) {
					throw new UserError('No SDC file in "constraints".');
				}
				return vscode.window.showTextDocument(vscode.Uri.file(path.join(store.project.root, sdc)));
			},
			'engineStatus': () => vscode.commands.executeCommand('siliconStudio.toolStatus'),
			'compareRuns': () => vscode.commands.executeCommand('siliconStudio.compareRuns'),
			'runHistory': () => vscode.commands.executeCommand('siliconStudio.runs.focus'),
			'newProject': () => undefined, 'openFolder': () => undefined, 'setupTools': () => undefined,
		};
		await commands[target]?.();
	}

	/** Opens a file of the project (or one of its runs): text in an editor, anything else with the system. */
	private async openPath(file: string, line?: number): Promise<void> {
		const store = this.requireStore();
		const rel = path.relative(store.project.root, path.resolve(file));
		if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.existsSync(file)) {
			throw new UserError(`Cannot open ${file}: not a file of this project.`);
		}
		if (/\.(html?|png|gds|oas|lyrdb|zip)$/i.test(file)) {
			await vscode.commands.executeCommand(/\.html?$/i.test(file) ? 'vscode.open' : 'revealFileInOS', vscode.Uri.file(file));
		} else {
			const at = line && line > 0 ? new vscode.Range(line - 1, 0, line - 1, 0) : undefined;
			await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true, selection: at });
		}
	}

	/** Opens the netlist a timing source analysed at the instance's declaration. */
	private async revealInstance(id: TimingSource['id'], instance: string): Promise<void> {
		const store = this.requireStore();
		const source = this.timingSources(store, new Staleness(store)).find(x => x.id === id);
		const dir = source && store.runDir(source.runId);
		const file = dir && (id === 'synth' ? path.join(dir, 'outputs', 'netlist.v') : path.join(dir, PNR_DIR, '6_final.v'));
		const text = file && readText(file);
		if (!file || text === undefined) {
			throw new UserError('The netlist of that timing run is missing.');
		}
		const lines = text.split('\n');
		const name = instance.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
		const line = lines.findIndex(l => new RegExp(`\\s\\\\?${name}\\s*\\(`).test(l));
		if (line < 0) {
			throw new UserError(`Instance ${instance} is not in ${path.basename(file)}.`);
		}
		const col = lines[line].indexOf(instance);
		await vscode.window.showTextDocument(vscode.Uri.file(file), { selection: new vscode.Range(line, col, line, col + instance.length), viewColumn: vscode.ViewColumn.Beside, preview: true });
	}

	private async acceptGolden(): Promise<void> {
		const store = this.requireStore();
		const tb = store.project.config.testbench;
		const sim = store.latest('sim', r => r.status !== 'error' && r.status !== 'cancelled');
		if (!tb || !sim) {
			throw new UserError('Run the simulation first: its output becomes the expected output.');
		}
		const lines = this.simLines(store, sim);
		if (!lines.length) {
			throw new UserError('The last simulation printed nothing to compare against.');
		}
		const firstTb = testbenchSources(store.project.root, store.project.config)[0];
		const rel = tb.expectedOutput ?? path.posix.join(firstTb ? path.posix.dirname(firstTb) : 'tb', `${tb.top}.expected`);
		const file = path.resolve(store.project.root, rel);
		if (path.relative(store.project.root, file).startsWith('..')) {
			throw new UserError(`testbench.expectedOutput "${rel}" is outside the project folder.`);
		}
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, lines.join('\n') + '\n');
		if (!tb.expectedOutput) {
			await this.saveConfig({ testbench: { expectedOutput: rel } });
		}
		this.post({ type: 'toast', message: `Saved ${lines.length} line${lines.length === 1 ? '' : 's'} to ${rel}; the next simulation is checked against it.` });
	}

	private async setClockPeriod(periodNs: number): Promise<void> {
		const store = this.requireStore();
		if (!(typeof periodNs === 'number' && isFinite(periodNs) && periodNs > 0 && periodNs < 1e6)) {
			throw new UserError('The clock period must be a positive number of nanoseconds.');
		}
		for (const f of expandEntries(store.project.root, store.project.config.constraints).files) {
			const file = path.join(store.project.root, f);
			const updated = setSdcPeriod(fs.readFileSync(file, 'utf8'), periodNs);
			if (updated !== undefined) {
				fs.writeFileSync(file, updated);
				this.post({ type: 'toast', message: `Clock period set to ${periodNs} ns in ${f}.` });
				this.refresh();
				return;
			}
		}
		const top = store.project.config.top || 'design';
		const rel = `constraints/${top}.sdc`;
		const file = path.join(store.project.root, rel);
		if (fs.existsSync(file)) {
			throw new UserError(`${rel} has no create_clock with a numeric -period; edit it directly.`);
		}
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, `# Created by Silicon Studio: check that "clk" is the clock port of ${top}.\ncreate_clock -name clk -period ${periodNs} [get_ports clk]\n`);
		await this.saveConfig({ constraints: [...(store.project.config.constraints ?? []), rel] });
		this.post({ type: 'toast', message: `Created ${rel} with a ${periodNs} ns clock on port clk.` });
	}

	// ---- shells ---------------------------------------------------------------------------------

	private session(kind: ShellKind): ShellSession {
		let s = this.sessions.get(kind);
		if (!s) {
			s = new ShellSession(() => this.host.shellLaunch(kind), (status, detail) => {
				this.shellStatus[kind] = { status, detail };
				// The detail line shows the engine; after an exit, why the shell stopped.
				this.post({ type: 'shell.status', shell: kind, status, detail: status === 'stopped' && detail ? `${detail} · ${this.shellDetail(kind)}` : this.shellDetail(kind) });
			});
			this.sessions.set(kind, s);
		}
		return s;
	}

	private async shellAction(action: 'start' | 'stop' | 'restart', kind: ShellKind): Promise<void> {
		const s = this.session(kind);
		if (action !== 'start') {
			s.stop();
			if (action === 'stop') {
				return;
			}
			await new Promise(r => setTimeout(r, 300));
		}
		const banner = await s.start();
		if (banner.output) {
			this.post({ type: 'shell.result', shell: kind, id: `start-${Date.now()}`, command: '', ...banner });
		}
	}

	/** Runs a command in a GUI shell on behalf of the extension (e.g. "Run Tcl Script in Shell…"); the transcript shows it. */
	async runInShell(kind: ShellKind, command: string): Promise<void> {
		this.show('shells', kind);
		const id = `ext-${Date.now()}`;
		const result = await this.session(kind).exec(command);
		this.post({ type: 'shell.result', shell: kind, id, command, ...result });
	}

	/** Shells are tied to a project folder: restart them when the project changes. */
	projectChanged(): void {
		this.sessions.forEach(s => s.stop());
		this.refresh();
	}

	/** The engine a shell runs on ("Yosys 0.70+post"), or why it cannot start. */
	private shellDetail(kind: ShellKind): string {
		const engine = this.host.tools()?.[SHELL_ENGINE[kind]];
		return engine?.mode === 'native'
			? `${SHELL_ENGINE[kind] === 'yosys' ? 'Yosys' : 'OpenROAD'} ${shortVersion(engine.version)}`
			: `needs a native ${SHELL_ENGINE[kind]} installation${engine ? ` (${engine.detail})` : ''}`;
	}

	private async saveShellScript(kind: ShellKind, commands: string[]): Promise<void> {
		const store = this.requireStore();
		const file = path.join(store.project.root, 'scripts', `${kind}_session.tcl`);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const name = { dc: 'DC Shell', icc2: 'ICC2 Shell', pt: 'PrimeTime Shell' }[kind];
		fs.writeFileSync(file, `# ${name} session saved by the Silicon Studio cockpit (${new Date().toISOString()}).\n# Run it again with "Silicon Studio: Run Tcl Script in Shell…".\n${commands.join('\n')}\n`);
		await vscode.window.showTextDocument(vscode.Uri.file(file));
	}

	// ---- state ----------------------------------------------------------------------------------

	private simLines(store: RunStore, run: RunRecord): string[] {
		const dir = store.runDir(run.id);
		const text = readText(path.join(dir, 'outputs', 'console.txt'));
		return text !== undefined ? text.split('\n').filter(Boolean) : simulationOutput(readText(path.join(dir, 'logs', 'vvp.log')) ?? '');
	}

	private state(): CockpitState {
		const tools = this.host.tools();
		const toolStates: ToolState[] = [
			...Object.values(tools ?? {}).map(t => ({ name: t.name, mode: t.mode, version: shortVersion(t.version), detail: `${t.version}${t.version ? ' · ' : ''}${t.detail}` })),
			...this.host.extraTools(),
		];
		const shells = {} as Record<ShellKind, ShellState>;
		for (const kind of Object.keys(SHELL_PROMPT) as ShellKind[]) {
			shells[kind] = { available: tools?.[SHELL_ENGINE[kind]]?.mode === 'native', detail: this.shellDetail(kind), status: this.shellStatus[kind].status, prompt: SHELL_PROMPT[kind] };
		}
		const running = this.host.running();
		const base: CockpitState = {
			hasProject: false,
			tools: toolStates,
			running: running ? { kind: running.kind as StepKind, title: running.title, startedAt: running.startedAt } : undefined,
			log: this.log.slice(),
			runs: {},
			shells,
			shellContext: { root: '', top: '', rtlFiles: [], sdcFiles: [], exportsDir: '' },
			physicalEngines: this.host.physicalEngines(),
		};
		const store = this.host.store();
		if (!store) {
			return base;
		}
		try {
			return { ...base, ...this.projectState(store) };
		} catch (e) {
			return { ...base, hasProject: true, log: [...base.log, `[cockpit] ${e.message}`] };
		}
	}

	private projectState(store: RunStore): Partial<CockpitState> {
		const { root, config } = store.project;
		const raw = (() => {
			try {
				return JSON.parse(fs.readFileSync(store.project.configPath, 'utf8'));
			} catch {
				return config;
			}
		})();
		const rtlFiles = rtlSources(root, config);
		const tbFiles = testbenchSources(root, config);
		const sdcFiles = expandEntries(root, config.constraints).files;
		const clock = sdcClock(root, config);
		const choices = platformChoices(this.host.extensionPath, config.physical?.platform);
		const staleness = new Staleness(store);
		const summary = (r: RunRecord | undefined): RunSummary | undefined => r && {
			id: r.id, status: r.status, summary: r.summary, startedAt: r.startedAt, durationMs: r.durationMs, stale: staleness.isStale(r), notes: r.notes,
		};
		const kinds: StepKind[] = ['lint', 'sim', 'synth', 'equiv', 'verify', 'formal'];
		const runs: CockpitState['runs'] = {};
		for (const k of kinds) {
			runs[k] = summary(store.latest(k));
		}
		const pnr = latestPnr(store);
		runs.pnr = summary(pnr);

		const state: Partial<CockpitState> = {
			hasProject: true,
			project: {
				name: config.name, top: config.top, root, modules: declaredModules(store.project), platforms: listPlatforms(this.host.extensionPath),
				config: raw, clockPeriodNs: clock.periodPs !== undefined ? clock.periodPs / 1000 : undefined,
				rtlFiles, tbFiles, sdcFiles, routingLayers: choices.layers, ctsBuffers: choices.buffers,
			},
			runs,
		};

		const sim = store.latest('sim');
		if (sim) {
			const m = sim.metrics ?? {};
			state.sim = {
				lines: this.simLines(store, sim),
				endTime: m.endTime as string | undefined,
				hasWaveform: !!m.waveform,
				golden: m.golden as NonNullable<CockpitState['sim']>['golden'],
			};
		}

		const synth = store.latest('synth');
		if (synth?.status === 'passed') {
			const m = (synth.metrics ?? {}) as Record<string, any>;
			const mapped = m.mapped as ReturnType<typeof statTotals>;
			const generic = m.generic as ReturnType<typeof statTotals>;
			const area = areaByType(readText(path.join(store.runDir(synth.id), 'outputs', 'stat.txt')));
			const byType = (mapped ?? generic)?.cellsByType ?? {};
			state.synth = {
				platform: m.platform, liberty: m.liberty, cells: mapped?.cells, area: mapped?.area, sequentialArea: mapped?.sequentialArea,
				genericCells: generic?.cells, wires: (mapped ?? generic)?.wires, rtlCells: (m.rtl as ReturnType<typeof statTotals>)?.cells,
				cellTypes: Object.entries(byType).sort((a, b) => b[1] - a[1]).map(([type, count]) => ({ type, count, area: area[type] })),
				flatten: m.flatten !== false, abc: m.abc !== false, abcGoal: m.abcGoal === 'area' ? 'area' : 'timing',
			};
		}

		const synthOk = store.latest('synth', r => r.status === 'passed');
		const netlist = synthOk && path.join(store.runDir(synthOk.id), 'outputs', 'netlist.v');
		const final = latestPnr(store, r => !!(r.metrics?.stages as Metrics | undefined)?.finish);
		const finalDir = final && path.join(store.runDir(final.id), PNR_DIR);
		const existing = (f: string) => finalDir && fs.existsSync(path.join(finalDir, f)) ? path.join(finalDir, f) : undefined;
		state.shellContext = {
			root, top: config.top, platform: config.physical?.platform,
			rtlFiles: rtlFiles.map(f => path.join(root, f)), sdcFiles: sdcFiles.map(f => path.join(root, f)),
			netlist: netlist && fs.existsSync(netlist) ? netlist : undefined,
			final: final ? { v: existing('6_final.v'), sdc: existing('6_final.sdc'), spef: existing('6_final.spef'), odb: existing('6_final.odb'), def: existing('6_final.def') } : undefined,
			exportsDir: path.join(root, 'exports'),
		};

		if (pnr && this.panel) {
			const dir = path.join(store.runDir(pnr.id), PNR_DIR);
			const st = (pnr.metrics?.stages ?? {}) as Record<string, Metrics & { status?: string }>;
			const webview = this.panel.webview;
			state.pnr = {
				id: pnr.id,
				scenario: pnr.metrics?.scenario as string | undefined,
				engine: (pnr.metrics?.engine as string | undefined) ?? 'builtin',
				stages: PNR_STAGES.map(stage => ({
					stage,
					label: PNR_LABEL[stage],
					status: st[stage] ? (st[stage].status === 'failed' ? 'failed' : st[stage].status === 'reused' ? 'reused' : 'passed') : 'not run',
					headline: st[stage] ? stageHeadline(stage, st[stage] as Record<string, number | string | null | undefined>) : '',
					hasCheckpoint: fs.existsSync(path.join(dir, PNR_CHECKPOINT[stage])),
				})),
				images: images(store, pnr).map(i => ({ stage: i.stage, label: i.label, src: webview.asWebviewUri(vscode.Uri.file(i.file)).toString() })),
				gds: fs.existsSync(path.join(dir, '6_final.gds')) ? path.join(dir, '6_final.gds') : undefined,
				oas: fs.existsSync(path.join(dir, '6_final.oas')) ? path.join(dir, '6_final.oas') : undefined,
			};
		}
		if (final) {
			state.signoff = this.signoff(store, final);
		}

		const verify = store.latest('verify');
		if (verify) {
			state.verify = { id: verify.id, status: verify.status, summary: verify.summary, checks: (verify.metrics?.checks as VerifyCheck[] | undefined) ?? [] };
		}
		const formal = store.latest('formal');
		const fm = formal?.metrics?.formal as Record<string, any> | undefined;
		if (formal && fm) {
			const runInputs = path.join(store.runDir(formal.id), 'inputs');
			state.formal = {
				id: formal.id, status: formal.status, summary: formal.summary, result: fm.result, mode: fm.mode, depth: fm.depth, top: fm.top ?? config.top,
				steps: fm.steps, assertions: fm.assertions ?? 0, hasCex: !!fm.cex && fs.existsSync(path.join(store.runDir(formal.id), fm.cex)),
				failed: ((fm.failed ?? []) as { file?: string; line?: number; expr?: string }[]).map(x => ({
					...x, path: x.file ? [path.join(root, x.file), path.join(runInputs, x.file)].find(p => fs.existsSync(p)) : undefined,
				})),
			};
		}
		const timing = this.timingSources(store, staleness);
		if (timing.length) {
			state.timing = { sources: timing };
		}
		return state;
	}

	/** Post-synthesis STA of the latest passed synthesis and signoff STA of the latest finished place and route. */
	private timingSources(store: RunStore, staleness: Staleness): TimingSource[] {
		const sources: TimingSource[] = [];
		for (const { id, run, file, label, detail } of timingRuns(store)) {
			const model = this.timingModel(file);
			if (model) {
				sources.push({ ...model, id, label, detail, runId: run.id, startedAt: run.startedAt, durationMs: run.durationMs, stale: staleness.isStale(run) });
			}
		}
		return sources;
	}

	/** timing_paths.json parsed once per file version; undefined when missing or unreadable. */
	private timingModel(file: string): TimingModel | undefined {
		try {
			const mtimeMs = fs.statSync(file).mtimeMs;
			const cached = this.timingCache.get(file);
			if (cached?.mtimeMs === mtimeMs) {
				return cached.model;
			}
			const model = parseTiming(fs.readFileSync(file, 'utf8'));
			this.timingCache.set(file, { mtimeMs, model });
			return model;
		} catch {
			return undefined;
		}
	}

	private signoff(store: RunStore, run: RunRecord): CockpitState['signoff'] {
		const st = (run.metrics?.stages ?? {}) as Record<PnrStage, Metrics>;
		const fin = st.finish;
		const route = st.route;
		const reportsDir = path.join(store.runDir(run.id), PNR_DIR, 'reports');
		const reports = [
			['Timing, power and area (finish.rpt)', 'finish.rpt'],
			['Interactive timing report (HTML)', '6_final_timing.html'],
			['IR drop (PDNSim)', 'finish_ir_drop.rpt'],
			['Power with simulation activity', 'finish_power_vcd.rpt'],
			['Routing DRC (TritonRoute)', '6_route_drc.rpt'],
			['Antenna check', '6_route_antennas.rpt'],
		].filter(([, f]) => fs.existsSync(path.join(reportsDir, f))).map(([label, f]) => ({ label, path: path.join(reportsDir, f) }));
		const vcdTotal = num(fin, 'power_vcd_total_mw');
		const pnrOpts = (run.metrics?.pnr ?? {}) as { vcdScope?: string; vcdRun?: string };
		const clock = sdcClock(path.join(store.runDir(run.id), 'inputs'), store.sourceOf(run).config);
		return {
			timing: {
				periodNs: clock.periodPs !== undefined ? clock.periodPs / 1000 : undefined,
				setupWsNs: num(fin, 'setup_ws_ns'), setupTnsNs: num(fin, 'setup_tns_ns'), holdWsNs: num(fin, 'hold_ws_ns'), holdTnsNs: num(fin, 'hold_tns_ns'),
				setupViolations: num(fin, 'setup_violations'), holdViolations: num(fin, 'hold_violations'), fmaxMhz: num(fin, 'fmax_mhz'), clockSkewNs: num(fin, 'clock_skew_setup_ns'),
			},
			power: {
				totalMw: num(fin, 'power_total_mw'), internalMw: num(fin, 'power_internal_mw'), switchingMw: num(fin, 'power_switching_mw'), leakageMw: num(fin, 'power_leakage_mw'),
				vcd: vcdTotal === undefined ? undefined : {
					totalMw: vcdTotal, internalMw: num(fin, 'power_vcd_internal_mw'), switchingMw: num(fin, 'power_vcd_switching_mw'), leakageMw: num(fin, 'power_vcd_leakage_mw'),
					source: `simulation ${pnrOpts.vcdRun ?? ''}${pnrOpts.vcdScope ? ` (${pnrOpts.vcdScope})` : ''}`.trim(),
				},
			},
			irDrop: {
				supplyV: num(fin, 'supply_voltage_v'), vddWorstMv: num(fin, 'ir_drop_vdd_worst_mv'), vddAvgMv: num(fin, 'ir_drop_vdd_avg_mv'),
				vddWorstPct: num(fin, 'ir_drop_vdd_worst_pct'), vssWorstMv: num(fin, 'ir_drop_vss_worst_mv'),
			},
			area: {
				dieWidthUm: num(fin, 'die_width_um'), dieHeightUm: num(fin, 'die_height_um'), dieAreaUm2: num(fin, 'die_area_um2'), coreAreaUm2: num(fin, 'core_area_um2'),
				cellAreaUm2: num(fin, 'cell_area_um2'), utilizationPct: num(fin, 'utilization_pct'), instances: num(fin, 'instance_count'),
			},
			routing: { drc: num(route, 'drc_violations'), antenna: num(route, 'antenna_violations'), wirelengthUm: num(route, 'wirelength_um'), vias: num(route, 'vias', 'via_count') },
			reports,
		};
	}
}

