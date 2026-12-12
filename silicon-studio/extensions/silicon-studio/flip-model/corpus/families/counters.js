/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip corpus: counter-like families (binary, up/down, BCD, Johnson, ring,
 *  Gray, LFSR, clock divider, PWM, timer with compare). Each gen(rng) returns RTL, ports, a JS
 *  reference model, formal properties and a factual description rendered from the parameters.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const { context, port, seqDesign, moduleText, ff, formalBlock, running, afterReset, mask, clog2, names, bit } = require('../lib');

const zeroOf = (c, w) => c.zero(w);

const binaryCounter = {
	family: 'binary_counter',
	count: 12,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(3, 12);
		const wrap = rng.chance(0.4);
		const MOD = wrap ? 2 ** W : rng.int(2 ** (W - 1) + 1, 2 ** W - 1);
		const hasEn = rng.chance(0.8);
		const hasLoad = rng.chance(0.3);
		const hasTc = !wrap || rng.chance(0.5);
		const top = rng.pick(wrap ? ['counter', 'bin_counter', 'up_counter', `counter${W}`] : ['mod_counter', `mod${MOD}_counter`, 'counter']);
		const ports = [
			...(hasEn ? [port(c, 'en', 'input', 1, { base: c.style === 'long' ? 'enable' : 'en' })] : []),
			...(hasLoad ? [port(c, 'load', 'input', 1), port(c, 'd', 'input', W, { wx: 'WIDTH' })] : []),
			port(c, 'q', 'output', W, { wx: 'WIDTH', kind: 'reg', base: c.style === 'long' ? 'count' : 'q' }),
			...(hasTc ? [port(c, 'tc', 'output', 1, { comment: 'terminal count' })] : []),
		];
		const n = names(ports);
		const en = hasEn ? n.en : "1'b1";
		const last = wrap ? `{WIDTH{1'b1}}` : 'LAST';
		const incr = wrap ? [`${n.q} <= ${n.q} + 1'b1;`] : [`if (${n.q} == LAST)`, `\t${n.q} <= ${zeroOf(c, 'WIDTH')};`, 'else', `\t${n.q} <= ${n.q} + 1'b1;`];
		const run = [
			...(hasLoad ? [`if (${n.load})`, `\t${n.q} <= ${n.d};`, `else${hasEn ? ` if (${n.en})` : ''} begin`] : hasEn ? [`if (${n.en}) begin`] : []),
			...(hasLoad || hasEn ? incr.map(l => `\t${l}`) : incr),
			...(hasLoad || hasEn ? ['end'] : []),
		];
		const body = [
			...(wrap ? [] : [`localparam ${c.sv ? 'logic ' : ''}[WIDTH-1:0] LAST = ${c.sv ? 'WIDTH\'(MOD - 1)' : 'MOD - 1'};`, '']),
			...ff(c, [`${n.q} <= ${zeroOf(c, 'WIDTH')};`], run),
			...(hasTc ? ['', `assign ${n.tc} = ${hasEn ? `${n.en} && ` : ''}(${n.q} == ${last});`] : []),
		];
		const props = [
			{ text: `Reset clears ${n.q}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.q} == 0);`] },
			...(!wrap && !hasLoad ? [{ text: `${n.q} never exceeds ${MOD - 1}.`, code: [`always @(*) assert(${n.q} <= ${MOD - 1});`] }] : []),
			{ text: `Counting${hasEn ? ` (${n.en} high)` : ''} adds one${wrap ? ' and wraps' : `, wrapping from ${MOD - 1} to 0`}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}${hasEn ? ` && $past(${n.en})` : ''}${hasLoad ? ` && !$past(${n.load})` : ''}) assert(${n.q} == ($past(${n.q}) == ${MOD - 1} ? 1'b0 : $past(${n.q}) + 1'b1));`] },
			...(hasEn ? [{ text: `${n.q} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})${hasLoad ? ` && !$past(${n.load})` : ''}) assert(${n.q} == $past(${n.q}));`] }] : []),
			...(hasLoad ? [{ text: `${n.load} loads ${n.d}.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && $past(${n.load})) assert(${n.q} == $past(${n.d}));`] }] : []),
			...(hasTc ? [{ text: `${n.tc} flags the last count${hasEn ? ' while enabled' : ''}.`, code: [`always @(*) assert(${n.tc} == (${hasEn ? `${n.en} && ` : ''}${n.q} == ${MOD - 1}));`] }] : []),
		];
		const params = [['WIDTH', W], ...(wrap ? [] : [['MOD', MOD]])];
		const rtl = moduleText(c, top, params, ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, MOD, enable: hasEn, load: hasLoad, terminalCount: hasTc },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: {
				reset: () => 0,
				step: (q, i) => hasLoad && i.load ? i.d : (!hasEn || i.en) ? (q === MOD - 1 ? 0 : q + 1) : q,
				out: (q, i) => ({ q, tc: hasTc ? +((!hasEn || i.en) && q === MOD - 1) : undefined }),
			},
			dist: { en: r => +r.chance(0.85), load: r => +r.chance(0.05) },
			cycles: Math.min(MOD * 2 + 40, 400),
			description: `\`${top}\` is a ${W}-bit binary up-counter${wrap ? ` that wraps from ${MOD - 1} to 0` : ` modulo ${MOD} (counts 0 to ${MOD - 1}, then wraps to 0)`}. It counts ${hasEn ? `when \`${n.en}\` is high and holds otherwise` : 'every clock cycle'}${hasLoad ? `; \`${n.load}\` (priority over counting) loads \`${n.d}\`` : ''}.${hasTc ? ` \`${n.tc}\` is high while the count is ${MOD - 1}${hasEn ? ` and \`${n.en}\` is high` : ''}.` : ''} The ${c.resetText} clears \`${n.q}\` to 0.`,
			invariants: props.map(p => p.text),
		});
	},
};

