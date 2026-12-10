/*---------------------------------------------------------------------------------------------
 *  Silicon Studio - netlist schematic rendering (Yosys write_json -> themeable SVG).
 *  Standard cells and Yosys internal cells are classified (src/liberty.ts) and drawn with textbook
 *  symbols; netlistsvg builds the graph and draws it, ELK lays it out with a layering computed here
 *  (small graphs: several runs, keeping the one with the fewest crossings).
 *  Runs in the extension host; no 'vscode' import.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import { createRequire } from 'module';
import { CellClass, classifyLibertyCells, classifyYosysCell, FlopClass, GateClass } from './liberty';

export interface SchematicResult { svg: string; module: string; cellCount: number; truncated: false }

type Bits = (number | string)[];
interface YosysCell { type: string; parameters?: Record<string, unknown>; attributes?: Record<string, unknown>; port_directions?: Record<string, string>; connections?: Record<string, Bits> }
interface YosysModule {
	attributes?: Record<string, unknown>;
	ports?: Record<string, { direction: string; bits: Bits; offset?: number; upto?: number }>;
	cells?: Record<string, YosysCell>;
	netnames?: Record<string, { bits: Bits; hide_name?: unknown; offset?: number; upto?: number }>;
}
interface YosysNetlist { modules?: Record<string, YosysModule> }

interface ElkNode { id: string; x?: number; y?: number; width: number; height: number; ports?: { id: string; layoutOptions?: Record<string, unknown> }[]; layoutOptions?: Record<string, unknown> }
interface ElkPoint { x: number; y: number }
interface ElkEdge {
	id: string; sources?: string[]; targets?: string[]; sourcePort?: string; targetPort?: string; layoutOptions?: Record<string, unknown>;
	sections?: { startPoint: ElkPoint; endPoint: ElkPoint; bendPoints?: ElkPoint[] }[];
}
interface ElkGraph { id: string; children: ElkNode[]; edges: ElkEdge[] }
interface NetlistSvg {
	skin: { skin: unknown; getProperties(): { layoutEngine: Record<string, unknown>; constants?: boolean; splitsAndJoins?: boolean } };
	parse(svg: string): unknown;
	FlatModule: new (netlist: unknown) => { addConstants(): void; addSplitsJoins(): void; createWires(): void };
	buildElkGraph(flat: unknown): ElkGraph;
	/** Net of each ELK edge id, read by draw for the net_* classes. */
	wireNames(): Record<string, string>;
	layout(graph: ElkGraph, opts: { layoutOptions: Record<string, unknown> }): Promise<ElkGraph>;
	draw(graph: ElkGraph, flat: unknown): string;
}

// netlistsvg keeps layout state in module-level globals, so renders must never overlap.
let renderQueue: Promise<unknown> = Promise.resolve();
let netlistsvg: NetlistSvg | undefined;

/** netlistsvg's pipeline (lib/index.ts) taken apart so the ELK graph can be tuned before layout. */
function loadNetlistSvg(): NetlistSvg {
	if (!netlistsvg) {
		const req = createRequire(require.resolve('netlistsvg'));
		const ELK = req('elkjs');
		const elk = new ELK();
		netlistsvg = {
			skin: req('./Skin').default,
			parse: req('onml').p,
			FlatModule: req('./FlatModule').FlatModule,
			buildElkGraph: req('./elkGraph').buildElkGraph,
			wireNames: () => req('./elkGraph').ElkModel.wireNameLookup,
			layout: (graph, opts) => elk.layout(graph, opts),
			draw: req('./drawModule').default,
		};
	}
	return netlistsvg!;
}

// Yosys writes integer attributes as binary strings ("000...001"); hide_name is a plain number.
const isSet = (v: unknown) => typeof v === 'string' ? v.includes('1') : !!v;

// netlistsvg concatenates names into the SVG without escaping them.
const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// netlistsvg also splits label ids ("<node>.label.<attr>") at dots, so node names carry a stand-in.
const DOT = '\u2024';
const nodeKey = (s: string) => esc(s).split('.').join(DOT);
const escKeys = <T>(o: Record<string, T> = {}) => Object.fromEntries(Object.entries(o).map(([k, v]) => [esc(k), v]));
const num = (v: number) => String(Math.round(v * 100) / 100);

