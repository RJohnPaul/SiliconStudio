/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Verilog/SystemVerilog index: a tolerant lexer and outline parser, plus the queries behind
 *  the language features (definition, references, rename, hover, completion, signature help).
 *  Pure (no vscode import) so tests load it from out/. Offsets are exact UTF-16 offsets into the text.
 *  Never throws on broken or half-typed code: every scan is bounded and a failing unit keeps what it parsed.
 *--------------------------------------------------------------------------------------------*/

// ---- types ------------------------------------------------------------------------------------

export type TokKind = 'id' | 'sys' | 'macro' | 'num' | 'str' | 'op';
/** A token; comments are skipped, directives become macros/includes. `s`/`e` are offsets. */
export interface Token { k: TokKind; t: string; s: number; e: number }

export type DeclKind = 'port' | 'parameter' | 'localparam' | 'signal' | 'genvar' | 'typedef' | 'enum';

/** A declared name. `start`/`end` is the name's range. */
export interface Decl {
	name: string;
	start: number;
	end: number;
	kind: DeclKind;
	direction?: string;
	/** e.g. 'wire', 'reg signed', 'logic', 'state_t' */
	type: string;
	/** packed range, e.g. '[7:0]' */
	width: string;
	/** unpacked dimensions, e.g. '[0:15]' */
	dims: string;
	value?: string;
}

/** One connection of an instance. Named: `start`/`end` is the port name; positional: the expression. */
export interface Conn {
	port?: string;
	start: number;
	end: number;
	expr: string;
	index: number;
	implicit?: boolean;
	wildcard?: boolean;
}

export interface Instance {
	type: string;
	typeStart: number;
	typeEnd: number;
	name: string;
	start: number;
	end: number;
	params: Conn[];
	conns: Conn[];
	/** offsets of the port list's '(' and the end of its ')' */
	from: number;
	to: number;
}

export interface Block {
	/** always, always_ff, always_comb, always_latch, initial, final */
	kind: string;
	/** for the outline, e.g. 'always @(posedge clk)' */
	label: string;
	name?: string;
	from: number;
	to: number;
}

export interface Func {
	kind: 'function' | 'task';
	name: string;
	start: number;
	end: number;
	/** header text, e.g. 'function automatic [7:0] parity(input [7:0] d)' */
	header: string;
	from: number;
	to: number;
	decls: Decl[];
}

export interface Generate { name: string; start: number; end: number; from: number; to: number }

export type UnitKind = 'module' | 'interface' | 'package' | 'program';

export interface Module {
	kind: UnitKind;
	name: string;
	start: number;
	end: number;
	/** from the unit keyword to the end of its end keyword (or the last token of a half-typed unit) */
	from: number;
	to: number;
	ansi: boolean;
	ports: Decl[];
	params: Decl[];
	decls: Decl[];
	instances: Instance[];
	blocks: Block[];
	functions: Func[];
	generates: Generate[];
}

export interface Macro { name: string; args?: string[]; value: string; start: number; end: number; from: number; to: number }
export interface Include { path: string; start: number; end: number }

export interface FileIndex {
	text: string;
	tokens: Token[];
	lineStarts: number[];
	modules: Module[];
	macros: Macro[];
	includes: Include[];
}

/** Indexed files by key (the extension uses URI strings). */
export type Files = ReadonlyMap<string, FileIndex>;
export interface Loc { key: string; start: number; end: number }

// ---- vocabulary -------------------------------------------------------------------------------

export const KEYWORDS = new Set(('accept_on alias always always_comb always_ff always_latch and assert assign assume automatic before begin bind bins binsof bit break buf bufif0 bufif1 byte case casex casez cell chandle checker class clocking cmos config const constraint context continue cover covergroup coverpoint cross deassign default defparam design disable dist do edge else end endcase endchecker endclass endclocking endconfig endfunction endgenerate endgroup endinterface endmodule endpackage endprimitive endprogram endproperty endspecify endsequence endtable endtask enum event eventually expect export extends extern final first_match for force foreach forever fork forkjoin function generate genvar global highz0 highz1 if iff ifnone ignore_bins illegal_bins implements implies import incdir include initial inout input inside instance int integer interconnect interface intersect join join_any join_none large let liblist library local localparam logic longint macromodule matches medium modport module nand negedge nettype new nexttime nmos nor noshowcancelled not notif0 notif1 null or output package packed parameter pmos posedge primitive priority program property protected pull0 pull1 pulldown pullup pulsestyle_ondetect pulsestyle_onevent pure rand randc randcase randsequence rcmos real realtime ref reg reject_on release repeat restrict return rnmos rpmos rtran rtranif0 rtranif1 s_always s_eventually s_nexttime s_until s_until_with scalared sequence shortint shortreal showcancelled signed small soft solve specify specparam static string strong strong0 strong1 struct super supply0 supply1 sync_accept_on sync_reject_on table tagged task this throughout time timeprecision timeunit tran tranif0 tranif1 tri tri0 tri1 triand trior trireg type typedef union unique unique0 unsigned until until_with untyped use uwire var vectored virtual void wait wait_order wand weak weak0 weak1 while wildcard wire with within wor xnor xor').split(' '));

const DIRECTIONS = new Set(['input', 'output', 'inout', 'ref']);
const TYPE_WORDS = new Set(('wire tri tri0 tri1 triand trior trireg wand wor supply0 supply1 uwire interconnect reg logic bit byte shortint int longint integer time real realtime shortreal string chandle event signed unsigned var const static automatic vectored scalared rand randc').split(' '));
const DECL_START = new Set(('wire tri tri0 tri1 triand trior trireg wand wor supply0 supply1 uwire interconnect reg logic bit byte shortint int longint integer time real realtime shortreal string chandle event var genvar parameter localparam specparam enum struct union').split(' '));
const BLOCKS = new Set(['always', 'always_ff', 'always_comb', 'always_latch', 'initial', 'final']);
const UNITS: Record<string, UnitKind> = { module: 'module', macromodule: 'module', interface: 'interface', package: 'package', program: 'program' };
/** Words that cannot appear inside a bracket group: a group still open when one shows up was never closed. */
const HARD_STOP = new Set(['module', 'macromodule', 'endmodule', 'interface', 'endinterface', 'package', 'endpackage', 'program', 'endprogram', 'always', 'always_ff', 'always_comb', 'always_latch', 'initial', 'final', 'assign', 'function', 'endfunction', 'task', 'endtask', 'generate', 'endgenerate', 'begin', 'end', 'endcase']);
const LINE_DIRECTIVES = new Set(['timescale', 'default_nettype', 'line', 'pragma', 'begin_keywords', 'unconnected_drive', 'default_decay_time', 'default_trireg_strength', 'delay_mode_distributed', 'delay_mode_path', 'delay_mode_unit', 'delay_mode_zero']);
const PLAIN_DIRECTIVES = new Set(['else', 'endif', 'resetall', 'celldefine', 'endcelldefine', 'nounconnected_drive', 'end_keywords', 'undefineall']);
const COND_DIRECTIVES = new Set(['ifdef', 'ifndef', 'elsif', 'undef']);
export const DIRECTIVE_NAMES = ['define', 'include', 'ifdef', 'ifndef', 'elsif', 'else', 'endif', 'undef', 'timescale', 'default_nettype', 'resetall'];

