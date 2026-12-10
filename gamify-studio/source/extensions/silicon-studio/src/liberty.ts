/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — standard-cell classification for schematics. Reads only the cells a netlist uses
 *  from Liberty files and recognizes flip-flops, latches, simple gates and 2:1 muxes; classifies Yosys
 *  internal cells ($_DFF_PP0_, $_AND_, $adff, ...) the same way.
 *  No 'vscode' import: usable from tests and other tools.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';

/** A control pin; low = active low, or falling edge for a clock. */
export interface CtlPin { pin: string; low: boolean }

export type GateFn = 'BUF' | 'NOT' | 'AND' | 'NAND' | 'OR' | 'NOR' | 'XOR' | 'XNOR';

/** inverted = inputs drawn with a bubble (e.g. sky130 and2b A_N, Yosys $_ANDNOT_ B). */
export interface GateClass { kind: 'gate'; fn: GateFn; inputs: string[]; output: string; inverted: string[] }
/** Output = select ? b : a. */
export interface MuxClass { kind: 'mux'; a: string; b: string; select: string; output: string }
/** For a latch, clock is the gate/enable pin. reset/set are asynchronous; syncReset loads value on the clock edge. */
export interface FlopClass {
	kind: 'ff' | 'latch';
	d: string;
	clock: CtlPin;
	q?: string;
	qn?: string;
	reset?: CtlPin;
	set?: CtlPin;
	enable?: CtlPin;
	syncReset?: CtlPin & { value: 0 | 1 };
	/** Word-level registers ($dff, $adff, ...): bits per cell. */
	width?: number;
}
export type CellClass = GateClass | MuxClass | FlopClass;

// ---- Liberty groups ------------------------------------------------------------------------------

interface Group { name: string; args: string[]; attrs: Record<string, string>; groups: Group[] }

const unquote = (s: string) => s.trim().replace(/^"(.*)"$/s, '$1').trim();

/** Index just past the '}' matching the '{' at text[open]; skips strings and comments. */
function matchBrace(text: string, open: number): number {
	let depth = 0;
	for (let i = open; i < text.length; i++) {
		const c = text[i];
		if (c === '"') {
			while (++i < text.length && text[i] !== '"') { if (text[i] === '\\') { i++; } }
		} else if (c === '/' && text[i + 1] === '*') {
			i = text.indexOf('*/', i + 2);
			if (i < 0) { break; }
			i++;
		} else if (c === '{') {
			depth++;
		} else if (c === '}' && --depth === 0) {
			return i + 1;
		}
	}
	return text.length;
}

/** Parses the statements of a group body (text between its braces). */
function parseBody(s: string): Group {
	let p = 0;
	const skip = () => {
		for (;;) {
			while (p < s.length && /[\s\\;,]/.test(s[p])) { p++; }
			if (s.startsWith('/*', p)) { const e = s.indexOf('*/', p + 2); p = e < 0 ? s.length : e + 2; } else { return; }
		}
	};
	const body = (): Group => {
		const g: Group = { name: '', args: [], attrs: {}, groups: [] };
		for (skip(); p < s.length && s[p] !== '}'; skip()) {
			const name = /^[A-Za-z_][\w.]*/.exec(s.slice(p, p + 200))?.[0];
			if (!name) { p++; continue; }
			p += name.length;
			while (s[p] === ' ' || s[p] === '\t') { p++; }
			if (s[p] === ':') {
				p++;
				while (s[p] === ' ' || s[p] === '\t') { p++; }
				let e = p;
				if (s[p] === '"') { e = s.indexOf('"', p + 1) + 1 || s.length; } else { while (e < s.length && !/[;\n}]/.test(s[e])) { e++; } }
				g.attrs[name] = unquote(s.slice(p, e));
				p = e;
			} else if (s[p] === '(') {
				const close = s.indexOf(')', p);
				const args = s.slice(p + 1, close < 0 ? s.length : close).split(',').map(unquote).filter(Boolean);
				p = close < 0 ? s.length : close + 1;
				while (/\s/.test(s[p] ?? '')) { p++; }
				if (s[p] === '{') {
					p++;
					const sub = body();
					p++;
					g.groups.push({ ...sub, name, args });
				}
			}
		}
		return g;
	};
	return body();
}

// ---- Boolean functions (Liberty syntax: ! ' ^ & * space | +, parentheses, 0 1) -------------------