// ---- Symbols -------------------------------------------------------------------------------------
// Generated netlistsvg templates: <g s:width s:height> with port anchors <g s:pid s:x s:y> on the node
// border and labels as <text s:attribute> (filled from cell attributes ss_name / ss_type).

interface Symbol { body: string; width: number; height: number; pins: Record<string, string> }

const BUBBLE = 7;
const text = (x: number, y: number, cls: string, s: string) => `<text x="${num(x)}" y="${num(y)}" class="${cls}">${s}</text>`;
const line = (x1: number, y1: number, x2: number, y2: number) => `<line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}"/>`;
const bubble = (cx: number, cy: number) => `<circle cx="${num(cx)}" cy="${num(cy)}" r="3.5"/>`;
const anchor = (pid: string, x: number, y: number) => `<g s:pid="${pid}" s:x="${num(x)}" s:y="${num(y)}"/>`;
const attrText = (x: number, y: number, cls: string, attr: string) => `<text x="${num(x)}" y="${num(y)}" class="${cls}" s:attribute="${attr}">${attr}</text>`;

/** Label band above a symbol: instance name (bold) and/or cell type (small). */
function labels(cx: number, name: boolean, type: boolean, cls = 'ss-mid'): { band: number; svg: string } {
	const svg = (name ? attrText(cx, 9, `ss-name ${cls}`, 'ss_name') : '') + (type ? attrText(cx, name ? 19 : 8, `ss-type ${cls}`, 'ss_type') : '');
	return { band: (name ? 12 : 0) + (type ? 10 : 0), svg };
}

/** D flip-flop / latch: D, enable and sync reset upper left, clock triangle lower left, Q/Q̄ right, reset bottom, set top. */
function flopSymbol(c: FlopClass, name: boolean, type: boolean): Symbol {
	const left: { pid: string; pin: string; label: string; low: boolean }[] = [{ pid: 'D', pin: c.d, label: 'D', low: false }];
	if (c.syncReset) { left.push({ pid: 'SR', pin: c.syncReset.pin, label: c.syncReset.value ? 'SSET' : 'SCLR', low: c.syncReset.low }); }
	if (c.enable) { left.push({ pid: 'E', pin: c.enable.pin, label: 'EN', low: c.enable.low }); }
	left.push({ pid: 'C', pin: c.clock.pin, label: c.kind === 'latch' ? 'G' : '', low: c.clock.low });
	const lm = left.some(p => p.low) ? BUBBLE : 0;
	const w = 50, h = Math.max(60, 15 * left.length + 15), cx = lm + w / 2;
	const lab = labels(c.set ? cx - 6 : cx, name, type, c.set ? 'ss-end' : 'ss-mid');
	const top = Math.max(lab.band, c.set ? 8 : 0);
	const pins: Record<string, string> = {};
	let s = lab.svg + `<rect x="${lm}" y="${top}" width="${w}" height="${h}"/>`;
	left.forEach((p, i) => {
		const y = top + (i === left.length - 1 ? h - 15 : 15 + 15 * i);
		pins[p.pid] = p.pin;
		s += anchor(p.pid, 0, y) + (p.low ? bubble(lm - 3.5, y) : lm ? line(0, y, lm, y) : '');
		if (p.pid === 'C' && c.kind === 'ff') {
			s += `<path d="M${lm},${num(y - 6)} L${lm + 9},${num(y)} L${lm},${num(y + 6)}"/>`;
		} else {
			s += text(lm + 4, y + 3.5, 'ss-pin', p.label);
		}
	});
	for (const [pid, pin, y] of [['Q', c.q, top + 15], ['QN', c.qn, top + h - 15]] as const) {
		if (pin) {
			pins[pid] = pin;
			s += anchor(pid, lm + w, y) + text(lm + w - 4, y + 3.5, 'ss-pin ss-end', 'Q') + (pid === 'QN' ? line(lm + w - 10.5, y - 5.5, lm + w - 4, y - 5.5) : '');
		}
	}
	let height = top + h;
	if (c.reset) {
		pins.R = c.reset.pin;
		height += c.reset.low ? BUBBLE : 0;
		s += anchor('R', cx, height) + (c.reset.low ? bubble(cx, top + h + 3.5) : '') + text(cx, top + h - 4, 'ss-pin ss-mid', 'R');
	}
	if (c.set) {
		pins.S = c.set.pin;
		s += anchor('S', cx, 0) + (c.set.low ? bubble(cx, top - 3.5) + line(cx, 0, cx, top - BUBBLE) : line(cx, 0, cx, top)) + text(cx, top + 11, 'ss-pin ss-mid', 'S');
	}
	return { body: s, width: lm + w, height, pins };
}

