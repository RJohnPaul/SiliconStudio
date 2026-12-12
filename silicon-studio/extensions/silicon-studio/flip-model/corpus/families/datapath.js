/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip corpus: datapath and control families beyond counters. Combinational:
 *  adder, multiplexer, priority encoder, comparator, parity, ALU. Sequential: shift register,
 *  edge detector, sequence detector, accumulator. Same contract as counters.js: each gen(rng)
 *  returns RTL, ports, a JS reference model, formal properties and a factual description.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const { context, port, seqDesign, combDesign, moduleText, ff, formalBlock, formalComb, running, afterReset, mask, clog2, names, bit, popcount } = require('../lib');

const bits = (v, w) => v.toString(2).padStart(w, '0');

// --- combinational -----------------------------------------------------------------------------

const adder = {
	family: 'adder',
	gen(rng) {
		const c = context(rng);
		const W = rng.int(4, 16);
		const hasCin = rng.chance(0.5);
		const top = rng.pick(['adder', `adder${W}`, 'add_w', hasCin ? 'adder_cin' : 'full_adder_w']);
		const ports = [
			port(c, 'a', 'input', W, { wx: 'WIDTH' }),
			port(c, 'b', 'input', W, { wx: 'WIDTH' }),
			...(hasCin ? [port(c, 'cin', 'input', 1, { comment: 'carry in' })] : []),
			port(c, 'sum', 'output', W, { wx: 'WIDTH' }),
			port(c, 'cout', 'output', 1, { comment: 'carry out' }),
		];
		const n = names(ports);
		const body = [`assign {${n.cout}, ${n.sum}} = ${n.a} + ${n.b}${hasCin ? ` + ${n.cin}` : ''};`];
		const props = [
			{ text: `{${n.cout}, ${n.sum}} is the full ${W + 1}-bit sum.`, code: [`always @(*) assert({${n.cout}, ${n.sum}} == ${n.a} + ${n.b}${hasCin ? ` + ${n.cin}` : ''});`] },
			{ text: `${n.cout} is high exactly when the sum overflows ${W} bits.`, code: [`always @(*) assert(${n.cout} == ((${W + 1}'(${n.a}) + ${n.b}${hasCin ? ` + ${n.cin}` : ''}) > ${2 ** W - 1}));`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalComb(c.sv ? props : props.slice(0, 1)));
		return combDesign(c, {
			top, ports, params: { WIDTH: W, carryIn: hasCin },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { out: (_, i) => ({ sum: mask(i.a + i.b + (i.cin ?? 0), W), cout: +(i.a + i.b + (i.cin ?? 0) >= 2 ** W) }) },
			cycles: 80,
			description: `\`${top}\` is a ${W}-bit combinational adder: \`${n.sum}\` = \`${n.a}\` + \`${n.b}\`${hasCin ? ` + \`${n.cin}\`` : ''} modulo ${2 ** W}, and \`${n.cout}\` is the carry out of bit ${W - 1}. It has no clock or reset.`,
			invariants: (c.sv ? props : props.slice(0, 1)).map(p => p.text),
		});
	},
};

const mux = {
	family: 'mux',
	gen(rng) {
		const c = context(rng);
		const N = rng.pick([2, 4, 4, 8]);
		const S = clog2(N);
		const W = rng.int(1, 16);
		const top = rng.pick([`mux${N}`, `mux${N}to1`, 'mux', 'data_mux']);
		const ports = [
			...Array.from({ length: N }, (_, k) => port(c, `d${k}`, 'input', W, { wx: W > 1 ? 'WIDTH' : undefined })),
			port(c, 'sel', 'input', S),
			port(c, 'y', 'output', W, { wx: W > 1 ? 'WIDTH' : undefined, kind: 'reg' }),
		];
		const n = names(ports);
		const body = [
			`${c.comb} begin`,
			`\tcase (${n.sel})`,
			...Array.from({ length: N }, (_, k) => k === N - 1 ? `\t\tdefault: ${n.y} = ${n[`d${k}`]};` : `\t\t${S}'d${k}: ${n.y} = ${n[`d${k}`]};`),
			'\tendcase',
			'end',
		];
		const props = Array.from({ length: N }, (_, k) => ({ text: `${n.sel} = ${k} selects ${n[`d${k}`]}.`, code: [`always @(*) if (${n.sel} == ${S}'d${k}) assert(${n.y} == ${n[`d${k}`]});`] }));
		const rtl = moduleText(c, top, W > 1 ? [['WIDTH', W]] : [], ports, body, formalComb(props));
		return combDesign(c, {
			top, ports, params: { WIDTH: W, inputs: N },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { out: (_, i) => ({ y: i[`d${i.sel}`] }) },
			cycles: 60,
			description: `\`${top}\` is a ${N}-to-1 multiplexer of ${W}-bit values: \`${n.y}\` follows \`${n.d0}\` … \`${n[`d${N - 1}`]}\` as selected by the ${S}-bit \`${n.sel}\`. It is purely combinational (a case statement in ${c.sv ? 'always_comb' : 'always @(*)'}).`,
			invariants: props.map(p => p.text),
		});
	},
};

const priorityEncoder = {
	family: 'priority_encoder',
	gen(rng) {
		const c = context(rng);
		const W = rng.pick([4, 8, 8, 16]);
		const IW = clog2(W);
		const msb = rng.chance(0.5);
		const top = rng.pick(['prio_enc', 'priority_encoder', `penc${W}`, msb ? 'leading_one' : 'first_one']);
		const ports = [
			port(c, 'req', 'input', W, { wx: 'WIDTH' }),
			port(c, 'idx', 'output', IW, { kind: 'reg', comment: `index of the ${msb ? 'highest' : 'lowest'} set bit` }),
			port(c, 'valid', 'output', 1, { comment: 'any request' }),
		];
		const n = names(ports);
		const k = c.sv ? 'int k' : 'k';
		const body = [
			...(c.sv ? [] : ['integer k;', '']),
			`// The last match in the loop wins, so the ${msb ? 'highest' : 'lowest'} set bit has priority.`,
			`${c.comb} begin`,
			`\t${n.idx} = ${c.zero(IW)};`,
			msb ? `\tfor (${k} = 0; k < WIDTH; k = k + 1)` : `\tfor (${k} = WIDTH - 1; k >= 0; k = k - 1)`,
			`\t\tif (${n.req}[k])`,
			`\t\t\t${n.idx} = k[${IW - 1}:0];`,
			'end',
			'',
			`assign ${n.valid} = |${n.req};`,
		];
		const props = [
			{ text: `${n.valid} is high exactly when some request is set.`, code: [`always @(*) assert(${n.valid} == (${n.req} != 0));`] },
			{ text: `With a request, ${n.idx} points at a set bit.`, code: [`always @(*) if (${n.valid}) assert(${n.req}[${n.idx}]);`] },
			{ text: `No set bit has ${msb ? 'a higher' : 'a lower'} index than ${n.idx}.`, code: [msb ? `always @(*) if (${n.valid}) assert((${n.req} >> ${n.idx}) == 1);` : `always @(*) if (${n.valid}) assert((${n.req} & ((1 << ${n.idx}) - 1)) == 0);`] },
			{ text: `${n.idx} is 0 when there is no request.`, code: [`always @(*) if (!${n.valid}) assert(${n.idx} == 0);`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalComb(props));
		const enc = r => {
			if (!r) {
				return 0;
			}
			let i = msb ? W - 1 : 0;
			while (!bit(r, i)) {
				i += msb ? -1 : 1;
			}
			return i;
		};
		return combDesign(c, {
			top, ports, params: { WIDTH: W, priority: msb ? 'msb' : 'lsb' },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { out: (_, i) => ({ idx: enc(i.req), valid: +(i.req !== 0) }) },
			dist: { req: (r, i) => i % 9 === 0 ? 0 : r.chance(0.4) ? 2 ** r.int(0, W - 1) : r.bits(W) },
			cycles: 80,
			description: `\`${top}\` is a ${W}-input priority encoder: \`${n.idx}\` is the index of the ${msb ? 'highest' : 'lowest'}-numbered set bit of \`${n.req}\` (bit ${msb ? W - 1 : 0} has priority), and \`${n.valid}\` is high when any bit is set; with no request \`${n.idx}\` is 0. It is combinational.`,
			invariants: props.map(p => p.text),
		});
	},
};

const comparator = {
	family: 'comparator',
	gen(rng) {
		const c = context(rng);
		const W = rng.int(3, 16);
		const signed = rng.chance(0.4);
		const top = rng.pick(['comparator', 'cmp', `cmp${W}`, signed ? 'scmp' : 'mag_comp']);
		const ports = [
			port(c, 'a', 'input', W, { wx: 'WIDTH' }),
			port(c, 'b', 'input', W, { wx: 'WIDTH' }),
			port(c, 'eq', 'output', 1),
			port(c, 'lt', 'output', 1, { comment: `a < b (${signed ? 'signed' : 'unsigned'})` }),
			port(c, 'gt', 'output', 1),
		];
		const n = names(ports);
		const A = signed ? `$signed(${n.a})` : n.a;
		const B = signed ? `$signed(${n.b})` : n.b;
		const body = [`assign ${n.eq} = (${n.a} == ${n.b});`, `assign ${n.lt} = (${A} < ${B});`, `assign ${n.gt} = (${A} > ${B});`];
		const props = [
			{ text: `Exactly one of ${n.eq}, ${n.lt} and ${n.gt} is high.`, code: [`always @(*) assert(${n.eq} + ${n.lt} + ${n.gt} == 1);`] },
			{ text: `${n.lt} matches the ${signed ? 'signed' : 'unsigned'} order of ${n.a} and ${n.b}.`, code: [`always @(*) assert(${n.lt} == (${A} < ${B}));`] },
			{ text: `${n.eq} is high exactly when ${n.a} equals ${n.b}.`, code: [`always @(*) assert(${n.eq} == (${n.a} == ${n.b}));`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalComb(props));
		const val = v => signed && bit(v, W - 1) ? v - 2 ** W : v;
		return combDesign(c, {
			top, ports, params: { WIDTH: W, signed },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { out: (_, i) => ({ eq: +(i.a === i.b), lt: +(val(i.a) < val(i.b)), gt: +(val(i.a) > val(i.b)) }) },
			dist: { b: (r, _, v) => r.chance(0.2) ? v.a : r.bits(W) },
			cycles: 80,
			description: `\`${top}\` is a ${W}-bit ${signed ? 'signed (two\'s complement)' : 'unsigned'} magnitude comparator: \`${n.eq}\`, \`${n.lt}\` and \`${n.gt}\` say whether \`${n.a}\` is equal to, less than or greater than \`${n.b}\`; exactly one of them is high. It is combinational.`,
			invariants: props.map(p => p.text),
		});
	},
};

const parity = {
	family: 'parity',
	gen(rng) {
		const c = context(rng);
		const W = rng.int(4, 32);
		const odd = rng.chance(0.4);
		const top = rng.pick(['parity', 'parity_gen', odd ? 'odd_parity' : 'even_parity', `parity${W}`]);
		const ports = [port(c, 'data', 'input', W, { wx: 'WIDTH' }), port(c, 'p', 'output', 1, { base: 'parity_bit', comment: `${odd ? 'odd' : 'even'} parity bit` })];
		const n = names(ports);
		const body = [`assign ${n.p} = ${odd ? '~' : ''}^${n.data};`];
		const props = [{ text: `${n.data} with ${n.p} appended has ${odd ? 'an odd' : 'an even'} number of ones.`, code: [`always @(*) assert(^{${n.data}, ${n.p}} == 1'b${odd ? 1 : 0});`] }];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalComb(props));
		return combDesign(c, {
			top, ports, params: { WIDTH: W, parity: odd ? 'odd' : 'even' },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { out: (_, i) => ({ p: (popcount(i.data) + (odd ? 1 : 0)) % 2 }) },
			cycles: 60,
			description: `\`${top}\` computes the ${odd ? 'odd' : 'even'} parity bit of the ${W}-bit \`${n.data}\` with a reduction ${odd ? 'XNOR' : 'XOR'}: \`${n.p}\` makes the total number of ones in {\`${n.data}\`, \`${n.p}\`} ${odd ? 'odd' : 'even'}. It is combinational.`,
			invariants: props.map(p => p.text),
		});
	},
};

const ALU_OPS = [
	{ name: 'add', rtl: (a, b) => `${a} + ${b}`, js: (a, b, W) => mask(a + b, W) },
	{ name: 'sub', rtl: (a, b) => `${a} - ${b}`, js: (a, b, W) => mask(a - b, W) },
	{ name: 'and', rtl: (a, b) => `${a} & ${b}`, js: (a, b) => Number(BigInt(a) & BigInt(b)) },
	{ name: 'or', rtl: (a, b) => `${a} | ${b}`, js: (a, b) => Number(BigInt(a) | BigInt(b)) },
	{ name: 'xor', rtl: (a, b) => `${a} ^ ${b}`, js: (a, b) => Number(BigInt(a) ^ BigInt(b)) },
];

const alu = {
	family: 'alu',
	gen(rng) {
		const c = context(rng);
		const W = rng.int(4, 16);
		const ops = [ALU_OPS[0], ALU_OPS[1], ALU_OPS[2], rng.pick([ALU_OPS[3], ALU_OPS[4]])];
		const top = rng.pick(['alu', `alu${W}`, 'mini_alu', 'simple_alu']);
		const ports = [
			port(c, 'a', 'input', W, { wx: 'WIDTH' }),
			port(c, 'b', 'input', W, { wx: 'WIDTH' }),
			port(c, 'op', 'input', 2, { comment: ops.map((o, k) => `${k}: ${o.name}`).join(', ') }),
			port(c, 'y', 'output', W, { wx: 'WIDTH', kind: 'reg' }),
			port(c, 'zero', 'output', 1),
		];
		const n = names(ports);
		const body = [
			`${c.comb} begin`,
			`\tcase (${n.op})`,
			...ops.map((o, k) => k === 3 ? `\t\tdefault: ${n.y} = ${o.rtl(n.a, n.b)};` : `\t\t2'd${k}: ${n.y} = ${o.rtl(n.a, n.b)};`),
			'\tendcase',
			'end',
			'',
			`assign ${n.zero} = (${n.y} == ${c.zero('WIDTH')});`,
		];
		const props = [
			...ops.map((o, k) => ({ text: `${n.op} = ${k} computes ${o.name}.`, code: [`always @(*) if (${n.op} == 2'd${k}) assert(${n.y} == ${W}'(${o.rtl(n.a, n.b)}));`] })),
			{ text: `${n.zero} is high exactly when ${n.y} is 0.`, code: [`always @(*) assert(${n.zero} == (${n.y} == 0));`] },
		];
		// The width casts in the properties need SystemVerilog; plain Verilog files compare inside a sized wire.
		const vProps = [
			...ops.map((o, k) => ({ text: `${n.op} = ${k} computes ${o.name}.`, code: [`wire [${W - 1}:0] f_${o.name} = ${o.rtl(n.a, n.b)};`, `always @(*) if (${n.op} == 2'd${k}) assert(${n.y} == f_${o.name});`] })),
			props.at(-1),
		];
		const used = c.sv ? props : vProps;
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalComb(used));
		return combDesign(c, {
			top, ports, params: { WIDTH: W, ops: ops.map(o => o.name) },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { out: (_, i) => { const y = ops[i.op].js(i.a, i.b, W); return { y, zero: +(y === 0) }; } },
			dist: { b: (r, _, v) => r.chance(0.15) ? v.a : r.bits(W) },
			cycles: 80,
			description: `\`${top}\` is a ${W}-bit combinational ALU with four operations selected by \`${n.op}\`: ${ops.map((o, k) => `${k} = ${o.name}`).join(', ')}. Results wrap modulo ${2 ** W}, and \`${n.zero}\` is high when \`${n.y}\` is 0.`,
			invariants: used.map(p => p.text),
		});
	},
};

// --- sequential --------------------------------------------------------------------------------

const shiftRegister = {
	family: 'shift_register',
	gen(rng) {
		const c = context(rng);
		const W = rng.int(4, 16);
		const left = rng.chance(0.6);
		const hasEn = rng.chance(0.7);
		const top = rng.pick(['shift_reg', 'sipo', 'shift_register', `shreg${W}`]);
		const ports = [
			...(hasEn ? [port(c, 'en', 'input', 1, { base: c.style === 'long' ? 'enable' : 'en' })] : []),
			port(c, 'din', 'input', 1, { base: 'serial_in' }),
			port(c, 'q', 'output', W, { wx: 'WIDTH', kind: 'reg' }),
			port(c, 'sout', 'output', 1, { base: 'serial_out' }),
		];
		const n = names(ports);
		const shift = left ? `${n.q} <= {${n.q}[WIDTH-2:0], ${n.din}};` : `${n.q} <= {${n.din}, ${n.q}[WIDTH-1:1]};`;
		const body = [...ff(c, [`${n.q} <= ${c.zero('WIDTH')};`], hasEn ? [`if (${n.en})`, `\t${shift}`] : [shift]), '', `assign ${n.sout} = ${n.q}[${left ? 'WIDTH-1' : '0'}];`];
		const props = [
			{ text: `Reset clears ${n.q}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.q} == 0);`] },
			{ text: `Each ${hasEn ? 'enabled ' : ''}clock shifts ${n.din} in from the ${left ? 'right (bit 0)' : `left (bit ${W - 1})`}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}${hasEn ? ` && $past(${n.en})` : ''}) assert(${n.q} == ${left ? `{$past(${n.q}[${W - 2}:0]), $past(${n.din})}` : `{$past(${n.din}), $past(${n.q}[${W - 1}:1])}`});`] },
			...(hasEn ? [{ text: `${n.q} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.q} == $past(${n.q}));`] }] : []),
			{ text: `${n.sout} is bit ${left ? W - 1 : 0} of ${n.q}.`, code: [`always @(*) assert(${n.sout} == ${n.q}[${left ? W - 1 : 0}]);`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalBlock(c, props));
		const step = (q, d) => left ? mask(q * 2, W) + d : Math.floor(q / 2) + d * 2 ** (W - 1);
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, direction: left ? 'left' : 'right', enable: hasEn },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => 0, step: (q, i) => !hasEn || i.en ? step(q, i.din) : q, out: q => ({ q, sout: bit(q, left ? W - 1 : 0) }) },
			dist: { en: r => +r.chance(0.8) },
			cycles: 120,
			description: `\`${top}\` is a ${W}-bit serial-in, parallel-out shift register: ${hasEn ? `when \`${n.en}\` is high, ` : 'every clock, '}\`${n.q}\` shifts ${left ? 'left and \`' + n.din + '\` enters at bit 0' : 'right and \`' + n.din + '\` enters at bit ' + (W - 1)}. \`${n.sout}\` is the bit about to leave (bit ${left ? W - 1 : 0}). The ${c.resetText} clears \`${n.q}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

const edgeDetector = {
	family: 'edge_detector',
	gen(rng) {
		const c = context(rng);
		const mode = rng.pick(['rising', 'rising', 'falling', 'both']);
		const top = rng.pick(['edge_detect', 'edge_detector', `${mode}_edge`, 'pulse_on_edge']);
		const ports = [port(c, 'sig', 'input', 1, { base: c.style === 'long' ? 'signal' : 'sig' }), port(c, 'pulse', 'output', 1, { kind: 'reg', comment: `one-cycle pulse on a ${mode === 'both' ? 'rising or falling' : mode} edge` })];
		const n = names(ports);
		const cond = { rising: `${n.sig} && !prev`, falling: `!${n.sig} && prev`, both: `${n.sig} ^ prev` }[mode];
		const pcond = { rising: `$past(${n.sig}) && !$past(prev)`, falling: `!$past(${n.sig}) && $past(prev)`, both: `$past(${n.sig}) ^ $past(prev)` }[mode];
		const body = [`${c.reg} prev;`, '', ...ff(c, ["prev <= 1'b0;", `${n.pulse} <= 1'b0;`], [`prev <= ${n.sig};`, `${n.pulse} <= ${cond};`])];
		const props = [
			{ text: `Reset clears the history and ${n.pulse}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(prev == 0 && ${n.pulse} == 0);`] },
			{ text: `prev is ${n.sig} one cycle late.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(prev == $past(${n.sig}));`] },
			{ text: `${n.pulse} is high for one cycle after a ${mode === 'both' ? 'change of' : `${mode} edge on`} ${n.sig}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${n.pulse} == (${pcond}));`] },
		];
		const rtl = moduleText(c, top, [], ports, body, formalBlock(c, props));
		const fire = (s, p) => mode === 'rising' ? s && !p : mode === 'falling' ? !s && p : s !== p;
		return seqDesign(c, {
			top, ports, params: { edge: mode },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => ({ prev: 0, pulse: 0 }), step: (s, i) => ({ prev: i.sig, pulse: +fire(i.sig, s.prev) }), out: s => ({ pulse: s.pulse }) },
			dist: { sig: (r, i) => +(Math.floor(i / r.int(1, 4)) % 2 === 0) },
			cycles: 120,
			description: `\`${top}\` detects ${mode === 'both' ? 'both edges' : `${mode} edges`} of \`${n.sig}\`: a register \`prev\` keeps last cycle's value and \`${n.pulse}\` (registered) is high for one clock after ${mode === 'rising' ? `\`${n.sig}\` goes from 0 to 1` : mode === 'falling' ? `\`${n.sig}\` goes from 1 to 0` : `\`${n.sig}\` changes`}. The ${c.resetText} clears both registers. \`${n.sig}\` must already be synchronous to \`${c.clk}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

const sequenceDetector = {
	family: 'sequence_detector',
	gen(rng) {
		const c = context(rng);
		const L = rng.int(3, 5);
		const P = rng.int(1, 2 ** L - 2);
		const pat = bits(P, L);
		const top = rng.pick(['seq_detect', 'seq_detector', `detect_${pat}`, 'pattern_det']);
		const ports = [port(c, 'din', 'input', 1, { base: 'bit_in' }), port(c, 'det', 'output', 1, { kind: 'reg', base: 'detected', comment: `high for one cycle after ${pat} arrives` })];
		const n = names(ports);
		const H = L - 1;
		const body = [
			`${c.reg} [${H - 1}:0] hist; // the last ${H} bits, newest in bit 0`,
			'',
			...ff(c, [`hist <= ${c.zero(H)};`, `${n.det} <= 1'b0;`], [`hist <= {hist[${H - 2 < 0 ? 0 : H - 2}:0], ${n.din}};`, `${n.det} <= ({hist, ${n.din}} == PATTERN);`]),
		];
		const props = [
			{ text: `Reset clears the history and ${n.det}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(hist == 0 && ${n.det} == 0);`] },
			{ text: `The history shifts in ${n.din} every clock.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(hist == {$past(hist[${H - 2}:0]), $past(${n.din})});`] },
			{ text: `${n.det} is high one cycle after the last ${L} input bits were ${pat}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${n.det} == ({$past(hist), $past(${n.din})} == ${L}'b${pat}));`] },
		];
		const rtl = moduleText(c, top, [['PATTERN', `${L}'b${pat}`]], ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { pattern: pat, length: L, overlapping: true },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: {
				reset: () => ({ hist: 0, det: 0 }),
				step: (s, i) => ({ hist: mask(s.hist * 2 + i.din, H), det: +(s.hist * 2 + i.din === P) }),
				out: s => ({ det: s.det }),
			},
			// Mostly the pattern itself, so detections happen often enough to be checked.
			dist: { din: (r, i) => r.chance(0.6) ? bit(P, L - 1 - (i % L)) : +r.chance(0.5) },
			cycles: 160,
			description: `\`${top}\` is a serial sequence detector for the ${L}-bit pattern ${pat} (first bit first): a ${H}-bit history register \`hist\` holds the previous bits and \`${n.det}\` (registered) is high for one clock after the last ${L} bits of \`${n.din}\` match \`PATTERN\`. Matches may overlap. The ${c.resetText} clears the history and \`${n.det}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

const accumulator = {
	family: 'accumulator',
	gen(rng) {
		const c = context(rng);
		const W = rng.int(6, 16);
		const DW = rng.int(3, W - 2);
		const top = rng.pick(['accumulator', 'acc', 'sum_acc', `acc${W}`]);
		const ports = [
			port(c, 'en', 'input', 1, { base: c.style === 'long' ? 'enable' : 'en' }),
			port(c, 'clr', 'input', 1, { base: 'clear', comment: 'synchronous clear, priority over en' }),
			port(c, 'din', 'input', DW, { wx: 'DIN_W' }),
			port(c, 'acc', 'output', W, { wx: 'WIDTH', kind: 'reg', base: c.style === 'long' ? 'total' : 'acc' }),
		];
		const n = names(ports);
		const body = ff(c, [`${n.acc} <= ${c.zero('WIDTH')};`], [
			`if (${n.clr})`,
			`\t${n.acc} <= ${c.zero('WIDTH')};`,
			`else if (${n.en})`,
			`\t${n.acc} <= ${n.acc} + {{(WIDTH-DIN_W){1'b0}}, ${n.din}};`,
		]);
		const props = [
			{ text: `Reset clears ${n.acc}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.acc} == 0);`] },
			{ text: `${n.clr} clears ${n.acc}.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && $past(${n.clr})) assert(${n.acc} == 0);`] },
			{ text: `With ${n.en} high, ${n.acc} adds ${n.din} (wrapping at ${W} bits).`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.clr}) && $past(${n.en})) assert(${n.acc} == $past(${n.acc}) + $past(${n.din}));`] },
			{ text: `${n.acc} holds otherwise.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.clr}) && !$past(${n.en})) assert(${n.acc} == $past(${n.acc}));`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W], ['DIN_W', DW]], ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, DIN_W: DW },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => 0, step: (a, i) => i.clr ? 0 : i.en ? mask(a + i.din, W) : a, out: a => ({ acc: a }) },
			dist: { en: r => +r.chance(0.85), clr: r => +r.chance(0.03) },
			cycles: 200,
			description: `\`${top}\` is a ${W}-bit accumulator: each clock with \`${n.en}\` high adds the ${DW}-bit \`${n.din}\` to \`${n.acc}\`, wrapping modulo ${2 ** W}; \`${n.clr}\` (priority over \`${n.en}\`) clears it, and it holds otherwise. The ${c.resetText} clears \`${n.acc}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

module.exports = [adder, mux, priorityEncoder, comparator, parity, alu, shiftRegister, edgeDetector, sequenceDetector, accumulator];