const updownCounter = {
	family: 'updown_counter',
	count: 10,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(3, 10);
		const sat = rng.chance(0.5);
		const top = rng.pick(['updown_counter', 'up_down_counter', 'udcounter', sat ? 'sat_counter' : 'updown_cnt']);
		const ports = [
			port(c, 'en', 'input', 1, { base: c.style === 'long' ? 'enable' : 'en' }),
			port(c, 'up', 'input', 1, { comment: '1: count up, 0: count down' }),
			port(c, 'q', 'output', W, { wx: 'WIDTH', kind: 'reg', base: c.style === 'long' ? 'count' : 'q' }),
			port(c, 'zero', 'output', 1),
		];
		const n = names(ports);
		const run = sat ? [
			`if (${n.en}) begin`,
			`\tif (${n.up}) begin`,
			`\t\tif (${n.q} != {WIDTH{1'b1}})`,
			`\t\t\t${n.q} <= ${n.q} + 1'b1;`,
			'\tend else begin',
			`\t\tif (${n.q} != ${zeroOf(c, 'WIDTH')})`,
			`\t\t\t${n.q} <= ${n.q} - 1'b1;`,
			'\tend',
			'end',
		] : [`if (${n.en})`, `\t${n.q} <= ${n.up} ? ${n.q} + 1'b1 : ${n.q} - 1'b1;`];
		const body = [...ff(c, [`${n.q} <= ${zeroOf(c, 'WIDTH')};`], run), '', `assign ${n.zero} = (${n.q} == ${zeroOf(c, 'WIDTH')});`];
		const max = 2 ** W - 1;
		const props = [
			{ text: `Reset clears ${n.q}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.q} == 0);`] },
			{ text: `Counting up adds one${sat ? `, saturating at ${max}` : ' (wrapping)'}.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && $past(${n.en}) && $past(${n.up})) assert(${n.q} == ${sat ? `($past(${n.q}) == ${max} ? ${max} : $past(${n.q}) + 1)` : `$past(${n.q}) + 1'b1`});`] },
			{ text: `Counting down subtracts one${sat ? ', saturating at 0' : ' (wrapping)'}.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && $past(${n.en}) && !$past(${n.up})) assert(${n.q} == ${sat ? `($past(${n.q}) == 0 ? 0 : $past(${n.q}) - 1)` : `$past(${n.q}) - 1'b1`});`] },
			{ text: `${n.q} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.q} == $past(${n.q}));`] },
			{ text: `${n.zero} is high exactly when ${n.q} is 0.`, code: [`always @(*) assert(${n.zero} == (${n.q} == 0));`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, saturate: sat },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: {
				reset: () => 0,
				step: (q, i) => !i.en ? q : i.up ? (sat && q === max ? q : mask(q + 1, W)) : (sat && q === 0 ? 0 : mask(q - 1, W)),
				out: q => ({ q, zero: +(q === 0) }),
			},
			dist: { en: r => +r.chance(0.85), up: (r, i) => +(Math.floor(i / 23) % 3 !== 1 ? r.chance(0.85) : r.chance(0.15)) },
			cycles: 300,
			description: `\`${top}\` is a ${W}-bit up/down counter. When \`${n.en}\` is high it counts up if \`${n.up}\` is 1 and down if it is 0, ${sat ? `saturating at ${max} and at 0` : `wrapping between ${max} and 0`}; it holds when \`${n.en}\` is low. \`${n.zero}\` is high while the count is 0. The ${c.resetText} clears \`${n.q}\` to 0.`,
			invariants: props.map(p => p.text),
		});
	},
};

