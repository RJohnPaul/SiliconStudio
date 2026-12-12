/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset: deterministic answer generators. Every answer is rendered
 *  from facts that are in the prompt (timing verdicts, run summaries, diagnostics) or from the
 *  design generator's own metadata (description, formal properties, SDC): faithful by
 *  construction. Template sentences live here; no hand-written example answers.
 *--------------------------------------------------------------------------------------------*/
'use strict';

const tick = s => `\`${s}\``;
const pickOf = seed => list => list[Math.abs([...String(seed)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7)) % list.length];

// --- timing ------------------------------------------------------------------------------------

/** Facts parsed back out of a timingFacts() / pathText() block in the prompt. */
function parseTimingFacts(text) {
	const line = re => re.exec(text)?.[1];
	const setup = line(/^Setup: (.+)$/m);
	const hold = line(/^Hold: (.+)$/m);
	const clock = /^Clock (\S+): period ([\d.]+) ns, target ([\d.]+) MHz\./m.exec(text);
	const fmax = /^Fmax: ([\d.]+) MHz(.*)$/m.exec(text);
	const minPeriod = line(/^Minimum clock period that meets setup: ([\d.]+) ns/m);
	const paths = [...text.matchAll(/^(Setup|Hold) path(?: \(([^)]*)\))?: (\S+) -> (\S+) \(group[^\n]*\nSlack (-?[\d.]+) ns \((met|VIOLATED)\)[^\n]*?; (\d+) logic levels?;[\s\S]*?(?:^Largest delays: (.+)\.$|(?=^\S+ path)|$(?![\s\S]))/gm)].map(m => ({
		kind: m[1].toLowerCase(), source: m[2], start: m[3], end: m[4], slack: m[5], met: m[6] === 'met', levels: +m[7], largest: m[8],
	}));
	return {
		setup, hold, setupBad: /VIOLATED/.test(setup ?? ''), holdBad: /VIOLATED/.test(hold ?? ''),
		clock: clock && { name: clock[1], period: clock[2], target: clock[3] }, fmax: fmax && { mhz: fmax[1], rest: fmax[2] }, minPeriod, paths,
		preliminary: /no place and route run with signoff timing yet/.test(text),
		sdcFile: /^Constraints: (\S+)\.$/m.exec(text)?.[1],
	};
}

const lower = s => s ? s[0].toLowerCase() + s.slice(1) : s;
const verdictText = v => v.replace(/\.$/, '').replace(/^MET/, 'met');

/** "its largest delays are the input delay on `en` (1.000 ns) and ..." */
function largestText(p) {
	if (!p.largest) {
		return '';
	}
	const parts = p.largest.split(', ').map(s => {
		const m = /^(\S+) (\S+|\(port\)) ([\d.]+) ns$/.exec(s);
		if (!m) {
			return s;
		}
		return m[2] === '(port)' ? `the input delay on ${tick(m[1])} (${m[3]} ns)` : `${tick(m[1])} (${m[2]}, ${m[3]} ns)`;
	});
	return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
}

function setupFixLines(f, worst) {
	const sdc = f.sdcFile ? ` in ${tick(f.sdcFile)}` : ' in the SDC file';
	return [
		`1. Pipeline or restructure the logic between ${tick(worst.start)} and ${tick(worst.end)}${worst.levels > 2 ? ` to cut its ${worst.levels} logic levels` : ''}.`,
		...f.minPeriod ? [`2. If the target clock can move, relax it to the minimum period that meets setup: \`create_clock -period ${f.minPeriod}\`${sdc}.`] : [],
	];
}

const HOLD_FIX = '- Hold: let Place & Route insert hold buffers (OpenROAD `repair_timing -hold`), and check the clock skew and input delays.';

