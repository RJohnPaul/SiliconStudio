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

/** The facts signoffAttachment() writes: every check with its rules, the P&R line and the one timing corner. */
function parseSignoffFacts(text) {
	const checks = [];
	for (const line of text.split('\n')) {
		const c = /^- (DRC|LVS) \((.+)\): (PASSED|FAILED|UNAVAILABLE|ERROR|NOT RUN): (.*)$/.exec(line);
		if (c) {
			checks.push({ name: c[1], engine: c[2], status: c[3].toLowerCase(), summary: c[4], rules: [] });
			continue;
		}
		const r = /^ {2}- rule (.+?)(?: \((.+)\))?: (\d+) markers?$/.exec(line);
		if (r && checks.length) {
			checks.at(-1).rules.push({ rule: r[1], description: r[2], count: +r[3] });
		}
	}
	const nets = s => /layout (\d+) nets and (\d+) devices, netlist (\d+) nets and (\d+) devices/.exec(s);
	checks.forEach(c => {
		const m = nets(c.summary);
		c.counts = m && { layoutNets: +m[1], layoutDevices: +m[2], netlistNets: +m[3], netlistDevices: +m[4] };
	});
	return {
		checks,
		corner: /^Timing corner: only (.+?) was analysed/m.exec(text)?.[1],
		pnr: /^Place & route run \S+: \w+ — (.*)$/m.exec(text)?.[1],
	};
}

const LAYER = { li: 'local interconnect (li1)', m1: 'metal 1', met1: 'metal 1', metal1: 'metal 1', m2: 'metal 2', met2: 'metal 2', metal2: 'metal 2', m3: 'metal 3', met3: 'metal 3', metal3: 'metal 3', m4: 'metal 4', met4: 'metal 4', metal4: 'metal 4', m5: 'metal 5', met5: 'metal 5', metal5: 'metal 5' };
const layerOf = r => LAYER[(/\b(li|m(?:et(?:al)?)?\d)\b/i.exec(`${r.rule} ${r.description ?? ''}`.replace(/_/g, ' '))?.[1] ?? '').toLowerCase()];
const limitOf = r => /(\d+(?:\.\d+)?) ?um/.exec(`${r.description ?? ''} ${r.rule}`)?.[1];

/** One line on a failed DRC rule: what it means and the usual fix, from the rule name and the deck's description. */
function ruleLine(r, n) {
	const text = `${r.rule} ${r.description ?? ''}`;
	const layer = layerOf(r) ?? 'one layer';
	const limit = limitOf(r) ? ` (minimum ${limitOf(r)} µm)` : '';
	const name = tick(codeOf(r) ?? r.rule);
	if (/off ?grid/i.test(text)) {
		return `- ${name}, ${n}: a vertex on ${layer} is off the manufacturing grid. Place & Route never does this, so look for a hand edit or an imported cell, and snap it to the grid.`;
	}
	if (/spacing/i.test(text)) {
		return `- ${name}, ${n}: two ${layer} shapes are closer than the minimum spacing${limit}. Look for a hand edit or an ECO on the layout; if it came from routing, run Place & Route again with a lower utilization so the router has room.`;
	}
	if (/width/i.test(text)) {
		return `- ${name}, ${n}: a ${layer} shape is narrower than the minimum width${limit}. Widen or remove it; routed wires are drawn at legal widths, so it is usually a hand edit.`;
	}
	if (/area/i.test(text)) {
		return `- ${name}, ${n}: a ${layer} shape is smaller than the minimum area. Remove the stray piece or merge it into the wire it belongs to.`;
	}
	if (/enclos|overlap|extension/i.test(text)) {
		return `- ${name}, ${n}: a via or contact is not enclosed enough by ${layer}. Extend the metal around it.`;
	}
	if (/density/i.test(text)) {
		return `- ${name}, ${n}: ${layer} density is outside the allowed range. Add fill (or remove metal) in that area.`;
	}
	return `- ${name}, ${n}: see this rule in the deck and the markers in the report.`;
}

/** The rule code both decks share: "m2.2" from KLayout's "m2.2", Magic's "(met2.2)" -> "met2.2". */
const codeOf = r => /\b((?:m|met|li)\d?\.\d+[a-z]?|\w+_OFFGRID)\b/i.exec(`${r.rule} ${r.description ?? ''}`)?.[1];
const canon = r => codeOf(r)?.toLowerCase().replace(/^met/, 'm') ?? r.rule;
const marks = n => `${n} marker${n === 1 ? '' : 's'}`;
const shortEngine = c => /magic/i.test(c.engine) ? 'Magic' : /klayout/i.test(c.engine) ? 'KLayout' : c.engine;

const engineText = c => c.engine.replace(/ \((sky130\w*|nangate\w*)\.ly(drc|lvs)\)$/, (m, p) => ` (${p} deck)`);