const bcdCounter = {
	family: 'bcd_counter',
	count: 8,
	gen(rng) {
		const c = context(rng);
		const D = rng.int(1, 3);
		const top = rng.pick(['bcd_counter', 'decade_counter', `bcd${D}_counter`]);
		const ports = [
			port(c, 'en', 'input', 1, { base: c.style === 'long' ? 'enable' : 'en' }),
			port(c, 'bcd', 'output', 4 * D, { wx: '4*DIGITS', kind: 'reg', comment: 'digit k in bits [4k+3:4k]' }),
			port(c, 'carry', 'output', 1, { comment: 'high on the count that wraps to 0' }),
		];
		const n = names(ports);
		const all9 = `{DIGITS{4'd9}}`;
		const body = [
			`${c.reg} [4*DIGITS-1:0] next;`,
			`${c.reg} inc;`,
			...(c.sv ? [] : ['integer k;']),
			'',
			'// Next value: add one to digit 0, carry into the next digit when a digit wraps from 9 to 0.',
			`${c.comb} begin`,
			`\tnext = ${n.bcd};`,
			"\tinc = 1'b1;",
			`\tfor (${c.sv ? 'int ' : ''}k = 0; k < DIGITS; k = k + 1) begin`,
			'\t\tif (inc) begin',
			`\t\t\tif (${n.bcd}[4*k +: 4] == 4'd9) begin`,
			"\t\t\t\tnext[4*k +: 4] = 4'd0;",
			'\t\t\tend else begin',
			`\t\t\t\tnext[4*k +: 4] = ${n.bcd}[4*k +: 4] + 4'd1;`,
			"\t\t\t\tinc = 1'b0;",
			'\t\t\tend',
			'\t\tend',
			'\tend',
			'end',
			'',
			...ff(c, [`${n.bcd} <= ${zeroOf(c, '4*DIGITS')};`], [`if (${n.en})`, `\t${n.bcd} <= next;`]),
			'',
			`assign ${n.carry} = ${n.en} && (${n.bcd} == ${all9});`,
		];
		const dec = x => [0, 1, 2].slice(0, D).map(k => `${10 ** k > 1 ? `${10 ** k} * ` : ''}${x}[${4 * k + 3}:${4 * k}]`).join(' + ');
		const top10 = 10 ** D - 1;
		const props = [
			{ text: `Reset clears every digit.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.bcd} == 0);`] },
			{ text: 'Every digit stays in 0..9.', code: [`always @(*) assert(${[0, 1, 2].slice(0, D).map(k => `${n.bcd}[${4 * k + 3}:${4 * k}] <= 9`).join(' && ')});`] },
			{ text: `Counting adds one to the decimal value, wrapping from ${top10} to 0.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && $past(${n.en})) assert((${dec(n.bcd)}) == (($past(${n.bcd}) == ${4 * D}'h${'9'.repeat(D)}) ? 0 : (${dec(`$past(${n.bcd})`)}) + 1));`] },
			{ text: `${n.bcd} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.bcd} == $past(${n.bcd}));`] },
		];
		const rtl = moduleText(c, top, [['DIGITS', D]], ports, body, formalBlock(c, props));
		const toBcd = v => [...String(v).padStart(D, '0')].reverse().reduce((acc, d, k) => acc + Number(d) * 16 ** k, 0);
		return seqDesign(c, {
			top, ports, params: { DIGITS: D },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: {
				reset: () => 0,
				step: (v, i) => i.en ? (v + 1) % 10 ** D : v,
				out: (v, i) => ({ bcd: toBcd(v), carry: +(i.en && v === top10) }),
			},
			dist: { en: r => +r.chance(0.9) },
			cycles: Math.min(10 ** D + 60, 400),
			description: `\`${top}\` is a ${D}-digit BCD (decimal) counter: \`${n.bcd}\` holds ${D} digit${D > 1 ? 's' : ''} (digit 0 in bits [3:0]) and counts 0 to ${top10} when \`${n.en}\` is high, then wraps to 0. \`${n.carry}\` is high while the count is ${top10} and \`${n.en}\` is high. The ${c.resetText} clears every digit.`,
			invariants: props.map(p => p.text),
		});
	},
};

const johnsonCounter = {
	family: 'johnson_counter',
	count: 8,
	gen(rng) {
		const c = context(rng);
		const W = rng.pick([3, 5, 6, 8, 10]);
		const hasEn = rng.chance(0.5);
		const top = rng.pick(['johnson_counter', 'twisted_ring', `johnson${W}`]);
		const ports = [...(hasEn ? [port(c, 'en', 'input', 1)] : []), port(c, 'q', 'output', W, { wx: 'WIDTH', kind: 'reg' })];
		const n = names(ports);
		const shift = `${n.q} <= {${n.q}[WIDTH-2:0], ~${n.q}[WIDTH-1]};`;
		const body = ff(c, [`${n.q} <= ${zeroOf(c, 'WIDTH')};`], hasEn ? [`if (${n.en})`, `\t${shift}`] : [shift]);
		const props = [
			{ text: `Reset clears ${n.q}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.q} == 0);`] },
			{ text: `${n.q} is always a Johnson code (at most one 0/1 boundary between neighbouring bits).`, code: [`wire [${W - 2}:0] f_edges = ${n.q}[${W - 1}:1] ^ ${n.q}[${W - 2}:0];`, `always @(*) assert((f_edges & (f_edges - 1'b1)) == 0);`] },
			{ text: `Each ${hasEn ? 'enabled ' : ''}clock shifts left and feeds back the inverted MSB.`, code: [`always @(posedge ${c.clk}) if (${running(c)}${hasEn ? ` && $past(${n.en})` : ''}) assert(${n.q} == {$past(${n.q}[${W - 2}:0]), ~$past(${n.q}[${W - 1}])});`] },
			...(hasEn ? [{ text: `${n.q} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.q} == $past(${n.q}));`] }] : []),
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalBlock(c, props));
		const step = q => mask(q * 2, W) + (1 - bit(q, W - 1));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, enable: hasEn },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => 0, step: (q, i) => !hasEn || i.en ? step(q) : q, out: q => ({ q }) },
			dist: { en: r => +r.chance(0.8) },
			cycles: 120,
			description: `\`${top}\` is a ${W}-bit Johnson (twisted-ring) counter: ${hasEn ? `when \`${n.en}\` is high, ` : 'every clock, '}\`${n.q}\` shifts left and bit 0 takes the inverse of bit ${W - 1}, so it cycles through ${2 * W} states (0, 1, 3, 7, ...). The ${c.resetText} clears \`${n.q}\` to 0.`,
			invariants: props.map(p => p.text),
		});
	},
};