const SHAPE: Record<GateClass['fn'], string> = { BUF: 'BUF', NOT: 'BUF', AND: 'AND', NAND: 'AND', OR: 'OR', NOR: 'OR', XOR: 'XOR', XNOR: 'XOR' };

/** ANSI distinctive-shape gates with 1-4 inputs; bubbles on inverted inputs and inverting outputs. */
function gateSymbol(c: GateClass, type: boolean): Symbol {
	const n = c.inputs.length;
	const lm = c.inverted.length ? BUBBLE : 0;
	const t = labels(0, false, type).band;
	const h = n === 1 ? 20 : 10 * (n + 1);
	const fn = SHAPE[c.fn];
	const inverting = /^(NOT|NAND|NOR|XNOR)$/.test(c.fn);
	const orLike = fn === 'OR' || fn === 'XOR';
	const x0 = lm + (fn === 'XOR' ? 6 : 0);
	const back = h * 0.25; // control point of the concave back of OR/XOR
	let w: number;
	let s: string;
	if (n === 1) {
		w = 22;
		s = `<path d="M${x0},${t} L${x0 + w},${t + 10} L${x0},${t + 20} Z"/>`;
	} else if (!orLike) {
		const r = h / 2;
		w = 12 + r;
		s = `<path d="M${x0},${t} H${x0 + 12} A${r},${r} 0 0 1 ${x0 + 12},${t + h} H${x0} Z"/>`;
	} else {
		w = 18 + h / 2;
		s = `<path d="M${x0},${t} Q${num(x0 + w * 0.65)},${t} ${x0 + w},${t + h / 2} Q${num(x0 + w * 0.65)},${t + h} ${x0},${t + h} Q${num(x0 + back)},${t + h / 2} ${x0},${t} Z"/>`;
		if (fn === 'XOR') { s += `<path d="M${lm},${t} Q${num(lm + back)},${t + h / 2} ${lm},${t + h}"/>`; }
	}
	const right = x0 + w;
	const pins: Record<string, string> = { Y: c.output };
	c.inputs.forEach((p, i) => {
		const pid = 'ABCD'[i];
		const y = n === 1 ? 10 : 10 * (i + 1);
		const k = y / h;
		const curve = orLike ? 2 * k * (1 - k) * back + (x0 - lm) : 0; // where the input meets the body
		pins[pid] = p;
		s += anchor(pid, 0, t + y) + (c.inverted.includes(p) ? bubble(3.5, t + y) + (curve > 0.5 ? line(BUBBLE, t + y, lm + curve, t + y) : '') : line(0, t + y, lm + curve, t + y));
	});
	s += inverting ? bubble(right + 3.5, t + h / 2) : '';
	const width = right + (inverting ? BUBBLE : 0);
	s += anchor('Y', width, t + h / 2) + labels(width / 2, false, type).svg;
	return { body: s, width, height: t + h, pins };
}

/** 2:1 mux: input 0 above input 1, select from below. */
function muxSymbol(a: string, b: string, select: string, output: string, type: boolean): Symbol {
	const lab = labels(15, false, type);
	const t = lab.band;
	const s = lab.svg + `<path d="M0,${t} L30,${t + 10} L30,${t + 40} L0,${t + 50} Z"/>` + line(15, t + 45, 15, t + 50)
		+ text(4, t + 18, 'ss-pin', '0') + text(4, t + 38, 'ss-pin', '1')
		+ anchor('A', 0, t + 15) + anchor('B', 0, t + 35) + anchor('S', 15, t + 50) + anchor('Y', 30, t + 25);
	return { body: s, width: 30, height: t + 50, pins: { A: a, B: b, S: select, Y: output } };
}

