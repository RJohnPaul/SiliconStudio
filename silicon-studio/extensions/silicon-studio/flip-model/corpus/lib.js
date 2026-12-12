/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip corpus: shared pure helpers. Seeded random numbers, stable hashes and
 *  splits, port naming styles, RTL text helpers (ports, flip-flop blocks, formal prelude), SDC,
 *  the self-checking testbench generated from a design's JS reference model, and project files.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const crypto = require('crypto');

// --- determinism ------------------------------------------------------------------------------

const sha = text => crypto.createHash('sha256').update(text).digest('hex');

/** mulberry32 seeded from a string: rng() in [0, 1), plus int/pick/chance helpers. */
function rngOf(seed) {
	let a = parseInt(sha(String(seed)).slice(0, 8), 16) >>> 0;
	const rng = () => {
		a = (a + 0x6D2B79F5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	rng.int = (lo, hi) => lo + Math.floor(rng() * (hi - lo + 1));
	rng.pick = list => list[Math.floor(rng() * list.length)];
	rng.chance = p => rng() < p;
	rng.bits = w => {
		let v = 0;
		for (let i = 0; i < w; i += 16) {
			v += Math.floor(rng() * 65536) * 2 ** i;
		}
		return v % 2 ** w;
	};
	return rng;
}

/** Test-only by design id: about 10 % of ids (first byte of sha256 below 26 of 256). */
const hashTest = id => parseInt(sha(`flip-split:${id}`).slice(0, 2), 16) < 26;

// --- values -----------------------------------------------------------------------------------

/** v modulo 2**w for any integer up to 2**53 (bitwise operators in JS are only 32 bits wide). */
const mask = (v, w) => {
	const m = 2 ** w;
	return ((v % m) + m) % m;
};
const bit = (v, i) => Math.floor(v / 2 ** i) % 2;
const hex = (v, w) => `${w}'h${v.toString(16)}`;
const clog2 = n => Math.max(1, Math.ceil(Math.log2(n)));
const popcount = v => {
	let n = 0;
	for (; v > 0; v = Math.floor(v / 2)) {
		n += v % 2;
	}
	return n;
};

// --- naming styles ----------------------------------------------------------------------------

/**
 * Clock/reset/enable names and reset behaviour of one variant. style: plain (clk, rst), suffix (clk_i, rst_ni, q_o)
 * or long (clock, reset_n). sv: SystemVerilog constructs (logic, always_ff, always_comb) in a .sv file.
 */
function context(rng, opts = {}) {
	const style = opts.style ?? rng.pick(['plain', 'plain', 'suffix', 'long']);
	const rstLow = opts.rstLow ?? rng.chance(0.4);
	const sync = opts.sync ?? rng.chance(0.5);
	const sv = opts.sv ?? rng.chance(0.4);
	const names = {
		plain: { clk: 'clk', rst: rstLow ? rng.pick(['rst_n', 'resetn']) : 'rst', i: n => n, o: n => n },
		suffix: { clk: 'clk_i', rst: rstLow ? 'rst_ni' : 'rst_i', i: n => `${n}_i`, o: n => `${n}_o` },
		long: { clk: 'clock', rst: rstLow ? 'reset_n' : 'reset', i: n => n, o: n => n },
	}[style];
	const c = { style, rstLow, sync, sv, clk: names.clk, rst: names.rst, in: names.i, out: names.o };
	c.rstOn = rstLow ? `!${c.rst}` : c.rst;
	c.ext = sv ? 'sv' : 'v';
	c.reg = sv ? 'logic' : 'reg';
	c.wire = sv ? 'logic' : 'wire';
	c.comb = sv ? 'always_comb' : 'always @(*)';
	c.ffHead = `${sv ? 'always_ff' : 'always'} @(posedge ${c.clk}${sync ? '' : ` or ${rstLow ? 'negedge' : 'posedge'} ${c.rst}`})`;
	c.zero = w => sv ? "'0" : `{${w}{1'b0}}`;
	c.resetText = `${sync ? 'synchronous' : 'asynchronous'} active-${rstLow ? 'low' : 'high'} reset \`${c.rst}\``;
	return c;
}

/** "[W-1:0] " for a width expression (number or parameter name); '' for one bit. */
const range = w => w === 1 ? '' : typeof w === 'number' ? `[${w - 1}:0] ` : `[${w}-1:0] `;

/**
 * An ANSI module header. params: [[name, value, comment?]]; ports: { dir, name, w (number), wx (width expression,
 * default w), kind: 'reg' | 'wire', comment? }.
 */
function header(c, name, params, ports) {
	const lines = [];
	lines.push(`module ${name}${params.length ? ' #(' : ' ('}`);
	if (params.length) {
		params.forEach(([p, v], i) => lines.push(`\tparameter ${c.sv && typeof v === 'number' ? 'int ' : ''}${p} = ${v}${i < params.length - 1 ? ',' : ''}`));
		lines.push(') (');
	}
	ports.forEach((p, i) => {
		const type = c.sv ? 'logic' : p.dir === 'input' ? 'wire' : p.kind ?? 'wire';
		const decl = `\t${p.dir.padEnd(6)} ${type} ${range(p.wx ?? p.w)}${p.name}`;
		lines.push(`${decl}${i < ports.length - 1 ? ',' : ''}${p.comment ? ` // ${p.comment}` : ''}`);
	});
	lines.push(');');
	return lines.join('\n');
}

const indent = (lines, n = 1) => lines.map(l => l ? '\t'.repeat(n) + l : l);

/** A clocked block with the variant's reset: reset assignments, then the running behaviour. */
function ff(c, resetLines, runLines, opts = {}) {
	const rst = opts.noReset ? [] : resetLines;
	const out = [`${c.ffHead} begin`];
	if (!rst.length) {
		out.push(...indent(runLines));
	} else if (!runLines.length) {
		out.push(`\tif (${c.rstOn}) begin`, ...indent(rst, 2), '\tend');
	} else {
		out.push(`\tif (${c.rstOn}) begin`, ...indent(rst, 2), '\tend else begin', ...indent(runLines, 2), '\tend');
	}
	out.push('end');
	return out;
}

/**
 * The formal section (inside `ifdef FORMAL, before endmodule): the f_past_valid register, reset assumed in the first
 * cycle (registers start at arbitrary values), then the given properties. Helpers in props: c.after = "a cycle after a
 * cycle without reset", for transition properties.
 */
function formalBlock(c, props, opts = {}) {
	const lines = [
		'`ifdef FORMAL',
		'\t// Formal properties, proven by "Run Formal Verification" (yosys sat, k-induction).',
		'\treg f_past_valid = 1\'b0;',
		`\talways @(posedge ${c.clk}) f_past_valid <= 1'b1;`,
	];
	if (!opts.noReset) {
		lines.push(`\talways @(*) if (!f_past_valid) assume(${c.rstOn});`);
	}
	// Registers are arbitrary until the first reset edge, so immediate assertions start one cycle later.
	const guard = l => opts.noReset ? l : l.replace(/^always @\(\*\) assert\(/, 'always @(*) if (f_past_valid) assert(');
	for (const p of props) {
		lines.push('', `\t// ${p.text}`, ...p.code.map(l => `\t${guard(l)}`));
	}
	lines.push('`endif');
	return lines;
}

/** Condition for transition properties: the previous and the current cycle are out of reset. */
const running = c => `f_past_valid && !$past(${c.rstOn}) && !(${c.rstOn})`;
const afterReset = c => `f_past_valid && $past(${c.rstOn})`;

/** Formal block for a purely combinational design (no clock: immediate assertions only). */
function formalComb(props) {
	const lines = ['`ifdef FORMAL', '\t// Formal properties, proven by "Run Formal Verification" (yosys sat).'];
	for (const p of props) {
		lines.push('', `\t// ${p.text}`, ...p.code.map(l => `\t${l}`));
	}
	lines.push('`endif');
	return lines;
}

// --- constraints ------------------------------------------------------------------------------

/** SDC for one clock period in ns: input/output delays are 20 % of the period; combinational designs use a virtual clock. */
function sdc(design, periodNs) {
	const p = +periodNs.toFixed(3);
	const io = +(p * 0.2).toFixed(3);
	const ins = design.ports.filter(x => x.dir === 'input' && x.name !== design.clock).map(x => x.w > 1 ? `${x.name}[*]` : x.name);
	const outs = design.ports.filter(x => x.dir === 'output').map(x => x.w > 1 ? `${x.name}[*]` : x.name);
	const clock = design.clock ? `create_clock -name clk -period ${p} [get_ports ${design.clock}]` : `create_clock -name vclk -period ${p}`;
	const name = design.clock ? 'clk' : 'vclk';
	return [
		`# ${design.clock ? `${+(1000 / p).toFixed(1)} MHz clock on ${design.clock}` : `Virtual clock (${+(1000 / p).toFixed(1)} MHz): ${design.top} is combinational`}; I/O delays are 20 % of the period.`,
		clock,
		ins.length ? `set_input_delay ${io} -clock ${name} [get_ports {${ins.join(' ')}}]` : undefined,
		outs.length ? `set_output_delay ${io} -clock ${name} [get_ports {${outs.join(' ')}}]` : undefined,
		'',
	].filter(l => l !== undefined).join('\n');
}

// --- reference model -> vectors -> self-checking testbench --------------------------------------

/** Logical value of the reset input in a stimulus vector (true = in reset). */
const inReset = (design, v) => design.reset ? !!v.rst : false;

/**
 * Runs the reference model over the stimulus. Sequential: inputs applied after a clock edge, outputs sampled one
 * edge later (state after the edge, same inputs). Returns [{ inputs, outputs }] with outputs keyed by role (null =
 * don't care).
 */
function simulate(design, stimulus) {
	const m = design.model;
	let state = design.clock ? undefined : null;
	return stimulus.map(inputs => {
		if (design.clock) {
			state = inReset(design, inputs) || state === undefined ? m.reset() : m.step(state, inputs);
		}
		return { inputs, outputs: m.out(state, inputs) };
	});
}

/** Generic stimulus: reset for 2 cycles (and rarely again), every other input from dist[role](rng) or uniform. */
function randomStimulus(design, rng, n, dist = {}) {
	const ins = design.ports.filter(p => p.dir === 'input' && p.role !== 'clk' && p.role !== 'rst');
	const out = [];
	for (let i = 0; i < n; i++) {
		const v = {};
		if (design.reset) {
			v.rst = i < 2 || rng.chance(0.015) ? 1 : 0;
		}
		for (const p of ins) {
			v[p.role] = dist[p.role] ? dist[p.role](rng, i, v) : rng.bits(p.w);
		}
		out.push(v);
	}
	return out;
}

/** Verilog value of an input port for a vector (reset polarity applied). */
function portValue(design, p, v) {
	if (p.role === 'rst') {
		return design.reset.activeLow ? (v.rst ? 0 : 1) : (v.rst ? 1 : 0);
	}
	return v[p.role] ?? 0;
}

const concat = parts => parts.length === 1 ? parts[0] : `{${parts.join(', ')}}`;
const totalWidth = ports => ports.reduce((n, p) => n + p.w, 0);
/** Packs values (MSB first, as in a Verilog concatenation) into a hex literal of the total width. */
function pack(values) {
	let v = 0n;
	let w = 0;
	for (const [value, width] of values) {
		v = (v << BigInt(width)) | BigInt(value);
		w += width;
	}
	return `${w}'h${v.toString(16)}`;
}

/**
 * The testbench (tb/<top>_tb.v) and its vector table (tb/<top>_vectors.vh) for the simulated vectors.
 * opts.inline: one self-contained file instead (the table written into the initial block), as /tb answers it.
 */
function testbench(design, vectors, opts = {}) {
	const tb = `${design.top}_tb`;
	const ins = design.ports.filter(p => p.dir === 'input' && p.role !== 'clk');
	const outs = design.ports.filter(p => p.dir === 'output');
	const iw = totalWidth(ins);
	const ow = totalWidth(outs);
	const n = vectors.length;
	const needCare = vectors.some(v => outs.some(p => v.outputs[p.role] === null || v.outputs[p.role] === undefined));
	const table = [`// Vectors for ${tb}, generated from the reference model of ${design.top}: inputs ${concat(ins.map(p => p.name))}, expected ${concat(outs.map(p => p.name))}.`];
	vectors.forEach((v, i) => {
		const stim = pack(ins.map(p => [portValue(design, p, v.inputs), p.w]));
		const exp = pack(outs.map(p => [v.outputs[p.role] ?? 0, p.w]));
		const care = pack(outs.map(p => [v.outputs[p.role] === null || v.outputs[p.role] === undefined ? 0 : 2 ** p.w - 1, p.w]));
		table.push(`stim[${i}] = ${stim}; expected[${i}] = ${exp};${needCare ? ` care[${i}] = ${care};` : ''}`);
	});
	const sel = expr => needCare ? `(${expr} & care[i])` : expr;
	const fmt = outs.map(p => `${p.name}=%h`).join(' ');
	const lines = [
		'`timescale 1ns/1ps',
		'',
		`// Self-checking testbench for ${design.top}: applies ${n} vectors from ${opts.inline ? 'the table in the first initial block' : `${design.top}_vectors.vh`} and compares every`,
		`// output with the reference model${design.clock ? ' one clock edge later' : ''}. Prints PASS or FAIL lines.`,
		`module ${tb};`,
		design.clock ? `\treg clk = 1'b0;` : undefined,
		...ins.map(p => `\treg ${range(p.w)}${p.name};`),
		...outs.map(p => `\twire ${range(p.w)}${p.name};`),
		'',
		`\treg [${iw - 1}:0] stim [0:${n - 1}];`,
		`\treg [${ow - 1}:0] expected [0:${n - 1}];`,
		needCare ? `\treg [${ow - 1}:0] care [0:${n - 1}];` : undefined,
		'\tinteger i;',
		'\tinteger errors = 0;',
		'',
		`\t${design.top} dut (`,
		...design.ports.map((p, i) => `\t\t.${p.name}(${p.role === 'clk' ? 'clk' : p.name})${i < design.ports.length - 1 ? ',' : ''}`),
		'\t);',
		'',
		design.clock ? '\talways #5 clk = ~clk;' : undefined,
		'',
		'\tinitial begin',
		...(opts.inline ? table.map(l => `\t\t${l}`) : [`\t\t\`include "${design.top}_vectors.vh"`]),
		'\tend',
		'',
		'\tinitial begin',
		`\t\t$dumpfile("${design.top}.vcd");`,
		`\t\t$dumpvars(0, ${tb});`,
		`\t\tfor (i = 0; i < ${n}; i = i + 1) begin`,
		`\t\t\t${concat(ins.map(p => p.name))} = stim[i];`,
		design.clock ? '\t\t\t@(posedge clk);' : '\t\t\t#5;',
		'\t\t\t#1;',
		`\t\t\tif (${sel(concat(outs.map(p => p.name)))} !== ${sel('expected[i]')}) begin`,
		`\t\t\t\t$display("FAIL: vector %0d: ${fmt}, expected %h", i, ${outs.map(p => p.name).join(', ')}, expected[i]);`,
		'\t\t\t\terrors = errors + 1;',
		'\t\t\tend',
		design.clock ? undefined : '\t\t\t#4;',
		'\t\tend',
		'\t\tif (errors == 0)',
		`\t\t\t$display("PASS: ${n} vectors checked");`,
		'\t\telse',
		`\t\t\t$display("FAIL: %0d of ${n} vectors mismatched", errors);`,
		'\t\t$finish;',
		'\tend',
		'endmodule',
		'',
	].filter(l => l !== undefined);
	if (opts.inline) {
		return { tb, n, text: lines.join('\n') };
	}
	return { tb, files: { [`tb/${tb}.v`]: lines.join('\n'), [`tb/${design.top}_vectors.vh`]: table.join('\n') + '\n' } };
}

/** silicon.json for a generated design (like the templates: nangate45, formal depth). */
function siliconJson(design, tbTop) {
	return {
		id: `flip-corpus-${design.id}`,
		name: design.id,
		top: design.top,
		sources: ['rtl'],
		testbench: { sources: [`tb/${tbTop}.v`], top: tbTop, timeoutSeconds: 60 },
		lint: { engine: 'auto', severity: design.lintWaivers ?? {} },
		synthesis: { flatten: true, abc: true, abcGoal: 'timing' },
		constraints: [`constraints/${design.top}.sdc`],
		physical: { platform: 'nangate45', engine: 'builtin', utilization: 30, aspectRatio: 1, coreMargin: 2 },
		formal: { depth: design.formalDepth ?? 20 },
	};
}

module.exports = {
	sha, rngOf, hashTest, mask, bit, hex, clog2, popcount, context, range, header, indent, ff, formalBlock, formalComb, running, afterReset,
	sdc, simulate, randomStimulus, testbench, siliconJson, pack,
};

// --- design assembly --------------------------------------------------------------------------

/** A port of a generated design: role is the reference model's name for it, name the RTL name. */
function port(c, role, dir, w, opts = {}) {
	const base = opts.base ?? role;
	return { role, dir, w, wx: opts.wx, kind: opts.kind, comment: opts.comment, name: opts.name ?? (dir === 'input' ? c.in(base) : c.out(base)) };
}

/** A clocked design: clock and reset ports first, language and reset behaviour from the variant context. */
function seqDesign(c, d) {
	return {
		lang: c.sv ? 'SystemVerilog' : 'Verilog-2005',
		ext: c.ext,
		clock: c.clk,
		reset: { name: c.rst, activeLow: c.rstLow, sync: c.sync },
		...d,
		ports: [{ role: 'clk', dir: 'input', w: 1, name: c.clk }, { role: 'rst', dir: 'input', w: 1, name: c.rst }, ...d.ports],
	};
}

/** A combinational design (no clock or reset). */
function combDesign(c, d) {
	return { lang: c.sv ? 'SystemVerilog' : 'Verilog-2005', ext: c.ext, clock: null, reset: null, ...d };
}

/** Module text: header, body lines, the formal section, endmodule. */
function moduleText(c, name, params, ports, body, formal, comment) {
	// Sequential designs (a clocked block on c.clk): clock and reset ports come first, as seqDesign() lists them.
	const clocked = body.some(l => l.includes(`posedge ${c.clk}`)) && !ports.some(p => p.name === c.clk);
	const all = clocked ? [{ dir: 'input', w: 1, name: c.clk }, { dir: 'input', w: 1, name: c.rst }, ...ports] : ports;
	return [
		...(comment ? comment.map(l => `// ${l}`) : []),
		header(c, name, params, all),
		'',
		...indent(body),
		...(formal?.length ? ['', ...formal] : []),
		'',
		'endmodule',
		'',
	].join('\n');
}

const pick = (obj, role) => obj[role];
const names = ports => Object.fromEntries(ports.map(p => [p.role, p.name]));

Object.assign(module.exports, { port, seqDesign, combDesign, moduleText, names, pick });