const ringCounter = {
	family: 'ring_counter',
	count: 8,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(3, 12);
		const left = rng.chance(0.6);
		const hasEn = rng.chance(0.6);
		const top = rng.pick(['ring_counter', 'onehot_ring', `ring${W}`]);
		const ports = [...(hasEn ? [port(c, 'en', 'input', 1)] : []), port(c, 'q', 'output', W, { wx: 'WIDTH', kind: 'reg' })];
		const n = names(ports);
		const one = c.sv ? `WIDTH'(1)` : `{{(WIDTH-1){1'b0}}, 1'b1}`;
		const shift = left ? `${n.q} <= {${n.q}[WIDTH-2:0], ${n.q}[WIDTH-1]};` : `${n.q} <= {${n.q}[0], ${n.q}[WIDTH-1:1]};`;
		const body = ff(c, [`${n.q} <= ${one};`], hasEn ? [`if (${n.en})`, `\t${shift}`] : [shift]);
		const props = [
			{ text: `Reset sets ${n.q} to 1 (bit 0 hot).`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.q} == 1);`] },
			{ text: `${n.q} is always one-hot.`, code: [`always @(*) assert(${n.q} != 0 && (${n.q} & (${n.q} - 1'b1)) == 0);`] },
			{ text: `Each ${hasEn ? 'enabled ' : ''}clock rotates the hot bit ${left ? 'left' : 'right'}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}${hasEn ? ` && $past(${n.en})` : ''}) assert(${n.q} == ${left ? `{$past(${n.q}[${W - 2}:0]), $past(${n.q}[${W - 1}])}` : `{$past(${n.q}[0]), $past(${n.q}[${W - 1}:1])}`});`] },
			...(hasEn ? [{ text: `${n.q} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.q} == $past(${n.q}));`] }] : []),
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalBlock(c, props));
		const rot = q => left ? mask(q * 2, W) + bit(q, W - 1) : Math.floor(q / 2) + bit(q, 0) * 2 ** (W - 1);
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, direction: left ? 'left' : 'right', enable: hasEn },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => 1, step: (q, i) => !hasEn || i.en ? rot(q) : q, out: q => ({ q }) },
			dist: { en: r => +r.chance(0.8) },
			cycles: 100,
			description: `\`${top}\` is a ${W}-bit one-hot ring counter: reset (${c.resetText}) sets \`${n.q}\` to 1, then ${hasEn ? `each clock with \`${n.en}\` high` : 'each clock'} rotates the single 1 ${left ? 'left (towards the MSB)' : 'right (towards bit 0)'}, returning to the start every ${W} steps.`,
			invariants: props.map(p => p.text),
		});
	},
};

const grayCounter = {
	family: 'gray_counter',
	count: 8,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(3, 10);
		const registered = rng.chance(0.5);
		const top = rng.pick(['gray_counter', 'graycnt', `gray${W}_counter`]);
		const ports = [port(c, 'en', 'input', 1), port(c, 'gray', 'output', W, { wx: 'WIDTH', kind: registered ? 'reg' : 'wire' })];
		const n = names(ports);
		const z = zeroOf(c, 'WIDTH');
		const body = registered ? [
			`${c.reg} [WIDTH-1:0] bin;`,
			`${c.wire} [WIDTH-1:0] bin_next = bin + 1'b1;`,
			'',
			'// The Gray output is registered: it changes in the same cycle as the binary count.',
			...ff(c, [`bin <= ${z};`, `${n.gray} <= ${z};`], [`if (${n.en}) begin`, '\tbin <= bin_next;', `\t${n.gray} <= bin_next ^ (bin_next >> 1);`, 'end']),
		] : [
			`${c.reg} [WIDTH-1:0] bin;`,
			'',
			...ff(c, [`bin <= ${z};`], [`if (${n.en})`, "\tbin <= bin + 1'b1;"]),
			'',
			`assign ${n.gray} = bin ^ (bin >> 1);`,
		];
		const props = [
			{ text: `Reset clears ${n.gray}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.gray} == 0);`] },
			{ text: `${n.gray} is the Gray code of the internal binary count.`, code: [`always @(*) assert(${n.gray} == (bin ^ (bin >> 1)));`] },
			{ text: `An enabled clock changes exactly one bit of ${n.gray}.`, code: [`wire [${W - 1}:0] f_diff = ${n.gray} ^ $past(${n.gray});`, `always @(posedge ${c.clk}) if (${running(c)} && $past(${n.en})) assert(f_diff != 0 && (f_diff & (f_diff - 1'b1)) == 0);`] },
			{ text: 'The binary count adds one per enabled clock.', code: [`always @(posedge ${c.clk}) if (${running(c)} && $past(${n.en})) assert(bin == $past(bin) + 1'b1);`] },
			{ text: `${n.gray} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.gray} == $past(${n.gray}));`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W]], ports, body, formalBlock(c, props));
		const g = b => Number(BigInt(b) ^ (BigInt(b) >> 1n));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, registeredOutput: registered },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => 0, step: (b, i) => i.en ? mask(b + 1, W) : b, out: b => ({ gray: g(b) }) },
			dist: { en: r => +r.chance(0.85) },
			cycles: Math.min(2 ** W + 40, 300),
			description: `\`${top}\` is a ${W}-bit Gray-code counter: an internal binary count \`bin\` adds one when \`${n.en}\` is high and \`${n.gray}\` = bin ^ (bin >> 1)${registered ? ' is kept in its own register, updated in the same clock' : ' is decoded combinationally'}, so consecutive values differ in exactly one bit. The ${c.resetText} clears the count.`,
			invariants: props.map(p => p.text),
		});
	},
};

