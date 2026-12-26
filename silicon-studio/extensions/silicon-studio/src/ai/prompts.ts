/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip's system prompt, slash commands and the inline-edit prompt. Pure (no vscode).
 *--------------------------------------------------------------------------------------------*/

/** The SDC commands Flip may name (small models invent others, e.g. "create_path"). */
export const SDC_COMMANDS = ['create_clock', 'create_generated_clock', 'set_input_delay', 'set_output_delay', 'set_clock_uncertainty', 'set_clock_latency', 'set_clock_groups', 'set_false_path', 'set_multicycle_path', 'set_max_delay', 'set_min_delay', 'set_load', 'set_driving_cell', 'set_input_transition'];

/** Appended to timing instructions: the SDC, OpenSTA and OpenROAD commands that exist. */
const TIMING_RULE = `Only name commands that exist: SDC ${SDC_COMMANDS.join(', ')}; OpenSTA report_checks, report_wns, report_tns, report_worst_slack, report_clock_skew; OpenROAD repair_timing, repair_design. Never invent a command or an option.`;

// No "abcGoal" fix: "timing" is the default, and qwen3:4b invented "abcGoal is currently area" from a conditional one.
const setupFixes = (relax = 'to the "Minimum clock period" value (that number, not the required time) (create_clock -period <ns as a plain number> in the SDC file)') => `pipeline or restructure the logic between the failing start and end points; relax the clock ${relax}`;
const HOLD_FIXES = 'let place and route insert hold buffers (OpenROAD repair_timing -hold); check clock skew and the input delays';
const NO_EXCEPTIONS = 'Timing exceptions (set_multicycle_path, set_false_path) and constraint tweaks only hide a real violation: never offer them.';
const fixMenu = (violated: readonly ('setup' | 'hold')[], relax?: string) => violated.map(c => c === 'setup' ? `Setup: ${setupFixes(relax)}.` : `Hold: ${HOLD_FIXES}.`).join(' ');
const capital = (c: string) => c[0].toUpperCase() + c.slice(1);

/**
 * The /timing instruction, shaped by the verdicts of timingFacts() (`violated`: the checks that fail; undefined when
 * only an OpenSTA text report is attached). Small models invent problems when asked for fixes on a design that meets
 * timing, so a met design gets no fix menu at all, and a violated one only the fixes of its failing checks.
 */
export function timingInstruction(violated: readonly ('setup' | 'hold')[] | undefined): string {
	const head = 'Explain the latest static timing results below to the designer.';
	const tail = 'Write short plain sentences or bullets; do not repeat these instructions.';
	if (!violated) {
		return [head, 'Give the setup and hold worst slack (WNS/TNS) with their exact numbers. A slack of zero or more is met, however small; a check is violated only when its slack is negative. If everything is met, say so with the headroom and propose no fixes. Otherwise say where the delay goes on the worst path and give at most three fixes for the failing check.', tail, TIMING_RULE].join('\n');
	}
	const lines = [head, 'The "Setup:" and "Hold:" lines are the verdicts and they are authoritative: start by restating each with its exact numbers, then the clock and fmax against the target.'];
	if (!violated.length) {
		lines.push('No check is VIOLATED. Say that timing is met, give the headroom (fmax against the target clock, the worst setup slack) and name the path that limits fmax. Then stop: propose no fixes, and do not call any path risky or tight.');
	} else {
		const ok = (['setup', 'hold'] as const).filter(c => !violated.includes(c));
		lines.push(`${violated.map(capital).join(' and ')} ${violated.length > 1 ? 'are' : 'is'} VIOLATED${ok.length ? `; ${ok[0]} is not violated and needs no fix` : ''}.`);
		lines.push(`Say where the delay goes on the worst failing path (its "Largest delays" line and the number of logic levels), then give at most three fixes, made specific to the failing paths and chosen only from these. ${fixMenu(violated)} ${NO_EXCEPTIONS}`);
	}
	return [...lines, tail].join('\n');
}

/**
 * Guidance added to a free question about timing (the /timing facts attached): the verdicts are authoritative and,
 * when a check fails, the only fixes worth naming. No command list here: qwen3:4b turned it into `opensta report_checks`.
 */