function symbolFor(c: CellClass, name: boolean, type: boolean): Symbol {
	return c.kind === 'gate' ? gateSymbol(c, type) : c.kind === 'mux' ? muxSymbol(c.a, c.b, c.select, c.output, type) : flopSymbol(c, name, type);
}

// ---- Netlist preparation -------------------------------------------------------------------------

/** Readable names of single bits ("q[0]", "clk"), from visible netnames; ports win over other aliases. */
function bitNames(mod: YosysModule): Map<number, { net: string; index?: number }> {
	const out = new Map<number, { net: string; index?: number }>();
	const nets = Object.entries(mod.netnames ?? {}).filter(([, w]) => !isSet(w.hide_name))
		.sort(([a], [b]) => Number(!!mod.ports?.[a]) - Number(!!mod.ports?.[b]) || b.length - a.length); // best last
	for (const [net, w] of nets) {
		w.bits.forEach((b, i) => {
			if (typeof b === 'number') {
				out.set(b, w.bits.length === 1 ? { net } : { net, index: (w.offset ?? 0) + (isSet(w.upto) ? w.bits.length - 1 - i : i) });
			}
		});
	}
	return out;
}

/** Name of a group of bits: "q[0]", "q", "q[3:1]"; undefined unless the bits are one readable slice. */
function sliceName(bits: Bits, names: Map<number, { net: string; index?: number }>, mod: YosysModule): string | undefined {
	const parts = bits.map(b => typeof b === 'number' ? names.get(b) : undefined);
	const first = parts[0];
	if (!first || parts.some((p, i) => p?.net !== first.net || (p.index ?? 0) - (first.index ?? 0) !== i * Math.sign((parts[1]?.index ?? 1) - (first.index ?? 0)))) {
		return undefined;
	}
	if (first.index === undefined) { return first.net; }
	const last = parts[parts.length - 1]!.index!;
	return parts.length === 1 ? `${first.net}[${first.index}]` : parts.length === mod.netnames?.[first.net]?.bits.length ? first.net : `${first.net}[${Math.max(first.index, last)}:${Math.min(first.index, last)}]`;
}

/** Cell type as shown: hdlname for paramod instances, without the library prefix of sky130-style names. */
const shortType = (type: string) => type.replace(/^\\/, '').replace(/^[a-z0-9]+_fd_sc_\w+?__/, '');

// ---- Layering --------------------------------------------------------------------------------------

const portOwners = (graph: ElkGraph) => new Map(graph.children.flatMap(c => (c.ports ?? []).map(p => [p.id, c.id] as const)));

/**
 * Longest-path layering with cycles broken by name: when only cycles are left, the node with ranked
 * predecessors whose name sorts first is placed next, so register chains read q[0], q[1], ... left to
 * right and the edge closing the loop becomes the feedback. Sources other than input ports move as far
 * right as their consumers allow.
 */
function layering(graph: ElkGraph, keyOf: (id: string) => string | undefined, isInput: (id: string) => boolean): Map<string, number> {
	const nodeOfPort = portOwners(graph);
	const preds = new Map<string, Set<string>>(graph.children.map(c => [c.id, new Set()]));
	const succs = new Map<string, Set<string>>(graph.children.map(c => [c.id, new Set()]));
	for (const e of graph.edges) {
		const a = nodeOfPort.get(e.sources?.[0] ?? e.sourcePort ?? '');
		const b = nodeOfPort.get(e.targets?.[0] ?? e.targetPort ?? '');
		if (a && b && a !== b) {
			preds.get(b)!.add(a);
			succs.get(a)!.add(b);
		}
	}
	const index = new Map(graph.children.map((c, i) => [c.id, i]));
	const collator = new Intl.Collator('en', { numeric: true });
	const rank = new Map<string, number>();
	const waiting = new Map(graph.children.map(c => [c.id, preds.get(c.id)!.size]));
	const queue = graph.children.filter(c => !waiting.get(c.id)).map(c => c.id);
	const place = (id: string) => {
		rank.set(id, Math.max(-1, ...[...preds.get(id)!].map(p => rank.get(p) ?? -1)) + 1);
		waiting.delete(id);
		for (const s of succs.get(id)!) {
			const left = waiting.get(s);
			if (left !== undefined) {
				waiting.set(s, left - 1);
				if (left === 1) { queue.push(s); }
			}
		}
	};
	while (waiting.size) {
		if (queue.length) {
			place(queue.shift()!);
			continue;
		}
		// ponytail: linear scan per forced pick, O(n^2) on cycle-heavy netlists; fine below the cell limit.
		const started = (id: string) => [...preds.get(id)!].some(p => rank.has(p)) ? 0 : 1;
		const cmp = (a: string, b: string) => {
			const ka = keyOf(a), kb = keyOf(b);
			return started(a) - started(b)
				|| (ka === kb ? 0 : ka === undefined ? 1 : kb === undefined ? -1 : collator.compare(ka, kb))
				|| index.get(a)! - index.get(b)!;
		};
		let best: string | undefined;
		for (const id of waiting.keys()) {
			if (best === undefined || cmp(id, best) < 0) { best = id; }
		}
		place(best!);
	}
	for (const c of [...graph.children].sort((a, b) => rank.get(b.id)! - rank.get(a.id)!)) {
		const out = [...succs.get(c.id)!].map(s => rank.get(s)!).filter(r => r > rank.get(c.id)!);
		if (!preds.get(c.id)!.size && !isInput(c.id) && out.length) { rank.set(c.id, Math.min(...out) - 1); }
	}
	return rank;
}