/** One-line docs for system tasks and functions. */
export const SYSTEM_TASKS: Record<string, string> = {
	$display: 'Print formatted text and a newline.',
	$write: 'Print formatted text without a newline.',
	$strobe: 'Print at the end of the time step, after all non-blocking updates.',
	$monitor: 'Print whenever one of the arguments changes.',
	$monitoron: 'Resume $monitor output.',
	$monitoroff: 'Pause $monitor output.',
	$finish: 'End the simulation.',
	$stop: 'Pause the simulation.',
	$time: 'Current simulation time, 64-bit, in the module\'s time unit.',
	$stime: 'Current simulation time, 32-bit.',
	$realtime: 'Current simulation time as a real number.',
	$timeformat: 'Set how %t prints times: unit, precision, suffix, width.',
	$clog2: 'Ceiling of log2(n): the bits needed to count n values.',
	$bits: 'Number of bits in an expression or type.',
	$size: 'Number of elements in an array dimension.',
	$high: 'Upper bound of an array dimension.',
	$low: 'Lower bound of an array dimension.',
	$left: 'Left bound of an array dimension.',
	$right: 'Right bound of an array dimension.',
	$signed: 'Treat the value as signed.',
	$unsigned: 'Treat the value as unsigned.',
	$cast: 'Cast with a run-time check; returns 0 when the cast is invalid.',
	$past: 'Value of the expression one clock (or n clocks) ago. Formal and assertions.',
	$rose: 'True when the bit went from 0 to 1 since the previous clock.',
	$fell: 'True when the bit went from 1 to 0 since the previous clock.',
	$stable: 'True when the value did not change since the previous clock.',
	$changed: 'True when the value changed since the previous clock.',
	$onehot: 'True when exactly one bit is 1.',
	$onehot0: 'True when at most one bit is 1.',
	$countones: 'Number of bits that are 1.',
	$isunknown: 'True when any bit is X or Z.',
	$readmemh: 'Load a memory from a text file of hex values.',
	$readmemb: 'Load a memory from a text file of binary values.',
	$writememh: 'Write a memory to a text file as hex values.',
	$writememb: 'Write a memory to a text file as binary values.',
	$dumpfile: 'Name the VCD waveform file.',
	$dumpvars: 'Record signals in the VCD file: $dumpvars(levels, scope).',
	$dumpon: 'Resume VCD recording.',
	$dumpoff: 'Pause VCD recording.',
	$dumpall: 'Write the current value of every recorded signal.',
	$dumpflush: 'Flush the VCD file to disk.',
	$random: 'Signed 32-bit random number; optional seed variable.',
	$urandom: 'Unsigned 32-bit random number.',
	$urandom_range: 'Unsigned random number in [min, max]: $urandom_range(max, min).',
	$fopen: 'Open a file; returns a descriptor.',
	$fclose: 'Close a file.',
	$fdisplay: 'Print formatted text and a newline to a file.',
	$fwrite: 'Print formatted text to a file.',
	$fscanf: 'Read formatted values from a file.',
	$sscanf: 'Read formatted values from a string.',
	$sformatf: 'Format into a string and return it.',
	$feof: 'True at the end of a file.',
	$info: 'Report an informational message (assertion severity).',
	$warning: 'Report a warning (assertion severity).',
	$error: 'Report an error (assertion severity); simulation continues.',
	$fatal: 'Report a fatal error and end the simulation.',
	$itor: 'Convert an integer to a real.',
	$rtoi: 'Convert a real to an integer by truncation.',
	$realtobits: 'Bits of a real number as a 64-bit vector.',
	$bitstoreal: 'Real number from a 64-bit vector.',
	'$test$plusargs': 'True when the given +plusarg was passed to the simulator.',
	'$value$plusargs': 'Read a +NAME=value plusarg into a variable.',
};

// ---- lexer ------------------------------------------------------------------------------------

const isIdStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isDigit = (c: number) => c >= 48 && c <= 57;
const isIdChar = (c: number) => isIdStart(c) || isDigit(c) || c === 36;
const isSpace = (c: number) => c === 32 || (c >= 9 && c <= 13);
const isBaseChar = (c: number) => c === 98 || c === 66 || c === 111 || c === 79 || c === 100 || c === 68 || c === 104 || c === 72;
const isValueChar = (c: number) => isDigit(c) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70) || c === 95 || c === 120 || c === 88 || c === 122 || c === 90 || c === 63;

/** Splits text into tokens, skipping comments and attributes; `define/`include/`ifdef lines become macros and includes. */
export function lex(text: string): { tokens: Token[]; macros: Macro[]; includes: Include[] } {
	const tokens: Token[] = [];
	const macros: Macro[] = [];
	const includes: Include[] = [];
	const n = text.length;
	const readId = (p: number) => {
		while (p < n && isIdChar(text.charCodeAt(p))) {
			p++;
		}
		return p;
	};
	const skipBlanks = (p: number) => {
		while (p < n && (text.charCodeAt(p) === 32 || text.charCodeAt(p) === 9)) {
			p++;
		}
		return p;
	};
	const eol = (p: number) => {
		const q = text.indexOf('\n', p);
		return q < 0 ? n : q;
	};
	/** Based literal starting at a quote ('hFF, 's b0101); returns p unchanged when it isn't one. */
	const based = (p: number) => {
		let r = p + 1;
		if (text[r] === 's' || text[r] === 'S') {
			r++;
		}
		if (!isBaseChar(text.charCodeAt(r))) {
			return p;
		}
		r = skipBlanks(r + 1);
		while (r < n && isValueChar(text.charCodeAt(r))) {
			r++;
		}
		return r;
	};
	const define = (at: number, p: number) => {
		const q = skipBlanks(p);
		const r = readId(q);
		if (r === q) {
			return eol(p);
		}
		let k = r;
		let args: string[] | undefined;
		if (text.charCodeAt(k) === 40) {
			const close = text.indexOf(')', k);
			if (close >= 0 && close < eol(k)) {
				args = text.slice(k + 1, close).split(',').map(a => a.replace(/=.*$/s, '').trim()).filter(Boolean);
				k = close + 1;
			}
		}
		let value = '';
		let end = k;
		for (; ;) {
			const le = eol(end);
			const line = text.slice(end, le);
			if (/\\\s*$/.test(line) && le < n) {
				value += line.replace(/\\\s*$/, '') + '\n';
				end = le + 1;
				continue;
			}
			value += line;
			end = le;
			break;
		}
		value = value.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').split('\n').map(l => l.trim()).filter(Boolean).join('\n');
		macros.push({ name: text.slice(q, r), args, value, start: q, end: r, from: at, to: end });
		return end;
	};
	let i = 0;
	while (i < n) {
		const c = text.charCodeAt(i);
		if (isSpace(c)) {
			i++;
			continue;
		}
		if (c === 47) { // '/'
			const d = text.charCodeAt(i + 1);
			if (d === 47) {
				i = eol(i);
				continue;
			}
			if (d === 42) {
				const q = text.indexOf('*/', i + 2);
				i = q < 0 ? n : q + 2;
				continue;
			}
		}
		if (c === 34) { // string
			let p = i + 1;
			while (p < n) {
				const d = text.charCodeAt(p);
				if (d === 92) {
					p += 2;
					continue;
				}
				if (d === 34) {
					p++;
					break;
				}
				if (d === 10) {
					break;
				}
				p++;
			}
			p = Math.min(p, n);
			tokens.push({ k: 'str', t: text.slice(i, p), s: i, e: p });
			i = p;
			continue;
		}
		if (c === 96) { // ` directive or macro use
			const p = readId(i + 1);
			const word = text.slice(i + 1, p);
			if (!word) {
				tokens.push({ k: 'op', t: '`', s: i, e: i + 1 });
				i++;
			} else if (word === 'define') {
				i = define(i, p);
			} else if (word === 'include') {
				const q = skipBlanks(p);
				const ch = text[q];
				if (ch === '"' || ch === '<') {
					const le = eol(q);
					let close = text.indexOf(ch === '"' ? '"' : '>', q + 1);
					if (close < 0 || close > le) {
						close = le;
					}
					includes.push({ path: text.slice(q + 1, close).trim(), start: q, end: Math.min(close + 1, le) });
					i = Math.min(close + 1, le);
				} else {
					i = p;
				}
			} else if (COND_DIRECTIVES.has(word)) {
				const q = skipBlanks(p);
				const r = readId(q);
				if (r > q) {
					tokens.push({ k: 'macro', t: text.slice(q, r), s: q, e: r });
				}
				i = Math.max(r, p);
			} else if (LINE_DIRECTIVES.has(word)) {
				i = eol(p);
			} else if (PLAIN_DIRECTIVES.has(word)) {
				i = p;
			} else {
				tokens.push({ k: 'macro', t: word, s: i, e: p });
				i = p;
			}
			continue;
		}
		if (c === 92) { // escaped identifier
			let p = i + 1;
			while (p < n && !isSpace(text.charCodeAt(p))) {
				p++;
			}
			tokens.push({ k: 'id', t: text.slice(i, p), s: i, e: p });
			i = p;
			continue;
		}
		if (c === 36) { // $name
			const p = readId(i + 1);
			tokens.push({ k: p > i + 1 ? 'sys' : 'op', t: text.slice(i, p > i + 1 ? p : i + 1), s: i, e: p > i + 1 ? p : i + 1 });
			i = p > i + 1 ? p : i + 1;
			continue;
		}
		if (isIdStart(c)) {
			const p = readId(i + 1);
			tokens.push({ k: 'id', t: text.slice(i, p), s: i, e: p });
			i = p;
			continue;
		}
		if (isDigit(c)) {
			let p = i;
			while (p < n && (isDigit(text.charCodeAt(p)) || text.charCodeAt(p) === 95)) {
				p++;
			}
			if (text[p] === '.' && isDigit(text.charCodeAt(p + 1))) {
				p++;
				while (p < n && (isDigit(text.charCodeAt(p)) || text.charCodeAt(p) === 95)) {
					p++;
				}
			}
			const q = skipBlanks(p);
			if (text.charCodeAt(q) === 39) {
				const r = based(q);
				if (r > q) {
					p = r;
				}
			}
			p = readId(p); // exponents, time units (10ns), x/z digits
			if ((text[p - 1] === 'e' || text[p - 1] === 'E') && (text[p] === '+' || text[p] === '-')) {
				p = readId(p + 1);
			}
			tokens.push({ k: 'num', t: text.slice(i, p), s: i, e: p });
			i = p;
			continue;
		}
		if (c === 39) { // 'hFF, '0, or a cast/assignment-pattern quote
			const r = based(i);
			if (r > i) {
				tokens.push({ k: 'num', t: text.slice(i, r), s: i, e: r });
				i = r;
				continue;
			}
			if (/[01xXzZ]/.test(text[i + 1] ?? '') && !isIdChar(text.charCodeAt(i + 2))) {
				tokens.push({ k: 'num', t: text.slice(i, i + 2), s: i, e: i + 2 });
				i += 2;
				continue;
			}
		}
		if (c === 40 && text.charCodeAt(i + 1) === 42) { // (* attribute *), but not @(*)
			const after = skipBlanks(i + 2);
			if (text[after] !== ')') {
				const q = text.indexOf('*)', i + 2);
				i = q < 0 ? n : q + 2;
				continue;
			}
		}
		if (c === 58 && text.charCodeAt(i + 1) === 58) {
			tokens.push({ k: 'op', t: '::', s: i, e: i + 2 });
			i += 2;
			continue;
		}
		tokens.push({ k: 'op', t: text[i], s: i, e: i + 1 });
		i++;
	}
	return { tokens, macros, includes };
}