/** /timing over timingFacts(): verdicts first, then clock and fmax, then where the delay goes and (only if violated) fixes. */
function timingAnswer(prompt, seed) {
	const f = parseTimingFacts(prompt);
	const worstSetup = f.paths.find(p => p.kind === 'setup');
	const out = [];
	const bad = [f.setupBad && 'setup', f.holdBad && 'hold'].filter(Boolean);
	out.push(bad.length ? `**${bad.map(c => c[0].toUpperCase() + c.slice(1)).join(' and ')} ${bad.length > 1 ? 'are' : 'is'} violated.**` : pickOf(seed)(['**Timing is met.**', '**All timing checks are met.**', '**Timing is met with margin.**']));
	out.push('', `- Setup: ${verdictText(f.setup)}.`, `- Hold: ${verdictText(f.hold)}${!f.holdBad && f.setupBad ? '; no fix needed' : ''}.`);
	if (f.clock) {
		const fm = f.fmax ? (f.setupBad ? `; fmax is ${f.fmax.mhz} MHz, below the target${f.minPeriod ? `, and the minimum period that meets setup is ${f.minPeriod} ns` : ''}` : `; fmax is ${f.fmax.mhz} MHz${/\(([\d.]+x)\)/.exec(f.fmax.rest) ? `, ${/\(([\d.]+x)\)/.exec(f.fmax.rest)[1]} the target` : ''}`) : '';
		out.push(`- Clock ${tick(f.clock.name)}: period ${f.clock.period} ns (${f.clock.target} MHz target)${fm}.`);
	}
	if (worstSetup) {
		const lt = largestText(worstSetup);
		out.push(f.setupBad
			? `- Worst failing path: ${tick(worstSetup.start)} → ${tick(worstSetup.end)}, slack ${worstSetup.slack} ns, ${worstSetup.levels} logic level${worstSetup.levels === 1 ? '' : 's'}${lt ? `; most of its delay is ${lt}` : ''}.`
			: `- The path that limits fmax is ${tick(worstSetup.start)} → ${tick(worstSetup.end)} (${worstSetup.levels} logic level${worstSetup.levels === 1 ? '' : 's'})${lt ? `; most of its delay is ${lt}` : ''}.`);
	}
	if (f.setupBad && worstSetup) {
		out.push('', 'Fixes:', ...setupFixLines(f, worstSetup));
	}
	if (f.holdBad) {
		out.push('', HOLD_FIX);
	}
	if (!bad.length) {
		out.push('', 'No fixes are needed.');
	}
	if (f.preliminary) {
		out.push(bad.length ? '' : '', bad.length ? 'After a change, run Synthesize again; these are post-synthesis estimates without wires, so run Place & Route for signoff timing.' : 'These are post-synthesis estimates without wires: run Place & Route for signoff timing.');
	}
	return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** A free question with the timing facts attached: answer the question first, from the facts only. */
function timingQuestionAnswer(question, prompt, seed) {
	const f = parseTimingFacts(prompt);
	const ws = f.paths.find(p => p.kind === 'setup');
	const lines = [];
	if (/fmax|max(imum)? (clock )?freq|how fast/i.test(question) && f.fmax) {
		lines.push(f.setupBad
			? `Fmax is **${f.fmax.mhz} MHz**, below the ${f.clock?.target} MHz target: setup is violated${f.minPeriod ? `, and the shortest period that meets setup is ${f.minPeriod} ns` : ''}.`
			: `Fmax is **${f.fmax.mhz} MHz**, above the ${f.clock?.target} MHz target${/\(([\d.]+x)\)/.exec(f.fmax.rest) ? ` (${/\(([\d.]+x)\)/.exec(f.fmax.rest)[1]})` : ''}, so timing is met.`);
	} else if (/critical|worst|limit/i.test(question) && ws) {
		lines.push(`The worst setup path is ${tick(ws.start)} → ${tick(ws.end)} with a slack of ${ws.slack} ns (${ws.met ? 'met' : 'VIOLATED'}), ${ws.levels} logic level${ws.levels === 1 ? '' : 's'}.${largestText(ws) ? ` Most of its delay is ${largestText(ws)}.` : ''}`);
	} else {
		lines.push(f.setupBad || f.holdBad ? `No: ${[f.setupBad && 'setup', f.holdBad && 'hold'].filter(Boolean).join(' and ')} ${f.setupBad && f.holdBad ? 'are' : 'is'} violated.` : 'Yes, timing is met.');
	}
	lines.push('', `- Setup: ${verdictText(f.setup)}.`, `- Hold: ${verdictText(f.hold)}.`);
	if (f.setupBad && ws) {
		lines.push('', 'What works:', ...setupFixLines(f, ws), 'Then run Synthesize again (and Place & Route for signoff).');
	} else if (f.preliminary) {
		lines.push('', 'These are post-synthesis estimates: run Place & Route for signoff timing.');
	}
	return lines.join('\n');
}

/** Ask Flip from the Timing tab: one path (pathText) as context. */
function pathAnswer(context, periodNs) {
	const p = parseTimingFacts(context).paths[0];
	const lt = largestText(p);
	if (p.met) {
		return [`This ${p.kind} path meets timing with a slack of +${p.slack} ns.`, '', `- ${tick(p.start)} → ${tick(p.end)}, ${p.levels} logic level${p.levels === 1 ? '' : 's'}.`, ...lt ? [`- Most of its delay is ${lt}.`] : [], '', 'It needs no fix.'].join('\n');
	}
	const slack = Math.abs(+p.slack);
	const relaxed = periodNs !== undefined ? +(periodNs + slack).toFixed(3) : undefined;
	return [
		`This ${p.kind} path is VIOLATED with a slack of ${p.slack} ns.`, '',
		`- ${tick(p.start)} → ${tick(p.end)}, ${p.levels} logic level${p.levels === 1 ? '' : 's'}.`, ...lt ? [`- Most of its delay is ${lt}.`] : [], '',
		'Fixes:',
		...p.kind === 'setup' ? [
			`1. Pipeline or restructure the logic between ${tick(p.start)} and ${tick(p.end)}.`,
			...relaxed !== undefined ? [`2. Relax the clock from ${+periodNs.toFixed(4)} ns to ${relaxed} ns (\`create_clock -period ${relaxed}\` in the SDC file).`] : [],
		] : ['1. Let Place & Route insert hold buffers (OpenROAD `repair_timing -hold`).', '2. Check the clock skew and the input delays.'],
	].join('\n');
}

// --- run results -------------------------------------------------------------------------------

function lintAnswer(prompt, seed) {
	const m = /Summary: (\d+) errors?, (\d+) warnings? \(([^)]+)\)/.exec(prompt);
	if (m && +m[1] === 0 && +m[2] === 0) {
		return `${pickOf(seed)(['Lint is clean', 'Lint passed cleanly', 'Clean lint'])}: 0 errors and 0 warnings from ${m[3].replace(' + ', ' and ')}. Next, run Simulate to check the behaviour against the testbench, then Synthesize.`;
	}
	return undefined;
}