/**
 * One track per net and layer: edges that skip layers are chained through zero-size via nodes, so ELK
 * orders one wire per net instead of one per sink and a clock or reset fanout stays a single line.
 */
function addVias(graph: ElkGraph, rank: Map<string, number>, wireNames: Record<string, string>): void {
	const owner = portOwners(graph);
	const rankOf = (port: string | undefined) => rank.get(owner.get(port ?? '') ?? '');
	const long = new Map<string, ElkEdge[]>(); // source port -> its edges that skip layers
	const edges: ElkEdge[] = [];
	for (const e of graph.edges) {
		const [from, to] = [rankOf(e.sources?.[0]), rankOf(e.targets?.[0])];
		if (from === undefined || to === undefined || to - from < 2) {
			edges.push(e);
		} else {
			long.set(e.sources![0], [...long.get(e.sources![0]) ?? [], e]);
		}
	}
	let n = 0;
	for (const [source, sinks] of long) {
		const from = rankOf(source)!;
		const vias: string[] = []; // vias[i] sits in layer from + 1 + i
		for (let r = from + 1; r < Math.max(...sinks.map(e => rankOf(e.targets![0])!)); r++) {
			const id = `$via_${n++}`;
			graph.children.push({
				id, width: 0, height: 0,
				ports: [{ id: `${id}.i`, layoutOptions: { 'org.eclipse.elk.port.side': 'WEST' } }, { id: `${id}.o`, layoutOptions: { 'org.eclipse.elk.port.side': 'EAST' } }],
				layoutOptions: { 'org.eclipse.elk.portConstraints': 'FIXED_SIDE', 'org.eclipse.elk.partitioning.partition': r },
			});
			wireNames[`${id}.e`] = wireNames[sinks[0].id];
			edges.push({ id: `${id}.e`, sources: [vias.length ? `${vias[vias.length - 1]}.o` : source], targets: [`${id}.i`] });
			vias.push(id);
		}
		for (const e of sinks) {
			edges.push({ ...e, sources: [`${vias[rankOf(e.targets![0])! - from - 2]}.o`] });
		}
	}
	graph.edges = edges;
}

/**
 * Cost of a laid-out graph, to pick between ELK runs whose own crossing counts tie: crossings and
 * collinear overlaps between different nets dominate, then bends, then wire length.
 */