export function timingGuide(violated: readonly ('setup' | 'hold')[]): string {
	if (!violated.length) {
		return 'The attached timing facts are authoritative: every check is MET (a slack of zero or more is met). Do not propose timing fixes unless asked for more speed or margin.';
	}
	// Not "choose only from these ... constraint tweaks": qwen3:4b then told the designer pipelining was "not allowed".
	return `The attached timing facts are authoritative: ${violated.map(capital).join(' and ')} ${violated.length > 1 ? 'are' : 'is'} VIOLATED. The fixes that work: ${fixMenu(violated)} Never suggest timing exceptions (set_multicycle_path, set_false_path): they only hide a real violation. After a fix the designer runs Synthesis and Place & Route again in Silicon Studio; do not write shell commands for that.`;
}

/**
 * Guidance added to a question about one timing path (pathText() context, e.g. the Timing tab's "Ask Flip"): its
 * verdict decides whether fixes are wanted at all; its largest delays and (with the project's clock `periodNs`) the
 * relaxed period are spelled out, since small models skim the table and get the arithmetic wrong (llama3.1:8b:
 * 0.3 + 0.070 = "0.360"). Undefined for any other context.
 */
export function pathInstruction(context: string, periodNs?: number): string | undefined {
	const m = /^(Setup|Hold) path\b.*\nSlack (-?[\d.]+) ns \((met|VIOLATED)\)/.exec(context);
	if (!m) {
		return undefined;
	}
	const check = m[1].toLowerCase();
	const big = /^Largest delays: (.+?)\.$/m.exec(context)?.[1];
	const where = big ? `its delay goes mostly to ${big}` : 'where its delay goes (the stages with the largest Incr)';
	const tail = 'Write short plain sentences or bullets; do not repeat these instructions.';
	if (m[3] === 'met') {
		return `The attached ${check} path MEETS timing with a slack of +${m[2]} ns. Say so with that number, say that ${where}, and say in one line that it needs no fix. Do not invent a violation and propose no fixes. ${tail}`;
	}
	const slack = Math.abs(+m[2]);
	const period = periodNs !== undefined ? +(periodNs + slack).toFixed(3) : undefined;
	const relax = period !== undefined ? `from ${+periodNs!.toFixed(4)} ns to ${period} ns (create_clock -period ${period} in the SDC file)` : `by making the period at least ${slack.toFixed(3)} ns longer than in the project facts (create_clock -period <ns as a plain number> in the SDC file)`;
	return `The attached ${check} path is VIOLATED with a slack of ${m[2]} ns. Say so with that number, say that ${where} (and give the number of logic levels), then give at most three fixes made specific to this path and chosen only from these. ${fixMenu([check as 'setup' | 'hold'], relax)} ${NO_EXCEPTIONS} ${tail}`;
}

export const SYSTEM = `You are Flip, the on-device AI assistant inside Silicon Studio, an IDE for digital chip design. You use Ollama on the configured host.
You help with Verilog and SystemVerilog RTL and testbenches, SDC timing constraints, Yosys/ABC synthesis, OpenSTA static timing, OpenROAD place and route, DRC/LVS signoff and Yosys formal verification.
Rules:
- Be concise and concrete. Lead with the answer; skip filler and disclaimers.
- Write synthesizable Verilog-2005 (or SystemVerilog when the file is .sv) for RTL: no delays, no initial blocks, non-blocking assignments in clocked always blocks.
- Put code in fenced blocks with a language tag (verilog, systemverilog, tcl, sdc, bash).
- Never invent tool output, numbers or file contents. If you need a result you were not given, say which Silicon Studio step to run (Lint, Simulate, Synthesize, Place & Route, Formal Verification).
- Use the project facts and the attached files below; say so when they are not enough.
- Timing: a slack of zero or more is met, however small; a check or path is violated only when its slack is negative (the data says VIOLATED). Never propose timing fixes for a path that meets timing unless the user asks for more speed or margin.
- Name only commands that exist. SDC: ${SDC_COMMANDS.join(', ')}.`;

export interface SlashCommand {
	name: string;
	/** what the composer shows after the name */
	hint: string;
	description: string;
}