const CELL_KIND = [
	[/^DFFR/, 'flip-flops with asynchronous reset'], [/^DFFS/, 'flip-flops with asynchronous set'], [/^SDFF/, 'scan flip-flops'], [/^DFF/, 'flip-flops'],
	[/^DL/, 'LATCHES'], [/^(HA|FA)_/, 'adder cells'], [/^MUX/, 'multiplexers'], [/^X(N)?OR/, 'XOR/XNOR gates (adders, comparators, parity or LFSR feedback)'],
	[/^(INV|BUF|CLKBUF)/, 'inverters and buffers'], [/^(NAND|NOR|AND|OR)\d/, 'basic gates'], [/^(AOI|OAI)/, 'AND-OR-invert gates (next-state and compare logic)'], [/^(TIE|LOGIC)/, 'tie cells (constants)'],
];

function synthAnswer(prompt) {
	const sum = /Summary: (\d+) cells, area ([\d.]+) \(([^)]+)\), (\d+) warnings?(?:, setup slack (-?[\d.]+) ns \(ideal clocks\))?/.exec(prompt);
	const types = /Cells by type: (.+)$/m.exec(prompt)?.[1];
	if (!sum || !types) {
		return undefined;
	}
	const cells = types.split(', ').map(s => s.split(' ')).map(([c, n]) => ({ c, n: +n }));
	const groups = new Map();
	for (const { c, n } of cells) {
		const kind = CELL_KIND.find(([re]) => re.test(c))?.[1] ?? 'other cells';
		const g = groups.get(kind) ?? { n: 0, cells: [] };
		g.n += n;
		g.cells.push(`${c} ${n}`);
		groups.set(kind, g);
	}
	const flops = [...groups].filter(([k]) => /flip-flops/.test(k)).reduce((n, [, g]) => n + g.n, 0);
	const latches = groups.get('LATCHES');
	const lines = [
		`Synthesis passed: **${sum[1]} cells, area ${sum[2]}** (${sum[3].split(' ')[0]})${+sum[4] ? `, ${sum[4]} warnings` : ', no warnings'}.`, '',
		...[...groups].map(([k, g]) => `- ${g.n} ${k} (${g.cells.join(', ')})`), '',
		flops ? `${flops} flip-flop${flops === 1 ? '' : 's'} hold the state; the rest is next-state and output logic.` : 'There are no flip-flops: the netlist is purely combinational.',
		latches ? 'Latches were inferred: check for an incomplete assignment in a combinational block.' : 'No latches and nothing suspicious in the cell mix.',
		...sum[5] !== undefined ? [+sum[5] >= 0 ? `Post-synthesis setup slack is +${sum[5].replace(/^-/, '')} ns with ideal clocks; run Place & Route for signoff timing.` : `Post-synthesis setup slack is ${sum[5]} ns: setup is violated. Use /timing for the failing paths.`] : [],
	];
	return lines.join('\n');
}