export function lineStartsOf(text: string): number[] {
	const starts = [0];
	for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) {
		starts.push(i + 1);
	}
	return starts;
}

/** Zero-based line and character of an offset. */
export function positionOf(fi: FileIndex, offset: number): { line: number; character: number } {
	const ls = fi.lineStarts;
	let lo = 0;
	let hi = ls.length - 1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (ls[mid] <= offset) {
			lo = mid;
		} else {
			hi = mid - 1;
		}
	}
	return { line: lo, character: offset - ls[lo] };
}

// ---- parser -----------------------------------------------------------------------------------

/** Indexes one file. */
export function parse(text: string): FileIndex {
	const { tokens, macros, includes } = lex(text);
	const T = tokens;
	const n = T.length;
	const modules: Module[] = [];

	const isOp = (j: number, t: string) => j >= 0 && j < n && T[j].k === 'op' && T[j].t === t;
	const isName = (j: number) => j >= 0 && j < n && T[j].k === 'id' && !KEYWORDS.has(T[j].t);
	const isWord = (j: number, w: string) => j >= 0 && j < n && T[j].k === 'id' && T[j].t === w;
	const opener = (j: number) => T[j].k === 'op' && (T[j].t === '(' || T[j].t === '[' || T[j].t === '{');
	const closer = (j: number) => T[j].k === 'op' && (T[j].t === ')' || T[j].t === ']' || T[j].t === '}');
	/** Index of the bracket closing the one at k, or of the token where an unclosed group was cut (≤ limit). */
	const match = (k: number, limit: number): number => {
		let depth = 0;
		for (let j = k; j < limit; j++) {
			if (opener(j)) {
				depth++;
			} else if (closer(j)) {
				if (--depth === 0) {
					return j;
				}
			} else if (j > k && T[j].k === 'id' && HARD_STOP.has(T[j].t)) {
				return j;
			}
		}
		return limit;
	};
	/** Next token after a group that match() returned. */
	const after = (close: number) => close < n && closer(close) ? close + 1 : close;
	const src = (a: number, b: number) => b > a ? text.slice(T[a].s, T[b - 1].e).replace(/\s+/g, ' ') : '';
	/** Top-level comma-separated items of the group (open, close) as token ranges [a, b). */
	const items = (open: number, close: number): [number, number][] => {
		const out: [number, number][] = [];
		let a = open + 1;
		let depth = 0;
		for (let j = open + 1; j < close; j++) {
			if (opener(j)) {
				depth++;
			} else if (closer(j)) {
				depth--;
			} else if (depth === 0 && isOp(j, ',')) {
				out.push([a, j]);
				a = j + 1;
			}
		}
		out.push([a, close]);
		return out;
	};
	/** Index of the next ';' at depth 0 (or limit). */
	const semi = (k: number, limit: number) => {
		let depth = 0;
		for (let j = k; j < limit; j++) {
			if (opener(j)) {
				depth++;
			} else if (closer(j)) {
				depth = Math.max(0, depth - 1);
			} else if (depth === 0 && isOp(j, ';')) {
				return j;
			} else if (j > k && T[j].k === 'id' && HARD_STOP.has(T[j].t) && T[j].t !== 'begin' && T[j].t !== 'end') {
				return j - 1;
			}
		}
		return limit;
	};
	/** Last token index of the statement starting at k (procedural code), bounded by limit. */
	const stmtEnd = (k: number, limit: number): number => {
		if (k >= limit) {
			return limit - 1;
		}
		const t = T[k];
		if (t.k === 'op') {
			if (t.t === ';') {
				return k;
			}
			if (t.t === '@' || t.t === '#') {
				let j = k + 1;
				j = j < limit && isOp(j, '(') ? after(match(j, limit)) : j + 1;
				return stmtEnd(j, limit);
			}
		} else if (t.k === 'id') {
			switch (t.t) {
				case 'begin': case 'fork': {
					let depth = 0;
					for (let j = k; j < limit; j++) {
						const w = T[j].k === 'id' ? T[j].t : '';
						if (w === 'begin' || w === 'fork') {
							depth++;
						} else if (w === 'end' || w === 'join' || w === 'join_any' || w === 'join_none') {
							if (--depth === 0) {
								return j < limit - 2 && isOp(j + 1, ':') ? j + 2 : j;
							}
						} else if (UNITS[w] || w === 'endmodule' || w === 'endfunction' || w === 'endtask') {
							return j - 1;
						}
					}
					return limit - 1;
				}
				case 'case': case 'casex': case 'casez': case 'randcase': {
					let depth = 0;
					for (let j = k; j < limit; j++) {
						const w = T[j].k === 'id' ? T[j].t : '';
						if (w === 'case' || w === 'casex' || w === 'casez' || w === 'randcase') {
							depth++;
						} else if (w === 'endcase' && --depth === 0) {
							return j;
						} else if (UNITS[w] || w === 'endmodule') {
							return j - 1;
						}
					}
					return limit - 1;
				}
				case 'if': {
					let j = k + 1;
					if (isOp(j, '(')) {
						j = after(match(j, limit));
					}
					const e = stmtEnd(j, limit);
					return isWord(e + 1, 'else') && e + 1 < limit ? stmtEnd(e + 2, limit) : e;
				}
				case 'unique': case 'unique0': case 'priority': case 'forever':
					return stmtEnd(k + 1, limit);
				case 'for': case 'while': case 'repeat': case 'foreach': {
					const j = isOp(k + 1, '(') ? after(match(k + 1, limit)) : k + 1;
					return stmtEnd(j, limit);
				}
			}
		}
		return Math.max(k, semi(k, limit));
	};

	/** Parses a declaration statement from k (type words already at k) up to its ';'. */
	const parseDecl = (k: number, limit: number, out: Decl[], opts: { typedef?: boolean; inherit?: Decl } = {}): number => {
		const stop = semi(k, limit);
		let direction: string | undefined;
		const types: string[] = [];
		let width = '';
		let paramKind: DeclKind | undefined;
		let j = k;
		const enumMembers: Decl[] = [];
		for (; j < stop; j++) {
			const t = T[j];
			if (t.k === 'id' && DIRECTIONS.has(t.t)) {
				direction = t.t;
			} else if (t.k === 'id' && (t.t === 'parameter' || t.t === 'localparam' || t.t === 'specparam')) {
				paramKind = t.t === 'localparam' ? 'localparam' : 'parameter';
			} else if (t.k === 'id' && t.t === 'genvar') {
				paramKind = 'genvar';
			} else if (t.k === 'id' && t.t === 'type' && paramKind) {
				types.push('type');
			} else if (t.k === 'id' && (TYPE_WORDS.has(t.t) || t.t === 'packed')) {
				types.push(t.t);
			} else if (t.k === 'id' && (t.t === 'enum' || t.t === 'struct' || t.t === 'union')) {
				types.push(t.t);
			} else if (isOp(j, '{')) {
				const close = match(j, stop + 1);
				if (types.includes('enum')) {
					for (const [a, b] of items(j, close)) {
						if (isName(a)) {
							const eq = isOp(a + 1, '=') ? src(a + 2, b) : undefined;
							enumMembers.push({ name: T[a].t, start: T[a].s, end: T[a].e, kind: 'enum', type: '', width: '', dims: '', value: eq });
						}
					}
				}
				j = Math.min(close, stop - 1);
			} else if (isOp(j, '[')) {
				const close = match(j, stop);
				width ||= src(j, close + 1);
				j = close;
			} else if (isOp(j, '#')) {
				j = isOp(j + 1, '(') ? match(j + 1, stop) : j + 1;
			} else if (isOp(j, '(') && j === k + types.length) { // drive strength
				j = match(j, stop);
			} else if (isName(j) && isName(j + 1)) { // user type: a declared name is never followed by another name
				types.push(T[j].t);
			} else if (isName(j) && isOp(j + 1, '::') && isName(j + 2) && isName(j + 3)) { // pkg::type_t
				types.push(T[j].t + '::' + T[j + 2].t);
				j += 2;
			} else if (isName(j) && isOp(j + 1, '.') && isName(j + 2) && isName(j + 3)) { // interface.modport port
				types.push(T[j].t + '.' + T[j + 2].t);
				j += 2;
			} else {
				break;
			}
		}
		const kind: DeclKind = opts.typedef ? 'typedef' : paramKind ?? (direction ? 'port' : 'signal');
		const type = types.join(' ');
		const enumType = types.includes('enum') ? type : '';
		// names
		while (j < stop) {
			if (isName(j)) {
				const nameTok = T[j];
				j++;
				let dims = '';
				while (j < stop && isOp(j, '[')) {
					const close = match(j, stop);
					dims += src(j, close + 1);
					j = close + 1;
				}
				let value: string | undefined;
				if (isOp(j, '=')) {
					let depth = 0;
					const a = j + 1;
					for (j = a; j < stop; j++) {
						if (opener(j)) {
							depth++;
						} else if (closer(j)) {
							depth--;
						} else if (depth === 0 && isOp(j, ',')) {
							break;
						}
					}
					value = src(a, j);
				}
				const inh = opts.inherit;
				out.push({
					name: nameTok.t, start: nameTok.s, end: nameTok.e, kind,
					direction: direction ?? inh?.direction,
					type: type || (inh && !direction ? inh.type : ''), width: width || (inh && !direction && !type ? inh.width : ''), dims, value,
				});
			} else {
				// skip junk up to the next comma
				while (j < stop && !isOp(j, ',')) {
					j = opener(j) ? match(j, stop) + 1 : j + 1;
				}
			}
			if (isOp(j, ',')) {
				j++;
			} else if (!isName(j)) {
				break;
			}
		}
		const typedefName = opts.typedef && out.length ? out[out.length - 1].name : undefined;
		for (const m of enumMembers) {
			m.type = typedefName ?? enumType;
			out.push(m);
		}
		return stop;
	};

	/** Port or parameter list of a header / function: returns the declarations in order. */
	const parseList = (open: number, close: number, params: boolean): { decls: Decl[]; ansi: boolean } => {
		const decls: Decl[] = [];
		let ansi = false;
		let prev: Decl | undefined;
		for (const [a, b] of items(open, close)) {
			if (a >= b) {
				continue;
			}
			if (isOp(a, '.') && isName(a + 1)) { // SV explicit port .name(expr)
				decls.push({ name: T[a + 1].t, start: T[a + 1].s, end: T[a + 1].e, kind: 'port', type: '', width: '', dims: '' });
				ansi = true;
				continue;
			}
			const before = decls.length;
			const lone = b - a === 1 || (isName(a) && b > a + 1 && isOp(a + 1, '[')); // `name` or `name [dims]`
			if (params) {
				const at = decls.length;
				parseDecl(a, b, decls);
				for (let d = at; d < decls.length; d++) {
					if (decls[d].kind !== 'localparam' && decls[d].kind !== 'enum') {
						decls[d].kind = 'parameter';
					}
				}
			} else if (lone && !prev) {
				decls.push({ name: T[a].t, start: T[a].s, end: T[a].e, kind: 'port', type: '', width: '', dims: '' });
			} else {
				parseDecl(a, b, decls, { inherit: lone ? prev : undefined });
				decls.slice(before).forEach(d => d.kind = d.kind === 'signal' ? 'port' : d.kind);
				if (decls.length > before && (decls[before].direction || decls[before].type)) {
					ansi = true;
				}
			}
			prev = ansi ? decls[decls.length - 1] : undefined;
		}
		return { decls, ansi };
	};

	const parseInstances = (k: number, limit: number, m: Module): number => {
		const typeTok = T[k];
		let j = k + 1;
		let params: Conn[] = [];
		if (isOp(j, '#')) {
			if (isOp(j + 1, '(')) {
				const close = match(j + 1, limit);
				params = conns(j + 1, close);
				j = after(close);
			} else if (j + 1 < limit) {
				params = [{ start: T[j + 1].s, end: T[j + 1].e, expr: T[j + 1].t, index: 0 }];
				j += 2;
			}
		}
		while (j < limit && isName(j)) {
			const nameTok = T[j];
			j++;
			while (isOp(j, '[')) {
				j = after(match(j, limit));
			}
			if (!isOp(j, '(')) {
				break;
			}
			const close = match(j, limit);
			m.instances.push({
				type: typeTok.t, typeStart: typeTok.s, typeEnd: typeTok.e, name: nameTok.t, start: nameTok.s, end: nameTok.e,
				params, conns: conns(j, close), from: T[j].s, to: close < n ? T[close].e : text.length,
			});
			j = after(close);
			if (!isOp(j, ',')) {
				break;
			}
			j++;
		}
		return isOp(j, ';') ? j : Math.max(j - 1, k);
	};

	const conns = (open: number, close: number): Conn[] => items(open, close).map(([a, b], index): Conn => {
		if (isOp(a, '.') && a + 1 < b) {
			if (isOp(a + 1, '*')) {
				return { start: T[a].s, end: T[a + 1].e, expr: '.*', index, wildcard: true };
			}
			const p = T[a + 1];
			if (isOp(a + 2, '(')) {
				const c = match(a + 2, b + 1);
				return { port: p.t, start: p.s, end: p.e, expr: src(a + 3, Math.min(c, b)), index };
			}
			return { port: p.t, start: p.s, end: p.e, expr: p.t, index, implicit: true };
		}
		return a < b ? { start: T[a].s, end: T[b - 1].e, expr: src(a, b), index } : { start: T[Math.min(a, n - 1)].s, end: T[Math.min(a, n - 1)].s, expr: '', index };
	});

	const parseUnit = (i: number): number => {
		const kind = UNITS[T[i].t];
		const endKw = 'end' + kind;
		let last = n - 1;
		for (let j = i + 1; j < n; j++) {
			if (T[j].k !== 'id') {
				continue;
			}
			if (T[j].t === endKw) {
				last = isOp(j + 1, ':') && j + 2 < n ? j + 2 : j;
				break;
			}
			if (UNITS[T[j].t] && !isWord(j - 1, 'virtual') && !isOp(j - 1, '.')) {
				last = j - 1;
				break;
			}
		}
		let j = i + 1;
		if (isWord(j, 'automatic') || isWord(j, 'static')) {
			j++;
		}
		if (!isName(j) || j > last) {
			return last;
		}
		const nameTok = T[j];
		const m: Module = {
			kind, name: nameTok.t, start: nameTok.s, end: nameTok.e, from: T[i].s, to: T[last].e, ansi: false,
			ports: [], params: [], decls: [], instances: [], blocks: [], functions: [], generates: [],
		};
		modules.push(m);
		const limit = last + 1;
		j++;
		try {
			while (isWord(j, 'import')) {
				j = semi(j, limit) + 1;
			}
			if (isOp(j, '#') && isOp(j + 1, '(')) {
				const close = match(j + 1, limit);
				m.params = parseList(j + 1, close, true).decls;
				j = after(close);
			}
			if (isOp(j, '(')) {
				const close = match(j, limit);
				const list = parseList(j, close, false);
				m.ports = list.decls;
				m.ansi = list.ansi;
				j = after(close);
			}
			if (isOp(j, ';')) {
				j++;
			}
			body(j, kind === 'module' || kind === 'program' ? last : last + 1, m);
		} catch {
			// keep what was parsed
		}
		// non-ANSI ports take direction, type and width from the body declarations
		for (const p of m.ports) {
			if (!p.direction) {
				const d = m.decls.find(x => x.name === p.name && x.direction);
				if (d) {
					Object.assign(p, { direction: d.direction, type: d.type, width: d.width, dims: d.dims });
				}
			}
		}
		return last;
	};

	const body = (k: number, limit: number, m: Module) => {
		let procEnd = -1;
		let fn: Func | undefined;
		let fnEnd = -1;
		for (let i = k; i < limit;) {
			if (fn && i > fnEnd) {
				fn = undefined;
			}
			const t = T[i];
			const target = fn ? fn.decls : m.decls;
			if (t.k !== 'id') {
				i++;
				continue;
			}
			const w = t.t;
			if (w === 'function' || w === 'task') {
				const prev = i > 0 ? T[i - 1] : undefined;
				if (prev && (prev.k === 'str' || prev.t === 'extern' || prev.t === 'pure' || prev.t === 'import' || prev.t === 'export')) {
					i = semi(i, limit) + 1; // prototype
					continue;
				}
				const endKw = 'end' + w;
				let end = limit - 1;
				for (let j = i + 1; j < limit; j++) {
					if (T[j].k === 'id' && (T[j].t === endKw || T[j].t === 'function' || T[j].t === 'task' || BLOCKS.has(T[j].t))) {
						end = T[j].t === endKw ? (isOp(j + 1, ':') && j + 2 < limit ? j + 2 : j) : j - 1;
						break;
					}
				}
				let j = i + 1;
				let nameIdx = -1;
				for (; j <= end && !isOp(j, '(') && !isOp(j, ';'); j++) {
					if (isOp(j, '[')) {
						j = match(j, end + 1);
					} else if (isName(j)) {
						nameIdx = j;
					}
				}
				if (nameIdx < 0) {
					i = end + 1;
					continue;
				}
				const f: Func = {
					kind: w, name: T[nameIdx].t, start: T[nameIdx].s, end: T[nameIdx].e, header: '',
					from: t.s, to: T[end].e, decls: [],
				};
				let headerEnd = j;
				if (isOp(j, '(')) {
					const close = match(j, end + 1);
					f.decls = parseList(j, close, false).decls;
					headerEnd = after(close);
				}
				f.header = src(i, headerEnd);
				m.functions.push(f);
				fn = f;
				fnEnd = end;
				i = isOp(headerEnd, ';') ? headerEnd + 1 : headerEnd;
				continue;
			}
			if (BLOCKS.has(w)) {
				let j = i + 1;
				let label = w;
				if (isOp(j, '@') || isOp(j, '#')) {
					const c = isOp(j + 1, '(') ? match(j + 1, limit) : j + 1;
					label += ' ' + src(j, Math.min(c + 1, limit)).replace(/^([@#]) /, '$1');
					j = after(c);
				}
				const end = stmtEnd(j, limit);
				const named = isWord(j, 'begin') && isOp(j + 1, ':') && isName(j + 2) ? T[j + 2].t : undefined;
				m.blocks.push({ kind: w, label: label.length > 64 ? label.slice(0, 63) + '…' : label, name: named, from: t.s, to: T[Math.max(end, i)].e });
				procEnd = Math.max(procEnd, end);
				i = j;
				continue;
			}
			if (w === 'begin' && isOp(i + 1, ':') && isName(i + 2) && i > procEnd && !fn) {
				const end = stmtEnd(i, limit);
				m.generates.push({ name: T[i + 2].t, start: T[i + 2].s, end: T[i + 2].e, from: t.s, to: T[end].e });
				i += 3;
				continue;
			}
			if (w === 'typedef') {
				i = parseDecl(i + 1, limit, target, { typedef: true }) + 1;
				continue;
			}
			if (DIRECTIONS.has(w) || DECL_START.has(w)) {
				if (isOp(i + 1, '\'')) { // cast: int'(x)
					i += 2;
					continue;
				}
				i = parseDecl(i, limit, target) + 1;
				continue;
			}
			if (w === 'import' || w === 'export' || w === 'defparam' || w === 'assign') {
				i = semi(i, limit) + 1;
				continue;
			}
			if (!KEYWORDS.has(w) && !(i > 0 && (isOp(i - 1, '.') || isOp(i - 1, '::') || isOp(i - 1, '`')))) {
				// `type #(...) name (...)`, `type name [dims] (...)` or a user-typed declaration `type name;`
				let j = i + 1;
				const hasParams = isOp(j, '#');
				if (hasParams) {
					j = isOp(j + 1, '(') ? after(match(j + 1, limit)) : j + 2;
				}
				if (isName(j)) {
					let q = j + 1;
					while (isOp(q, '[')) {
						q = after(match(q, limit));
					}
					if (isOp(q, '(')) {
						if (i > procEnd && !fn) {
							i = parseInstances(i, limit, m) + 1;
							continue;
						}
					} else if (!hasParams && (isOp(q, ';') || isOp(q, ',') || isOp(q, '='))) {
						i = parseDecl(i, limit, target) + 1;
						continue;
					}
				} else if (!hasParams && isOp(j, '::') && isName(j + 1) && isName(j + 2)) {
					i = parseDecl(i, limit, target) + 1;
					continue;
				}
			}
			i++;
		}
	};

	for (let i = 0; i < n;) {
		const t = T[i];
		if (t.k === 'id' && UNITS[t.t] && !isWord(i - 1, 'virtual') && !isOp(i - 1, '.')) {
			let last: number;
			try {
				last = parseUnit(i);
			} catch {
				last = i;
			}
			i = Math.max(last, i) + 1;
			continue;
		}
		i++;
	}
	return { text, tokens, lineStarts: lineStartsOf(text), modules, macros, includes };
}

// ---- queries ----------------------------------------------------------------------------------

/** Index of the word token (id, $sys, `macro) at or touching offset, or -1. */
export function tokenAt(fi: FileIndex, offset: number): number {
	const T = fi.tokens;
	let lo = 0;
	let hi = T.length - 1;
	let found = -1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (T[mid].s <= offset) {
			found = mid;
			lo = mid + 1;
		} else {
			hi = mid - 1;
		}
	}
	if (found < 0) {
		return -1;
	}
	const word = (j: number) => j >= 0 && T[j].k !== 'op' && T[j].k !== 'num';
	if (word(found) && offset <= T[found].e) {
		return found;
	}
	if (word(found - 1) && T[found - 1].e === offset) {
		return found - 1;
	}
	return -1;
}

export const moduleAt = (fi: FileIndex, offset: number) => fi.modules.find(m => offset >= m.from && offset <= m.to);
const within = (x: { from: number; to: number }, offset: number) => offset >= x.from && offset <= x.to;

export type Target =
	| { kind: 'module'; name: string; start: number; end: number }
	| { kind: 'member'; module: string; name: string; param: boolean; start: number; end: number; implicit: boolean }
	| { kind: 'local'; name: string; scope: Module; fn?: Func; start: number; end: number }
	| { kind: 'macro'; name: string; start: number; end: number }
	| { kind: 'include'; path: string; start: number; end: number }
	| { kind: 'system'; name: string; start: number; end: number };

/** What the word at offset refers to, syntactically. */
export function resolveAt(fi: FileIndex, offset: number): Target | undefined {
	const inc = fi.includes.find(x => offset >= x.start && offset <= x.end);
	if (inc) {
		return { kind: 'include', path: inc.path, start: inc.start, end: inc.end };
	}
	const ti = tokenAt(fi, offset);
	if (ti < 0) {
		return undefined;
	}
	const tok = fi.tokens[ti];
	const at = { start: tok.s, end: tok.e };
	if (tok.k === 'macro') {
		return { kind: 'macro', name: tok.t, ...at };
	}
	if (tok.k === 'sys') {
		return { kind: 'system', name: tok.t, ...at };
	}
	if (tok.k !== 'id' || KEYWORDS.has(tok.t)) {
		return undefined;
	}
	const m = moduleAt(fi, offset);
	if (!m) {
		return undefined;
	}
	if (tok.s === m.start) {
		return { kind: 'module', name: m.name, ...at };
	}
	for (const inst of m.instances) {
		if (tok.s === inst.typeStart) {
			return { kind: 'module', name: inst.type, ...at };
		}
		if (tok.s >= inst.typeStart && tok.s <= inst.to) {
			const p = inst.params.find(c => c.port && c.start === tok.s);
			if (p) {
				return { kind: 'member', module: inst.type, name: tok.t, param: true, implicit: false, ...at };
			}
			const c = inst.conns.find(c => c.port && c.start === tok.s);
			if (c) {
				return { kind: 'member', module: inst.type, name: tok.t, param: false, implicit: !!c.implicit, ...at };
			}
		}
	}
	if (ti > 0 && fi.tokens[ti - 1].t === '.' && fi.tokens[ti - 1].k === 'op') {
		return undefined; // hierarchical member: a.b
	}
	return { kind: 'local', name: tok.t, scope: m, fn: m.functions.find(f => within(f, offset)), ...at };
}

export type Found =
	| { what: 'decl'; item: Decl; fn?: Func }
	| { what: 'port'; item: Decl }
	| { what: 'function'; item: Func }
	| { what: 'instance'; item: Instance }
	| { what: 'generate'; item: Generate };

/** The declaration of name in module m (function locals first). */
export function findDecl(m: Module, name: string, fn?: Func): Found | undefined {
	const local = fn?.decls.find(d => d.name === name);
	if (local) {
		return { what: 'decl', item: local, fn };
	}
	const d = m.decls.find(x => x.name === name && (x.kind !== 'port' || m.ansi || !m.ports.some(p => p.name === name)));
	const port = m.ports.find(x => x.name === name);
	if (port && (!d || m.ansi)) {
		return { what: 'port', item: port };
	}
	const param = m.params.find(x => x.name === name);
	if (param) {
		return { what: 'decl', item: param };
	}
	if (d) {
		return { what: 'decl', item: d };
	}
	const nonAnsi = m.decls.find(x => x.name === name);
	if (nonAnsi) {
		return { what: 'decl', item: nonAnsi };
	}
	const f = m.functions.find(x => x.name === name);
	if (f) {
		return { what: 'function', item: f };
	}
	const inst = m.instances.find(x => x.name === name);
	if (inst) {
		return { what: 'instance', item: inst };
	}
	const g = m.generates.find(x => x.name === name);
	return g ? { what: 'generate', item: g } : undefined;
}

export function modulesNamed(files: Files, name: string): { key: string; fi: FileIndex; mod: Module }[] {
	const out: { key: string; fi: FileIndex; mod: Module }[] = [];
	for (const [key, fi] of files) {
		for (const mod of fi.modules) {
			if (mod.name === name) {
				out.push({ key, fi, mod });
			}
		}
	}
	return out;
}

/** Token references to name inside the module (or the function that declares it); never `.x` member names. */
export function localRefs(fi: FileIndex, m: Module, name: string, fn?: Func): { start: number; end: number }[] {
	const scope = fn && fn.decls.some(d => d.name === name) ? fn : m;
	const shadow = scope === m ? m.functions.filter(f => f.decls.some(d => d.name === name)) : [];
	const out: { start: number; end: number }[] = [];
	const T = fi.tokens;
	for (let j = 0; j < T.length; j++) {
		const t = T[j];
		if (t.s < scope.from) {
			continue;
		}
		if (t.s > scope.to) {
			break;
		}
		if (t.k === 'id' && t.t === name && !(j > 0 && T[j - 1].k === 'op' && T[j - 1].t === '.') && !shadow.some(f => within(f, t.s))) {
			out.push({ start: t.s, end: t.e });
		}
	}
	return out;
}

const loc = (key: string, r: { start: number; end: number }): Loc => ({ key, start: r.start, end: r.end });

/** Where the word at offset is declared. Includes are left to the caller (they need the file system). */
export function definitionAt(files: Files, key: string, offset: number): Loc[] {
	const fi = files.get(key);
	const tg = fi && resolveAt(fi, offset);
	if (!fi || !tg) {
		return [];
	}
	switch (tg.kind) {
		case 'module':
			return modulesNamed(files, tg.name).map(d => loc(d.key, d.mod));
		case 'member':
			return modulesNamed(files, tg.module).flatMap(d => {
				const x = (tg.param ? d.mod.params : d.mod.ports).find(p => p.name === tg.name);
				return x ? [loc(d.key, x)] : [];
			});
		case 'macro': {
			const own = fi.macros.filter(x => x.name === tg.name);
			if (own.length) {
				return own.map(x => loc(key, x));
			}
			return [...files].flatMap(([k, f]) => f.macros.filter(x => x.name === tg.name).map(x => loc(k, x)));
		}
		case 'local': {
			const found = findDecl(tg.scope, tg.name, tg.fn);
			if (found) {
				return found.what === 'instance' ? modulesNamed(files, found.item.type).map(d => loc(d.key, d.mod)) : [loc(key, found.item)];
			}
			const mods = modulesNamed(files, tg.name);
			if (mods.length) {
				return mods.map(d => loc(d.key, d.mod));
			}
			// package members (parameters, typedefs, functions) anywhere in the workspace
			const out: Loc[] = [];
			for (const [k, f] of files) {
				for (const p of f.modules) {
					if (p.kind === 'package') {
						const d = findDecl(p, tg.name);
						if (d) {
							out.push(loc(k, d.item));
						}
					}
				}
			}
			return out;
		}
	}
	return [];
}

/** Instantiations of a module: the type token of each instance. */
export function moduleRefs(files: Files, name: string, includeDecl: boolean): Loc[] {
	const out: Loc[] = [];
	for (const [key, fi] of files) {
		for (const m of fi.modules) {
			if (includeDecl && m.name === name) {
				out.push(loc(key, m));
			}
			for (const inst of m.instances) {
				if (inst.type === name) {
					out.push({ key, start: inst.typeStart, end: inst.typeEnd });
				}
			}
		}
	}
	return out;
}

/** A port or parameter of a module: its uses inside the module plus the `.name(` connections in every instance. */
export function memberRefs(files: Files, def: { key: string; fi: FileIndex; mod: Module }, name: string, param: boolean, includeDecl: boolean): Loc[] {
	const found = findDecl(def.mod, name);
	const declStart = found?.item.start;
	const out = localRefs(def.fi, def.mod, name).filter(r => includeDecl || r.start !== declStart).map(r => loc(def.key, r));
	for (const [key, fi] of files) {
		for (const m of fi.modules) {
			for (const inst of m.instances) {
				if (inst.type === def.mod.name) {
					for (const c of param ? inst.params : inst.conns) {
						if (c.port === name) {
							out.push(loc(key, c));
						}
					}
				}
			}
		}
	}
	return out;
}

/** All references of the word at offset, or undefined when it isn't a symbol. */
export function referencesAt(files: Files, key: string, offset: number, includeDecl: boolean): Loc[] | undefined {
	const fi = files.get(key);
	const tg = fi && resolveAt(fi, offset);
	if (!fi || !tg) {
		return undefined;
	}
	switch (tg.kind) {
		case 'module':
			return moduleRefs(files, tg.name, includeDecl);
		case 'member': {
			const def = modulesNamed(files, tg.module)[0];
			return def ? memberRefs(files, def, tg.name, tg.param, includeDecl) : [loc(key, tg)];
		}
		case 'macro': {
			const out: Loc[] = [];
			for (const [k, f] of files) {
				if (includeDecl) {
					f.macros.filter(x => x.name === tg.name).forEach(x => out.push(loc(k, x)));
				}
				f.tokens.filter(t => t.k === 'macro' && t.t === tg.name).forEach(t => out.push({ key: k, start: t.s, end: t.e }));
			}
			return out;
		}
		case 'local': {
			const found = findDecl(tg.scope, tg.name, tg.fn);
			if (found && !(found.what === 'decl' && found.fn) && (found.what === 'port' || tg.scope.ports.some(p => p.name === tg.name) || tg.scope.params.some(p => p.name === tg.name))) {
				return memberRefs(files, { key, fi, mod: tg.scope }, tg.name, !tg.scope.ports.some(p => p.name === tg.name), includeDecl);
			}
			if (!found && modulesNamed(files, tg.name).length) {
				return moduleRefs(files, tg.name, includeDecl);
			}
			const declStart = found?.item.start;
			return localRefs(fi, tg.scope, tg.name, tg.fn).filter(r => includeDecl || r.start !== declStart).map(r => loc(key, r));
		}
	}
	return undefined;
}

const IDENT = /^[A-Za-z_][A-Za-z0-9_$]*$/;

/** Checks that the word at offset can be renamed; returns its range or a message. */
export function prepareRenameAt(files: Files, key: string, offset: number): { start: number; end: number; placeholder: string } | { error: string } {
	const fi = files.get(key);
	if (!fi) {
		return { error: 'This file is not indexed.' };
	}
	const ti = tokenAt(fi, offset);
	if (ti >= 0 && fi.tokens[ti].k === 'id' && KEYWORDS.has(fi.tokens[ti].t)) {
		return { error: `'${fi.tokens[ti].t}' is a keyword.` };
	}
	const tg = resolveAt(fi, offset);
	if (!tg || tg.kind === 'include' || tg.kind === 'system' || tg.kind === 'macro') {
		return { error: 'Only modules, signals, ports and parameters can be renamed.' };
	}
	if (tg.kind === 'local' && !findDecl(tg.scope, tg.name, tg.fn) && !modulesNamed(files, tg.name).length) {
		return { error: `No declaration of '${tg.name}' found.` };
	}
	if ((tg.kind === 'module' || tg.kind === 'member') && !modulesNamed(files, tg.kind === 'module' ? tg.name : tg.module).length) {
		return { error: `Module '${tg.kind === 'module' ? tg.name : tg.module}' is not in the workspace.` };
	}
	return { start: tg.start, end: tg.end, placeholder: tg.name };
}

export interface TextEdit extends Loc { text: string }

/** Edits that rename the symbol at offset; port renames also fix `.old(` connections (and `.old` shorthands). */
export function renameAt(files: Files, key: string, offset: number, newName: string): { edits: TextEdit[] } | { error: string } {
	if (!IDENT.test(newName) || KEYWORDS.has(newName)) {
		return { error: `'${newName}' is not a valid Verilog identifier.` };
	}
	const ok = prepareRenameAt(files, key, offset);
	if ('error' in ok) {
		return ok;
	}
	const old = ok.placeholder;
	const refs = referencesAt(files, key, offset, true) ?? [];
	const edits = new Map<string, TextEdit>();
	for (const r of refs) {
		edits.set(`${r.key}:${r.start}`, { ...r, text: newName });
	}
	// `.old` shorthand connections: renaming the port keeps the signal, renaming the signal keeps the port
	for (const [k, fi] of files) {
		for (const m of fi.modules) {
			const portStarts = new Set(m.instances.flatMap(x => x.conns.map(c => c.start)));
			// a local signal of m is renamed when a renamed token in m is not a connection's port name
			const signalRenamed = refs.some(r => r.key === k && within(m, r.start) && !portStarts.has(r.start));
			for (const inst of m.instances) {
				for (const c of inst.conns) {
					if (!c.implicit || c.port !== old) {
						continue;
					}
					const id = `${k}:${c.start}`;
					if (edits.has(id)) {
						edits.set(id, { key: k, start: c.start, end: c.end, text: `${newName}(${old})` });
					} else if (signalRenamed) {
						edits.set(id, { key: k, start: c.start, end: c.end, text: `${old}(${newName})` });
					}
				}
			}
		}
	}
	return { edits: [...edits.values()] };
}

// ---- presentation -----------------------------------------------------------------------------

const join = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' ');

/** One declaration as source text, e.g. 'output reg [WIDTH-1:0] count'. */
export function declText(d: Decl): string {
	switch (d.kind) {
		case 'parameter': case 'localparam':
			return join(d.kind, d.type, d.width, d.name + d.dims) + (d.value !== undefined ? ` = ${d.value}` : '');
		case 'typedef':
			return join('typedef', d.type, d.width, d.name + d.dims);
		case 'enum':
			return join(d.name) + (d.value !== undefined ? ` = ${d.value}` : '') + (d.type ? `  // ${d.type}` : '');
		case 'genvar':
			return `genvar ${d.name}`;
		default:
			return join(d.direction, d.type, d.width, d.name + d.dims) + (d.value !== undefined && d.kind === 'signal' ? ` = ${d.value}` : '');
	}
}

/** Module header as a code block: parameters and ports with direction and width, columns aligned. */
export function moduleSignature(m: Module): string {
	const kw = m.kind;
	const params = m.params.filter(p => p.kind !== 'enum');
	const lines: string[] = [];
	const head = params.length ? `${kw} ${m.name} #(` : `${kw} ${m.name}`;
	lines.push(head);
	if (params.length) {
		params.forEach((p, i) => lines.push(`    ${declText(p)}${i < params.length - 1 ? ',' : ''}`));
		lines.push(m.ports.length ? ') (' : ');');
	} else {
		lines[0] += m.ports.length ? ' (' : ';';
	}
	if (m.ports.length) {
		const dw = Math.max(...m.ports.map(p => (p.direction ?? '').length));
		const tw = Math.max(...m.ports.map(p => p.type.length));
		const ww = Math.max(...m.ports.map(p => p.width.length));
		m.ports.forEach((p, i) => {
			const cols = [(p.direction ?? '').padEnd(dw), tw ? p.type.padEnd(tw) : '', ww ? p.width.padEnd(ww) : ''].filter(c => c.length);
			lines.push(`    ${cols.join(' ')}${cols.length ? ' ' : ''}${p.name}${p.dims}${i < m.ports.length - 1 ? ',' : ''}`.replace(/\s+(,?)$/, '$1'));
		});
		lines.push(');');
	}
	return lines.join('\n');
}

const snippetEscape = (s: string) => s.replace(/[$}\\]/g, '\\$&');