type Expr = { op: 'var'; name: string } | { op: 'const'; v: boolean } | { op: 'not'; a: Expr } | { op: 'and' | 'or' | 'xor'; a: Expr; b: Expr };

/** Parses a Liberty function; undefined when it is malformed. Precedence: inversion, ^, &, |. */
function parseFunction(src: string): Expr | undefined {
	const toks = src.match(/[A-Za-z_][\w.[\]]*|\d+|[!'^&*|+()]/g) ?? [];
	let i = 0;
	const primary = (): Expr => {
		const t = toks[i++];
		let e: Expr;
		if (t === '!') {
			return { op: 'not', a: primary() };
		} else if (t === '(') {
			e = or();
			if (toks[i++] !== ')') { throw new Error('paren'); }
		} else if (t === '0' || t === '1') {
			e = { op: 'const', v: t === '1' };
		} else if (t && /^[A-Za-z_]/.test(t)) {
			e = { op: 'var', name: t };
		} else {
			throw new Error('token');
		}
		while (toks[i] === '\'') { i++; e = { op: 'not', a: e }; }
		return e;
	};
	const xor = (): Expr => {
		let e = primary();
		while (toks[i] === '^') { i++; e = { op: 'xor', a: e, b: primary() }; }
		return e;
	};
	const and = (): Expr => {
		let e = xor();
		for (;;) {
			if (toks[i] === '&' || toks[i] === '*') {
				i++;
			} else if (!(toks[i] === '!' || toks[i] === '(' || /^[\w]/.test(toks[i] ?? ''))) {
				return e;
			}
			e = { op: 'and', a: e, b: xor() };
		}
	};
	const or = (): Expr => {
		let e = and();
		while (toks[i] === '|' || toks[i] === '+') { i++; e = { op: 'or', a: e, b: and() }; }
		return e;
	};
	try {
		const e = or();
		return i === toks.length ? e : undefined;
	} catch {
		return undefined;
	}
}

const evaluate = (e: Expr, env: Record<string, boolean>): boolean => {
	switch (e.op) {
		case 'var': {
			if (!(e.name in env)) { throw new Error(`unknown ${e.name}`); }
			return env[e.name];
		}
		case 'const': return e.v;
		case 'not': return !evaluate(e.a, env);
		case 'and': return evaluate(e.a, env) && evaluate(e.b, env);
		case 'or': return evaluate(e.a, env) || evaluate(e.b, env);
		case 'xor': return evaluate(e.a, env) !== evaluate(e.b, env);
	}
};

/** A bare pin or an inverted pin ("!CLK_N", "RN'"). */
const ctlPin = (src: string | undefined): CtlPin | undefined => {
	const e = src === undefined ? undefined : parseFunction(src);
	if (e?.op === 'var') { return { pin: e.name, low: false }; }
	if (e?.op === 'not' && e.a.op === 'var') { return { pin: e.a.name, low: true }; }
	return undefined;
};

/** Matches a single-output combinational function against the gate/mux shapes. */
function classifyFunction(inputs: string[], output: string, fn: Expr): GateClass | MuxClass | undefined {
	const n = inputs.length;
	if (n < 1 || n > 4) { return undefined; }
	const rows = Array.from({ length: 1 << n }, (_, r) => inputs.map((_p, k) => !!(r >> k & 1)));
	let y: boolean[];
	try {
		y = rows.map(r => evaluate(fn, Object.fromEntries(inputs.map((p, k) => [p, r[k]]))));
	} catch {
		return undefined;
	}
	const same = (f: (r: boolean[]) => boolean) => rows.every((r, k) => f(r) === y[k]);
	const gate = (g: GateFn, inverted: string[] = []): GateClass => ({ kind: 'gate', fn: g, inputs, output, inverted });
	if (n === 1) {
		return same(r => r[0]) ? gate('BUF') : same(r => !r[0]) ? gate('NOT') : undefined;
	}
	if (same(r => r.reduce((a, b) => a !== b))) { return gate('XOR'); }
	if (same(r => !r.reduce((a, b) => a !== b))) { return gate('XNOR'); }
	if (n === 3) {
		for (let s = 0; s < 3; s++) {
			const [a, b] = [0, 1, 2].filter(k => k !== s);
			for (const [k0, k1] of [[a, b], [b, a]]) {
				if (same(r => r[s] ? r[k1] : r[k0])) { return { kind: 'mux', a: inputs[k0], b: inputs[k1], select: inputs[s], output }; }
			}
		}
	}
	// AND/NAND/OR/NOR with optional input inversions; pins named *_N are tried as inverted first (sky130).
	const named = inputs.reduce((m, p, k) => /_N$/.test(p) ? m | 1 << k : m, 0);
	const popcount = (m: number) => m.toString(2).replace(/0/g, '').length;
	const masks = Array.from({ length: 1 << n }, (_, m) => m).sort((a, b) => Number(b === named) - Number(a === named) || popcount(a) - popcount(b));
	for (const m of masks) {
		const v = (r: boolean[]) => r.map((x, k) => m >> k & 1 ? !x : x);
		const inv = inputs.filter((_p, k) => m >> k & 1);
		if (same(r => v(r).every(Boolean))) { return gate('AND', inv); }
		if (same(r => !v(r).every(Boolean))) { return gate('NAND', inv); }
		if (same(r => v(r).some(Boolean))) { return gate('OR', inv); }
		if (same(r => !v(r).some(Boolean))) { return gate('NOR', inv); }
	}
	return undefined;
}

/** Classifies one parsed Liberty cell group; undefined = draw as a generic box. */
function classifyLibertyCell(cell: Group): CellClass | undefined {
	if (cell.groups.some(g => g.name === 'bus' || g.name === 'bundle' || g.name === 'statetable' || /_bank$/.test(g.name))) { return undefined; }
	const pins = cell.groups.filter(g => g.name === 'pin').flatMap(g => g.args.map(name => ({ name, attrs: g.attrs })));
	const inputs = pins.filter(p => p.attrs.direction === 'input').map(p => p.name);
	const outputs = pins.filter(p => p.attrs.direction === 'output');
	if (!outputs.length || pins.some(p => p.attrs.direction !== 'input' && p.attrs.direction !== 'output') || outputs.some(p => 'three_state' in p.attrs)) {
		return undefined;
	}
	const seq = cell.groups.find(g => g.name === 'ff' || g.name === 'latch');
	if (!seq) {
		const fn = outputs.length === 1 && outputs[0].attrs.function !== undefined ? parseFunction(outputs[0].attrs.function) : undefined;
		return fn && classifyFunction(inputs, outputs[0].name, fn);
	}
	const [iq, iqn] = seq.args;
	const ff = seq.name === 'ff';
	const d = ctlPin(seq.attrs[ff ? 'next_state' : 'data_in']);
	const clock = ctlPin(seq.attrs[ff ? 'clocked_on' : 'enable']);
	if (!d || d.low || !clock || 'clocked_on_also' in seq.attrs) { return undefined; }
	const c: FlopClass = { kind: ff ? 'ff' : 'latch', d: d.pin, clock };
	for (const o of outputs) {
		const v = ctlPin(o.attrs.function);
		const isQ = v && (v.pin === iq ? !v.low : v.pin === iqn ? v.low : undefined);
		if (isQ === undefined || c[isQ ? 'q' : 'qn']) { return undefined; }
		c[isQ ? 'q' : 'qn'] = o.name;
	}
	for (const [attr, key] of [['clear', 'reset'], ['preset', 'set']] as const) {
		if (attr in seq.attrs) {
			const p = ctlPin(seq.attrs[attr]);
			if (!p) { return undefined; }
			c[key] = p;
		}
	}
	const used = new Set([c.d, c.clock.pin, c.reset?.pin, c.set?.pin]);
	return inputs.every(p => used.has(p)) ? c : undefined;
}

/**
 * Classifies the named cells using Liberty files (only those cell groups are parsed; files can be
 * large). Cells that are missing or not recognizable are absent from the result.
 */
export function classifyLibertyCells(files: string[], names: Iterable<string>): Map<string, CellClass> {
	const wanted = new Set(names);
	const out = new Map<string, CellClass>();
	for (const file of files) {
		let text: string;
		try {
			text = fs.readFileSync(file, 'latin1');
		} catch {
			continue;
		}
		const re = /\bcell\s*\(\s*"?([^"\s)]+)"?\s*\)\s*\{/g;
		for (let m; wanted.size && (m = re.exec(text));) {
			if (!wanted.has(m[1])) { continue; }
			const open = m.index + m[0].length - 1;
			const end = matchBrace(text, open);
			const cls = classifyLibertyCell(parseBody(text.slice(open + 1, end - 1)));
			wanted.delete(m[1]);
			if (cls) { out.set(m[1], cls); }
			re.lastIndex = end;
		}
	}
	return out;
}

