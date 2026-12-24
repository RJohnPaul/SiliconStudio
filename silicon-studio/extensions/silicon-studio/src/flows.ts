/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — the EDA flows: lint, simulation, Yosys synthesis, equivalence, reproduction.
 *  Every run executes against an immutable snapshot of its inputs (see RunStore.create).
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { toolPath } from './wsl';
import { applySeverityOverrides, parseIverilogLog, parseOpenroadLog, parseVerilatorLog, parseVvpLog, parseYosysLog, ToolMessage } from './diagnostics';
import { comparableDigest, exec, ExecResult, RunContext, RunRecord, RunSource, RunStore, sha256File, ToolInfo, ToolName, Tools, valueDigest } from './engine';
import { detectOrfs, importOrfsResults, ORFS_DOCKER_FLOW_DIR, ORFS_DOCKER_IMAGE, ORFS_STAGE_TARGETS, orfsConfigMk, orfsPlan } from './orfs';
import { assertExpr, cexScript, failingAsserts, fixCexVcd, formalScript, FormalScriptOptions, parseFormalLog } from './formal';
import { loadPlatform, physicalSynthScript, PlatformInfo } from './physicalSynth';
import { ClockOverride, CONFIG_FILE, expandEntries, FloorplanSettings, FORMAL_DEPTH, formalSources, includeDirs, inputFiles, Project, ProjectConfig, rtlSources, RunKind, SignalForce, testbenchSources, toPosix, unsafeYosysCommand, validateProject } from './project';

export class UserError extends Error { }
class Cancelled extends Error { }

export const NETLIST_INPUT = '.silicon-netlist.v';
const RTL_JSON_INPUT = '.silicon-rtl.json';
const RESET_PORT = /^(a?rst|a?reset)(_?n|_b)?$|^n_?(rst|reset)$/i;
const CLOCKS_GOLD = 'clocks_gold.json';
const CLOCKS_GATE = 'clocks_gate.json';
// Zero-count summaries ("0 failed", "errors: 0") are not failures; "FAIL: 0 != 1" and "vector 0 MISMATCH" are.
const ZERO_FAILURES = /\b0\s+(fail(ed|ures?|s)?|mismatches|errors?)\b|\b(failures?|fails|mismatch(es)?|errors?)\s*[:=]\s*0\b/gi;

/** The first simulation log line that reports a failure, if any. */
export function failureLine(log: string): string | undefined {
	return log.split('\n').find(l => /\b(FAIL(ED|URES?|S)?|MISMATCH(ES)?)\b/i.test(l.replace(ZERO_FAILURES, '')));
}
/** Simulator messages that are not the testbench's own output. */
const SIM_CHATTER = /^(VCD|FST|LXT2?) (info|warning):|: \$(finish|stop) called at /;

/** What the testbench printed ($display, $monitor, ...), without simulator chatter. */
export function simulationOutput(log: string): string[] {
	return log.split('\n').map(l => l.replace(/\s+$/, '')).filter(l => l && !SIM_CHATTER.test(l));
}

export interface GoldenComparison {
	file: string;
	matched: boolean;
	expected: number;
	compared: number;
	firstDifference?: { line: number; expected: string; actual: string };
}

/** Compares output lines with an expected-output file, line by line (trailing spaces and blank lines ignored). */
export function compareGolden(file: string, expectedText: string, actual: string[]): GoldenComparison {
	const expected = expectedText.split('\n').map(l => l.replace(/\s+$/, '')).filter(Boolean);
	const n = Math.max(expected.length, actual.length);
	for (let i = 0; i < n; i++) {
		if (expected[i] !== actual[i]) {
			return { file, matched: false, expected: expected.length, compared: i, firstDifference: { line: i + 1, expected: expected[i] ?? '(end of expected output)', actual: actual[i] ?? '(no more output)' } };
		}
	}
	return { file, matched: true, expected: expected.length, compared: n };
}

export interface VerifyResult {
	name: string;
	engine: string;
	status: 'passed' | 'failed' | 'unavailable' | 'error' | 'not run';
	summary: string;
	details?: { rule: string; count: number; description?: string }[];
	report?: string;
}

const XML_ENTITY: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };
const xmlText = (s: string) => s.replace(/&(lt|gt|amp|quot|apos);/g, e => XML_ENTITY[e]).trim();

/** Violations per rule of a KLayout report database (.lyrdb): items' categories (quoted when they contain a dot), summed multiplicity. */
export function parseLyrdb(xml: string): { total: number; details: { rule: string; count: number; description?: string }[] } {
	const unquote = (s: string) => xmlText(s).replace(/^'(.*)'$/, '$1');
	const descriptions = new Map([...xml.matchAll(/<category>\s*<name>([^<]*)<\/name>\s*<description>([^<]*)<\/description>/g)].map(m => [unquote(m[1]), xmlText(m[2])]));
	const counts = new Map<string, number>();
	for (const item of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
		const rule = unquote(/<category>([^<]*)<\/category>/.exec(item[1])?.[1] ?? '?');
		const multiplicity = parseInt(/<multiplicity>(\d+)<\/multiplicity>/.exec(item[1])?.[1] ?? '1', 10);
		counts.set(rule, (counts.get(rule) ?? 0) + multiplicity);
	}
	const details = [...counts].sort((a, b) => b[1] - a[1]).map(([rule, count]) => ({ rule, count, description: descriptions.get(rule) }));
	return { total: details.reduce((n, d) => n + d.count, 0), details };
}

/** Number of rules (top-level categories) a KLayout report database lists. */
function parseLyrdbRules(xml: string): number {
	return (/<categories>([\s\S]*)<\/categories>\s*<cells>/.exec(xml)?.[1].match(/<category>\s*<name>/g) ?? []).length;
}

function readText(file: string): string | undefined {
	try {
		return fs.readFileSync(file, 'utf8');
	} catch {
		return undefined;
	}
}

/** The sky130A PDK (open_pdks / volare layout) for Magic and Netgen: siliconStudio.pdk.root, $PDK_ROOT, ~/.silicon-studio/pdks, ~/.volare. */
export function sky130Pdk(): { root: string; magicrc: string; netgenSetup: string; cellSpice: string } | undefined {
	const configured = vscode.workspace.getConfiguration('siliconStudio').get<string>('pdk.root', '');
	const roots = [configured, process.env.PDK_ROOT ?? '', path.join(os.homedir(), '.silicon-studio', 'pdks'), path.join(os.homedir(), '.volare')].filter(Boolean).map(r => r.replace(/^~(?=\/|$)/, os.homedir()));
	for (const root of roots) {
		const pdk = {
			root,
			magicrc: path.join(root, 'sky130A', 'libs.tech', 'magic', 'sky130A.magicrc'),
			netgenSetup: path.join(root, 'sky130A', 'libs.tech', 'netgen', 'sky130A_setup.tcl'),
			cellSpice: path.join(root, 'sky130A', 'libs.ref', 'sky130_fd_sc_hd', 'spice', 'sky130_fd_sc_hd.spice'),
		};
		if (fs.existsSync(pdk.magicrc) && fs.existsSync(pdk.netgenSetup) && fs.existsSync(pdk.cellSpice)) {
			return pdk;
		}
	}
	return undefined;
}

/** Compiled simulator images embed heap addresses and absolute paths; they are not engineering outputs. */
const NOT_COMPARED = /\.vvp$|\/config\.tcl$/;

/** Physical implementation stages in order (PRD 6.2 stages 3-8), each leaving an OpenROAD checkpoint. */
export const PNR_STAGES = ['floorplan', 'pdn', 'place', 'cts', 'route', 'finish'] as const;
export type PnrStage = typeof PNR_STAGES[number];
export const PNR_CHECKPOINT: Record<PnrStage, string> = {
	floorplan: '2_floorplan.odb', pdn: '3_pdn.odb', place: '4_place.odb', cts: '5_cts.odb', route: '6_route.odb', finish: '6_final.odb',
};
export const PNR_DIR = 'outputs/pnr';
const PLATFORM_INPUT = '.silicon-platform';
/** Where physical verification keeps the place-and-route results it checks (inside its input snapshot). */
const PNR_INPUT = '.silicon-pnr';
/** The simulation VCD a place-and-route run uses for activity-based signoff power. */
const ACTIVITY_INPUT = '.silicon-activity.vcd';
const MAX_ACTIVITY_BYTES = 64 * 1024 * 1024;

export interface PnrOptions {
	stopAfter?: PnrStage;
	fromStage?: PnrStage;
	/** A previous place-and-route run whose checkpoints feed fromStage. */
	fromRun?: RunRecord;
	scenario?: string;
	/** Instance path of the design in the simulation VCD (activity-based power) and the simulation run it came from. */
	vcdScope?: string;
	vcdRun?: string;
}

/** The instance name of `top` in a testbench (Verilog source, comments removed), e.g. "uut". */
export function instanceOf(top: string, testbench: string): string | undefined {
	const text = testbench.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
	const re = new RegExp(`(?:^|[\\s;])${top.replace(/\$/g, '\\$')}\\s*(?:#\\s*\\((?:[^()]|\\([^()]*\\))*\\)\\s*)?([A-Za-z_][\\w$]*)\\s*\\(`);
	return re.exec(text)?.[1];
}

/** The floorplan used by a run: the physical section, overridden by the named (or active) scenario. */
export function effectiveFloorplan(config: ProjectConfig, scenario?: string): FloorplanSettings & { scenario?: string } {
	const p = config.physical!;
	const name = scenario ?? p.activeScenario;
	const s = p.scenarios?.find(x => x.name === name);
	if (name && !s) {
		throw new UserError(`Unknown floorplan scenario "${name}"`);
	}
	const { scenarios: _s, activeScenario: _a, platform: _p, minRoutingLayer: _min, maxRoutingLayer: _max, ctsBuffer: _c, ...base } = p;
	return { ...base, ...(s ?? {}), scenario: s?.name };
}

/** Tcl literal for config.tcl: numbers bare, strings and lists braced (inputs are validated to contain no braces). */
function tcl(value: unknown, tool: ToolInfo): string {
	if (typeof value === 'number') {
		return String(value);
	}
	if (Array.isArray(value)) {
		return `{${value.map(v => tcl(v, tool)).join(' ')}}`;
	}
	const str = toolPath(tool, String(value ?? ''));
	if (/[{}\\]/.test(str)) {
		throw new UserError(`Unsupported character in "${str}" (braces and backslashes are not allowed in physical settings or paths)`);
	}
	return `{${str}}`;
}