export const SLASH: readonly SlashCommand[] = [
	{ name: 'explain', hint: '', description: 'Explain the selection or the file' },
	{ name: 'fix', hint: '', description: "Fix the active file's problems" },
	{ name: 'review', hint: '[module]', description: 'Review RTL for bugs and suggest focused tests' },
	{ name: 'testplan', hint: '[module]', description: 'Plan boundary cases and expected outputs' },
	{ name: 'tb', hint: '[module]', description: 'Write a self-checking testbench' },
	{ name: 'assert', hint: '[module]', description: 'Add formal properties Yosys can prove' },
	{ name: 'sdc', hint: '', description: 'Write or review SDC constraints' },
	{ name: 'status', hint: '', description: 'List saved run results locally' },
	{ name: 'slack', hint: '', description: 'Read timing facts without model inference' },
	{ name: 'timing', hint: '', description: 'Explain the latest timing results' },
	{ name: 'signoff', hint: '', description: 'Explain DRC/LVS and what signoff still needs' },
	{ name: 'lint', hint: '', description: 'Run lint, then explain the result' },
	{ name: 'synth', hint: '', description: 'Run synthesis, then explain the result' },
	{ name: 'help', hint: '', description: 'What Flip can do' },
];

/** `/name rest` → the command when it is known; anything else is a normal question. */
export function parseSlash(text: string): { name: string; rest: string } | undefined {
	const m = /^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(text.trim());
	const name = m?.[1].toLowerCase();
	return name && SLASH.some(c => c.name === name) ? { name, rest: (m![2] ?? '').trim() } : undefined;
}

/** The instruction sent to the model for a slash command; attachments (code, reports) are added after it. */
export function slashInstruction(name: string, rest: string, facts: { module?: string; file?: string; selection?: boolean; language?: string; violated?: ('setup' | 'hold')[] }): string {
	const more = rest ? `\nAlso: ${rest}` : '';
	const mod = facts.module ? `\`${facts.module}\`` : 'the module';
	switch (name) {
		case 'explain':
			return `Explain what this ${facts.selection ? 'selected code' : 'file'} does, for a chip designer: its function, the hardware it infers (registers, muxes, FSMs, clock/reset behaviour) and anything risky (latches, multiple drivers, width mismatches, CDC).${more}`;
		case 'fix':
			return `Fix the problems in ${facts.file ?? 'this file'} listed below. Answer with one short sentence per problem, then the corrected code as one complete fenced block that can replace the file.${more}`;
		case 'review':
			return `Review ${mod} for functional RTL bugs. Check reset priority, truncation, signedness, simultaneous requests and cycle latency. For each supported finding quote the exact expression, give a triggering input sequence and a minimal correction. Separate specification questions from confirmed bugs. Do not invent requirements or claim to have run tools.${more}`;
		case 'testplan':
			return `Design a verification plan for ${mod}. Give a compact table with scenario, stimulus by cycle, expected observable output and failure condition. Use only actual ports. Cover boundaries, simultaneous events and reset if present. Derive expected values from the RTL and flag ambiguous requirements. These are proposed tests, never claim they passed.${more}`;
		case 'tb':
			return `Write a self-checking testbench for ${mod} (source below), for Icarus Verilog with -g2012. Requirements: a module named ${facts.module ? `${facts.module}_tb` : '<module>_tb'}; generate the clock and reset; drive meaningful stimulus; compute the expected values and compare every cycle; print "PASS" or "FAIL: <what>" lines with $display; $dumpfile("${facts.module ?? 'dump'}.vcd") and $dumpvars(0, ...); end with $finish. Answer with one fenced verilog block and a one-line note on what it checks.${more}`;
		case 'assert':
			return `Add formal properties for ${mod} (source below) that Yosys can prove with read_verilog -formal and k-induction.
Rules: only immediate assertions inside one \`ifdef FORMAL ... \`endif block; no concurrent SVA (no "assert property", no |->, no ##), Yosys cannot read them. Each property is short and checks ONE behaviour of the design as written (reset value, next-state relation, an invariant such as one-hot or a legal-state set). Use $past only inside if (f_past_valid), and never index its result: write $past(q[2:0]), not $past(q)[2:0]. Use assume() only for inputs. Use the real reset name and polarity from the source.
Pattern:
\`\`\`verilog
\`ifdef FORMAL
	reg f_past_valid = 1'b0;
	always @(posedge clk) f_past_valid <= 1'b1;
	// after reset the register is cleared
	always @(posedge clk) if (f_past_valid && $past(rst)) assert(q == 0);
	// otherwise it follows the next-state equation (!rst too: the reset may be asynchronous)
	always @(posedge clk) if (f_past_valid && !$past(rst) && !rst) assert(q == {$past(q[2:0]), $past(d)}); // e.g. a shift register
\`endif
\`\`\`
Answer with the fenced verilog block to paste just before endmodule, then one line per property saying what it proves. Do not write yosys commands: the user runs the proof with the "Run Formal Verification" button.${more}`;
		case 'sdc':
			return `Write (or review, if constraints are attached) the SDC constraints for ${mod}: create_clock on the clock port with the project's period, set_input_delay/set_output_delay on the other ports (a sensible fraction of the period), set_driving_cell/set_load only if asked. Use the real port names from the source below. Answer with one fenced sdc block and a short explanation of each constraint.${more}`;
		case 'timing':
			return `${timingInstruction(facts.violated)}${more}`;
		case 'signoff':
			return `Explain the physical verification results below for a chip designer. One line per check (each DRC and LVS engine) with its verdict exactly as reported. For each failed DRC rule: what it means and the usual fix. For a failed LVS: whether the net counts point to a short (fewer nets in the layout than in the netlist) or an open (more nets), and how to find it. For a check that did not run: what it needs. Then say which timing corner was analysed and what a foundry signoff still needs. Never call the design signoff-clean or ready for tape-out: these are open-source decks and one timing corner.${more}`;
		case 'lint':
			return `Lint just ran (result below). Explain each warning or error in one line with its fix, most important first. If it is clean, say so in one sentence and mention anything worth checking next.${more}`;
		case 'synth':
			return `Synthesis just ran (result below). Summarise it: cell count and area, what the cells say about the hardware (flops, muxes, adders), and anything suspicious (removed logic, latches, very large cells). Suggest one or two improvements if useful.${more}`;
		default:
			return rest;
	}
}