/** A snippet that instantiates m with every named port, aligned: `.clk   (${3:clk}),`. */
export function instanceSnippet(m: Module, plain = false): string {
	let n = 1;
	const escape = plain ? (s: string) => s : snippetEscape;
	const field = (value: string) => plain ? value : `\${${n++}:${snippetEscape(value)}}`;
	const name = escape(m.name);
	const params = m.params.filter(p => p.kind === 'parameter');
	const out: string[] = [];
	if (params.length) {
		const pw = Math.max(...params.map(p => p.name.length));
		out.push(`${name} #(`);
		params.forEach((p, i) => out.push(`\t.${escape(p.name.padEnd(pw))} (${field(p.value || p.name)})${i < params.length - 1 ? ',' : ''}`));
		out.push(`) ${field('u_' + m.name)} (`);
	} else {
		out.push(`${name} ${field('u_' + m.name)} (`);
	}
	const w = Math.max(0, ...m.ports.map(p => p.name.length));
	m.ports.forEach((p, i) => out.push(`\t.${escape(p.name.padEnd(w))} (${field(p.name)})${i < m.ports.length - 1 ? ',' : ''}`));
	out.push(plain ? ');' : ');$0');
	return out.join('\n');
}

/** Ports occur twice in non-ANSI modules. Prefer interface order and resolved types. */
export function moduleSignals(m: Module): Decl[] {
	const ports = new Set(m.ports.map(p => p.name));
	return [...m.ports, ...m.decls.filter(d => d.kind === 'signal' && !ports.has(d.name))];
}