/** Maximal-length taps (XNOR/XOR Fibonacci tables, 1-based bit positions). */
const TAPS = { 3: [3, 2], 4: [4, 3], 5: [5, 3], 6: [6, 5], 7: [7, 6], 8: [8, 6, 5, 4], 9: [9, 5], 10: [10, 7], 11: [11, 9], 12: [12, 6, 4, 1], 13: [13, 4, 3, 1], 14: [14, 5, 3, 1], 15: [15, 14], 16: [16, 15, 13, 4] };

const lfsr = {
	family: 'lfsr',
	count: 10,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(4, 16);
		const galois = rng.chance(0.4);
		const taps = TAPS[W];
		const tapMask = taps.reduce((m, t) => m + 2 ** (t - 1), 0);
		const seed = rng.int(1, 2 ** W - 1);
		const hasEn = rng.chance(0.7);
		const top = rng.pick(['lfsr', `lfsr${W}`, 'prbs_gen', galois ? 'galois_lfsr' : 'fib_lfsr']);
		const ports = [...(hasEn ? [port(c, 'en', 'input', 1)] : []), port(c, 'q', 'output', W, { wx: 'WIDTH', kind: 'reg', base: c.style === 'long' ? 'state' : 'q' })];
		const n = names(ports);
		const fb = taps.map(t => `${n.q}[${t - 1}]`).join(' ^ ');
		const shift = galois ? `${n.q} <= (${n.q} >> 1) ^ (${n.q}[0] ? TAPS : ${zeroOf(c, 'WIDTH')});` : `${n.q} <= {${n.q}[WIDTH-2:0], ${n.q}[WIDTH-1:0] == 0 ? 1'b1 : feedback};`;
		const fibShift = `${n.q} <= {${n.q}[WIDTH-2:0], feedback};`;
		const body = [
			...(galois ? [`localparam [WIDTH-1:0] TAPS = ${W}'h${tapMask.toString(16)}; // x^${taps.join(' + x^')} + 1`] : [`// Fibonacci form, polynomial x^${taps.join(' + x^')} + 1.`, `${c.wire} feedback = ${fb};`]),
			'',
			...ff(c, [`${n.q} <= SEED;`], hasEn ? [`if (${n.en})`, `\t${galois ? shift : fibShift}`] : [galois ? shift : fibShift]),
		];
		const next = q => galois ? Math.floor(q / 2) ^ (q % 2 ? tapMask : 0) : mask(q * 2, W) + taps.reduce((x, t) => x ^ bit(q, t - 1), 0);
		let period = 1;
		for (let q = next(seed); q !== seed && period <= 2 ** W; q = next(q)) {
			period++;
		}
		const props = [
			{ text: `Reset loads the seed ${seed}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.q} == ${seed});`] },
			{ text: `The state is never all zeros (the lock-up state).`, code: [`always @(*) assert(${n.q} != 0);`] },
			{ text: `Each ${hasEn ? 'enabled ' : ''}clock advances the ${galois ? 'Galois' : 'Fibonacci'} LFSR by one step.`, code: [galois
				? `always @(posedge ${c.clk}) if (${running(c)}${hasEn ? ` && $past(${n.en})` : ''}) assert(${n.q} == (($past(${n.q}) >> 1) ^ ($past(${n.q}[0]) ? ${W}'h${tapMask.toString(16)} : ${W}'h0)));`
				: `always @(posedge ${c.clk}) if (${running(c)}${hasEn ? ` && $past(${n.en})` : ''}) assert(${n.q} == {$past(${n.q}[${W - 2}:0]), ${taps.map(t => `$past(${n.q}[${t - 1}])`).join(' ^ ')}});`] },
			...(hasEn ? [{ text: `${n.q} holds while ${n.en} is low.`, code: [`always @(posedge ${c.clk}) if (${running(c)} && !$past(${n.en})) assert(${n.q} == $past(${n.q}));`] }] : []),
		];
		const params = [['WIDTH', W], ['SEED', `${W}'h${seed.toString(16)}`]];
		const rtl = moduleText(c, top, params, ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, form: galois ? 'galois' : 'fibonacci', taps, seed, period },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: { reset: () => seed, step: (q, i) => !hasEn || i.en ? next(q) : q, out: q => ({ q }) },
			dist: { en: r => +r.chance(0.85) },
			cycles: 200,
			description: `\`${top}\` is a ${W}-bit ${galois ? 'Galois' : 'Fibonacci'} LFSR with polynomial x^${taps.join(' + x^')} + 1. ${hasEn ? `When \`${n.en}\` is high it` : 'Every clock it'} ${galois ? `shifts right and XORs the tap mask ${W}'h${tapMask.toString(16)} into the state when the bit shifted out is 1` : `shifts left and feeds back the XOR of bits ${taps.map(t => t - 1).join(', ')} into bit 0`}. From the seed ${W}'h${seed.toString(16)} (loaded by the ${c.resetText}) the sequence repeats every ${period} steps${period === 2 ** W - 1 ? ' (maximal length)' : ''}.`,
			invariants: props.map(p => p.text),
		});
	},
};