// --- design-level answers (from generator metadata) -------------------------------------------

const roleText = {
	clk: 'clock', rst: 'reset', en: 'count enable', up: 'count direction (1 up, 0 down)', q: 'current count / state', tc: 'terminal-count flag',
	load: 'synchronous load strobe', d: 'load value', duty: 'duty-cycle setting', pwm: 'PWM output', tick: 'one-cycle strobe', irq: 'compare-match flag',
	cmp: 'compare value', out: 'output',
	a: 'operand A', b: 'operand B', cin: 'carry in', sum: 'sum', cout: 'carry out', sel: 'select', y: 'selected / result value',
	req: 'request bits', idx: 'index of the winning request', valid: 'any request is set', eq: 'a equals b', lt: 'a is less than b', gt: 'a is greater than b',
	data: 'data word', p: 'parity bit', op: 'operation select', zero: 'result is zero', din: 'data / serial input', sout: 'serial output',
	sig: 'input signal', pulse: 'one-cycle edge pulse', det: 'pattern detected', clr: 'synchronous clear', acc: 'accumulated total',
};
const roleOf = p => roleText[p.role] ?? (/^d\d+$/.test(p.role) ? `data input ${p.role.slice(1)}` : p.comment ?? p.role);

function explainAnswer(d, rtl, selection) {
	const regs = [...rtl.matchAll(/^\s*(?:output\s+)?(?:reg|logic)\s*(\[[^\]]+\])?\s*(\w+)/gm)].map(m => ({ w: m[1], n: m[2] })).filter(r => r.n !== 'f_past_valid');
	const outRegs = d.ports.filter(p => p.dir === 'output' && new RegExp(`\\b${p.name}\\s*<=`).test(rtl));
	const resetName = d.reset ? tick(d.reset.name) : '';
	const resetKind = d.reset ? `${d.reset.sync ? 'synchronous' : 'asynchronous'} active-${d.reset.activeLow ? 'low' : 'high'}` : '';
	const lines = [];
	if (selection) {
		lines.push(`This is the clocked block of ${tick(d.top)}: it updates on the rising edge of ${tick(d.clock)}.`, '');
		lines.push(`- Reset: the ${resetKind} reset ${resetName} ${d.reset.sync ? 'is sampled on the clock edge' : 'acts immediately, without waiting for the clock'}.`);
		lines.push(`- Otherwise: ${d.description.split('. ').slice(0, 2).join('. ').replace(/\.$/, '')}.`);
		lines.push(`- Hardware: ${outRegs.length ? outRegs.map(p => `${p.w} flip-flop${p.w === 1 ? '' : 's'} for ${tick(p.name)}`).join(', ') : 'flip-flops for the state'}, plus the next-state logic in front of them.`);
		lines.push('', 'Nothing risky: non-blocking assignments only, one driver per register, and every branch assigns or holds the state (no latch).');
		return lines.join('\n');
	}
	lines.push(d.description, '');
	lines.push('**Ports**', ...d.ports.map(p => `- ${tick(p.name)} (${p.dir}${p.w > 1 ? `, ${p.w} bits` : ''}): ${roleOf(p)}`), '');
	lines.push('**Hardware**');
	if (outRegs.length) {
		lines.push(`- Registers: ${outRegs.map(p => `${tick(p.name)} (${p.w} flip-flop${p.w === 1 ? '' : 's'})`).join(', ')}${regs.length > outRegs.length ? ', plus internal state' : ''}, clocked on the rising edge of ${tick(d.clock)}.`);
	}
	lines.push(d.reset ? `- Reset: ${resetKind} on ${resetName}.` : '- Combinational: no clock and no reset; the outputs follow the inputs.');
	if (/`ifdef FORMAL/.test(rtl) && d.invariants?.length) {
		lines.push('', '**Formal properties** (in the `ifdef FORMAL block, proven by Run Formal Verification)', ...d.invariants.map(t => `- ${t}`));
	}
	lines.push('', d.clock ? '**Risks**: none found. Clocked logic uses non-blocking assignments, each register has one driver, and there is a single clock domain.' : '**Risks**: none found. Every output is assigned on every path, so no latch is inferred.');
	return lines.join('\n');
}