export interface Hover { code?: string; text?: string; key?: string }

export function hoverAt(files: Files, key: string, offset: number): Hover | undefined {
	const fi = files.get(key);
	const tg = fi && resolveAt(fi, offset);
	if (!fi || !tg) {
		return undefined;
	}
	const sig = (name: string, text?: string): Hover | undefined => {
		const d = modulesNamed(files, name)[0];
		return d ? { code: moduleSignature(d.mod), key: d.key, text } : { text: `Module \`${name}\` is not in the workspace.` };
	};
	switch (tg.kind) {
		case 'system': {
			const doc = SYSTEM_TASKS[tg.name];
			return doc ? { text: `**${tg.name}** — ${doc}` } : undefined;
		}
		case 'macro': {
			const m = definitionAt(files, key, offset)[0];
			const def = m && files.get(m.key)?.macros.find(x => x.start === m.start);
			return def ? { code: `\`define ${def.name}${def.args ? `(${def.args.join(', ')})` : ''} ${def.value}`.trim(), key: m.key } : { text: `Macro \`${tg.name}\` is not defined in the workspace.` };
		}
		case 'include':
			return { text: `Include \`${tg.path}\`` };
		case 'module':
			return sig(tg.name);
		case 'member': {
			const d = modulesNamed(files, tg.module)[0];
			const x = d && (tg.param ? d.mod.params : d.mod.ports).find(p => p.name === tg.name);
			return x ? { code: declText(x), text: `${tg.param ? 'Parameter' : 'Port'} of \`${tg.module}\``, key: d.key } : undefined;
		}
		case 'local': {
			const found = findDecl(tg.scope, tg.name, tg.fn);
			if (!found) {
				return modulesNamed(files, tg.name).length ? sig(tg.name) : undefined;
			}
			switch (found.what) {
				case 'instance':
					return sig(found.item.type, `Instance \`${found.item.name}\` of \`${found.item.type}\``);
				case 'function':
					return { code: found.item.header };
				case 'generate':
					return { text: `Generate block \`${found.item.name}\`` };
				default:
					return { code: declText(found.item) };
			}
		}
	}
}

