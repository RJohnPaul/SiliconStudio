/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — the Timing Explorer's model: parses timing_paths.json (written by
 *  write_timing_json in flow/common.tcl, from OpenSTA) into a summary, critical paths and a
 *  slack histogram for the cockpit's Timing tab. Pure functions; every time is in ns.
 *--------------------------------------------------------------------------------------------*/

export interface TimingStage {
	pin: string;
	/** library cell, or the design name for a port */
	cell: string;
	/** '' for a top-level port */
	instance: string;
	net?: string;
	fanout?: number;
	/** delay added by this stage (wire or cell arc) */
	incr: number;
	arrival: number;
	slew?: number;
	/** load capacitance on a driver pin, fF */
	cap?: number;
}

export interface TimingPath {
	kind: 'setup' | 'hold';
	startpoint: string;
	endpoint: string;
	group: string;
	launchClock?: string;
	captureClock?: string;
	slack: number;
	arrival: number;
	required: number;
	/** combinational cells between startpoint and endpoint */
	levels: number;
	/** launch clock arrival at the startpoint (clock latency), 0 for ideal clocks */
	launch: number;
	stages: TimingStage[];
}

export interface HistogramBin {
	lo: number;
	hi: number;
	count: number;
	tone: 'ok' | 'warn' | 'bad';
}

export interface TimingHistogram {
	bins: HistogramBin[];
	/** slack axis ticks, ns */
	ticks: number[];
	step: number;
	/** slack below which a bin counts as tight (warn) */
	warnNs: number;
	/** count axis: top of the scale and its ticks (0 first) */
	countMax: number;
	countTicks: number[];
}

export interface TimingSummary {
	/** worst setup slack (negative when violated) */
	wns?: number;
	tns?: number;
	failing?: number;
	endpoints: number;
	holdWs?: number;
	holdTns?: number;
	holdFailing?: number;
	fmaxMhz?: number;
	periodNs?: number;
	clock?: string;
}

export interface TimingModel {
	summary: TimingSummary;
	setup: TimingPath[];
	hold: TimingPath[];
	/** worst setup slack of every endpoint (worst first) */
	histogram?: TimingHistogram;
}

/** OpenSTA also writes x/y (m) per pin; the cockpit has no use for them yet. */
interface RawPoint { instance?: string; cell?: string; pin?: string; net?: string; arrival?: number; capacitance?: number; slew?: number }
interface RawCheck {
	path_group?: string; path_type?: string; startpoint?: string; endpoint?: string; source_clock?: string; target_clock?: string;
	source_clock_path?: RawPoint[]; source_path?: RawPoint[]; data_arrival_time?: number; required_time?: number; slack?: number;
}
interface RawTiming {
	clocks?: { name: string; period_ns: number | null }[];
	metrics?: Record<string, number | null>;
	setup?: { checks?: RawCheck[] };
	hold?: { checks?: RawCheck[] };
	fanout?: Record<string, number>;
	endpoints?: [string, number | null][];
}

const NS = 1e9;

/** 1, 2 or 5 times a power of ten, at least `raw` (waveform.js niceStep, without its integer floor). */
export function niceStep(raw: number): number {
	if (!(raw > 0) || !isFinite(raw)) {
		return 1;
	}
	const p = Math.pow(10, Math.floor(Math.log10(raw)));
	const m = raw / p;
	return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}

/** Rounds away float noise from multiples of a step (0.30000000000000004 -> 0.3). */
function clean(v: number): number {
	return +v.toPrecision(12);
}

// One synchronous Rust instance per extension host. A chart never retains the scratch views.
interface TimingKernel {
	memory: { buffer: ArrayBuffer };
	input(): number;
	range(length: number): number;
	maximum(): number;
	histogram(length: number, step: number, first: number, bins: number): number;
}
let cachedKernel: TimingKernel | null | undefined;
function kernel(): TimingKernel | null {
	if (cachedKernel !== undefined) { return cachedKernel; }
	try {
		const bytes = require('node:fs').readFileSync(require('node:path').join(__dirname, '../resources/timing.wasm'));
		const wasm = (globalThis as unknown as { WebAssembly: {
			Module: new (bytes: Uint8Array) => object;
			Instance: new (mod: object) => { exports: TimingKernel };
		} }).WebAssembly;
		cachedKernel = new wasm.Instance(new wasm.Module(bytes)).exports;
	} catch { cachedKernel = null; }
	return cachedKernel;
}