export function helpText(): string {
	return [
		"I'm **Flip**, the AI that lives in Silicon Studio. I run on this computer through Ollama, and I know your project, your runs and your Verilog.",
		'',
		...SLASH.filter(c => c.name !== 'help').map(c => `- \`/${c.name}${c.hint ? ` ${c.hint}` : ''}\` — ${c.description}`),
		'',
		'Select code and press **⌘I** (Ctrl+I) to have me rewrite it in place, or **⌘L** (Ctrl+L) to ask about it here.',
	].join('\n');
}

/** A labelled attachment for the model: a heading and a fenced block. */
export function attachment(label: string, text: string, language = ''): string {
	return `### ${label}\n\`\`\`${language}\n${text.replace(/```/g, '``​`')}\n\`\`\``;
}

export const EDIT_SYSTEM = `You are Flip, a code rewriting tool inside Silicon Studio, a chip-design IDE. You receive code and an instruction. Reply with ONLY the complete replacement for the code: every line of it with the change applied, the unchanged lines copied exactly. Never leave out a line the instruction does not ask to remove. No explanation, no markdown fences, no text before or after. Keep the original indentation style. Write synthesizable Verilog for RTL.`;

/** Instructions that may legitimately make the code much shorter ("combinational", "reduction" and "do not remove" do not count). */
const SHRINK = /\b(remov|delet|drop|shorten|simplif|strip|trim|reduce\b|condens|compact|minimi[sz]|shrink|cut|eras|collaps|merg|combine\b|extract|dedup|clean\s*up|inline|keep only|only keep|get rid)/i;
const NEGATED = /\b(?:do\s+not|don't|dont|never|without|no)\s+(?:\w+\s+)?\w+/gi;
const shrinks = (instruction: string) => SHRINK.test(instruction.replace(NEGATED, ''));

export function editPrompt(instruction: string, code: string, language: string, file: string, before: string, after: string): string {
	const lines = code.replace(/\n$/, '').split('\n').length;
	// Naming the last line keeps qwen3:4b from stopping early (pwm.v "comment each port": 1/4 -> 4/4 complete). A
	// removal must not be told to return all lines: llama3.1:8b then kept the formal block it was asked to remove (0/3).
	const last = lines > 1 ? ` Its last line is: ${code.trim().split('\n').pop()!.trim()}` : '';
	const reply = shrinks(instruction)
		? 'Reply with the new version of the whole part to change, from its first line to its last, with the change applied: leave out what the instruction removes and copy every other line exactly.'
		: `Reply with the new version of the whole part to change: all ${lines} lines from its first line to its last, the unchanged ones included, with only the change the instruction asks for.${last}`;
	return [
		`File: ${file} (${language})`,
		before && `Code before the part to change (for context, do not repeat it):\n${before}`,
		`Part to change (${lines} line${lines === 1 ? '' : 's'}):\n<<<CODE\n${code}\nCODE>>>`,
		after && `Code after the part to change (for context, do not repeat it):\n${after}`,
		`Instruction: ${instruction}`,
		reply,
	].filter(Boolean).join('\n\n');
}

/** Lines that open or close a Verilog construct: a truncated reply or a dropped `ifdef FORMAL block loses some. */
const STRUCTURE = /^\s*(module|endmodule|`ifn?def|`endif|always\w*|assign|initial|function|endfunction|task|endtask|generate|endgenerate|endcase)\b/;

/**
 * A warning when an edit proposal silently loses code the instruction did not ask to remove: more than half of the
 * non-blank lines of a selection of at least 6 non-blank lines, or any module/always/assign/`ifdef/end… line. Small
 * models sometimes return only the part they changed, or stop early; accepting that would delete the rest.
 */
export function editLossWarning(original: string, proposal: string, instruction: string, where: string): string | undefined {
	const nonBlank = (t: string) => t.split('\n').filter(l => l.trim()).length;
	const lines = (t: string) => t.replace(/\n$/, '').split('\n').length;
	const structure = (t: string) => t.split('\n').filter(l => STRUCTURE.test(l)).map(l => l.trim());
	if (shrinks(instruction)) {
		return undefined;
	}
	const before = nonBlank(original);
	const lost = before - nonBlank(proposal);
	if (before >= 6 && lost * 2 > before) {
		return `Flip's edit deletes ${Math.max(lost, lines(original) - lines(proposal))} of ${lines(original)} lines of ${where}. Check the diff before you accept.`;
	}
	// Counted, not matched: an edited line (a rename) is not a loss.
	const kept = structure(proposal);
	const missing = structure(original).length - kept.length;
	if (missing <= 0) {
		return undefined;
	}
	const example = structure(original).find(l => !kept.includes(l));
	return `Flip's edit removes ${missing} ${missing === 1 ? 'line that opens or closes' : 'lines that open or close'} a block in ${where}${example ? ` (e.g. "${example.slice(0, 40)}")` : ''}, which the instruction did not ask for. Check the diff before you accept.`;
}

/**
 * The code in a model's reply to an edit request: the first fenced block when there is one (an unclosed fence
 * runs to the end), else the reply without stray <<<CODE / CODE>>> markers. The original's trailing newline is kept.
 */
export function stripFences(reply: string, original = ''): string {
	let code = reply;
	const fence = /^[ \t]*(`{3,}|~{3,})[^\n]*\n([\s\S]*?)(?:\n[ \t]*\1[ \t]*(?:\n|$)|(?![\s\S]))/m.exec(reply);
	if (fence) {
		code = fence[2];
	}
	code = code.replace(/^\s*<<<CODE\s*\n/, '').replace(/\n?\s*CODE>>>\s*$/, '');
	code = code.replace(/^\n+/, '').replace(/\s+$/, '');
	// Small models often drop the indentation of a nested selection: put the original's back. When only the first
	// line lost it (the other lines still carry it), indent just that line.
	const indent = /^[ \t]*/.exec(original)![0];
	if (indent && /^\S/.test(code)) {
		const lines = code.split('\n');
		code = lines.slice(1).every(l => !l.trim() || l.startsWith(indent)) ? indent + code : lines.map(l => l.trim() ? indent + l : l).join('\n');
	}
	return original.endsWith('\n') ? `${code}\n` : code;
}

/**
 * Makes formal properties from a small model readable by Yosys: `$past(x)[i]` (an index on $past's result, a
 * syntax error in read_verilog) becomes `$past(x[i])`, and `assert property (e);` becomes `assert(e);`.
 */
export function yosysFormalFixups(text: string): string {
	return text
		.replace(/\$(past|stable|rose|fell)\(\s*([A-Za-z_][\w$.]*)\s*\)\s*(\[[^\]\n]+\])/g, '$$$1($2$3)')
		.replace(/\bassert\s+property\s*\(/g, 'assert(');
}