// ---- completion and signature help ------------------------------------------------------------

/** The instance (or `#(` parameter list) whose parentheses contain offset. */
export function enclosingInstance(fi: FileIndex, offset: number): { type: string; params: boolean; open: number; top: boolean; index: number; port?: string; connected: string[] } | undefined {
	const T = fi.tokens;
	let j = T.length - 1;
	while (j >= 0 && T[j].s >= offset) {
		j--;
	}
	let depth = 0;
	let top = true;
	for (let steps = 0; j >= 0 && steps < 4000; j--, steps++) {
		const t = T[j];
		if (t.k === 'id' && (t.t === 'endmodule' || t.t === 'module' || t.t === 'begin' || t.t === 'end' || BLOCKS.has(t.t))) {
			return undefined;
		}
		if (t.k !== 'op') {
			continue;
		}
		if (t.t === ')' || t.t === ']' || t.t === '}') {
			depth++;
		} else if (t.t === '(' || t.t === '[' || t.t === '{') {
			if (depth > 0) {
				depth--;
				continue;
			}
			if (t.t === '(') {
				let type: string | undefined;
				let params = false;
				let p = j - 1;
				const name = (q: number) => q >= 0 && T[q].k === 'id' && !KEYWORDS.has(T[q].t);
				if (p >= 0 && T[p].t === '#' && name(p - 1)) {
					type = T[p - 1].t;
					params = true;
				} else if (name(p)) {
					p--;
					if (p >= 0 && T[p].t === ')') { // type #(...) name (
						let d = 0;
						for (; p >= 0; p--) {
							if (T[p].t === ')') {
								d++;
							} else if (T[p].t === '(' && --d === 0) {
								break;
							}
						}
						if (p > 1 && T[p - 1].t === '#' && name(p - 2)) {
							type = T[p - 2].t;
						}
					} else if (p >= 1 && T[p - 1].t === '#' && name(p - 2)) {
						type = T[p - 2].t;
					} else if (name(p)) {
						type = T[p].t;
					}
				}
				if (type) {
					// position inside the list: item index and the named port being typed
					let index = 0;
					let port: string | undefined;
					const connected: string[] = [];
					let d = 0;
					for (let q = j + 1; q < T.length; q++) {
						const u = T[q];
						if (u.k === 'op' && (u.t === '(' || u.t === '[' || u.t === '{')) {
							d++;
						} else if (u.k === 'op' && (u.t === ')' || u.t === ']' || u.t === '}')) {
							if (--d < 0) {
								break;
							}
						} else if (u.k === 'op' && u.t === ';' && d === 0) {
							break;
						} else if (d === 0 && u.k === 'op' && u.t === ',' && u.s < offset) {
							index++;
							port = undefined;
						} else if (d === 0 && u.k === 'op' && u.t === '.' && q + 1 < T.length && T[q + 1].k === 'id') {
							connected.push(T[q + 1].t);
							if (u.s < offset) {
								port = T[q + 1].t;
							}
						}
					}
					return { type, params, open: t.s, top, index, port, connected };
				}
			}
			top = false;
		} else if (t.t === ';' && depth === 0) {
			return undefined;
		}
	}
	return undefined;
}

