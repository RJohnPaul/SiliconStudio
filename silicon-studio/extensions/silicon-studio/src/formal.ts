/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — formal verification with Yosys SAT: script builder and log parser.
 *  prove = k-induction (sat -tempinduct), bmc = bounded model check (sat -seq N).
 *  Pure functions; the formats were taken from real yosys 0.70 logs (test/fixtures/formal).
 *--------------------------------------------------------------------------------------------*/

export type FormalMode = 'prove' | 'bmc';

/** proven: holds forever. failed: counterexample. bounded: no counterexample in `depth` cycles, not proven. none: no assertions. */
export type FormalOutcome = 'proven' | 'failed' | 'bounded' | 'none' | 'error';

export interface FormalScriptOptions {
	top: string;
	/** source files and include dirs as yosys sees them (relative to its working directory) */
	files: string[];
	incs: string[];
	/** "-DNAME" / "-DNAME=value" arguments; FORMAL is always defined */
	defines: string[];
	params?: Record<string, string | number>;
	mode: FormalMode;
	depth: number;
	vcd: string;
}

/** One assertion as yosys imports it: its check signal (A), enable (EN) and source location. */
export interface FormalAssert {
	check: string;
	enable: string;
	file?: string;
	line?: number;
}

export interface FormalResult {
	outcome: FormalOutcome;
	/** proven: induction length k. failed: number of cycles in the counterexample. bounded: cycles checked. */
	steps?: number;
	asserts: FormalAssert[];
}