export function timingBackend(): 'rust-wasm' | 'typescript' {
	return kernel() ? 'rust-wasm' : 'typescript';
}

/**
 * Bins endpoint slacks (ns) on nice boundaries (about `target` bins, zero always an edge), with axis ticks.
 * A bin is bad when it lies below zero, warn when it reaches below `warnNs`.
 */
export function slackHistogram(slacks: number[], warnNs: number, target = 32): TimingHistogram | undefined {
	// Spreading the full report into Math.min/max exceeds V8's argument limit on large designs.
	const rust = slacks.length >= 1024 && slacks.length <= 262144 && target === 32 ? kernel() : null;
	let min = Infinity;
	let max = -Infinity;
	if (rust) {
		new Float64Array(rust.memory.buffer, rust.input(), slacks.length).set(slacks);
		min = rust.range(slacks.length);
		max = rust.maximum();
	} else {
		for (const v of slacks) {
			if (!Number.isFinite(v)) { continue; }
			min = Math.min(min, v);
			max = Math.max(max, v);
		}
	}
	if (min === Infinity) { return undefined; }
	if (max - min < 1e-9) {
		const pad = Math.max(Math.abs(min) * 0.05, 0.005);
		min -= pad;
		max += pad;
	}
	const step = niceStep((max - min) / target);
	const first = Math.floor(min / step + 1e-9);
	const n = Math.max(1, Math.floor(max / step + 1e-9) - first + 1);
	const bins: HistogramBin[] = Array.from({ length: n }, (_, i) => {
		const lo = clean((first + i) * step);
		const hi = clean((first + i + 1) * step);
		return { lo, hi, count: 0, tone: hi <= 0 ? 'bad' : lo < warnNs ? 'warn' : 'ok' };
	});
	if (rust && n <= 64) {
		const offset = rust.histogram(slacks.length, step, first, n);
		const counts = new Uint32Array(rust.memory.buffer, offset, n);
		for (let i = 0; i < n; i++) { bins[i].count = counts[i]; }
	} else {
		for (const v of slacks) {
			if (!Number.isFinite(v)) { continue; }
			bins[Math.min(n - 1, Math.max(0, Math.floor(v / step + 1e-9) - first))].count++;
		}
	}
	const lo = bins[0].lo;
	const hi = bins[n - 1].hi;
	const tickStep = niceStep((hi - lo) / 10);
	const ticks: number[] = [];
	for (let t = Math.ceil(lo / tickStep - 1e-9); t * tickStep <= hi + 1e-9; t++) {
		ticks.push(clean(t * tickStep));
	}
	const most = Math.max(...bins.map(b => b.count));
	const countStep = Math.max(1, niceStep(most / 3));
	const countMax = Math.ceil(most / countStep) * countStep;
	const countTicks = Array.from({ length: countMax / countStep + 1 }, (_, i) => i * countStep);
	return { bins, ticks, step, warnNs, countMax, countTicks };
}

function ns(v: number | undefined): number {
	return typeof v === 'number' ? v * NS : NaN;
}

function finite(v: number | null | undefined): number | undefined {
	return typeof v === 'number' && isFinite(v) ? v : undefined;
}

/** One OpenSTA JSON check as a path: stage increments from consecutive arrivals, logic levels from driver pins. */
export function toPath(check: RawCheck, kind: 'setup' | 'hold', fanout: Record<string, number> = {}): TimingPath {
	const points = check.source_path ?? [];
	const clockPath = check.source_clock_path ?? [];
	const launch = clockPath.length ? ns(clockPath[clockPath.length - 1].arrival) : 0;
	let previous = launch;
	const stages = points.map(p => {
		const arrival = ns(p.arrival);
		const stage: TimingStage = {
			pin: p.pin ?? '', cell: p.cell ?? '', instance: p.instance ?? '', net: p.net || undefined,
			incr: arrival - previous, arrival,
			slew: p.slew !== undefined ? ns(p.slew) : undefined,
			cap: p.capacitance !== undefined ? p.capacitance * 1e15 : undefined,
		};
		// Driver pins (cell outputs, input ports) carry the load capacitance; their net's fanout belongs to them.
		if (p.capacitance !== undefined && p.net && fanout[p.net] !== undefined) {
			stage.fanout = fanout[p.net];
		}
		previous = arrival;
		return stage;
	});
	const drivers = points.filter(p => p.capacitance !== undefined && p.instance);
	const startsAtCell = !!points[0]?.instance && points[0].capacitance !== undefined;
	return {
		kind,
		startpoint: check.startpoint ?? points[0]?.pin ?? '?',
		endpoint: check.endpoint ?? points[points.length - 1]?.pin ?? '?',
		group: check.path_group ?? '',
		launchClock: check.source_clock,
		captureClock: check.target_clock,
		slack: ns(check.slack),
		arrival: ns(check.data_arrival_time),
		required: ns(check.required_time),
		levels: Math.max(0, drivers.length - (startsAtCell ? 1 : 0)),
		launch,
		stages,
	};
}