/** The first create_clock period in the SDC files (comments ignored, simple "set var value" resolved). */
export function sdcClock(inputsDir: string, config: ProjectConfig): { periodPs?: number; hasClock: boolean } {
	let hasClock = false;
	for (const file of expandEntries(inputsDir, config.constraints).files) {
		const text = fs.readFileSync(path.join(inputsDir, file), 'utf8').replace(/^\s*#.*$/gm, '').replace(/;\s*#.*$/gm, '');
		const vars = new Map([...text.matchAll(/^\s*set\s+(\w+)\s+([\d.]+)\s*$/gm)].map(m => [m[1], m[2]]));
		for (const m of text.matchAll(/create_clock\b[^\n]*?-period\s+(\$\{?(\w+)\}?|[\d.]+)/g)) {
			hasClock = true;
			const value = m[2] ? vars.get(m[2]) : m[1];
			if (value !== undefined && isFinite(parseFloat(value))) {
				return { periodPs: Math.round(parseFloat(value) * 1000), hasClock };
			}
		}
		hasClock ||= /create_clock\b/.test(text);
	}
	return { hasClock };
}

/** Identifies the physical settings a place-and-route run used; '' selects the base settings (no scenario). */
export function physicalDigest(config: ProjectConfig, scenario: string): string {
	const p = config.physical!;
	return valueDigest({ platform: p.platform, floorplan: effectiveFloorplan(config, scenario), minRoutingLayer: p.minRoutingLayer, maxRoutingLayer: p.maxRoutingLayer, ctsBuffer: p.ctsBuffer });
}

/** Which flow stage a report or image file belongs to ("6_route_drc.rpt" -> route, "place_congestion.png" -> place). */
function stageOfFile(file: string): PnrStage | undefined {
	if (/^6_(route|grt)/.test(file)) {
		return 'route';
	}
	if (/^6_final/.test(file)) {
		return 'finish';
	}
	return PNR_STAGES.find(st => file.startsWith(`${st}.`) || file.startsWith(`${st}_`));
}

/** Where OpenROAD-flow-scripts is and how it runs (siliconStudio.orfs.* settings), and whether it can run now. */
export function orfsSetup(tools: Record<ToolName, ToolInfo> | undefined): { ok: boolean; detail: string; mode: 'local' | 'docker'; flowDir: string; image: string; version?: string } {
	const config = vscode.workspace.getConfiguration('siliconStudio');
	const mode = config.get<'local' | 'docker'>('orfs.mode', 'local');
	const image = config.get<string>('orfs.dockerImage', '') || ORFS_DOCKER_IMAGE;
	if (mode === 'docker') {
		const docker = tools?.docker;
		return { ok: docker?.mode === 'native', detail: docker?.mode === 'native' ? `Docker image ${image}` : `docker is not installed (${INSTALL_HINT.docker})`, mode, flowDir: ORFS_DOCKER_FLOW_DIR, image };
	}
	const flowDir = (config.get<string>('orfs.flowDir', '') || path.join(os.homedir(), '.silicon-studio', 'tools', 'OpenROAD-flow-scripts', 'flow')).replace(/^~(?=\/|$)/, os.homedir());
	const found = detectOrfs(flowDir);
	const missing = [!found.ok && found.detail, tools?.make.mode !== 'native' && `GNU make is not installed (${INSTALL_HINT.make})`, tools?.openroad.mode !== 'native' && 'openroad is not installed'].filter(Boolean);
	return { ok: !missing.length, detail: missing.length ? missing.join('; ') : `${flowDir}${found.version ? ` (commit ${found.version.slice(0, 7)})` : ''}`, mode, flowDir, image, version: found.version };
}

export interface FlowHost {
	readonly extensionPath: string;
	readonly tools: Tools;
	readonly output: Pick<vscode.OutputChannel, 'append' | 'appendLine'>;
	publish(project: Project, ctx: RunContext, messages: ToolMessage[]): void;
}

const REQUIRED: Record<RunKind, ToolName[]> = { lint: [], sim: ['iverilog', 'vvp'], synth: ['yosys'], equiv: ['yosys'], pnr: ['openroad'], verify: [], formal: ['yosys'] };
const INSTALL_HINT: Record<ToolName, string> = {
	yosys: 'install Yosys (https://yosyshq.net/yosys/download.html, e.g. "brew install yosys") or set siliconStudio.yosys.engine to "wasm"',
	iverilog: 'install Icarus Verilog (e.g. "brew install icarus-verilog")',
	vvp: 'install Icarus Verilog (e.g. "brew install icarus-verilog")',
	verilator: 'install Verilator (e.g. "brew install verilator")',
	openroad: 'install OpenROAD (https://openroad.org; see SILICON_STUDIO.md) or set siliconStudio.tools.openroadPath',
	klayout: 'run "Silicon Studio: Set Up GDSII Export (KLayout)" or set siliconStudio.tools.klayoutPython',
	klayoutApp: 'install the KLayout executable (see process-setup.md) or set siliconStudio.tools.klayoutPath',
	magic: 'install Magic (http://opencircuitdesign.com/magic; see process-setup.md) or set siliconStudio.tools.magicPath',
	netgen: 'install Netgen (http://opencircuitdesign.com/netgen; see process-setup.md) or set siliconStudio.tools.netgenPath',
	make: 'install GNU make 4 ("brew install make") or set siliconStudio.tools.makePath',
	docker: 'install and start Docker Desktop, or set siliconStudio.tools.dockerPath',
};

/** Extra top module that applies the waveform viewer's value changes to the testbench with force/release (absolute times in ns). */
export function stimulusModule(forces: readonly SignalForce[], clocks: readonly ClockOverride[]): string | undefined {
	if (!forces.length && !clocks.length) {
		return undefined;
	}
	const ns = (v: number) => String(+v.toFixed(6));
	const lines = ['// Added by Silicon Studio: value changes made in the waveform viewer (silicon.json testbench.forces / testbench.clocks).', '`timescale 1ns/1ps', 'module silicon_stimulus;'];
	clocks.forEach((c, i) => lines.push(`  reg ss_clk${i} = 1'b0;`, `  always #${ns(c.periodNs / 2)} ss_clk${i} = ~ss_clk${i};`, `  initial force ${c.signal} = ss_clk${i};`));
	for (const f of [...forces].sort((a, b) => a.atNs - b.atNs)) {
		lines.push(f.value === 'release' ? `  initial #${ns(f.atNs)} release ${f.signal};` : `  initial #${ns(f.atNs)} force ${f.signal} = ${f.value};`);
	}
	lines.push('endmodule', '');
	return lines.join('\n');
}

function quote(arg: string): string {
	return /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;
}

function defineArgs(config: ProjectConfig): string[] {
	return Object.entries(config.defines ?? {}).filter(([, v]) => v !== false).map(([k, v]) => v === true ? `-D${k}` : `-D${k}=${v}`);
}

function yosysRead(config: ProjectConfig, files: string[], incs: string[]): string[] {
	const read = ['read_verilog', '-sv', ...defineArgs(config), ...incs.map(d => `-Iinputs/${d}`), ...files.map(f => `inputs/${f}`)];
	const lines = [read.map(quote).join(' ')];
	for (const [name, value] of Object.entries(config.parameters ?? {})) {
		lines.push(`chparam -set ${name} ${value} ${config.top}`);
	}
	return lines;
}

/** The liberty file synthesis and equivalence read: the platform's copy in the snapshot, else synthesis.liberty. */
function libPath(config: ProjectConfig, inputsDir: string): string | undefined {
	if (config.physical?.platform) {
		const dir = path.join(inputsDir, PLATFORM_INPUT);
		const lib = fs.existsSync(dir) ? listFiles(dir).find(f => f.endsWith('.lib')) : undefined;
		return lib ? `inputs/${PLATFORM_INPUT}/${lib}` : undefined;
	}
	return config.synthesis?.liberty ? `inputs/${toPosix(path.normalize(config.synthesis.liberty))}` : undefined;
}

function counts(messages: ToolMessage[]): { errors: number; warnings: number } {
	return {
		errors: messages.filter(m => m.severity === 'error').length,
		warnings: messages.filter(m => m.severity === 'warning').length,
	};
}

function listFiles(dir: string, base = dir): string[] {
	return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
		const full = path.join(dir, e.name);
		return e.isDirectory() ? listFiles(full, base) : [toPosix(path.relative(base, full))];
	});
}

function readJson(file: string): any {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return undefined;
	}
}

/** Totals of a `stat -json` report (yosys 0.40+ layout: { design: {...}, modules: {...} }). */
export function statTotals(stat: any): { cells: number; wires: number; wireBits: number; area?: number; sequentialArea?: number; cellsByType: Record<string, number> } | undefined {
	const d = stat?.design;
	if (!d) {
		return undefined;
	}
	return {
		cells: d.num_cells ?? 0,
		wires: d.num_wires ?? 0,
		wireBits: d.num_wire_bits ?? 0,
		area: typeof d.area === 'number' ? d.area : undefined,
		sequentialArea: typeof d.sequential_area === 'number' ? d.sequential_area : undefined,
		cellsByType: d.num_cells_by_type ?? {},
	};
}

/** Edge-triggered flip-flops (coarse and fine-grained yosys cells); group 1 is a fine-grained cell's clock polarity. */
const FLIP_FLOP = /^\$(?:_(?:DFF|DFFE|DFFSR|DFFSRE|SDFF|SDFFE|SDFFCE|ALDFF|ALDFFE)_([NP])\w*|dff|dffe|adff|adffe|sdff|sdffe|sdffce|dffsr|dffsre|aldff|aldffe)$/;
const INVERTERS = new Set(['$_NOT_', '$not', '$logic_not']);
const BUFFERS = new Set(['$_BUF_', '$pos']);

interface ClockSource {
	/** port or const: a module input or a constant; net: a named internal net (gated or divided clock); internal: unnamed. */
	kind: 'port' | 'const' | 'net' | 'internal';
	edge: string;
	name?: string;
}

/** Every flip-flop output bit (all of its names) with the clock edge that triggers it, traced back through buffers and inverters. */
function flipFlopClocks(module: any): { q: string[]; clock: ClockSource }[] {
	const nameBits = (entries: [string, any][]) => {
		const names = new Map<number | string, string[]>();
		for (const [name, net] of entries) {
			net.bits.forEach((bit: number | string, i: number) => {
				const index = (net.offset ?? 0) + (net.upto ? net.bits.length - 1 - i : i);
				names.set(bit, [...names.get(bit) ?? [], net.bits.length > 1 ? `${name}[${index}]` : name]);
			});
		}
		return names;
	};
	const names = nameBits(Object.entries<any>(module?.netnames ?? {}).filter(([, net]) => !net.hide_name));
	const inputs = nameBits(Object.entries<any>(module?.ports ?? {}).filter(([, port]) => port.direction === 'input'));
	const cells = Object.values<any>(module?.cells ?? {});
	const driver = new Map<number | string, { cell: any; index: number }>();
	for (const cell of cells) {
		for (const [port, bits] of Object.entries<any>(cell.connections)) {
			if (cell.port_directions?.[port] === 'output') {
				bits.forEach((bit: number | string, index: number) => driver.set(bit, { cell, index }));
			}
		}
	}
	return cells.flatMap(cell => {
		const ff = FLIP_FLOP.exec(cell.type);
		if (!ff) {
			return [];
		}
		let rising = ff[1] ? ff[1] === 'P' : /1$/.test(String(cell.parameters?.CLK_POLARITY ?? '1'));
		let bit = (cell.connections.C ?? cell.connections.CLK)[0];
		for (let hops = 0; hops < 10000; hops++) {
			const d = driver.get(bit);
			const next = d && (INVERTERS.has(d.cell.type) || BUFFERS.has(d.cell.type)) && (d.cell.type !== '$logic_not' || d.index === 0) ? d.cell.connections.A[d.index] : undefined;
			if (next === undefined) {
				break;
			}
			rising = INVERTERS.has(d!.cell.type) ? !rising : rising;
			bit = next;
		}
		const port = inputs.get(bit)?.[0];
		const name = typeof bit === 'string' ? bit : port ?? names.get(bit)?.[0];
		const clock: ClockSource = { kind: typeof bit === 'string' ? 'const' : port ? 'port' : name ? 'net' : 'internal', edge: `${rising ? 'rising' : 'falling'} ${name ?? 'unnamed net'}`, name };
		return (cell.connections.Q as (number | string)[]).map(q => ({ q: names.get(q) ?? [], clock }));
	});
}

/**
 * Compares how the RTL (gold) and the netlist (gate) clock each flip-flop, pairing them by output net name.
 * wrong: a definite difference; untraced: a netlist clock that cannot be traced to the RTL's clock.
 */
export function clockMismatches(gold: any, gate: any): { wrong: string[]; untraced: string[] } {
	const rtl = new Map(flipFlopClocks(gold).flatMap(f => f.q.map(n => [n, f.clock] as const)));
	const rtlEdges = new Set([...rtl.values()].filter(c => c.kind === 'port' || c.kind === 'const').map(c => c.edge));
	const wrong: string[] = [];
	const untraced: string[] = [];
	for (const { q, clock } of flipFlopClocks(gate)) {
		const fixed = clock.kind === 'port' || clock.kind === 'const';
		const name = q.find(n => rtl.has(n));
		const ref = name ? rtl.get(name)! : undefined;
		if (!ref) {
			// Unpaired (e.g. a register stored inverted): its function is the logic check's job; its clock must still be an RTL clock.
			if (fixed && !rtlEdges.has(clock.edge)) {
				wrong.push(`${q[0] ?? 'unnamed flip-flop'}: netlist ${clock.edge}, which clocks no RTL flip-flop`);
			}
		} else if ((ref.kind === 'port' || ref.kind === 'const') ? fixed : ref.name === clock.name) {
			if (ref.edge !== clock.edge) {
				wrong.push(`${name}: RTL ${ref.edge}, netlist ${clock.edge}`);
			}
		} else {
			untraced.push(`${name}: RTL ${ref.edge}, netlist ${clock.edge}`);
		}
	}
	return { wrong, untraced };
}

export class Flows {
	constructor(private readonly host: FlowHost) { }