function layoutCost(graph: ElkGraph, wireNames: Record<string, string>): number {
	// The wire of one net drawn by several edges overlaps itself: merge it per line first.
	const lines = new Map<string, { net: string; vertical: boolean; at: number; spans: [number, number][] }>();
	const bends = new Set<string>();
	for (const e of graph.edges) {
		const net = wireNames[e.id] ?? e.id;
		for (const s of e.sections ?? []) {
			const pts = [s.startPoint, ...s.bendPoints ?? [], s.endPoint];
			pts.slice(1, -1).forEach(b => bends.add(`${net} ${num(b.x)} ${num(b.y)}`));
			for (let i = 1; i < pts.length; i++) {
				const [a, b] = [pts[i - 1], pts[i]];
				const vertical = Math.abs(a.x - b.x) < Math.abs(a.y - b.y);
				const at = vertical ? a.x : a.y;
				const [p, q] = vertical ? [a.y, b.y] : [a.x, b.x];
				const key = `${net} ${vertical} ${num(at)}`;
				const line = lines.get(key) ?? { net, vertical, at, spans: [] };
				line.spans.push([Math.min(p, q), Math.max(p, q)]);
				lines.set(key, line);
			}
		}
	}
	const segs: { net: string; vertical: boolean; at: number; from: number; to: number }[] = [];
	for (const { net, vertical, at, spans } of lines.values()) {
		spans.sort((a, b) => a[0] - b[0]);
		for (const [from, to] of spans) {
			const last = segs[segs.length - 1];
			if (last?.net === net && last.vertical === vertical && last.at === at && from <= last.to) {
				last.to = Math.max(last.to, to);
			} else {
				segs.push({ net, vertical, at, from, to });
			}
		}
	}
	let cost = 10 * bends.size + segs.reduce((sum, s) => sum + s.to - s.from, 0);
	// ponytail: all-pairs segment check, O(s^2); only run for graphs small enough to try several layouts.
	for (let i = 0; i < segs.length; i++) {
		for (let j = i + 1; j < segs.length; j++) {
			const [s, t] = [segs[i], segs[j]];
			if (s.net === t.net) {
				continue;
			}
			if (s.vertical !== t.vertical) {
				cost += t.at > s.from && t.at < s.to && s.at > t.from && s.at < t.to ? 100 : 0;
			} else if (Math.abs(s.at - t.at) < 1 && Math.min(s.to, t.to) - Math.max(s.from, t.from) > 1) {
				cost += 300;
			}
		}
	}
	return cost;
}

// ---- Rendering -----------------------------------------------------------------------------------

/**
 * Lays out one module of a Yosys write_json netlist as an SVG schematic. liberty: Liberty files used to
 * recognize standard cells (flip-flops, gates, muxes are drawn as symbols, other cells as boxes).
 */