/** The Timing tab's model of one timing_paths.json. */
export function timingModel(raw: RawTiming): TimingModel {
	const m = raw.metrics ?? {};
	const clock = (raw.clocks ?? []).find(c => finite(c.period_ns) !== undefined);
	const periodNs = finite(clock?.period_ns);
	const slacks = (raw.endpoints ?? []).map(e => finite(e[1])).filter((v): v is number => v !== undefined);
	const wns = finite(m.setup_ws_ns) ?? (slacks.length ? slacks.reduce((low, v) => Math.min(low, v), Infinity) : undefined);
	const fmax = periodNs !== undefined && wns !== undefined && periodNs - wns > 0 ? 1000 / (periodNs - wns) : finite(m.fmax_mhz);
	const fanout = raw.fanout ?? {};
	return {
		summary: {
			wns,
			tns: finite(m.setup_tns_ns) ?? (slacks.length ? slacks.filter(v => v < 0).reduce((a, b) => a + b, 0) : undefined),
			failing: finite(m.setup_violations) ?? (slacks.length ? slacks.filter(v => v < 0).length : undefined),
			endpoints: slacks.length,
			holdWs: finite(m.hold_ws_ns),
			holdTns: finite(m.hold_tns_ns),
			holdFailing: finite(m.hold_violations),
			fmaxMhz: fmax,
			periodNs,
			clock: clock?.name,
		},
		setup: (raw.setup?.checks ?? []).map(c => toPath(c, 'setup', fanout)),
		hold: (raw.hold?.checks ?? []).map(c => toPath(c, 'hold', fanout)),
		histogram: slackHistogram(slacks, periodNs !== undefined ? periodNs * 0.1 : 0.1),
	};
}

export function parseTiming(text: string): TimingModel {
	return timingModel(JSON.parse(text) as RawTiming);
}

function pad(cells: string[][]): string {
	const widths = cells[0].map((_, i) => Math.max(...cells.map(r => r[i].length)));
	return cells.map(r => r.map((c, i) => i < 3 ? c.padEnd(widths[i]) : c.padStart(widths[i])).join('  ').trimEnd()).join('\n');
}

/**
 * A path as a compact plain-text table (the context Flip gets with "Ask Flip"), then its three largest stage delays:
 * small models skim tables and name the wrong stages otherwise.
 */
export function pathText(p: TimingPath, source?: string): string {
	const f = (v: number | undefined) => v === undefined || !isFinite(v) ? '-' : v.toFixed(3);
	const clocks = p.launchClock || p.captureClock ? `, clock ${p.launchClock ?? 'none'} -> ${p.captureClock ?? 'none'}` : '';
	const rows = p.stages.map(s => [s.pin, s.instance ? s.cell : '(port)', s.net ?? '', s.fanout !== undefined ? String(s.fanout) : '', f(s.incr), f(s.arrival), f(s.slew)]);
	const big = p.stages.filter(s => s.incr > 0).sort((a, b) => b.incr - a.incr).slice(0, 3);
	return [
		`${p.kind === 'setup' ? 'Setup' : 'Hold'} path${source ? ` (${source})` : ''}: ${p.startpoint} -> ${p.endpoint} (group ${p.group || '-'}${clocks})`,
		`Slack ${f(p.slack)} ns ${p.slack < 0 ? '(VIOLATED)' : '(met)'}: required ${f(p.required)} ns, arrival ${f(p.arrival)} ns; ${p.levels} logic level${p.levels === 1 ? '' : 's'}; launch clock latency ${f(p.launch)} ns`,
		'Times in ns.',
		pad([['Pin', 'Cell', 'Net', 'Fanout', 'Incr', 'Arrival', 'Slew'], ...rows]),
		// No data-path total here: qwen3:4b compared it with the required time ("0.340 ns exceeds the required 0.327 ns").
		...big.length ? [`Largest delays: ${big.map(s => `${s.pin} ${s.instance ? s.cell : '(port)'} ${s.incr.toFixed(3)} ns`).join(', ')}.`] : [],
	].join('\n');
}