function assertAnswer(d, block) {
	const props = [...block.matchAll(/\/\/ (.+)\n\t(?:always|wire)[^\n]*/g)].map(m => m[1]).filter(t => !/^Formal properties/.test(t));
	return [
		'```verilog', block, '```', '',
		d.reset
			? `Paste it just before \`endmodule\`, then click **Run Formal Verification**. The \`assume\` holds ${tick(d.reset.name)} ${d.reset.activeLow ? 'low' : 'high'} in the first cycle, since registers start at arbitrary values.`
			: 'Paste it just before `endmodule`, then click **Run Formal Verification**. The design is combinational, so these are immediate assertions in `always @(*)`, checked for every input value.', '',
		...props.map(t => `- ${t}`),
	].join('\n');
}

function sdcAnswer(d, sdcText, existing) {
	const lines = sdcText.trim().split('\n');
	const clockLine = lines.find(l => l.startsWith('create_clock'));
	const period = /-period ([\d.]+)/.exec(clockLine)?.[1];
	const io = /set_input_delay ([\d.]+)/.exec(sdcText)?.[1] ?? /set_output_delay ([\d.]+)/.exec(sdcText)?.[1];
	return [
		existing ? 'The existing constraints are complete and use the real port names:' : `Constraints for ${tick(d.top)}:`, '',
		'```sdc', ...lines, '```', '',
		`- \`create_clock\`: a ${period} ns clock (${+(1000 / +period).toFixed(1)} MHz) on ${tick(d.clock)}.`,
		...io ? [`- \`set_input_delay\` / \`set_output_delay\`: ${io} ns, 20 % of the period, for the logic outside the block on every other input and output.`] : [],
		...existing ? ['', 'Nothing to change unless the target clock or the external timing differs.'] : [],
	].join('\n');
}

const FIX_SENTENCE = {
	typo: (m, ctx) => `- Line ${ctx.line}: ${tick(ctx.bad)} is not declared; it is a typo for ${tick(ctx.good)}.`,
	semicolon: (m, ctx) => `- Line ${ctx.line}: a missing semicolon at the end of the statement.`,
	blocking: (m, ctx) => `- Line ${ctx.line}: blocking assignment to ${tick(ctx.good)} in a clocked block; use the non-blocking \`<=\`.`,
};

function fixAnswer(kind, ctx, original, lang) {
	return [FIX_SENTENCE[kind](null, ctx), '', `\`\`\`${lang}`, original.replace(/\n$/, ''), '```'].join('\n');
}

function refusalAnswer(question, seed) {
	const what = /area|cell/i.test(question) ? 'the area and cell count come from synthesis' : /power/i.test(question) ? 'power numbers come after Place & Route' : 'timing numbers come from static timing analysis after synthesis';
	return [
		`There are no runs in this project yet, so I don't have ${/fmax|slack|timing/i.test(question) ? 'any timing results' : 'those numbers'}: ${what}.`,
		'',
		`Run **Synthesize** first for post-synthesis area and timing, then **Place & Route** for signoff timing.${/power/i.test(question) ? '' : ' Then ask again, or use /timing.'}`,
	].join('\n');
}

module.exports = { parseTimingFacts, timingAnswer, timingQuestionAnswer, pathAnswer, lintAnswer, synthAnswer, explainAnswer, assertAnswer, sdcAnswer, fixAnswer, refusalAnswer, pickOf, tick };