// ---- Yosys internal cells ------------------------------------------------------------------------

const bit = (v: unknown, dflt = true) => v === undefined ? dflt : /1/.test(String(v));
const int = (v: unknown) => typeof v === 'number' ? v : parseInt(String(v ?? ''), 2);

// Polarity letters per fine-grained flip-flop family: C=clock/gate, R=reset, V=reset value, S=set, E=enable.
const FINE_FLOPS: Record<string, string[]> = {
	DFF: ['C', 'CRV'], DFFE: ['CE', 'CRVE'], DFFSR: ['CSR'], DFFSRE: ['CSRE'], SDFF: ['CRV'], SDFFE: ['CRVE'], SDFFCE: ['CRVE'],
	DLATCH: ['C', 'CRV'], DLATCHSR: ['CSR'],
};

/**
 * Classifies a Yosys internal cell type: fine-grained gates, muxes, flip-flops and latches, and word-level
 * registers ($dff, $adff, $sdffe, $dlatch, ...; width from WIDTH). Undefined for everything else.
 */
export function classifyYosysCell(type: string, params: Record<string, unknown> = {}): CellClass | undefined {
	const g = /^\$_(BUF|NOT|AND|NAND|OR|NOR|XOR|XNOR|ANDNOT|ORNOT)_$/.exec(type)?.[1];
	if (g) {
		const one = g === 'BUF' || g === 'NOT';
		const fn = (g === 'ANDNOT' ? 'AND' : g === 'ORNOT' ? 'OR' : g) as GateFn;
		return { kind: 'gate', fn, inputs: one ? ['A'] : ['A', 'B'], output: 'Y', inverted: g.endsWith('NOT') && !one ? ['B'] : [] };
	}
	if (type === '$_MUX_') {
		return { kind: 'mux', a: 'A', b: 'B', select: 'S', output: 'Y' };
	}
	const f = /^\$_([A-Z]+)_([NP01]+)_$/.exec(type);
	const letters = f && FINE_FLOPS[f[1]]?.find(l => l.length === f[2].length);
	if (f && letters) {
		const latch = f[1].startsWith('DLATCH');
		const pol = (l: string) => f[2][letters.indexOf(l)];
		const pin = (l: string, name: string) => letters.includes(l) ? { pin: name, low: pol(l) === 'N' } : undefined;
		const c: FlopClass = { kind: latch ? 'latch' : 'ff', d: 'D', clock: pin('C', latch ? 'E' : 'C')!, q: 'Q' };
		const r = pin('R', 'R');
		if (r && f[1].startsWith('SDFF')) {
			c.syncReset = { ...r, value: pol('V') === '1' ? 1 : 0 };
		} else if (r) {
			c[letters.includes('S') || pol('V') !== '1' ? 'reset' : 'set'] = r;
		}
		const s = pin('S', 'S');
		const e = pin('E', 'E');
		if (s) { c.set = s; }
		if (e) { c.enable = e; }
		return c;
	}
	const w = /^\$(dff|dffe|adff|adffe|sdff|sdffe|sdffce|dffsr|dffsre|dlatch|adlatch|dlatchsr)$/.exec(type)?.[1];
	if (w) {
		const latch = w.includes('latch');
		const c: FlopClass = { kind: latch ? 'latch' : 'ff', d: 'D', clock: latch ? { pin: 'EN', low: !bit(params.EN_POLARITY) } : { pin: 'CLK', low: !bit(params.CLK_POLARITY) }, q: 'Q' };
		if (w.startsWith('a')) {
			// ponytail: a mixed ARST_VALUE (some bits 1, some 0) is drawn as a reset.
			c[/^1+$/.test(String(params.ARST_VALUE ?? '')) ? 'set' : 'reset'] = { pin: 'ARST', low: !bit(params.ARST_POLARITY) };
		} else if (w.startsWith('s')) {
			c.syncReset = { pin: 'SRST', low: !bit(params.SRST_POLARITY), value: /^1+$/.test(String(params.SRST_VALUE ?? '')) ? 1 : 0 };
		} else if (w.endsWith('sr') || w.endsWith('sre')) {
			c.set = { pin: 'SET', low: !bit(params.SET_POLARITY) };
			c.reset = { pin: 'CLR', low: !bit(params.CLR_POLARITY) };
		}
		if (!latch && w.endsWith('e')) {
			c.enable = { pin: 'EN', low: !bit(params.EN_POLARITY) };
		}
		const width = int(params.WIDTH);
		if (width > 0) { c.width = width; }
		return c;
	}
	return undefined;
}