const clockDivider = {
	family: 'clock_divider',
	count: 10,
	gen(rng) {
		const c = context(rng);
		const toggle = rng.chance(0.5);
		const DIV = toggle ? rng.int(1, 40) : rng.int(2, 60);
		const CW = clog2(Math.max(DIV, 2));
		const top = toggle ? rng.pick(['clk_div', 'clock_divider', `div${2 * DIV}`]) : rng.pick(['tick_gen', 'strobe_gen', 'clk_en_gen', `tick_div${DIV}`]);
		const outRole = toggle ? 'clk_out' : 'tick';
		const ports = [port(c, 'en', 'input', 1), port(c, outRole, 'output', 1, { kind: 'reg', base: toggle ? 'clk_div' : rng.pick(['tick', 'stb', 'ce']) })];
		const n = names(ports);
		const o = n[outRole];
		const last = `CNT_W'(DIV - 1)`;
		const lastV = c.sv ? last : 'LAST';
		const body = [
			`localparam CNT_W = ${CW};`,
			...(c.sv ? [] : ['localparam [CNT_W-1:0] LAST = DIV - 1;']),
			`${c.reg} [CNT_W-1:0] cnt;`,
			'',
			...ff(c, [`cnt <= ${c.zero('CNT_W')};`, `${o} <= 1'b0;`], [
				`if (${n.en}) begin`,
				`\tif (cnt == ${lastV}) begin`,
				`\t\tcnt <= ${c.zero('CNT_W')};`,
				toggle ? `\t\t${o} <= ~${o};` : `\t\t${o} <= 1'b1;`,
				'\tend else begin',
				"\t\tcnt <= cnt + 1'b1;",
				...(toggle ? [] : [`\t\t${o} <= 1'b0;`]),
				'\tend',
				...(toggle ? ['end'] : ['end else begin', `\t${o} <= 1'b0;`, 'end']),
			]),
		];
		const props = [
			{ text: `Reset clears the counter and ${o}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(cnt == 0 && ${o} == 0);`] },
			{ text: `The counter stays below ${DIV}.`, code: [`always @(*) assert(cnt <= ${DIV - 1});`] },
			toggle
				? { text: `${o} toggles exactly when an enabled count wraps.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert((${o} != $past(${o})) == ($past(${n.en}) && $past(cnt) == ${DIV - 1}));`] }
				: { text: `${o} pulses for one cycle after an enabled count reaches ${DIV - 1}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${o} == ($past(${n.en}) && $past(cnt) == ${DIV - 1}));`] },
			{ text: 'The counter advances by one per enabled clock and wraps to 0.', code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(cnt == (!$past(${n.en}) ? $past(cnt) : $past(cnt) == ${DIV - 1} ? 0 : $past(cnt) + 1));`] },
		];
		const rtl = moduleText(c, top, [['DIV', DIV]], ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { mode: toggle ? 'toggle' : 'tick', DIV },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: {
				reset: () => ({ cnt: 0, o: 0 }),
				step: (s, i) => !i.en ? { cnt: s.cnt, o: toggle ? s.o : 0 } : s.cnt === DIV - 1 ? { cnt: 0, o: toggle ? 1 - s.o : 1 } : { cnt: s.cnt + 1, o: toggle ? s.o : 0 },
				out: s => ({ [outRole]: s.o }),
			},
			dist: { en: r => +r.chance(0.92) },
			cycles: Math.min(DIV * 8 + 40, 400),
			description: toggle
				? `\`${top}\` divides the clock by ${2 * DIV}: a ${CW}-bit counter counts enabled cycles 0 to ${DIV - 1} and \`${o}\` toggles each time it wraps, so \`${o}\` is a 50 % duty-cycle signal at 1/${2 * DIV} of the clock frequency while \`${n.en}\` stays high. It is a register output, meant as a slow enable or output, not as a clock for other logic. The ${c.resetText} clears the counter and \`${o}\`.`
				: `\`${top}\` generates a one-cycle strobe every ${DIV} enabled clock cycles: a ${CW}-bit counter counts 0 to ${DIV - 1} while \`${n.en}\` is high and \`${o}\` is high for one cycle after it wraps. Use \`${o}\` as a clock enable. The ${c.resetText} clears the counter and \`${o}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

const pwm = {
	family: 'pwm',
	count: 8,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(3, 8);
		const hier = rng.chance(0.5);
		const top = rng.pick(['pwm', 'pwm_gen', `pwm${W}`, 'led_dimmer']);
		const ports = [port(c, 'en', 'input', 1), port(c, 'duty', 'input', W, { wx: 'WIDTH' }), port(c, 'out', 'output', 1, { kind: 'reg', base: 'pwm' })];
		const n = names(ports);
		const files = {};
		let body;
		if (hier) {
			const cntName = `${top}_counter`;
			const cmpName = `${top}_compare`;
			const cp = [{ role: 'clk', dir: 'input', w: 1, name: c.clk }, { role: 'rst', dir: 'input', w: 1, name: c.rst }, { dir: 'input', w: 1, name: 'en' }, { dir: 'output', w: W, wx: 'WIDTH', kind: 'reg', name: 'count' }];
			files[`rtl/${cntName}.${c.ext}`] = moduleText(c, cntName, [['WIDTH', W]], cp, ff(c, [`count <= ${c.zero('WIDTH')};`], ['if (en)', "\tcount <= count + 1'b1;"]), [], ['Free-running counter with enable.']);
			files[`rtl/${cmpName}.${c.ext}`] = moduleText(c, cmpName, [['WIDTH', W]], [{ dir: 'input', w: W, wx: 'WIDTH', name: 'a' }, { dir: 'input', w: W, wx: 'WIDTH', name: 'b' }, { dir: 'output', w: 1, name: 'lt' }], ['assign lt = (a < b);'], [], ['Unsigned less-than comparator.']);
			body = [
				`${c.wire} [WIDTH-1:0] cnt;`,
				`${c.wire} lt;`,
				'',
				`${cntName} #(.WIDTH(WIDTH)) u_counter (`,
				`\t.${c.clk}(${c.clk}),`,
				`\t.${c.rst}(${c.rst}),`,
				`\t.en(${n.en}),`,
				'\t.count(cnt)',
				');',
				'',
				`${cmpName} #(.WIDTH(WIDTH)) u_compare (`,
				'\t.a(cnt),',
				`\t.b(${n.duty}),`,
				'\t.lt(lt)',
				');',
				'',
				'// Registered output: glitch-free.',
				...ff(c, [`${n.out} <= 1'b0;`], [`${n.out} <= lt & ${n.en};`]),
			];
		} else {
			body = [
				`${c.reg} [WIDTH-1:0] cnt;`,
				'',
				...ff(c, [`cnt <= ${c.zero('WIDTH')};`, `${n.out} <= 1'b0;`], [`if (${n.en})`, "\tcnt <= cnt + 1'b1;", `${n.out} <= ${n.en} && (cnt < ${n.duty});`]),
			];
		}
		const cnt = hier ? 'cnt' : 'cnt';
		const props = [
			{ text: `Reset clears ${n.out}.`, code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(${n.out} == 0);`] },
			{ text: `${n.out} is high exactly when the previous cycle was enabled and the count was below ${n.duty}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${n.out} == ($past(${n.en}) && $past(${cnt}) < $past(${n.duty})));`] },
			{ text: 'The period counter adds one per enabled clock.', code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${cnt} == ($past(${n.en}) ? $past(${cnt}) + 1'b1 : $past(${cnt})));`] },
		];
		files[`rtl/${top}.${c.ext}`] = moduleText(c, top, [['WIDTH', W]], ports, body, formalBlock(c, props), [`PWM: ${n.out} is high for ${n.duty} of every ${2 ** W} enabled cycles.`]);
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, hierarchical: hier }, files,
			model: {
				reset: () => ({ cnt: 0, o: 0 }),
				step: (s, i) => ({ cnt: i.en ? mask(s.cnt + 1, W) : s.cnt, o: +(i.en && s.cnt < i.duty) }),
				out: s => ({ out: s.o }),
			},
			dist: { en: r => +r.chance(0.9), duty: (r, i, v) => v.rst ? 0 : Math.floor(i / 40) * 7 % 2 ** W },
			cycles: 2 ** W * 6 + 40 > 400 ? 400 : 2 ** W * 6 + 40,
			description: `\`${top}\` is a ${W}-bit PWM generator: a period counter${hier ? ` (submodule \`${top}_counter\`)` : ''} counts enabled cycles modulo ${2 ** W} and the registered output \`${n.out}\` is high while the count is below \`${n.duty}\`${hier ? ` (comparator \`${top}_compare\`)` : ''}, so it is high for \`${n.duty}\` of every ${2 ** W} cycles. \`${n.out}\` is low while \`${n.en}\` is low. The ${c.resetText} clears the counter and \`${n.out}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

const timerCompare = {
	family: 'timer_compare',
	count: 10,
	gen(rng) {
		const c = context(rng);
		const W = rng.int(4, 12);
		const PRE = rng.int(2, 8);
		const PW = clog2(PRE);
		const reload = rng.chance(0.5);
		const setWins = rng.chance(0.5);
		const top = rng.pick(['timer', 'timer_cmp', 'compare_timer', 'tick_timer']);
		const ports = [
			port(c, 'en', 'input', 1, { base: c.style === 'long' ? 'enable' : 'en' }),
			port(c, 'cmp', 'input', W, { wx: 'WIDTH', base: 'compare' }),
			port(c, 'clr', 'input', 1, { base: 'irq_clear' }),
			port(c, 'count', 'output', W, { wx: 'WIDTH', kind: 'reg' }),
			port(c, 'irq', 'output', 1, { kind: 'reg' }),
		];
		const n = names(ports);
		const body = [
			`localparam PRE_W = ${PW};`,
			`${c.reg} [PRE_W-1:0] pre;`,
			`${c.wire} tick = (pre == ${c.sv ? 'PRE_W\'(PRESCALE - 1)' : 'PRESCALE - 1'});`,
			`${c.wire} match = tick && (${n.count} == ${n.cmp});`,
			'',
			...ff(c, [`pre <= ${c.zero('PRE_W')};`, `${n.count} <= ${c.zero('WIDTH')};`, `${n.irq} <= 1'b0;`], [
				`if (${n.en}) begin`,
				`\tpre <= tick ? ${c.zero('PRE_W')} : pre + 1'b1;`,
				'\tif (tick)',
				reload ? `\t\t${n.count} <= match ? ${c.zero('WIDTH')} : ${n.count} + 1'b1;` : `\t\t${n.count} <= ${n.count} + 1'b1;`,
				'end',
				...(setWins
					? [`if (${n.en} && match)`, `\t${n.irq} <= 1'b1;`, `else if (${n.clr})`, `\t${n.irq} <= 1'b0;`]
					: [`if (${n.clr})`, `\t${n.irq} <= 1'b0;`, `else if (${n.en} && match)`, `\t${n.irq} <= 1'b1;`]),
			]),
		];
		const props = [
			{ text: 'Reset clears the prescaler, the count and the interrupt.', code: [`always @(posedge ${c.clk}) if (${afterReset(c)}) assert(pre == 0 && ${n.count} == 0 && ${n.irq} == 0);`] },
			{ text: `The prescaler stays below ${PRE}.`, code: [`always @(*) assert(pre <= ${PRE - 1});`] },
			{ text: `The prescaler counts enabled cycles and restarts after ${PRE}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(pre == (!$past(${n.en}) ? $past(pre) : $past(pre) == ${PRE - 1} ? 1'b0 : $past(pre) + 1'b1));`] },
			{ text: `The count advances once per ${PRE} enabled cycles${reload ? ` and reloads 0 after matching ${n.cmp}` : ''}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${n.count} == (!($past(${n.en}) && $past(pre) == ${PRE - 1}) ? $past(${n.count}) : ${reload ? `$past(${n.count}) == $past(${n.cmp}) ? 1'b0 : ` : ''}$past(${n.count}) + 1'b1));`] },
			{ text: `${n.irq} sets on a match and stays set until ${n.clr}${setWins ? ' (a match wins over a clear)' : ' (a clear wins over a match)'}.`, code: [`always @(posedge ${c.clk}) if (${running(c)}) assert(${n.irq} == (${setWins ? `($past(${n.en}) && $past(pre) == ${PRE - 1} && $past(${n.count}) == $past(${n.cmp})) || (!$past(${n.clr}) && $past(${n.irq}))` : `!$past(${n.clr}) && ($past(${n.irq}) || ($past(${n.en}) && $past(pre) == ${PRE - 1} && $past(${n.count}) == $past(${n.cmp})))`}));`] },
		];
		const rtl = moduleText(c, top, [['WIDTH', W], ['PRESCALE', PRE]], ports, body, formalBlock(c, props));
		return seqDesign(c, {
			top, ports, params: { WIDTH: W, PRESCALE: PRE, autoReload: reload, setWinsOverClear: setWins },
			files: { [`rtl/${top}.${c.ext}`]: rtl },
			model: {
				reset: () => ({ pre: 0, count: 0, irq: 0 }),
				step: (s, i) => {
					const tick = s.pre === PRE - 1;
					const match = tick && s.count === i.cmp;
					const pre = i.en ? (tick ? 0 : s.pre + 1) : s.pre;
					const count = i.en && tick ? (reload && match ? 0 : mask(s.count + 1, W)) : s.count;
					const set = i.en && match;
					const irq = setWins ? (set ? 1 : i.clr ? 0 : s.irq) : (i.clr ? 0 : set ? 1 : s.irq);
					return { pre, count, irq };
				},
				out: s => ({ count: s.count, irq: s.irq }),
			},
			dist: { en: r => +r.chance(0.95), cmp: (r, i) => [3, 5, 2, 7, 4][Math.floor(i / 80) % 5], clr: r => +r.chance(0.08) },
			cycles: 400,
			description: `\`${top}\` is a ${W}-bit timer with a ÷${PRE} prescaler: while \`${n.en}\` is high, \`${n.count}\` advances once every ${PRE} cycles${reload ? ` and returns to 0 after it matches \`${n.cmp}\`` : ' and wraps freely'}. A match (count equal to \`${n.cmp}\` on a prescaler tick) sets the sticky interrupt \`${n.irq}\`, which \`${n.clr}\` clears; ${setWins ? 'a match in the same cycle as a clear wins' : 'a clear in the same cycle as a match wins'}. The ${c.resetText} clears the prescaler, \`${n.count}\` and \`${n.irq}\`.`,
			invariants: props.map(p => p.text),
		});
	},
};

module.exports = [binaryCounter, updownCounter, bcdCounter, johnsonCounter, ringCounter, grayCounter, lfsr, clockDivider, pwm, timerCompare];