export type ItemKind = 'signal' | 'port' | 'parameter' | 'module' | 'system' | 'macro' | 'directive' | 'function' | 'instance' | 'enum' | 'typedef';
export interface Completion { label: string; kind: ItemKind; detail?: string; insert?: string; snippet?: boolean; doc?: string; sort?: string }

/** True inside a comment or string. */
export function inCommentOrString(fi: FileIndex, offset: number): boolean {
	const T = fi.tokens;
	let j = T.length - 1;
	while (j >= 0 && T[j].s >= offset) {
		j--;
	}
	if (j >= 0 && T[j].k === 'str' && offset < T[j].e) {
		return true;
	}
	if (j >= 0 && T[j].k === 'str' && offset === T[j].e && (T[j].t.length < 2 || !T[j].t.endsWith('"'))) {
		return true;
	}
	const gap = fi.text.slice(j >= 0 ? T[j].e : 0, offset);
	if (/\/\/[^\n]*$/.test(gap)) {
		return true;
	}
	const open = gap.lastIndexOf('/*');
	return open >= 0 && gap.indexOf('*/', open) < 0;
}

export function completionsAt(files: Files, key: string, offset: number): Completion[] {
	const fi = files.get(key);
	if (!fi || inCommentOrString(fi, offset)) {
		return [];
	}
	const lineStart = fi.text.lastIndexOf('\n', offset - 1) + 1;
	const prefix = fi.text.slice(lineStart, offset);
	if (/\$[\w$]*$/.test(prefix)) {
		return Object.entries(SYSTEM_TASKS).map(([label, doc]) => ({ label, kind: 'system', detail: doc }));
	}
	if (/`[\w$]*$/.test(prefix)) {
		const seen = new Set<string>();
		const out: Completion[] = DIRECTIVE_NAMES.map(d => ({ label: '`' + d, kind: 'directive' as const, sort: '1' + d }));
		for (const [, f] of files) {
			for (const m of f.macros) {
				if (!seen.has(m.name)) {
					seen.add(m.name);
					out.push({ label: '`' + m.name, kind: 'macro', detail: m.value.split('\n')[0], doc: `\`define ${m.name}${m.args ? `(${m.args.join(', ')})` : ''} ${m.value}`, sort: '0' + m.name });
				}
			}
		}
		return out;
	}
	const call = enclosingInstance(fi, offset);
	if (call?.top && /\.\s*[\w$]*$/.test(prefix)) {
		const def = modulesNamed(files, call.type)[0];
		if (!def) {
			return [];
		}
		const list = call.params ? def.mod.params.filter(p => p.kind === 'parameter') : def.mod.ports;
		const hasParen = /^[\w$]*\s*\(/.test(fi.text.slice(offset, offset + 80));
		const typed = /\.\s*([\w$]*)$/.exec(prefix)![1];
		return list.filter(p => p.name === typed || !call.connected.includes(p.name)).map((p, i) => ({
			label: p.name, kind: call.params ? 'parameter' : 'port', detail: declText(p),
			insert: hasParen ? p.name : `${snippetEscape(p.name)}(\${1:${snippetEscape(call.params ? p.value || p.name : p.name)}})`, snippet: !hasParen, sort: String(i).padStart(4, '0'),
		}));
	}
	const m = moduleAt(fi, offset);
	if (!m) {
		return [];
	}
	const out: Completion[] = [];
	const seen = new Set<string>();
	const add = (c: Completion) => {
		if (!seen.has(c.label)) {
			seen.add(c.label);
			out.push(c);
		}
	};
	const fn = m.functions.find(f => within(f, offset));
	fn?.decls.forEach(d => add({ label: d.name, kind: 'signal', detail: declText(d), sort: '0' }));
	m.ports.forEach(d => add({ label: d.name, kind: 'port', detail: declText(d), sort: '0' }));
	m.params.forEach(d => add({ label: d.name, kind: 'parameter', detail: declText(d), sort: '0' }));
	m.decls.forEach(d => add({ label: d.name, kind: d.kind === 'enum' ? 'enum' : d.kind === 'typedef' ? 'typedef' : d.kind === 'parameter' || d.kind === 'localparam' ? 'parameter' : 'signal', detail: declText(d), sort: '0' }));
	m.functions.forEach(f => add({ label: f.name, kind: 'function', detail: f.header, sort: '1' }));
	m.instances.forEach(x => add({ label: x.name, kind: 'instance', detail: x.type, sort: '1' }));
	for (const [, f] of files) {
		for (const mod of f.modules) {
			if (mod.kind === 'module' && mod !== m && !seen.has(mod.name)) {
				add({ label: mod.name, kind: 'module', detail: `Instantiate ${mod.name} (${mod.ports.length} ports)`, insert: instanceSnippet(mod), snippet: true, doc: moduleSignature(mod), sort: '2' });
			}
		}
	}
	return out;
}

export interface Signature { label: string; params: [number, number][]; active: number }

/** Ports (or parameters) of the instance being typed, with the one under the cursor active. */
export function signatureAt(files: Files, key: string, offset: number): Signature | undefined {
	const fi = files.get(key);
	const call = fi && !inCommentOrString(fi, offset) ? enclosingInstance(fi, offset) : undefined;
	const def = call && modulesNamed(files, call.type)[0];
	if (!call || !def) {
		return undefined;
	}
	const list = call.params ? def.mod.params.filter(p => p.kind === 'parameter') : def.mod.ports;
	if (!list.length) {
		return undefined;
	}
	let label = `${def.mod.name} ${call.params ? '#(' : '('}`;
	const params: [number, number][] = [];
	list.forEach((p, i) => {
		const text = declText(p);
		params.push([label.length, label.length + text.length]);
		label += text + (i < list.length - 1 ? ', ' : '');
	});
	label += ')';
	const named = call.port ? list.findIndex(p => p.name === call.port) : -1;
	return { label, params, active: named >= 0 ? named : Math.min(call.index, list.length - 1) };
}

/** Direction arrows for named port connections whose instances overlap [from, to]. */
export function portHints(files: Files, key: string, from: number, to: number): { offset: number; label: string; tooltip: string }[] {
	const fi = files.get(key);
	const out: { offset: number; label: string; tooltip: string }[] = [];
	for (const m of fi?.modules ?? []) {
		for (const inst of m.instances) {
			if (inst.to < from || inst.typeStart > to) {
				continue;
			}
			const def = modulesNamed(files, inst.type)[0];
			for (const c of def ? inst.conns : []) {
				const p = c.port && def!.mod.ports.find(x => x.name === c.port);
				if (p && p.direction) {
					out.push({ offset: c.start - 1, label: p.direction === 'input' ? '→' : p.direction === 'output' ? '←' : '↔', tooltip: declText(p) });
				}
			}
		}
	}
	return out;
}