export async function renderSchematicSvg(netlist: YosysNetlist, opts: { module?: string; maxCells?: number; liberty?: string[] } = {}): Promise<SchematicResult> {
	const modules = netlist?.modules ?? {};
	const names = Object.keys(modules);
	const name = opts.module
		?? names.find(n => isSet(modules[n].attributes?.top))
		?? names.find(n => !isSet(modules[n].attributes?.blackbox));
	if (!name || !modules[name]) {
		throw new Error(opts.module
			? `Module "${opts.module}" is not in the netlist (available: ${names.join(', ') || 'none'}).`
			: 'The netlist contains no module that can be drawn.');
	}
	const mod = modules[name];
	const cells = mod.cells ?? {};
	const cellCount = Object.keys(cells).length;
	const maxCells = opts.maxCells ?? 2500;
	if (cellCount > maxCells) {
		throw new Error(`Module "${name}" has ${cellCount} cells, more than the schematic limit of ${maxCells}. ` +
			'Open a submodule instead, synthesize without flattening, or raise the limit.');
	}

	// Classification: Yosys internal cells by type, everything else that is not a module here via Liberty.
	const libTypes = new Set(Object.values(cells).map(c => c.type).filter(t => !t.startsWith('$') && !Object.keys(modules[t]?.cells ?? {}).length));
	const libClasses = classifyLibertyCells(opts.liberty ?? [], libTypes);
	const bits = bitNames(mod);

	// Only the drawn module is passed on: netlistsvg ignores the others, and instances of them
	// render as generic boxes anyway. Paramod instances are labelled with the original module name.
	const templates = new Map<string, string>(); // template body -> skin type
	const info: Record<string, { type: string; pins?: string; reveal?: string; key?: string }> = {};
	const dataPins = new Set<string>(); // ELK port ids of flip-flop D inputs, kept straight
	const reducedCells: Record<string, YosysCell> = {};
	for (const [k, c] of Object.entries(cells)) {
		const type = String(modules[c.type]?.attributes?.hdlname ?? c.type);
		const cls = libClasses.get(c.type) ?? (c.type.startsWith('$') ? classifyYosysCell(c.type, c.parameters) : undefined);
		const conns = c.connections ?? {};
		const lib = libClasses.has(c.type);
		const qBits = cls?.kind === 'ff' || cls?.kind === 'latch' ? conns[cls.q ?? ''] ?? conns[cls.qn ?? ''] : undefined;
		const label = qBits && sliceName(qBits, bits, mod);
		const sub = lib ? shortType(type) : cls && 'width' in cls && (cls.width ?? 1) > 1 ? `${cls.width}-bit` : undefined;
		const sym = cls && symbolFor(cls, !!label, !!sub);
		const inverse = sym && Object.fromEntries(Object.entries(sym.pins).map(([pid, pin]) => [pin, pid]));
		const key = nodeKey(k);
		const out = Object.entries(conns).find(([p]) => c.port_directions?.[p] === 'output')?.[1];
		info[key] = { type: esc(type), key: out && sliceName(out, bits, mod) };
		if (!sym || !inverse || Object.keys(conns).some(p => !(p in inverse))) {
			reducedCells[key] = {
				type: esc(type),
				attributes: {}, // netlistsvg writes into it; keep the caller's netlist untouched
				connections: escKeys(conns),
				port_directions: escKeys(c.port_directions),
			};
			continue;
		}
		const body = `s:width="${num(sym.width)}" s:height="${num(sym.height)}">` + sym.body;
		const skinType = templates.get(body) ?? `$ss_symbol_${templates.size}`;
		templates.set(body, skinType);
		const rename = <T>(o: Record<string, T> = {}) => Object.fromEntries(Object.entries(o).map(([p, v]) => [inverse[p], v]));
		reducedCells[key] = {
			type: skinType,
			attributes: { ...label ? { ss_name: esc(label) } : {}, ...sub ? { ss_type: esc(sub) } : {} },
			connections: rename(conns),
			port_directions: rename(c.port_directions ?? Object.fromEntries(Object.keys(conns).map(p => [p, p === sym.pins.Y || p === sym.pins.Q || p === sym.pins.QN ? 'output' : 'input']))),
		};
		info[key].pins = Object.keys(sym.pins).map(pid => sym.pins[pid]).join(' ');
		if (cls.kind === 'ff' || cls.kind === 'latch') { dataPins.add(`${key}.D`); }
	}

	// Narrow buses become one terminal per bit unless a cell uses several of their bits together
	// (word-level RTL), so register chains do not funnel through split/join bars.
	const wide = new Set<number>();
	for (const c of Object.values(cells)) {
		for (const b of Object.values(c.connections ?? {})) {
			if (b.length > 1) { b.forEach(x => typeof x === 'number' && wide.add(x)); }
		}
	}
	const ports: Record<string, { direction: string; bits: Bits }> = {};
	for (const [p, d] of Object.entries(mod.ports ?? {})) {
		const split = d.bits.length > 1 && d.bits.length <= 16 && !d.bits.some(b => typeof b === 'number' && wide.has(b));
		const parts = split ? d.bits.map((b, i) => [`${p}[${(d.offset ?? 0) + (isSet(d.upto) ? d.bits.length - 1 - i : i)}]`, [b]] as const) : [[p, d.bits] as const];
		for (const [n, b] of parts) {
			ports[nodeKey(n)] = { direction: d.direction, bits: [...b] };
			info[nodeKey(n)] = { type: esc(d.direction), reveal: split ? esc(p) : undefined };
		}
	}
	const reduced = { modules: { [esc(name)]: { attributes: { top: 1 }, ports, cells: reducedCells } } };

	const ns = loadNetlistSvg();
	const staticSkin = fs.readFileSync(path.join(__dirname, '..', 'media', 'schematic-skin.svg'), 'utf8');
	const generated = [...templates].map(([body, type]) => `<g s:type="${type}" ${body}<s:alias val="${type}"/></g>`).join('\n');
	const skin = staticSkin.replace(/<\/svg>\s*$/, `${generated}\n</svg>`);

	const run = renderQueue.then(async () => {
		ns.skin.skin = ns.parse(skin);
		const props = ns.skin.getProperties();
		const flat = new ns.FlatModule(reduced);
		if (props.constants !== false) { flat.addConstants(); }
		if (props.splitsAndJoins !== false) { flat.addSplitsJoins(); }
		flat.createWires();
		const graph = ns.buildElkGraph(flat);
		const rank = layering(graph, id => info[id]?.key ?? (ports[id] ? id : undefined), id => ports[id]?.direction === 'input');
		for (const c of graph.children) {
			c.layoutOptions = { ...c.layoutOptions, 'org.eclipse.elk.partitioning.partition': rank.get(c.id) ?? 0 };
		}
		// Register chains: Q -> D wires straight, so a shift structure reads as one row of flip-flops.
		for (const e of graph.edges) {
			if (dataPins.has(e.targets?.[0] ?? e.targetPort ?? '')) {
				e.layoutOptions = { ...e.layoutOptions, 'org.eclipse.elk.layered.priority.straightness': 10 };
			}
		}
		// Small graphs: six seeds, each with and without vias, the best by layoutCost. Vias only pay off
		// there; on large graphs their extra nodes spread the drawing (one plain run).
		const wireNames = ns.wireNames();
		const options = { ...props.layoutEngine, 'org.eclipse.elk.partitioning.activate': true };
		const small = graph.children.length <= 40;
		let best: { laid: ElkGraph; cost: number } | undefined;
		for (let seed = 1; seed <= (small ? 6 : 1); seed++) {
			for (const vias of small ? [false, true] : [false]) {
				const g: ElkGraph = JSON.parse(JSON.stringify(graph));
				if (vias) { addVias(g, rank, wireNames); }
				const laid = await ns.layout(g, { layoutOptions: { ...options, 'org.eclipse.elk.randomSeed': seed } });
				const cost = small ? layoutCost(laid, wireNames) : 0;
				if (!best || cost < best.cost) { best = { laid, cost }; }
			}
		}
		return ns.draw(best!.laid, flat);
	});
	renderQueue = run.catch(() => undefined);
	const raw = await run;
	if (typeof raw !== 'string' || !raw.includes('<svg')) {
		throw new Error(`Schematic layout failed for module "${name}" (netlistsvg returned no SVG; see the extension host log).`);
	}

	// Annotations for the webview: data-type (and data-pins: the cell's own pin names) on cells,
	// data-net on wires (net name for "reveal"), data-reveal on per-bit terminals of a bus port.
	const netOf: Record<string, string> = {};
	const nets = Object.entries(mod.netnames ?? {})
		.sort((a, b) => Number(isSet(b[1].hide_name)) - Number(isSet(a[1].hide_name))); // visible names last, so they win
	for (const [n, w] of nets) {
		for (const bit of w.bits ?? []) { if (typeof bit === 'number') { netOf[bit] = esc(n); } }
	}

	const svg = raw
		.replace(/ id="cell_([^"]*)"/g, (m, k) => {
			const i = info[k];
			return !i ? m : `${m} data-type="${i.type}"${i.pins ? ` data-pins="${esc(i.pins)}"` : ''}${i.reveal ? ` data-reveal="${i.reveal}"` : ''}`;
		})
		.replace(/ class="net_(\d+)[^"]*"/g, (m, bit) => netOf[bit] ? `${m} data-net="${netOf[bit]}"` : m)
		// Theming: black ink follows the CSS `color`, white fills become transparent.
		.replace(/(fill|stroke)\s*:\s*(#000000|#000|black)\b/gi, '$1:currentColor')
		.replace(/fill\s*:\s*(#ffffff|#fff|white)\b/gi, 'fill:none')
		.split(DOT).join('.')
		.replace(/<svg\b[^>]*>/, tag => {
			if (/\sviewBox=/.test(tag)) { return tag; }
			const w = /\swidth="([\d.]+)"/.exec(tag)?.[1];
			const h = /\sheight="([\d.]+)"/.exec(tag)?.[1];
			return w && h ? `${tag.slice(0, -1)} viewBox="0 0 ${w} ${h}">` : tag;
		});
	if (!/<svg\b[^>]*\sviewBox=/.test(svg)) {
		throw new Error(`Schematic for module "${name}" has no size information.`);
	}
	return { svg, module: name, cellCount, truncated: false };
}