const signed = (v: number) => `${v < 0 ? '-' : '+'}${Math.abs(v).toFixed(3)} ns`;
const mhz = (v: number) => `${+v.toFixed(1)} MHz`;

/** One verdict line per check, worded so that a small model cannot misread it. */
function verdict(name: string, ws: number | undefined, tns: number | undefined, failing: number | undefined, endpoints: number): string {
	if (ws === undefined) {
		return `${name}: no data.`;
	}
	const of = endpoints ? ` of ${endpoints} endpoint${endpoints === 1 ? '' : 's'}` : ` endpoint${failing === 1 ? '' : 's'}`;
	if (ws < 0 || (failing ?? 0) > 0) {
		return `${name}: VIOLATED, worst slack ${signed(ws)}${tns !== undefined ? `, TNS ${signed(tns)}` : ''}${failing !== undefined ? `, ${failing}${of} ${failing === 1 ? 'fails' : 'fail'}` : ''}.`;
	}
	return `${name}: MET${endpoints ? ` on all ${endpoints} endpoints` : ''}, no violations, worst slack ${signed(ws)}.`;
}

/** The checks that fail: negative worst slack or failing endpoints. */
export function violatedChecks(m: TimingModel): ('setup' | 'hold')[] {
	const s = m.summary;
	return [
		...s.wns !== undefined && (s.wns < 0 || (s.failing ?? 0) > 0) ? ['setup' as const] : [],
		...s.holdWs !== undefined && (s.holdWs < 0 || (s.holdFailing ?? 0) > 0) ? ['hold' as const] : [],
	];
}

/**
 * Plain-text facts about a timing model for Flip (small local models): verdict lines for setup and hold, the clock,
 * fmax against the target, then (with `paths`) the worst setup and hold paths as pathText() tables, or up to three
 * of the worst failing paths of a violated check.
 */
export function timingFacts(m: TimingModel, opts: { paths?: boolean; source?: string } = {}): string {
	const s = m.summary;
	const bad = violatedChecks(m);
	const setupBad = bad.includes('setup');
	const holdBad = bad.includes('hold');
	const lines = [
		verdict('Setup', s.wns, s.tns, s.failing, s.endpoints),
		verdict('Hold', s.holdWs, s.holdTns, s.holdFailing, 0),
		s.periodNs !== undefined ? `Clock ${s.clock ?? '?'}: period ${s.periodNs.toFixed(3)} ns, target ${mhz(1000 / s.periodNs)}.` : 'Clock: none constrained.',
	];
	if (s.fmaxMhz !== undefined) {
		const target = s.periodNs !== undefined ? 1000 / s.periodNs : undefined;
		lines.push(target === undefined ? `Fmax: ${mhz(s.fmaxMhz)}.`
			: setupBad ? `Fmax: ${mhz(s.fmaxMhz)}, BELOW the ${mhz(target)} target.\nMinimum clock period that meets setup: ${(1000 / s.fmaxMhz).toFixed(3)} ns (now ${s.periodNs!.toFixed(3)} ns).`
				: `Fmax: ${mhz(s.fmaxMhz)}, above the ${mhz(target)} target (${(s.fmaxMhz / target).toFixed(2)}x).`);
	}
	if (opts.paths !== false) {
		const worst = (paths: TimingPath[], bad: boolean, name: string) => {
			const sorted = [...paths].sort((a, b) => a.slack - b.slack);
			const failing = sorted.filter(p => p.slack < 0);
			const shown = bad && failing.length ? failing.slice(0, 3) : sorted.slice(0, 1);
			if (shown.length) {
				lines.push('', shown.length > 1 ? `The ${shown.length} worst failing ${name} paths:` : `Worst ${name} path:`, ...shown.map(p => pathText(p, opts.source)));
			}
		};
		worst(m.setup, setupBad, 'setup');
		worst(m.hold, holdBad, 'hold');
	}
	return lines.join('\n');
}