/** /signoff: one line per check, failed rules and LVS diagnosis, the timing corner and what signoff still needs. */
function signoffAnswer(prompt, seed, question) {
	const f = parseSignoffFacts(prompt);
	const ran = f.checks.filter(c => c.status === 'passed' || c.status === 'failed');
	const failed = name => f.checks.some(c => c.name === name && c.status === 'failed');
	const passed = name => f.checks.some(c => c.name === name && c.status === 'passed') && !failed(name);
	const drcBad = failed('DRC'), lvsBad = failed('LVS');
	const out = [];
	const head = drcBad && lvsBad ? '**DRC and LVS both fail: do not tape out this layout.**'
		: drcBad ? '**DRC fails: do not tape out this layout yet.**'
			: lvsBad ? '**LVS fails: the layout does not match the netlist, so do not tape out.**'
				: ran.length ? pickOf(seed)(['**DRC and LVS are clean on every check that ran.**', '**Every check that ran is clean.**', '**Physical verification is clean.**'])
					: '**No DRC or LVS check could run.**';
	out.push(question ? `**${questionLead(question, f, { drcBad, lvsBad, drcOk: passed('DRC'), lvsOk: passed('LVS') })}** ${head.replace(/\*\*/g, '')}` : head, '');
	for (const c of f.checks) {
		const verdict = c.status === 'passed' ? 'clean' : c.status === 'failed' ? 'FAILED' : c.status === 'unavailable' ? 'did not run' : 'did not finish';
		out.push(`- ${c.name}, ${engineText(c)}: ${verdict}${c.status === 'passed' ? '' : `: ${c.summary.replace(/ \(see (.+?)\)$/, '; see $1')}`}.`);
	}
	const bad = f.checks.filter(c => c.name === 'DRC' && c.status === 'failed' && c.rules.length);
	if (bad.length) {
		out.push('', 'DRC rules that fail:');
		// One line per rule: KLayout and Magic name the same rule differently (m2.2, met2.2).
		const groups = new Map();
		for (const c of bad) {
			for (const r of c.rules) {
				const g = groups.get(canon(r)) ?? { rule: r, by: [] };
				g.by.push(`${shortEngine(c)} ${marks(r.count)}`);
				groups.set(canon(r), g);
			}
		}
		for (const g of groups.values()) {
			out.push(ruleLine(g.rule, g.by.join(', ')));
		}
	}
	const lvs = f.checks.filter(c => c.name === 'LVS' && c.status === 'failed');
	if (lvs.length) {
		out.push('', 'LVS:');
		for (const c of lvs) {
			const k = c.counts;
			if (k && k.layoutNets < k.netlistNets) {
				out.push(`- ${engineText(c)}: the layout has fewer nets than the netlist (${k.layoutNets} against ${k.netlistNets}), so two nets are shorted together: look for metal bridging two wires in ${tick('netgen_lvs.out')} and in KLayout.`);
			} else if (k && k.layoutNets > k.netlistNets) {
				out.push(`- ${engineText(c)}: the layout has more nets than the netlist (${k.layoutNets} against ${k.netlistNets}), so a net is broken into pieces (an open): look for a missing wire or via in ${tick('netgen_lvs.out')} and in KLayout.`);
			} else if (k) {
				out.push(`- ${engineText(c)}: the net and device counts agree, so a connection is swapped or a pin differs: read the mismatch list in ${tick('netgen_lvs.out')}.`);
			} else {
				out.push(`- ${engineText(c)}: open the ${tick('.lvsdb')} report in KLayout (Netlist Browser) to see which nets or devices differ; a short merges nets, an open splits one.`);
			}
		}
	}
	for (const c of f.checks.filter(x => x.status === 'unavailable' || x.status === 'error')) {
		out.push('', c.status === 'unavailable' ? `${c.name} with ${engineText(c)} did not run: ${lower(c.summary)}.` : `${c.name} with ${engineText(c)} did not finish: check its log and run Physical Verification again.`);
	}
	const slack = f.pnr && /setup slack (-?[\d.]+) ns/.exec(f.pnr)?.[1];
	out.push('', f.corner
		? `Timing was analysed at one corner only: ${f.corner}${slack ? `, where the setup slack after Place & Route is ${slack} ns` : ''}. A foundry signoff also checks the slow corner for setup and the fast corner for hold, across temperature and voltage; that is not done here.`
		: 'Timing was analysed at one liberty corner only; a foundry signoff also checks the slow corner for setup and the fast corner for hold.');
	if (slack && +slack < 0) {
		out.push('', 'Setup already fails at this corner, and the slow corner is worse: fix timing first (`/timing` explains the failing paths).');
	}
	out.push('', drcBad || lvsBad
		? 'Fix these, then run Physical Verification again. Even when it is clean, these are the open-source platform decks, not a foundry signoff.'
		: 'These are the open-source platform decks: a clean result here is a good sign, not a foundry signoff, and the GDSII is not ready for tape-out on these checks alone.');
	return out.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** The first sentence of an answer to a free question about signoff. */
function questionLead(q, f, s) {
	if (/ready|tape[- ]?out/i.test(q)) {
		return s.drcBad || s.lvsBad ? 'No.' : 'Not on these checks alone.';
	}
	if (/corner/i.test(q)) {
		return f.corner ? `Only one: ${f.corner}. That is not enough for signoff.` : 'Only one liberty corner, which is not enough for signoff.';
	}
	if (/lvs/i.test(q)) {
		return s.lvsBad ? 'LVS fails.' : s.lvsOk ? 'LVS passes.' : 'LVS did not run.';
	}
	if (/drc/i.test(q)) {
		return s.drcBad ? 'DRC fails.' : s.drcOk ? 'DRC is clean.' : 'DRC did not run.';
	}
	return s.drcBad || s.lvsBad ? 'Physical verification fails, so the first step is to fix it.' : 'DRC and LVS are clean, so what is left is the part these checks do not cover.';
}

module.exports = { parseTimingFacts, timingAnswer, timingQuestionAnswer, pathAnswer, lintAnswer, synthAnswer, explainAnswer, assertAnswer, sdcAnswer, fixAnswer, refusalAnswer, signoffAnswer, parseSignoffFacts, pickOf, tick };