	/** Validates, snapshots and executes one run. Throws UserError for problems found before the run starts. */
	async run(store: RunStore, kind: RunKind, token: vscode.CancellationToken, opts: { scratch?: boolean; basedOn?: RunRecord; reproduce?: RunRecord; pnr?: PnrOptions } = {}): Promise<RunRecord> {
		const project = store.project;
		const tools = await this.host.tools.resolve();
		let source: RunSource;
		if (opts.reproduce) {
			source = store.sourceOf(opts.reproduce);
		} else {
			const issues = validateProject(project, kind);
			const errors = issues.filter(i => i.severity === 'error');
			if (errors.length) {
				throw new UserError(`Cannot start ${kind}: ${errors.map(e => e.message).join(' ')}`);
			}
			if (kind === 'pnr') {
				source = this.pnrSource(store, opts.basedOn);
				this.checkResume(store, opts.basedOn!, opts.pnr ?? {});
				const activity = this.activity(store);
				if (activity) {
					source.extra!.push({ from: activity.vcd, to: ACTIVITY_INPUT });
					opts = { ...opts, pnr: { ...opts.pnr, vcdScope: activity.scope, vcdRun: activity.run } };
				}
			} else if (kind === 'verify') {
				source = this.verifySource(store, opts.basedOn);
			} else if (kind === 'equiv') {
				const synth = opts.basedOn;
				if (!synth) {
					throw new UserError('Run synthesis first: equivalence compares the RTL with the synthesized netlist.');
				}
				const base = store.sourceOf(synth);
				const outputs = path.join(store.runDir(synth.id), 'outputs');
				source = { ...base, extra: [...(base.extra ?? []), ...[{ from: path.join(outputs, 'netlist.v'), to: NETLIST_INPUT }, { from: path.join(outputs, 'rtl.json'), to: RTL_JSON_INPUT }].filter(x => fs.existsSync(x.from))] };
			} else {
				source = { root: project.root, config: project.config, files: inputFiles(project.root, project.config, kind) };
				if (kind === 'synth' && project.config.physical?.platform) {
					source.extra = this.platformFiles(this.platform(project.config.physical.platform), ['lib', 'latchMap', 'clkgateMap', 'adderMap']);
				}
			}
		}
		const orfsDocker = kind === 'pnr' && source.config.physical?.engine === 'orfs' && orfsSetup(tools).mode === 'docker';
		for (const name of REQUIRED[kind].filter(n => !(orfsDocker && n === 'openroad'))) {
			if (tools[name].mode === 'unavailable') {
				throw new UserError(`${name} is unavailable (${tools[name].detail}): ${INSTALL_HINT[name]}.`);
			}
		}
		if (kind === 'lint' && !this.lintTool(source.config, tools) && tools.yosys.mode === 'unavailable') {
			throw new UserError(`No lint engine available: ${INSTALL_HINT.verilator}, or ${INSTALL_HINT.yosys}.`);
		}
		const blocked = (source.config.synthesis?.extraCommands ?? []).map(c => [c, unsafeYosysCommand(c)]).find(([, problem]) => problem);
		if (blocked && kind === 'synth') {
			throw new UserError(`synthesis.extraCommands: "${blocked[0]}" ${blocked[1]}`);
		}

		const used = kind === 'sim' ? [tools.iverilog] : kind === 'lint' ? [this.lintTool(source.config, tools), tools.yosys] : kind === 'pnr' ? [source.config.physical?.engine === 'orfs' ? (orfsDocker ? tools.docker : tools.make) : undefined, tools.openroad, tools.klayout] : kind === 'verify' ? [tools.klayoutApp, tools.magic, tools.netgen] : [tools.yosys];
		const target = used.filter(t => t && t.mode !== 'unavailable').map(t => `${t!.name} ${t!.mode === 'wasm' ? '(local WebAssembly)' : '(local native)'}`).join(', ');
		const ctx = store.create(kind, source, {
			scratch: opts.scratch,
			basedOn: opts.basedOn?.id,
			reproducedFrom: opts.reproduce?.id,
			executionTarget: target || 'none',
		});
		this.host.output.appendLine(`\n▶ ${kind} run ${ctx.run.id} — ${target}`);

		let messages: ToolMessage[] = [];
		try {
			switch (kind) {
				case 'lint': messages = await this.lint(ctx, tools, token); break;
				case 'sim': messages = await this.simulate(ctx, tools, token); break;
				case 'synth': messages = await this.synthesize(ctx, tools, token); break;
				case 'equiv': messages = await this.equivalence(ctx, tools, token); break;
				case 'pnr': messages = await this.placeAndRoute(store, ctx, tools, token, opts.reproduce ? this.pnrOptionsOf(store, opts.reproduce) : opts.pnr ?? {}); break;
				case 'verify': messages = await this.verify(store, ctx, tools, token); break;
				case 'formal': messages = await this.formal(ctx, tools, token); break;
			}
		} catch (e) {
			ctx.run.status = e instanceof Cancelled ? 'cancelled' : 'error';
			ctx.run.summary = e instanceof Cancelled ? 'Cancelled by user' : e.message;
		}
		ctx.run.diagnostics = counts(messages);
		fs.writeFileSync(path.join(ctx.logsDir, 'diagnostics.json'), JSON.stringify(messages, undefined, '\t') + '\n');
		if (opts.reproduce) {
			this.compareWith(store, ctx, opts.reproduce);
		}
		store.finish(ctx);
		this.host.publish(project, ctx, messages);
		this.host.output.appendLine(`■ ${ctx.run.id}: ${ctx.run.status} — ${ctx.run.summary}`);
		return ctx.run;
	}

	private lintTool(config: ProjectConfig, tools: Record<ToolName, ToolInfo>): ToolInfo | undefined {
		const wanted = config.lint?.engine ?? 'auto';
		const order: ToolName[] = wanted === 'auto' ? ['verilator', 'iverilog'] : wanted === 'yosys' ? [] : [wanted];
		return order.map(n => tools[n]).find(t => t.mode !== 'unavailable');
	}

	private async step(ctx: RunContext, tool: ToolInfo, args: string[], cwd: string, log: string, token: vscode.CancellationToken, timeoutMs?: number, env?: Record<string, string>): Promise<ExecResult> {
		const out = this.host.output;
		const shownCwd = toPosix(path.relative(ctx.dir, cwd)) || '.';
		out.appendLine(`$ (cd ${shownCwd} && ${tool.name} ${args.map(quote).join(' ')})`);
		const timeout = timeoutMs ?? vscode.workspace.getConfiguration('siliconStudio').get<number>('jobTimeoutSeconds', 600) * 1000;
		const result = await exec(tool, args, { cwd, timeoutMs: timeout, token, env, onData: text => out.append(text) });
		fs.writeFileSync(path.join(ctx.logsDir, log), result.output);
		ctx.run.steps.push({
			tool: tool.name,
			mode: tool.mode,
			version: tool.version,
			args,
			cwd: shownCwd,
			exitCode: result.exitCode,
			durationMs: result.durationMs,
			timedOut: result.timedOut,
			log: `logs/${log}`,
		});
		if (result.cancelled) {
			throw new Cancelled();
		}
		if (result.spawnError) {
			throw new Error(`${tool.name} could not be started: ${result.spawnError}`);
		}
		if (result.timedOut && !timeoutMs) {
			throw new Error(`${tool.name} exceeded the ${timeout / 1000}s job timeout (siliconStudio.jobTimeoutSeconds)`);
		}
		return result;
	}

	private async lint(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const rtl = rtlSources(ctx.inputsDir, config);
		const incs = includeDirs(config, rtl);
		const engine = this.lintTool(config, tools);
		const messages: ToolMessage[] = [];

		if (engine?.name === 'verilator') {
			const params = Object.entries(config.parameters ?? {}).map(([k, v]) => `-G${k}=${v}`);
			const r = await this.step(ctx, engine, ['--lint-only', '-Wall', '-Wno-fatal', '--top-module', config.top, ...incs.map(d => `-I${d}`), ...defineArgs(config), ...params, ...rtl], ctx.inputsDir, 'verilator.log', token);
			messages.push(...parseVerilatorLog(r.output));
			if (r.exitCode !== 0 && !messages.some(m => m.severity === 'error')) {
				messages.push({ tool: 'verilator', severity: 'error', message: `verilator exited with code ${r.exitCode}` });
			}
		} else if (engine?.name === 'iverilog') {
			const params = Object.entries(config.parameters ?? {}).map(([k, v]) => `-P${config.top}.${k}=${v}`);
			const r = await this.step(ctx, engine, ['-g2012', '-Wall', '-tnull', '-s', config.top, ...incs.map(d => `-I${d}`), ...defineArgs(config), ...params, ...rtl], ctx.inputsDir, 'iverilog.log', token);
			messages.push(...parseIverilogLog(r.output));
			if (r.exitCode !== 0 && !messages.some(m => m.severity === 'error')) {
				messages.push({ tool: 'iverilog', severity: 'error', message: `iverilog exited with code ${r.exitCode}` });
			}
		}

		// Yosys elaboration adds latch/driver checks and the hierarchy used by the Design Hierarchy view.
		const parsed = !messages.some(m => m.severity === 'error');
		if (parsed && tools.yosys.mode !== 'unavailable') {
			const script = [...yosysRead(config, rtl, incs), `hierarchy -check -top ${config.top}`, 'proc', 'check', 'write_json outputs/elab.json'];
			fs.writeFileSync(path.join(ctx.outputsDir, 'lint.ys'), script.join('\n') + '\n');
			const r = await this.step(ctx, tools.yosys, ['-s', 'outputs/lint.ys'], ctx.dir, 'yosys.log', token);
			const yosysMessages = parseYosysLog(r.output);
			messages.push(...yosysMessages);
			if (r.exitCode !== 0 && !yosysMessages.some(m => m.severity === 'error')) {
				messages.push({ tool: 'yosys', severity: 'error', message: `yosys exited with code ${r.exitCode}` });
			}
		}
		const result = applySeverityOverrides(messages, config.lint?.severity ?? {});
		const { errors, warnings } = counts(result);
		ctx.run.status = errors ? 'failed' : 'passed';
		const engines = [engine?.name, parsed && tools.yosys.mode !== 'unavailable' ? 'yosys' : undefined].filter(Boolean).join(' + ');
		ctx.run.summary = `${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'} (${engines})`;
		ctx.run.metrics = { engine: engines, errors, warnings };
		return result;
	}