const q = (arg: string) => /[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg;

/** read + elaborate for formal: $assert/$assume cells kept, async resets and flip-flops turned into the SAT pass's $ff model. */
function prepare(o: FormalScriptOptions): string[] {
	const read = ['read_verilog', '-formal', '-sv', '-DFORMAL', ...o.defines, ...o.incs.map(d => `-I${d}`), ...o.files];
	return [
		read.map(q).join(' '),
		...Object.entries(o.params ?? {}).map(([k, v]) => `chparam -set ${k} ${v} ${o.top}`),
		// flatten: sat has no model for submodule cells, so hierarchy (or a wrapper top in formal.files) needs it.
		`prep -flatten -top ${o.top}`,
		'async2sync',
		'dffunmap',
	];
}

/**
 * The yosys script of the first pass.
 * Initial state: no -set-init-* option, so a register without an `initial` value starts at an arbitrary 0/1 value
 * (like silicon at power-up) and `initial` values are kept; properties must hold from the first cycle, which is why
 * prove mode leaves out -seq 1 (that would skip checking cycle 1, where the reset assumption is made). Without
 * -enable_undef the model is two-valued, so no -set-def-inputs is needed and X-pessimism cannot fake a failure.
 */
export function formalScript(o: FormalScriptOptions): string[] {
	const sat = o.mode === 'prove'
		? `sat -tempinduct -prove-asserts -set-assumes -maxsteps ${o.depth}`
		: `sat -seq ${o.depth} -prove-asserts -set-assumes`;
	return [...prepare(o), `${sat} -dump_vcd ${q(o.vcd)} -show-ports ${o.top}`];
}

/** Readable public name for assertion i's check (and enable) signal in the counterexample. */
export const assertSignal = (i: number, enable = false) => `formal_assert${i + 1}${enable ? '_en' : '_ok'}`;

const isConst = (s: string) => /^\d+'[01]$/.test(s);
const isWire = (s: string) => /^[$\\]\S+$/.test(s);

/**
 * Second pass after a failure: a bounded check over the counterexample's length that names every assertion's check
 * and enable signal (formal_assert<i>_ok / _en) and shows them with all public signals, so the failing assertion and
 * cycle can be read from the table and seen in the waveform.
 */
export function cexScript(o: FormalScriptOptions, asserts: FormalAssert[], steps: number): string[] {
	const renames = asserts.flatMap((a, i) => [
		...(a.check.startsWith('$') ? [`rename ${a.check} \\${assertSignal(i)}`] : []),
		...(a.enable.startsWith('$') ? [`rename ${a.enable} \\${assertSignal(i, true)}`] : []),
	]);
	// rename only finds objects inside the module given to cd.
	return [...prepare(o), ...(renames.length ? [`cd ${o.top}`, ...renames, 'cd ..'] : []), `sat -seq ${steps} -prove-asserts -set-assumes -dump_vcd ${q(o.vcd)} -show-public ${o.top}`];
}

/** "$assert$inputs/rtl/a.v:36$33_EN", "$logic_or$a.v:28$23_Y", "$eq$a.v:12.9-12.20$4_Y" or "$flatten\u.$ne$a.v:4$5_Y" (in a submodule) → file and line. */
export function srcOf(name: string): { file: string; line: number } | undefined {
	const m = /^(?:\$flatten\\.*?\.(?=\$))?\$[\w]+\$(.+?):(\d+)(?:\.\d+(?:-\d+\.\d+)?)?\$\d+/.exec(name);
	return m ? { file: m[1], line: +m[2] } : undefined;
}

/** The assertions of the first time step ("Import proof for assert: <A> when <EN>."), de-duplicated. */
export function parseAsserts(log: string): FormalAssert[] {
	const seen = new Map<string, FormalAssert>();
	for (const m of log.matchAll(/^Import proof for assert: (.+) when (.+)\.$/gm)) {
		const key = `${m[1]}|${m[2]}`;
		if (!seen.has(key)) {
			seen.set(key, { check: m[1], enable: m[2], ...(srcOf(m[2]) ?? srcOf(m[1])) });
		}
	}
	return [...seen.values()];
}

/** The SAT model table: step → signal → binary value (step 0 = "init"). */
export function parseModel(log: string): Map<number, Map<string, string>> {
	const model = new Map<number, Map<string, string>>();
	for (const line of log.split(/\r?\n/)) {
		const p = line.trim().split(/\s+/);
		if (p.length >= 5 && /^(\d+|init)$/.test(p[0]) && /^[$\\]/.test(p[1])) {
			const step = p[0] === 'init' ? 0 : +p[0];
			let row = model.get(step);
			if (!row) {
				model.set(step, row = new Map());
			}
			row.set(p[1], p.at(-1)!);
		}
	}
	return model;
}

/** Reads the first pass's log. */
export function parseFormalLog(log: string, mode: FormalMode, depth: number): FormalResult {
	const asserts = parseAsserts(log);
	if (/^ERROR:/m.test(log) || !/SAT (temporal induction )?proof finished|Induction step proven|Reached maximum number of time steps/.test(log)) {
		return { outcome: 'error', asserts };
	}
	if (!asserts.length) {
		return { outcome: 'none', asserts };
	}
	if (/model found( for base case)?: FAIL!/.test(log)) {
		const steps = Math.max(0, ...parseModel(log).keys());
		return { outcome: 'failed', steps: steps || undefined, asserts };
	}
	if (mode === 'prove' && /Induction step proven: SUCCESS!/.test(log)) {
		const lengths = [...log.matchAll(/\*\* Trying induction with length (\d+) \*\*/g)].map(m => +m[1]);
		return { outcome: 'proven', steps: lengths.at(-1) ?? 1, asserts };
	}
	return { outcome: 'bounded', steps: depth, asserts };
}

/** From the second pass's model: the first cycle where an enabled assertion's check is 0, and every assertion failing then. */
export function failingAsserts(log: string, asserts: FormalAssert[]): { step?: number; failed: number[] } {
	const model = parseModel(log);
	const value = (row: Map<string, string> | undefined, sig: string, renamed: string) =>
		isConst(sig) ? sig.slice(-1) : row?.get(sig.startsWith('$') ? `\\${renamed}` : isWire(sig) ? sig : '');
	for (const step of [...model.keys()].filter(s => s > 0).sort((a, b) => a - b)) {
		const row = model.get(step);
		const failed = asserts.map((a, i) => value(row, a.enable, assertSignal(i, true)) === '1' && value(row, a.check, assertSignal(i)) === '0' ? i : -1).filter(i => i >= 0);
		if (failed.length) {
			return { step, failed };
		}
	}
	return { failed: [] };
}

/**
 * Tidies yosys's SAT model VCD for the waveform viewer. yosys writes cycle 1 at time 0 (together with the initial
 * values) and cycle k at time k from cycle 2 on: cycle 1 moves to time 1, so time = cycle. Names lose their RTLIL "\"
 * and yosys-internal signals ("_auto_…", from $-names) are dropped.
 */
export function fixCexVcd(vcd: string): string {
	const internal = new Set<string>();
	const lines = vcd.replace(/(\$dumpvars\b[\s\S]*?\$end\r?\n)(?!#)/, '$1#1\n').split('\n').filter(l => {
		const v = /^\$var\s+\S+\s+\d+\s+(\S+)\s+(\S+)/.exec(l);
		if (v && v[2].startsWith('_')) {
			internal.add(v[1]);
			return false;
		}
		const change = /^(?:[01xz]|[br]\S+ )(\S+)\s*$/.exec(l);
		return !(change && internal.has(change[1]));
	});
	return lines.join('\n').replace(/^(\$var\s+\S+\s+\d+\s+\S+\s+)\\/gm, '$1');
}

/** The assert statement's condition at `line` of a source text (up to 6 lines), for display. */
export function assertExpr(text: string, line: number): string | undefined {
	const lines = text.split(/\r?\n/);
	const from = lines.slice(line - 1, line + 5).join('\n').replace(/\/\/.*$/gm, '');
	const at = /\bassert\s*(?:property\s*)?\(/.exec(from);
	if (!at) {
		return undefined;
	}
	let depth = 1;
	const start = at.index + at[0].length;
	for (let i = start; i < from.length; i++) {
		depth += from[i] === '(' ? 1 : from[i] === ')' ? -1 : 0;
		if (!depth) {
			return from.slice(start, i).replace(/\s+/g, ' ').trim();
		}
	}
	return undefined;
}