	private async simulate(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const tb = config.testbench!;
		const rtl = rtlSources(ctx.inputsDir, config);
		const tbs = testbenchSources(ctx.inputsDir, config);
		const files = [...rtl, ...tbs];
		const incs = includeDirs(config, files);
		const tops = ['-s', tb.top];

		const dumps = tbs.some(f => /\$dump(file|vars)\b/.test(fs.readFileSync(path.join(ctx.inputsDir, f), 'utf8')));
		if (!dumps) {
			fs.writeFileSync(path.join(ctx.outputsDir, 'silicon_dump.v'), `// Added by Silicon Studio: the testbench does not dump waveforms itself.\nmodule silicon_dump;\n  initial begin\n    $dumpfile("wave.vcd");\n    $dumpvars(0, ${tb.top});\n  end\nendmodule\n`);
			files.push('../outputs/silicon_dump.v');
			tops.push('-s', 'silicon_dump');
			ctx.run.notes.push('Waveform dumping was added automatically (testbench has no $dumpfile/$dumpvars).');
		}
		const stimulus = stimulusModule(tb.forces ?? [], tb.clocks ?? []);
		if (stimulus) {
			fs.writeFileSync(path.join(ctx.outputsDir, 'silicon_stimulus.v'), stimulus);
			files.push('../outputs/silicon_stimulus.v');
			tops.push('-s', 'silicon_stimulus');
			ctx.run.notes.push(`Waveform edits applied: ${(tb.forces ?? []).length} value change(s), ${(tb.clocks ?? []).length} clock override(s) (testbench.forces / testbench.clocks in silicon.json).`);
		}

		const compile = await this.step(ctx, tools.iverilog, ['-g2012', '-Wall', '-o', '../outputs/sim.vvp', ...tops, ...incs.map(d => `-I${d}`), ...defineArgs(config), ...files], ctx.inputsDir, 'iverilog.log', token);
		const messages = parseIverilogLog(compile.output);
		if (compile.exitCode !== 0) {
			if (!messages.some(m => m.severity === 'error')) {
				messages.push({ tool: 'iverilog', severity: 'error', message: `iverilog exited with code ${compile.exitCode}` });
			}
			ctx.run.status = 'failed';
			ctx.run.summary = `Compilation failed: ${messages.find(m => m.severity === 'error')!.message.split('\n')[0]}`;
			return messages;
		}

		const before = new Set(listFiles(ctx.inputsDir));
		const timeoutS = tb.timeoutSeconds ?? 120;
		const sim = await this.step(ctx, tools.vvp, ['-n', '../outputs/sim.vvp', ...(tb.plusargs ?? []).map(p => p.startsWith('+') ? p : `+${p}`)], ctx.inputsDir, 'vvp.log', token, timeoutS * 1000);
		// Files the simulation wrote (waveforms, $fopen logs) move out of the immutable input snapshot.
		for (const f of listFiles(ctx.inputsDir).filter(f => !before.has(f))) {
			const to = path.join(ctx.outputsDir, f);
			fs.mkdirSync(path.dirname(to), { recursive: true });
			fs.renameSync(path.join(ctx.inputsDir, f), to);
		}
		messages.push(...parseVvpLog(sim.output));

		const wave = listFiles(ctx.outputsDir).find(f => /\.(vcd|fst)$/i.test(f));
		const finish = /\$finish called at (\d+) \(([a-z]+)\)/.exec(sim.output);
		const lines = simulationOutput(sim.output);
		fs.writeFileSync(path.join(ctx.outputsDir, 'console.txt'), lines.join('\n') + (lines.length ? '\n' : ''));
		const expectedFile = tb.expectedOutput ? expandEntries(ctx.inputsDir, [tb.expectedOutput]).files[0] : undefined;
		const golden = expectedFile ? compareGolden(expectedFile, fs.readFileSync(path.join(ctx.inputsDir, expectedFile), 'utf8'), lines) : undefined;
		ctx.run.metrics = { waveform: wave ? `outputs/${wave}` : undefined, endTime: finish ? `${finish[1]} ${finish[2]}` : undefined, exitCode: sim.exitCode, outputLines: lines.length, golden };

		const failLine = failureLine(sim.output);
		const runtimeError = messages.find(m => m.severity === 'error' && m.tool === 'vvp');
		if (sim.timedOut) {
			ctx.run.status = 'error';
			ctx.run.summary = `Timed out after ${timeoutS}s (testbench.timeoutSeconds) — missing $finish?`;
		} else if (sim.exitCode !== 0 || runtimeError || failLine) {
			ctx.run.status = 'failed';
			ctx.run.summary = `Testbench failed: ${(failLine ?? runtimeError?.message ?? `vvp exited with code ${sim.exitCode}`).trim()}`;
		} else if (golden && !golden.matched) {
			const d = golden.firstDifference!;
			ctx.run.status = 'failed';
			ctx.run.summary = `Output differs from ${golden.file} at line ${d.line}: expected "${d.expected}", got "${d.actual}"`;
		} else if (golden) {
			ctx.run.status = 'passed';
			ctx.run.summary = `Output matches ${golden.file} (${golden.expected} line${golden.expected === 1 ? '' : 's'})`;
		} else if (/\bPASS(ED)?\b/i.test(sim.output)) {
			ctx.run.status = 'passed';
			ctx.run.summary = 'Testbench reported PASS (a passing simulation is not proof of full functional correctness)';
		} else {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = 'Simulation finished without a PASS/FAIL verdict from the testbench (set testbench.expectedOutput to check its output)';
		}
		if (!wave) {
			ctx.run.notes.push('No waveform file was produced.');
		}
		return messages;
	}

	private async synthesize(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const rtl = rtlSources(ctx.inputsDir, config);
		const incs = includeDirs(config, rtl);
		const syn = config.synthesis ?? {};
		const lib = libPath(config, ctx.inputsDir);
		const flags = `${syn.flatten !== false ? ' -flatten' : ''}${syn.abc === false ? ' -noabc' : ''}`;
		const platform = config.physical?.platform ? this.snapshotPlatform(config.physical.platform) : undefined;
		const clock = sdcClock(ctx.inputsDir, config);
		const delayTarget = syn.abcGoal === 'area' ? undefined : clock.periodPs;
		if (platform && clock.hasClock && clock.periodPs === undefined) {
			ctx.run.notes.push('The clock period in the SDC could not be read (e.g. -period [expr ...]); ABC ran without a delay target.');
		}
		const script = platform ? [
			`# Synthesis for the ${platform.name} platform generated by Silicon Studio from silicon.json`,
			...physicalSynthScript({
				files: rtl.map(f => `inputs/${f}`),
				incs: incs.map(d => `inputs/${d}`),
				defines: defineArgs(config),
				params: config.parameters ?? {},
				top: config.top,
				platform,
				flatten: syn.flatten !== false,
				clockPeriodPs: delayTarget,
				outDir: 'outputs',
				cwd: ctx.dir,
			}),
		] : [
			'# Synthesis script generated by Silicon Studio from silicon.json',
			...yosysRead(config, rtl, incs),
			`hierarchy -check -top ${config.top}`,
			'proc',
			'opt_clean',
			'write_json outputs/rtl.json',
			'tee -q -o outputs/rtl_stat.json stat -json',
			// -nofsm: see physicalSynthScript (FSM re-encoding defeats equivalence's name matching).
			`synth -top ${config.top}${flags} -nofsm`,
			'opt_clean -purge',
			'tee -q -o outputs/generic_stat.json stat -json',
			'write_json outputs/generic.json',
			...(lib ? [
				`read_liberty -lib ${quote(lib)}`,
				`dfflibmap -liberty ${quote(lib)}`,
				`abc -liberty ${quote(lib)}${delayTarget ? ` -D ${delayTarget}` : ''}`,
				'opt_clean -purge',
				`tee -q -o outputs/mapped_stat.json stat -json -liberty ${quote(lib)}`,
			] : []),
			'check',
			...(syn.extraCommands ?? []),
			`tee -q -o outputs/stat.txt stat${lib ? ` -liberty ${quote(lib)}` : ''}`,
			'write_verilog -noattr outputs/netlist.v',
			'write_json outputs/netlist.json',
		];
		fs.writeFileSync(path.join(ctx.outputsDir, 'synth.ys'), script.join('\n') + '\n');
		const r = await this.step(ctx, tools.yosys, ['-s', 'outputs/synth.ys'], ctx.dir, 'yosys.log', token);
		const messages = parseYosysLog(r.output).filter(m => !/network is combinational/i.test(m.message));
		if (r.exitCode !== 0) {
			if (!messages.some(m => m.severity === 'error')) {
				messages.push({ tool: 'yosys', severity: 'error', message: `yosys exited with code ${r.exitCode}` });
			}
			ctx.run.status = 'failed';
			ctx.run.summary = `Synthesis failed: ${messages.find(m => m.severity === 'error')!.message.split('\n')[0]}`;
			return messages;
		}

		const generic = statTotals(readJson(path.join(ctx.outputsDir, 'generic_stat.json')));
		const mapped = lib ? statTotals(readJson(path.join(ctx.outputsDir, 'mapped_stat.json'))) : undefined;
		const rtlStat = statTotals(readJson(path.join(ctx.outputsDir, 'rtl_stat.json')));
		const libName = platform ? `${platform.name} ${path.basename(lib ?? '')}` : syn.liberty;
		ctx.run.metrics = { generic, mapped, rtl: rtlStat, liberty: libName, platform: platform?.name, pdk: platform ? { name: platform.name, source: 'OpenROAD-flow-scripts platform' } : config.pdk, flatten: syn.flatten !== false, abc: syn.abc !== false, abcGoal: syn.abcGoal ?? 'timing', abcDelayTargetPs: lib || platform ? delayTarget : undefined };
		ctx.run.status = 'passed';
		const { warnings } = counts(messages);
		ctx.run.summary = mapped
			? `${mapped.cells} cells, area ${mapped.area?.toFixed(2)} (${path.basename(libName ?? '')}), ${warnings} warning${warnings === 1 ? '' : 's'}`
			: `${generic?.cells ?? '?'} generic gates (no liberty: standard-cell area not computed), ${warnings} warning${warnings === 1 ? '' : 's'}`;
		if (platform && clock.hasClock) {
			await this.synthSta(ctx, tools, token);
		}
		return messages;
	}

	/**
	 * Post-synthesis STA (flow/sta_synth.tcl): netlist + liberty + SDC, ideal clocks, no wires. Optional: it never fails
	 * synthesis; problems become a run note. Results: outputs/sta/{timing_paths.json, sta.metrics.json, sta.rpt}.
	 */
	private async synthSta(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<void> {
		const { config } = ctx.source;
		if (tools.openroad.mode !== 'native') {
			ctx.run.notes.push('Post-synthesis timing skipped: OpenROAD is not installed.');
			return;
		}
		const staDir = path.join(ctx.outputsDir, 'sta');
		fs.mkdirSync(staDir, { recursive: true });
		const cfg: [string, unknown][] = [
			['platform_tcl', path.join(this.platform(config.physical!.platform).dir, 'platform.tcl')],
			['design', config.top],
			['netlist', path.join(ctx.outputsDir, 'netlist.v')],
			['sdc', expandEntries(ctx.inputsDir, config.constraints).files.map(f => path.join(ctx.inputsDir, f))],
			['out_dir', staDir],
			['report_dir', staDir],
			['image_dir', staDir],
		];
		try {
			const configTcl = path.join(staDir, 'config.tcl');
			fs.writeFileSync(configTcl, `# Generated by Silicon Studio for run ${ctx.run.id}\n${cfg.map(([k, v]) => `set ::cfg(${k}) ${tcl(v, tools.openroad)}`).join('\n')}\n`);
			const r = await this.step(ctx, tools.openroad, ['-no_init', '-no_splash', '-exit', path.join(this.host.extensionPath, 'flow', 'sta_synth.tcl')], ctx.dir, 'sta.log', token, 120_000, { SILICON_CONFIG: configTcl });
			const metrics = readJson(path.join(staDir, 'sta.metrics.json'));
			if (r.exitCode !== 0 || !metrics) {
				const error = parseOpenroadLog(r.output).find(m => m.severity === 'error')?.message.split('\n')[0];
				ctx.run.notes.push(`Post-synthesis timing failed${error ? `: ${error}` : ''} (see logs/sta.log). Synthesis itself passed.`);
				return;
			}
			ctx.run.metrics!.sta = metrics;
			if (typeof metrics.setup_ws_ns === 'number') {
				ctx.run.summary += `, setup slack ${metrics.setup_ws_ns.toFixed(3)} ns (ideal clocks)`;
			}
		} catch (e) {
			if (e instanceof Cancelled) {
				throw e;
			}
			ctx.run.notes.push(`Post-synthesis timing skipped: ${e.message}`);
		}
	}

	/**
	 * Formal verification (src/formal.ts): yosys sat proves the design's assert()s under its assume()s, by k-induction
	 * (prove) or for a bounded number of cycles (bmc). After a failure a second, bounded pass over the counterexample's
	 * length names the assertions' check signals, so the failing assertion and cycle are known and visible in cex.vcd.
	 */
	private async formal(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const f = config.formal ?? {};
		const rtl = rtlSources(ctx.inputsDir, config);
		const props = formalSources(ctx.inputsDir, config).filter(p => !rtl.includes(p));
		const files = [...rtl, ...props];
		const mode = f.mode ?? 'prove';
		const depth = f.depth ?? FORMAL_DEPTH;
		const top = f.top ?? config.top;
		const o: FormalScriptOptions = {
			top,
			files: files.map(p => `inputs/${p}`),
			incs: includeDirs(config, files).map(d => `inputs/${d}`),
			defines: [...defineArgs(config), ...(f.defines ?? []).map(d => `-D${d}`)],
			params: top === config.top ? config.parameters : undefined,
			mode,
			depth,
			vcd: 'outputs/cex.vcd',
		};
		fs.writeFileSync(path.join(ctx.outputsDir, 'formal.ys'), formalScript(o).join('\n') + '\n');
		const r = await this.step(ctx, tools.yosys, ['-s', 'outputs/formal.ys'], ctx.dir, 'yosys.log', token);
		const messages = parseYosysLog(r.output);
		const result = parseFormalLog(r.output, mode, depth);
		const formal: Record<string, unknown> = { result: result.outcome, mode, depth, top, steps: result.steps, assertions: result.asserts.length, failed: [] };
		ctx.run.metrics = { formal };
		if (r.exitCode !== 0 || result.outcome === 'error') {
			if (!messages.some(m => m.severity === 'error')) {
				messages.push({ tool: 'yosys', severity: 'error', message: `yosys exited with code ${r.exitCode}` });
			}
			ctx.run.status = 'failed';
			ctx.run.summary = `Formal check could not run: ${messages.find(m => m.severity === 'error')!.message.split('\n')[0]}`;
			formal.result = 'error';
			return messages;
		}
		const cycles = (n: number) => `${n} cycle${n === 1 ? '' : 's'}`;
		if (result.outcome === 'none') {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `No assertions found in ${top}: add assert() properties inside \`ifdef FORMAL, or ask Flip with /assert`;
		} else if (result.outcome === 'proven') {
			ctx.run.status = 'passed';
			ctx.run.summary = `${result.asserts.length} assertion${result.asserts.length === 1 ? '' : 's'} proven by induction (k=${result.steps})`;
		} else if (result.outcome === 'bounded') {
			ctx.run.status = mode === 'bmc' ? 'passed' : 'inconclusive';
			ctx.run.summary = mode === 'bmc'
				? `No counterexample in ${cycles(depth)} (bounded check)`
				: `No counterexample in ${cycles(depth)} — not proven (induction did not close: raise formal.depth or add invariant assertions)`;
		} else {
			// Second pass: name the check signals and find the failing assertion(s) and cycle.
			const vcd = path.join(ctx.outputsDir, 'cex.vcd');
			fs.rmSync(vcd, { force: true });
			fs.writeFileSync(path.join(ctx.outputsDir, 'cex.ys'), cexScript(o, result.asserts, result.steps ?? depth).join('\n') + '\n');
			const r2 = await this.step(ctx, tools.yosys, ['-s', 'outputs/cex.ys'], ctx.dir, 'cex.log', token);
			const where = failingAsserts(r2.output, result.asserts);
			const step = where.step ?? result.steps;
			const failed = where.failed.map(i => {
				const a = result.asserts[i];
				const file = a.file?.replace(/^inputs\//, '');
				const abs = file && path.join(ctx.inputsDir, file);
				const expr = abs && a.line && fs.existsSync(abs) ? assertExpr(fs.readFileSync(abs, 'utf8'), a.line) : undefined;
				return { file, line: a.line, expr };
			}).sort((a, b) => (a.file ?? '').localeCompare(b.file ?? '') || (a.line ?? 0) - (b.line ?? 0));
			formal.failed = failed;
			formal.steps = step;
			if (fs.existsSync(vcd)) {
				fs.writeFileSync(vcd, fixCexVcd(fs.readFileSync(vcd, 'utf8')));
				formal.cex = 'outputs/cex.vcd';
				// The waveform viewer opens a run's metrics.waveform.
				ctx.run.metrics.waveform = 'outputs/cex.vcd';
			}
			for (const x of failed) {
				messages.push({ tool: 'yosys', severity: 'error', message: `Assertion failed at cycle ${step}${x.expr ? `: ${x.expr}` : ''} (formal counterexample: outputs/cex.vcd)`, file: x.file && `inputs/${x.file}`, line: x.line });
			}
			const first = failed[0];
			ctx.run.status = 'failed';
			ctx.run.summary = `Assertion failed at cycle ${step}${first?.file ? ` (${path.posix.basename(first.file)}:${first.line})` : ''}${failed.length > 1 ? ` and ${failed.length - 1} more` : ''}`;
		}
		return messages;
	}

	private async equivalence(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const rtl = rtlSources(ctx.inputsDir, config);
		const incs = includeDirs(config, rtl);
		const lib = libPath(config, ctx.inputsDir);
		const top = config.top;
		const depth = 5;
		const bound = 20;
		// The bounded search starts from reset: registers may legally be mapped with inverted polarity, so the
		// power-up state is only comparable after reset. Reset port: silicon.json, else a conventional name.
		const ports: Record<string, { direction: string }> = readJson(path.join(ctx.inputsDir, RTL_JSON_INPUT))?.modules?.[top]?.ports ?? {};
		const reset = config.equivalence?.reset ?? Object.keys(ports).find(p => ports[p].direction === 'input' && RESET_PORT.test(p));
		const activeLow = config.equivalence?.resetActiveLow ?? (!!reset && /(_?n|_b)$|^n_?/i.test(reset));
		const fromReset = reset ? `-set-at 1 in_${reset} ${activeLow ? 0 : 1} -prove-skip 1 ` : '';
		// With a reset, registers start unknown (X) and outputs the RTL still leaves X are not compared: power-up
		// states are not comparable when the mapper stores a bit inverted. Without one, both sides start at zero.
		const init = reset ? '-set-init-undef -set-def-inputs -enable_undef' : '-set-init-zero';
		// RTL that instantiates the platform clock gate needs the same model synthesis read.
		const clkgate = config.physical?.platform ? this.snapshotPlatform(config.physical.platform).clkgateMap : undefined;
		const script = [
			'# Equivalence check generated by Silicon Studio: RTL (gold) vs synthesized netlist (gate)',
			...yosysRead(config, rtl, incs),
			...(clkgate && fs.existsSync(path.join(ctx.dir, clkgate)) ? [`read_verilog ${quote(clkgate)}`] : []),
			// splitnets: platform netlists name each register bit separately; match that so equiv_make pairs them.
			`hierarchy -check -top ${top}`, 'proc', 'flatten', 'opt_clean', 'splitnets',
			// async2sync models an async-reset latch wrongly (it stores D, not the reset value, while both are
			// active): lower it to a plain latch plus logic first, as synthesis does.
			'simplemap t:$adlatch t:$dlatchsr', 'dfflegalize -cell $_DLATCH_P_ x -cell $_DLATCH_N_ x t:$_DLATCH*',
			`rename ${top} gold`,
			// The SAT models below run every flop on one global clock, so clock wiring is compared structurally.
			'select gold', `write_json -selected -noscopeinfo outputs/${CLOCKS_GOLD}`, 'select -clear',
			'design -stash gold',
			...(lib ? [`read_liberty -ignore_miss_func ${quote(lib)}`] : []),
			`read_verilog inputs/${NETLIST_INPUT}`,
			`hierarchy -check -top ${top}`, 'flatten', 'opt_clean', `rename ${top} gate`,
			'select gate', `write_json -selected -noscopeinfo outputs/${CLOCKS_GATE}`, 'select -clear',
			'design -stash gate',
			// Bounded search for a counterexample (a miter that flags any output mismatch).
			'design -copy-from gold -as gold gold',
			'design -copy-from gate -as gate gate',
			'miter -equiv -flatten -make_outputs -ignore_gold_x gold gate miter',
			'hierarchy -top miter',
			'async2sync',
			`sat -seq ${bound} ${fromReset}-prove trigger 0 ${init} -timeout 300 -show-ports miter`,
			// Unbounded proof by induction over matched equivalence points.
			'design -reset',
			'design -copy-from gold -as gold gold',
			'design -copy-from gate -as gate gate',
			'equiv_make gold gate equiv',
			'hierarchy -top equiv',
			'async2sync',
			// -undef: RTL x values (e.g. `default: y = 'x`) are don't-cares the netlist may refine.
			`equiv_simple -undef -seq ${depth}`,
			`equiv_induct -undef -seq ${depth}`,
			'equiv_status',
		];
		fs.writeFileSync(path.join(ctx.outputsDir, 'equiv.ys'), script.join('\n') + '\n');
		const r = await this.step(ctx, tools.yosys, ['-s', 'outputs/equiv.ys'], ctx.dir, 'yosys.log', token);
		const messages = parseYosysLog(r.output);
		const found = /Found (\d+) \$equiv cells in equiv:\s*\n\s*Of those cells (\d+) are proven and (\d+) are unproven/.exec(r.output);
		const bounded = /SAT proof finished - model found: FAIL/.test(r.output) ? 'counterexample' : /SAT proof finished - no model found: SUCCESS/.test(r.output) ? 'no counterexample' : 'unknown';
		const clocks = clockMismatches(readJson(path.join(ctx.outputsDir, CLOCKS_GOLD))?.modules?.gold, readJson(path.join(ctx.outputsDir, CLOCKS_GATE))?.modules?.gate);
		const list = (items: string[]) => `${items.slice(0, 3).join('; ')}${items.length > 3 ? `; ${items.length - 3} more in the run notes` : ''}`;
		if (clocks.wrong.length + clocks.untraced.length > 3) {
			ctx.run.notes.push(...clocks.wrong.map(c => `Clock differs: ${c}`), ...clocks.untraced.map(c => `Clock not traced: ${c}`));
		}
		ctx.run.metrics = { ...(found ? { equivCells: +found[1], proven: +found[2], unproven: +found[3] } : {}), inductionDepth: depth, boundedCycles: bound, bounded, boundedFrom: reset ? `reset (${reset}=${activeLow ? 0 : 1})` : 'all-zero registers', clockMismatches: clocks.wrong.length, clocksUntraced: clocks.untraced.length };
		const start = reset ? `after asserting ${reset} (registers start unknown)` : 'from an all-zero register state (no reset port found; set equivalence.reset in silicon.json)';
		if (r.exitCode !== 0 || !found) {
			ctx.run.status = 'error';
			ctx.run.summary = `Equivalence check could not complete: ${messages.find(m => m.severity === 'error')?.message.split('\n')[0] ?? `yosys exited with code ${r.exitCode}`}`;
		} else if (clocks.wrong.length) {
			// The SAT models ignore clock wiring, so a structural clock difference overrides their verdict.
			ctx.run.status = 'failed';
			ctx.run.summary = `Not equivalent: ${clocks.wrong.length} flip-flop${clocks.wrong.length === 1 ? ' is' : 's are'} clocked differently from the RTL (${list(clocks.wrong)})`;
		} else if (+found[3] === 0 && clocks.untraced.length) {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `Logic proven (${found[1]} equivalence points), but the clock of ${clocks.untraced.length} flip-flop${clocks.untraced.length === 1 ? '' : 's'} could not be traced to the RTL clock (${list(clocks.untraced)})`;
		} else if (+found[3] === 0) {
			// The induction proof is sound; a bounded "counterexample" here only reflects the all-zero start state
			// (e.g. registers that reset to non-zero values or that the mapper stores inverted).
			ctx.run.status = 'passed';
			ctx.run.summary = `Proven equivalent: all ${found[1]} equivalence points proven by induction (depth ${depth})`;
		} else if (bounded === 'counterexample') {
			ctx.run.status = 'failed';
			ctx.run.summary = `Not equivalent: ${found[3]} of ${found[1]} equivalence points unproven and a counterexample exists within ${bound} cycles ${start} (see the SAT trace in the log)`;
		} else if (bounded === 'no counterexample') {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `Bounded only: no counterexample within ${bound} cycles ${start}, but ${found[3]} of ${found[1]} equivalence points are unproven by induction`;
		} else {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `Inconclusive: ${found[3]} of ${found[1]} equivalence points unproven and the bounded check timed out`;
		}
		return messages;
	}

	private platform(name: string): PlatformInfo {
		try {
			return loadPlatform(this.host.extensionPath, name);
		} catch (e) {
			throw new UserError(e.message);
		}
	}

	/** Platform files copied into a run snapshot so the run is self-contained (and readable by WebAssembly Yosys). */
	private platformFiles(platform: PlatformInfo, keys: (keyof PlatformInfo)[]): { from: string; to: string }[] {
		const files = keys.flatMap(k => {
			const v = platform[k];
			return (Array.isArray(v) ? v : [v]).filter((p): p is string => typeof p === 'string' && p.length > 0 && fs.existsSync(p));
		});
		return files.map(p => ({ from: p, to: `${PLATFORM_INPUT}/${platform.name}/${toPosix(path.relative(platform.dir, p))}` }));
	}

	/** The platform with its synthesis files pointing at the run snapshot copies (inputs/.silicon-platform/...). */
	private snapshotPlatform(name: string): PlatformInfo {
		const platform = this.platform(name);
		const local = (p: string) => p ? `inputs/${PLATFORM_INPUT}/${name}/${toPosix(path.relative(platform.dir, p))}` : p;
		return { ...platform, lib: platform.lib.map(local), latchMap: local(platform.latchMap), clkgateMap: local(platform.clkgateMap), adderMap: local(platform.adderMap) };
	}

	/** Place-and-route inputs: the synthesized netlist and its snapshot, with the CURRENT silicon.json (floorplan edits need no re-synthesis). */
	private pnrSource(store: RunStore, synth: RunRecord | undefined): RunSource {
		const config = store.project.config;
		if (!synth || synth.status !== 'passed') {
			throw new UserError('Synthesize the design first: place and route starts from the synthesized netlist.');
		}
		if (synth.metrics?.platform !== config.physical?.platform) {
			throw new UserError(`The latest synthesis targeted ${synth.metrics?.platform ? `the ${synth.metrics.platform} platform` : 'no platform'}, but physical.platform is "${config.physical?.platform}". Re-run synthesis.`);
		}
		const base = store.sourceOf(synth);
		const outputs = path.join(store.runDir(synth.id), 'outputs');
		return {
			root: base.root,
			config,
			files: base.files.filter(f => f !== CONFIG_FILE),
			extra: [...(base.extra ?? []), { from: path.join(outputs, 'netlist.v'), to: NETLIST_INPUT }, { from: store.project.configPath, to: CONFIG_FILE }],
		};
	}

	/** A resumed run reuses checkpoints, so they must come from this netlist and these physical settings. */
	private checkResume(store: RunStore, synth: RunRecord, o: PnrOptions): void {
		if (!o.fromStage || o.fromStage === PNR_STAGES[0]) {
			return;
		}
		const previous = PNR_STAGES[PNR_STAGES.indexOf(o.fromStage) - 1];
		if (!o.fromRun || !fs.existsSync(path.join(store.runDir(o.fromRun.id), PNR_DIR, PNR_CHECKPOINT[previous]))) {
			throw new UserError(`Resuming at ${o.fromStage} needs a run that completed ${previous}.`);
		}
		const config = store.project.config;
		const settings = physicalDigest(config, effectiveFloorplan(config, o.scenario).scenario ?? '');
		if (o.fromRun.basedOn !== synth.id || o.fromRun.metrics?.physicalDigest !== settings) {
			throw new UserError(`Run ${o.fromRun.id} was made from a different netlist or different physical settings; run place and route from the floorplan instead.`);
		}
	}

	private pnrOptionsOf(store: RunStore, run: RunRecord): PnrOptions {
		const o = (run.metrics?.pnr ?? {}) as { stopAfter?: PnrStage; fromStage?: PnrStage; fromRun?: string; scenario?: string; vcdScope?: string; vcdRun?: string };
		return { stopAfter: o.stopAfter, fromStage: o.fromStage, fromRun: o.fromRun ? store.get(o.fromRun) : undefined, scenario: o.scenario, vcdScope: o.vcdScope, vcdRun: o.vcdRun };
	}

	/** The latest simulation VCD and the design's instance path in it, for activity-based signoff power. */
	private activity(store: RunStore): { vcd: string; scope: string; run: string } | undefined {
		const config = store.project.config;
		if (config.physical?.vcdPower === false || !config.testbench) {
			return undefined;
		}
		const sim = store.latest('sim', r => /\.vcd$/i.test(String(r.metrics?.waveform ?? '')) && r.status !== 'error' && r.status !== 'cancelled');
		const vcd = sim && path.join(store.runDir(sim.id), String(sim.metrics!.waveform));
		if (!sim || !vcd || !fs.existsSync(vcd) || fs.statSync(vcd).size > MAX_ACTIVITY_BYTES) {
			return undefined;
		}
		let scope = config.physical?.vcdScope;
		if (!scope) {
			const inputs = path.join(store.runDir(sim.id), 'inputs');
			const tbTop = sim.inputs.length ? store.sourceOf(sim).config.testbench?.top : undefined;
			const instance = testbenchSources(inputs, store.sourceOf(sim).config).map(f => instanceOf(config.top, fs.readFileSync(path.join(inputs, f), 'utf8'))).find(Boolean);
			scope = tbTop && instance ? `${tbTop}/${instance}` : undefined;
		}
		return scope ? { vcd, scope, run: sim.id } : undefined;
	}

	/** Netlist -> GDSII with OpenROAD (stage scripts in <extension>/flow) and a KLayout DEF + cell GDS merge. */
	private async placeAndRoute(store: RunStore, ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken, o: PnrOptions): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const platform = this.platform(config.physical!.platform);
		const fp = effectiveFloorplan(config, o.scenario);
		const from = o.fromStage ? PNR_STAGES.indexOf(o.fromStage) : 0;
		const to = o.stopAfter ? PNR_STAGES.indexOf(o.stopAfter) : PNR_STAGES.length - 1;
		if (from > to) {
			throw new UserError(`Cannot start at ${o.fromStage} and stop after ${o.stopAfter}.`);
		}
		const outDir = path.join(ctx.dir, PNR_DIR);
		const reportDir = path.join(outDir, 'reports');
		const imageDir = path.join(outDir, 'images');
		for (const d of [outDir, reportDir, imageDir]) {
			fs.mkdirSync(d, { recursive: true });
		}
		const settings = physicalDigest(config, fp.scenario ?? '');
		// Resuming: earlier stages' checkpoints, reports and images come from the previous run, which must
		// have been made from the same netlist and physical settings (else the result would mix two designs).
		if (from > 0) {
			if (!o.fromRun) {
				throw new UserError(`Resuming at ${o.fromStage} needs a previous run.`);
			}
			const prev = path.join(store.runDir(o.fromRun.id), PNR_DIR);
			for (const st of PNR_STAGES.slice(0, from)) {
				const checkpoint = path.join(prev, PNR_CHECKPOINT[st]);
				if (fs.existsSync(checkpoint)) {
					fs.copyFileSync(checkpoint, path.join(outDir, PNR_CHECKPOINT[st]));
				}
			}
			for (const sub of ['reports', 'images']) {
				for (const file of fs.existsSync(path.join(prev, sub)) ? fs.readdirSync(path.join(prev, sub)) : []) {
					const st = stageOfFile(file);
					if (st && PNR_STAGES.indexOf(st) < from) {
						fs.copyFileSync(path.join(prev, sub, file), path.join(outDir, sub, file));
					}
				}
			}
		}
		const threads = vscode.workspace.getConfiguration('siliconStudio').get<number>('physical.threads', 0) || Math.max(1, os.cpus().length);
		const p = config.physical!;
		const cfg: [string, unknown][] = [
			['platform_tcl', path.join(platform.dir, 'platform.tcl')],
			['design', config.top],
			['netlist', path.join(ctx.inputsDir, NETLIST_INPUT)],
			['sdc', expandEntries(ctx.inputsDir, config.constraints).files.map(f => path.join(ctx.inputsDir, f))],
			['out_dir', outDir],
			['report_dir', reportDir],
			['image_dir', imageDir],
			['threads', threads],
			['utilization', fp.utilization ?? platform.coreUtilization ?? 40],
			['aspect_ratio', fp.aspectRatio ?? 1],
			['core_margin', fp.coreMargin ?? 2],
			['die_area', fp.dieArea ?? ''],
			['core_area', fp.coreArea ?? ''],
			['place_density', fp.placeDensity ?? ''],
			['pin_constraints', (fp.pinConstraints ?? []).map(c => [c.side, c.pins])],
			['blockages', fp.blockages ?? []],
			['cts_buf', p.ctsBuffer ?? ''],
			['min_routing_layer', p.minRoutingLayer ?? ''],
			['max_routing_layer', p.maxRoutingLayer ?? ''],
			['drt_iterations', ''],
			['vcd', o.vcdScope && fs.existsSync(path.join(ctx.inputsDir, ACTIVITY_INPUT)) ? path.join(ctx.inputsDir, ACTIVITY_INPUT) : ''],
			['vcd_scope', o.vcdScope ?? ''],
			['ir_drop', p.irDrop === false ? 0 : 1],
		];
		const configTcl = path.join(outDir, 'config.tcl');
		fs.writeFileSync(configTcl, `# Generated by Silicon Studio for run ${ctx.run.id}\n${cfg.map(([k, v]) => `set ::cfg(${k}) ${tcl(v, tools.openroad)}`).join('\n')}\n`);
		ctx.run.metrics = {
			platform: platform.name,
			platformDigest: sha256File(path.join(platform.dir, 'platform.json')),
			physicalDigest: settings,
			scenario: fp.scenario,
			floorplan: fp,
			pnr: { stopAfter: o.stopAfter, fromStage: o.fromStage, fromRun: o.fromRun?.id, scenario: o.scenario, vcdScope: o.vcdScope, vcdRun: o.vcdRun },
			stages: {} as Record<string, unknown>,
		};
		const stages = ctx.run.metrics.stages as Record<string, unknown>;
		for (let i = 0; i < from; i++) {
			stages[PNR_STAGES[i]] = { status: 'reused', from: o.fromRun?.id, ...readJson(path.join(reportDir, `${PNR_STAGES[i]}.metrics.json`)) };
		}

		const messages: ToolMessage[] = [];
		const timeout = vscode.workspace.getConfiguration('siliconStudio').get<number>('physical.stageTimeoutSeconds', 3600) * 1000;
		const env = { SILICON_CONFIG: configTcl, QT_QPA_PLATFORM: 'offscreen' };
		// OpenROAD-flow-scripts implements floorplan .. route when it is selected (or, with "auto", installed); the signoff
		// stage (OpenRCX, OpenSTA, PDNSim) is always Silicon Studio's finish.tcl, so both engines report the same analyses.
		// Re-running from a stage continues ORFS checkpoints with the built-in stage scripts.
		const engine = p.engine ?? 'auto';
		const orfs = from === 0 && (engine === 'orfs' || (engine === 'auto' && orfsSetup(tools).ok));
		const orfsLast = orfs ? Math.min(to, PNR_STAGES.indexOf('route')) : -1;
		ctx.run.metrics.engine = orfs ? 'orfs' : 'builtin';
		if (orfs && !await this.orfsStages(ctx, tools, token, { platform, fp, from, to: orfsLast, outDir, reportDir, imageDir, threads, timeout, stages, messages })) {
			return messages;
		}
		if (engine === 'orfs' && from > 0) {
			ctx.run.notes.push(`Re-run from ${PNR_STAGES[from]}: the remaining stages ran with the built-in OpenROAD scripts on the previous run's checkpoints.`);
		}
		for (const stage of PNR_STAGES.slice(orfs ? orfsLast + 1 : from, to + 1)) {
			const r = await this.step(ctx, tools.openroad, ['-no_init', '-no_splash', '-threads', String(threads), '-exit', path.join(this.host.extensionPath, 'flow', `${stage}.tcl`)], ctx.dir, `pnr-${stage}.log`, token, timeout, env);
			const stageMessages = parseOpenroadLog(r.output);
			messages.push(...stageMessages);
			stages[stage] = { status: r.exitCode === 0 ? 'passed' : 'failed', ...readJson(path.join(reportDir, `${stage}.metrics.json`)) };
			if (r.timedOut || r.exitCode !== 0) {
				ctx.run.status = r.timedOut ? 'error' : 'failed';
				const first = stageMessages.find(m => m.severity === 'error')?.message ?? (r.timedOut ? `timed out after ${timeout / 1000}s` : `openroad exited with code ${r.exitCode}`);
				ctx.run.summary = `${stage} failed: ${first.split('\n')[0]}`;
				return messages;
			}
		}

		const finished = to === PNR_STAGES.length - 1;
		if (finished) {
			if (tools.klayout.mode === 'unavailable') {
				ctx.run.notes.push(`GDSII not written: ${tools.klayout.detail} (${INSTALL_HINT.klayout}).`);
			} else {
				const r = await this.step(ctx, tools.klayout, [path.join(this.host.extensionPath, 'flow', 'def2gds.py'), '--platform-tcl-json', path.join(platform.dir, 'platform.json'), '--def', path.join(outDir, '6_final.def'), '--out', path.join(outDir, '6_final.gds'), '--oas', path.join(outDir, '6_final.oas'), '--top', config.top], ctx.dir, 'gds-merge.log', token, timeout);
				if (r.exitCode !== 0) {
					messages.push({ tool: 'klayout', severity: 'error', message: `GDS merge failed: ${r.output.trim().split('\n').slice(-1)[0] ?? ''}` });
				}
				stages.gds = { status: r.exitCode === 0 && fs.existsSync(path.join(outDir, '6_final.gds')) ? 'passed' : 'failed', oasis: fs.existsSync(path.join(outDir, '6_final.oas')) ? 1 : 0 };
			}
		}

		const route = stages.route as { drc_violations?: number } | undefined;
		const fin = stages.finish as { setup_ws_ns?: number | null; fmax_mhz?: number; power_total_mw?: number; setup_violations?: number; hold_violations?: number } | undefined;
		const gridOk = (stages.pdn as { power_grid_ok?: number } | undefined)?.power_grid_ok;
		const fpm = stages.floorplan as { die_area_um2?: number; utilization_pct?: number } | undefined;
		const drc = route?.drc_violations;
		const gdsOk = (stages.gds as { status?: string } | undefined)?.status === 'passed';
		const parts = [
			finished ? (gdsOk ? 'GDSII written (6_final.gds)' : 'finished without GDSII') : `stopped after ${PNR_STAGES[to]}`,
			fp.scenario ? `scenario ${fp.scenario}` : undefined,
			fpm?.utilization_pct !== undefined && fpm.utilization_pct !== null ? `util ${Number(fpm.utilization_pct).toFixed(1)}%` : undefined,
			typeof drc === 'number' ? `${drc} DRC` : undefined,
			typeof fin?.setup_ws_ns === 'number' ? `setup slack ${fin.setup_ws_ns.toFixed(3)} ns` : finished && fin ? 'timing unconstrained' : undefined,
			typeof fin?.fmax_mhz === 'number' ? `fmax ${fin.fmax_mhz.toFixed(0)} MHz` : undefined,
			typeof fin?.power_total_mw === 'number' ? `${fin.power_total_mw.toFixed(3)} mW` : undefined,
		].filter(Boolean);
		const setupViolations = fin?.setup_violations ?? 0;
		const holdViolations = fin?.hold_violations ?? 0;
		if (typeof drc === 'number' && drc > 0) {
			ctx.run.status = 'failed';
			ctx.run.summary = `Routing left ${drc} DRC violation${drc === 1 ? '' : 's'}: ${parts.join(' · ')}`;
		} else if (finished && (setupViolations > 0 || holdViolations > 0)) {
			ctx.run.status = 'failed';
			ctx.run.summary = `Timing not met (${setupViolations} setup, ${holdViolations} hold violating endpoints): ${parts.join(' · ')}`;
		} else if (finished && fin && typeof fin.setup_ws_ns !== 'number') {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `${parts.join(' · ')} — no clock constrains the design (add create_clock to the SDC)`;
		} else if (gridOk === 0) {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `${parts.join(' · ')} — the power grid check reported problems (see reports/pdn_*.rpt)`;
		} else if (finished && !gdsOk) {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = parts.join(' · ');
		} else {
			ctx.run.status = 'passed';
			ctx.run.summary = parts.join(' · ');
		}
		if (o.vcdScope && finished) {
			ctx.run.notes.push(`Signoff power also uses the switching activity of simulation run ${o.vcdRun} (instance ${o.vcdScope}).`);
		}
		ctx.run.notes.push('A generated GDSII is not manufacturing-ready: run Physical Verification (DRC/LVS) and a foundry signoff before tape-out.');
		return messages;
	}

	/**
	 * Runs stages from..to with OpenROAD-flow-scripts (make targets of ORFS_STAGE_TARGETS) on the synthesized netlist and imports
	 * its checkpoints, metrics and reports under Silicon Studio's names. False when a stage failed (status and summary are set).
	 */
	private async orfsStages(ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken, o: {
		platform: PlatformInfo; fp: FloorplanSettings; from: number; to: number; outDir: string; reportDir: string; imageDir: string;
		threads: number; timeout: number; stages: Record<string, unknown>; messages: ToolMessage[];
	}): Promise<boolean> {
		const { config } = ctx.source;
		const p = config.physical!;
		const setup = orfsSetup(tools);
		if (!setup.ok) {
			throw new UserError(`OpenROAD-flow-scripts cannot run: ${setup.detail}. Set physical.engine to "auto" or "builtin", or see process-setup.md.`);
		}
		ctx.run.metrics!.orfs = { mode: setup.mode, flowDir: setup.flowDir, version: setup.version, image: setup.mode === 'docker' ? setup.image : undefined };
		// make splits values at whitespace and ORFS resolves real paths, so a project folder with a space cannot be its
		// WORK_HOME: ORFS works in a temporary folder; checkpoints, metrics, logs and reports are imported from there.
		const work = fs.mkdtempSync(path.join(os.tmpdir(), 'silicon-orfs-'));
		const keep = path.join(o.outDir, 'orfs');
		fs.mkdirSync(keep, { recursive: true });
		try {
			const sdcs = expandEntries(ctx.inputsDir, config.constraints).files;
			fs.writeFileSync(path.join(work, 'constraints.sdc'), sdcs.map(f => fs.readFileSync(path.join(ctx.inputsDir, f), 'utf8')).join('\n'));
			fs.copyFileSync(path.join(ctx.inputsDir, NETLIST_INPUT), path.join(work, 'netlist.v'));
			// The platform's power grid (ORFS's own nangate45 strap pitches do not fit small cores).
			fs.copyFileSync(o.platform.pdnTcl, path.join(work, 'pdn.tcl'));
			let mk: string;
			try {
				mk = orfsConfigMk({
					design: config.top, platform: o.platform.name, netlist: path.join(work, 'netlist.v'), sdc: [path.join(work, 'constraints.sdc')], floorplan: o.fp,
					minRoutingLayer: p.minRoutingLayer, maxRoutingLayer: p.maxRoutingLayer, extra: { PDN_TCL: path.join(work, 'pdn.tcl') },
				});
			} catch (e) {
				throw new UserError(e.message);
			}
			fs.writeFileSync(path.join(work, 'config.mk'), mk);
			fs.writeFileSync(path.join(keep, 'config.mk'), mk);
			const local = setup.mode === 'local';
			const native = (t: ToolInfo) => t.mode === 'native' ? t.command : undefined;
			for (const stage of PNR_STAGES.slice(o.from, o.to + 1)) {
				const plan = orfsPlan({
					flowDir: setup.flowDir, mode: setup.mode, image: setup.image, makeCommand: local ? tools.make.command : undefined,
					workDir: path.join(work, 'work'), configMkPath: path.join(work, 'config.mk'), targets: ORFS_STAGE_TARGETS[stage], threads: o.threads,
					openroad: local ? native(tools.openroad) : undefined, yosys: local ? native(tools.yosys) : undefined,
					klayout: local ? native(tools.klayoutApp) : undefined, python: local ? native(tools.klayout) : undefined,
				});
				fs.mkdirSync(plan.workDir, { recursive: true });
				const r = await this.step(ctx, local ? tools.make : tools.docker, plan.args, plan.cwd, `orfs-${stage}.log`, token, o.timeout, plan.env);
				const stageMessages = parseOpenroadLog(r.output);
				o.messages.push(...stageMessages);
				const imported = importOrfsResults({ workDir: plan.workDir, platform: o.platform.name, design: config.top, outDir: o.outDir, reportDir: o.reportDir });
				o.stages[stage] = { status: r.exitCode === 0 && imported.stages[stage] ? 'passed' : 'failed', ...imported.stages[stage] };
				if (r.timedOut || r.exitCode !== 0 || !imported.stages[stage]) {
					ctx.run.status = r.timedOut ? 'error' : 'failed';
					const first = stageMessages.find(m => m.severity === 'error')?.message ?? (r.timedOut ? `timed out after ${o.timeout / 1000}s` : `make exited with code ${r.exitCode}`);
					ctx.run.summary = `${stage} failed (OpenROAD-flow-scripts): ${first.split('\n')[0]}`;
					return false;
				}
			}
		} finally {
			// ORFS step logs are provenance; its results are already imported as checkpoints.
			for (const sub of ['logs', 'reports']) {
				const from = path.join(work, 'work', sub);
				if (fs.existsSync(from)) {
					fs.cpSync(from, path.join(keep, sub), { recursive: true });
				}
			}
			fs.rmSync(work, { recursive: true, force: true });
		}
		// ORFS saves no images without a usable Qt GUI: snapshot the checkpoints with OpenROAD's web renderer.
		if (tools.openroad.mode === 'native') {
			for (const stage of (['floorplan', 'place', 'route'] as PnrStage[]).filter(st => fs.existsSync(path.join(o.outDir, PNR_CHECKPOINT[st])))) {
				const script = path.join(o.outDir, 'orfs', `image_${stage}.tcl`);
				fs.writeFileSync(script, `read_db {${path.join(o.outDir, PNR_CHECKPOINT[stage])}}\nsave_image -web -width 1600 {${path.join(o.imageDir, `${stage}.png`)}}\n`);
				await this.step(ctx, tools.openroad, ['-no_init', '-no_splash', '-exit', script], ctx.dir, `orfs-image-${stage}.log`, token, o.timeout);
			}
		}
		ctx.run.notes.push(`Floorplan to routing ran in OpenROAD-flow-scripts (${setup.mode}${setup.version ? `, commit ${setup.version.slice(0, 7)}` : ''}); its own reports are in outputs/pnr/reports/orfs_*.`);
		return true;
	}

	/** Inputs of physical verification: a finished place-and-route run's GDSII, database and netlist, with the current silicon.json. */
	private verifySource(store: RunStore, pnr: RunRecord | undefined): RunSource {
		const dir = pnr && path.join(store.runDir(pnr.id), PNR_DIR);
		if (!pnr || !dir || !fs.existsSync(path.join(dir, '6_final.gds'))) {
			throw new UserError('Physical verification checks the GDSII of a finished place-and-route run: run place and route through signoff first.');
		}
		return {
			root: store.project.root,
			config: store.project.config,
			files: [CONFIG_FILE],
			extra: ['6_final.gds', '6_final.odb', '6_final.v'].filter(f => fs.existsSync(path.join(dir, f))).map(f => ({ from: path.join(dir, f), to: `${PNR_INPUT}/${f}` })),
		};
	}

	/**
	 * Physical verification (PRD 6.2 stage 9) of the routed GDSII: the platform's KLayout DRC/LVS decks, and Magic DRC +
	 * extraction with Netgen LVS for sky130 when Magic, Netgen and the sky130A PDK are installed.
	 */
	private async verify(_store: RunStore, ctx: RunContext, tools: Record<ToolName, ToolInfo>, token: vscode.CancellationToken): Promise<ToolMessage[]> {
		const { config } = ctx.source;
		const platform = this.platform(config.physical!.platform);
		const v = config.verification ?? {};
		const engine = v.engine ?? 'auto';
		const top = config.top;
		const input = (f: string) => path.join(ctx.inputsDir, PNR_INPUT, f);
		const gds = input('6_final.gds');
		const out = (f: string) => path.join(ctx.outputsDir, f);
		const checks: VerifyResult[] = [];
		const messages: ToolMessage[] = [];
		const klayout = engine !== 'magic';
		const magic = engine !== 'klayout' && platform.name.startsWith('sky130') && (engine === 'magic' || !tools.openroad.linuxCommand);
		const timeout = vscode.workspace.getConfiguration('siliconStudio').get<number>('physical.stageTimeoutSeconds', 3600) * 1000;
		const unavailable = (name: string, engineName: string, why: string) => checks.push({ name, engine: engineName, status: 'unavailable', summary: why });

		// Reference netlist for LVS: OpenROAD writes the routed design as CDL; the platform CDL holds the cell subcircuits.
		let cdl: string | undefined;
		const needCdl = v.lvs !== false && !!platform.cdl && fs.existsSync(input('6_final.odb'));
		if (needCdl && tools.openroad.mode === 'native' && ((klayout && tools.klayoutApp.mode === 'native' && platform.lvsDeck) || (magic && tools.netgen.mode === 'native'))) {
			// -masters is a Tcl list. Preserve a single entry under Silicon Studio.app and WSL Program Files.
			fs.writeFileSync(out('write_cdl.tcl'), `read_db ${tcl(input('6_final.odb'), tools.openroad)}\nwrite_cdl -masters ${tcl([platform.cdl], tools.openroad)} -include_fillers ${tcl(out('design.cdl'), tools.openroad)}\n`);
			const r = await this.step(ctx, tools.openroad, ['-no_init', '-no_splash', '-exit', out('write_cdl.tcl')], ctx.dir, 'write-cdl.log', token, timeout);
			if (r.exitCode === 0 && fs.existsSync(out('design.cdl'))) {
				cdl = out('design.cdl');
				fs.writeFileSync(out('lvs_reference.cdl'), fs.readFileSync(platform.cdl, 'utf8') + '\n' + fs.readFileSync(cdl, 'utf8'));
			} else {
				messages.push({ tool: 'openroad', severity: 'error', message: 'write_cdl failed: no reference netlist for LVS (see logs/write-cdl.log)' });
			}
		}

		if (klayout) {
			const deckName = (f: string) => `KLayout (${path.basename(f)})`;
			if (v.drc === false) {
				// not requested
			} else if (!platform.drcDeck) {
				unavailable('DRC', 'KLayout', `the ${platform.name} platform has no KLayout DRC deck`);
			} else if (tools.klayoutApp.mode !== 'native') {
				unavailable('DRC', deckName(platform.drcDeck), `the KLayout executable is not installed (${INSTALL_HINT.klayoutApp})`);
			} else {
				const r = await this.step(ctx, tools.klayoutApp, ['-b', '-r', platform.drcDeck, '-rd', `in_gds=${gds}`, '-rd', `report_file=${out('drc.lyrdb')}`], ctx.dir, 'klayout-drc.log', token, timeout);
				const db = readText(out('drc.lyrdb'));
				if (r.exitCode !== 0 || db === undefined) {
					checks.push({ name: 'DRC', engine: deckName(platform.drcDeck), status: 'error', summary: `KLayout DRC did not finish (exit ${r.exitCode}; see logs/klayout-drc.log)` });
				} else {
					const { total, details } = parseLyrdb(db);
					checks.push({ name: 'DRC', engine: deckName(platform.drcDeck), status: total ? 'failed' : 'passed', summary: total ? `${total} violation${total === 1 ? '' : 's'} in ${details.length} rule${details.length === 1 ? '' : 's'}` : `clean: 0 violations (${parseLyrdbRules(db)} rules checked)`, details, report: out('drc.lyrdb') });
				}
			}
			if (v.lvs === false) {
				// not requested
			} else if (!platform.lvsDeck || !platform.cdl) {
				unavailable('LVS', 'KLayout', `the ${platform.name} platform has no KLayout LVS deck${magic ? '' : ' (sky130hd has one)'}`);
			} else if (tools.klayoutApp.mode !== 'native') {
				unavailable('LVS', deckName(platform.lvsDeck), `the KLayout executable is not installed (${INSTALL_HINT.klayoutApp})`);
			} else if (!cdl) {
				checks.push({ name: 'LVS', engine: deckName(platform.lvsDeck), status: 'error', summary: 'no reference netlist (OpenROAD write_cdl failed)' });
			} else {
				const r = await this.step(ctx, tools.klayoutApp, ['-b', '-r', platform.lvsDeck, '-rd', `in_gds=${gds}`, '-rd', `cdl_file=${out('lvs_reference.cdl')}`, '-rd', `report_file=${out('lvs.lvsdb')}`, '-rd', `target_netlist=${out('extracted.cir')}`, '-rd', `top_cell=${top}`], ctx.dir, 'klayout-lvs.log', token, timeout);
				// The deck exits 0 either way; its log says whether the netlists match.
				const match = /Netlists match/.test(r.output) && !/Netlists don't match/.test(r.output);
				checks.push({ name: 'LVS', engine: deckName(platform.lvsDeck), status: r.exitCode !== 0 ? 'error' : match ? 'passed' : 'failed', summary: r.exitCode !== 0 ? `KLayout LVS did not finish (exit ${r.exitCode})` : match ? 'layout matches the routed netlist' : 'layout and netlist differ (see the .lvsdb report in KLayout)', report: fs.existsSync(out('lvs.lvsdb')) ? out('lvs.lvsdb') : undefined });
			}
		}

		if (magic) {
			const pdk = sky130Pdk();
			const missing = [tools.magic.mode !== 'native' && 'Magic', tools.netgen.mode !== 'native' && v.lvs !== false && 'Netgen', !pdk && 'the sky130A PDK (siliconStudio.pdk.root)'].filter(Boolean);
			if (missing.length && (tools.magic.mode !== 'native' || !pdk)) {
				if (v.drc !== false) {
					unavailable('DRC', 'Magic + sky130A', `needs ${missing.join(', ')} (see process-setup.md)`);
				}
				if (v.lvs !== false) {
					unavailable('LVS', 'Magic + Netgen', `needs ${missing.join(', ')} (see process-setup.md)`);
				}
			} else {
				const env = { PDK_ROOT: pdk!.root };
				fs.writeFileSync(out('magic.tcl'), [
					`gds read {${gds}}`,
					`load ${top}`,
					'select top cell',
					...(v.drc !== false ? ['drc style drc(full)', 'drc check', 'drc catchup', 'puts "DRCCOUNT=[drc list count total]"', 'foreach {why boxes} [drc listall why] { puts "DRCWHY\t[llength $boxes]\t$why" }'] : []),
					...(v.lvs !== false ? ['extract all', 'ext2spice lvs', `ext2spice -o {${out('layout.spice')}}`] : []),
					'quit -noprompt',
				].join('\n') + '\n');
				const r = await this.step(ctx, tools.magic, ['-dnull', '-noconsole', '-rcfile', pdk!.magicrc, out('magic.tcl')], ctx.outputsDir, 'magic.log', token, timeout, env);
				if (v.drc !== false) {
					const count = /DRCCOUNT=(\d+)/.exec(r.output);
					const details = [...r.output.matchAll(/^DRCWHY\t(\d+)\t(.*)$/gm)].map(m => ({ rule: m[2], count: +m[1] }));
					checks.push(count
						? { name: 'DRC', engine: 'Magic + sky130A drc(full)', status: +count[1] ? 'failed' : 'passed', summary: +count[1] ? `${count[1]} violation${count[1] === '1' ? '' : 's'}` : 'clean: 0 violations', details, report: path.join(ctx.logsDir, 'magic.log') }
						: { name: 'DRC', engine: 'Magic + sky130A', status: 'error', summary: `Magic did not finish (exit ${r.exitCode}; see logs/magic.log)` });
				}
				if (v.lvs !== false) {
					if (tools.netgen.mode !== 'native') {
						unavailable('LVS', 'Netgen', `Netgen is not installed (${INSTALL_HINT.netgen})`);
					} else if (!cdl || !fs.existsSync(out('layout.spice'))) {
						checks.push({ name: 'LVS', engine: 'Magic + Netgen', status: 'error', summary: !cdl ? 'no reference netlist (OpenROAD write_cdl failed)' : 'Magic extraction wrote no netlist (see logs/magic.log)' });
					} else {
						fs.writeFileSync(out('netgen.tcl'), [
							`set layout [readnet spice {${out('layout.spice')}}]`,
							`set reference [readnet spice {${pdk!.cellSpice}}]`,
							`readnet spice {${cdl}} $reference`,
							`lvs "$layout ${top}" "$reference ${top}" {${pdk!.netgenSetup}} {${out('netgen_lvs.out')}} -json`,
						].join('\n') + '\n');
						const n = await this.step(ctx, tools.netgen, ['-batch', 'source', out('netgen.tcl')], ctx.outputsDir, 'netgen.log', token, timeout, env);
						const report = readText(out('netgen_lvs.out')) ?? '';
						const match = /Circuits match uniquely/.test(n.output + report) && !/Netlists do not match|Circuits do not match/i.test(n.output + report);
						// The top cell is compared last; Circuit 1 is the layout. Fewer layout nets point to a short, more to an open.
						const counts = (what: string) => [...report.matchAll(new RegExp(`^Number of ${what}: (\\d+).*\\|Number of ${what}: (\\d+)`, 'gm'))].at(-1);
						const nets = counts('nets'), devices = counts('devices');
						const sizes = nets && devices ? ` (layout ${nets[1]} nets and ${devices[1]} devices, netlist ${nets[2]} nets and ${devices[2]} devices)` : '';
						checks.push({ name: 'LVS', engine: 'Magic extraction + Netgen', status: n.exitCode !== 0 && !match ? 'error' : match ? 'passed' : 'failed', summary: match ? 'circuits match uniquely' : `netlists do not match${sizes}; see netgen_lvs.out`, report: fs.existsSync(out('netgen_lvs.out')) ? out('netgen_lvs.out') : undefined });
					}
				}
			}
		}

		ctx.run.metrics = { platform: platform.name, engine, checks };
		const ran = checks.filter(c => c.status !== 'unavailable');
		const failed = ran.filter(c => c.status === 'failed');
		const errors = ran.filter(c => c.status === 'error');
		const line = (c: VerifyResult) => `${c.name} (${c.engine}): ${c.summary}`;
		if (!checks.length) {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = 'Nothing to check: verification.drc and verification.lvs are both off';
		} else if (failed.length) {
			ctx.run.status = 'failed';
			ctx.run.summary = failed.map(line).join('; ');
		} else if (errors.length) {
			ctx.run.status = 'error';
			ctx.run.summary = errors.map(line).join('; ');
		} else if (!ran.length) {
			ctx.run.status = 'inconclusive';
			ctx.run.summary = `No checker installed: ${checks.map(line).join('; ')}`;
		} else {
			ctx.run.status = ran.length === checks.length ? 'passed' : 'inconclusive';
			ctx.run.summary = checks.map(c => c.status === 'passed' ? `${c.name} clean (${c.engine})` : `${c.name} unavailable: ${c.summary}`).join('; ');
		}
		ctx.run.notes.push('Open-source decks: a clean result here is not a foundry signoff.');
		return messages;
	}

	/** Exports a stage checkpoint to outputs/pnr/layout_<stage>.json for the layout viewer (cached until the checkpoint changes). */
	async exportLayout(store: RunStore, run: RunRecord, stage: PnrStage, token: vscode.CancellationToken): Promise<string> {
		const tools = await this.host.tools.resolve();
		if (tools.openroad.mode === 'unavailable') {
			throw new UserError(`openroad is unavailable: ${INSTALL_HINT.openroad}.`);
		}
		const dir = path.join(store.runDir(run.id), PNR_DIR);
		const odb = path.join(dir, PNR_CHECKPOINT[stage]);
		if (!fs.existsSync(odb)) {
			throw new UserError(`Run ${run.id} has no ${stage} checkpoint.`);
		}
		const out = path.join(dir, `layout_${stage}.json`);
		if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(odb).mtimeMs) {
			return out;
		}
		const r = await exec(tools.openroad, ['-no_init', '-no_splash', '-exit', path.join(this.host.extensionPath, 'flow', 'export_layout.tcl')], {
			cwd: dir, timeoutMs: 10 * 60 * 1000, token, env: { SILICON_ODB: odb, SILICON_LAYOUT_OUT: out },
		});
		if (r.cancelled) {
			throw new Cancelled();
		}
		if (r.exitCode !== 0 || !fs.existsSync(out)) {
			const error = parseOpenroadLog(r.output).find(m => m.severity === 'error')?.message ?? r.output.trim().split('\n').slice(-1)[0];
			throw new Error(`Layout export failed: ${error}`);
		}
		return out;
	}

	/** Records whether a reproduction produced byte-identical outputs (logs and VCD dates excluded). */
	private compareWith(store: RunStore, ctx: RunContext, original: RunRecord): void {
		const differences: string[] = [];
		if (original.status !== ctx.run.status) {
			differences.push(`status: ${original.status} → ${ctx.run.status}`);
		}
		const compared = original.outputs.filter(o => o.path.startsWith('outputs/') && !NOT_COMPARED.test(o.path));
		for (const o of compared) {
			const a = path.join(store.runDir(original.id), o.path);
			const b = path.join(ctx.dir, o.path);
			if (!fs.existsSync(b)) {
				differences.push(`${o.path}: missing`);
			} else if (!fs.existsSync(a) || comparableDigest(a) !== comparableDigest(b)) {
				differences.push(`${o.path}: differs`);
			}
		}
		ctx.run.reproduction = { identical: differences.length === 0, compared: compared.length, differences };
		ctx.run.notes.push(differences.length
			? `Reproduction of ${original.id} differs: ${differences.join('; ')}`
			: `Reproduced ${original.id}: all ${compared.length} outputs identical.`);
	}
}
