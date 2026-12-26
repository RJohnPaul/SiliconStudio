/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — what Flip tells the model about the project and the editor, kept small for local
 *  models: formatting, excerpts and the context budget. Pure (no vscode), tested in test/ai.test.js.
 *--------------------------------------------------------------------------------------------*/

import type { ChatMessage } from './ollama';

export interface RunFact {
	label: string;
	status: string;
	summary: string;
	/** extra key metrics not already in the summary */
	detail?: string;
}

export interface ProjectFacts {
	name: string;
	top: string;
	platform?: string;
	clockNs?: number;
	rtl: string[];
	testbench: string[];
	testbenchTop?: string;
	constraints: string[];
	runs: RunFact[];
	running?: string;
}

export interface DiagnosticFact {
	line: number;
	severity: string;
	message: string;
	source?: string;
}

/**
 * About 3 characters per token (qwen3 reads Verilog at ~3.2; 4 filled 95% of the window and left the answer ~400
 * tokens); the answer keeps a quarter of the window (at least ~1024 tokens).
 */
export function charBudget(contextWindow: number): number {
	const total = Math.max(2048, contextWindow || 8192) * 3;
	return total - Math.max(3072, Math.floor(total / 4));
}

const list = (files: string[], max = 8) => files.length > max ? `${files.slice(0, max).join(', ')} (+${files.length - max} more)` : files.join(', ');

/** A few lines about the project and its latest runs, for the system prompt. */
export function formatProject(p: ProjectFacts | undefined): string {
	if (!p) {
		return 'No Silicon Studio project is open (no silicon.json), so there are no runs.';
	}
	const head = [`top module ${p.top}`, p.platform && `platform ${p.platform}`, p.clockNs !== undefined && `clock period ${+p.clockNs.toFixed(4)} ns (${+(1000 / p.clockNs).toFixed(1)} MHz)`].filter(Boolean).join(', ');
	const lines = [`Project "${p.name}": ${head}.`];
	lines.push(`RTL: ${list(p.rtl) || 'none'}.`);
	if (p.testbench.length) {
		lines.push(`Testbench: ${list(p.testbench)}${p.testbenchTop ? ` (top ${p.testbenchTop})` : ''}.`);
	}
	if (p.constraints.length) {
		lines.push(`Constraints: ${list(p.constraints)}.`);
	}
	if (p.runs.length) {
		lines.push('Latest runs:');
		for (const r of p.runs) {
			lines.push(`- ${r.label}: ${r.status} — ${r.summary}${r.detail ? ` (${r.detail})` : ''}`);
		}
	} else {
		lines.push('No flow step has run yet.');
	}
	if (p.running) {
		lines.push(`Running now: ${p.running}.`);
	}
	return lines.join('\n');
}

/** Cuts `text` to at most `max` characters, keeping the start (or the end) and saying how much was cut. */
export function clip(text: string, max: number, keep: 'head' | 'tail' = 'head'): string {
	if (text.length <= max) {
		return text;
	}
	const note = `[… ${text.length - max} characters cut …]`;
	return keep === 'head' ? `${text.slice(0, max)}\n${note}` : `${note}\n${text.slice(text.length - max)}`;
}

/**
 * The lines around a selection (offsets `from`..`to`), at most `max` characters, centred on it and cut at line
 * boundaries. Lines are 1-based. A selection longer than `max` is kept from its start.
 */
export function excerpt(text: string, from: number, to: number, max: number): { text: string; firstLine: number; lastLine: number; whole: boolean } {
	const lines = text.split('\n');
	const lineAt = (off: number) => text.slice(0, Math.max(0, Math.min(off, text.length))).split('\n').length - 1;
	if (text.length <= max) {
		return { text, firstLine: 1, lastLine: lines.length, whole: true };
	}
	let a = lineAt(from);
	let b = Math.max(a, lineAt(to));
	let size = lines.slice(a, b + 1).reduce((n, l) => n + l.length + 1, 0);
	while (size > max && b > a) {
		size -= lines[b--].length + 1;
	}
	// Grow both ways in turn until the next line would not fit.
	for (let grew = true; grew;) {
		grew = false;
		if (b + 1 < lines.length && size + lines[b + 1].length + 1 <= max) {
			size += lines[++b].length + 1;
			grew = true;
		}
		if (a > 0 && size + lines[a - 1].length + 1 <= max) {
			size += lines[--a].length + 1;
			grew = true;
		}
	}
	const body = lines.slice(a, b + 1).join('\n');
	return { text: body.length > max ? body.slice(0, max) : body, firstLine: a + 1, lastLine: b + 1, whole: false };
}

export function formatDiagnostics(diags: readonly DiagnosticFact[], max = 20): string {
	const lines = diags.slice(0, max).map(d => `line ${d.line}: ${d.severity}${d.source ? ` (${d.source})` : ''}: ${d.message.split('\n')[0]}`);
	if (diags.length > max) {
		lines.push(`(+${diags.length - max} more)`);
	}
	return lines.join('\n');
}

/**
 * The useful part of an OpenSTA report (report_tns/wns/worst_slack values and the first max-delay path of
 * report_checks), without the ===/--- banners, at most `max` characters.
 */
export function timingExcerpt(report: string, max = 3000): string {
	const sections = report.split(/^=+\s*$/m).map(s => s.trim()).filter(Boolean);
	const out: string[] = [];
	for (const s of sections) {
		const [cmd, ...rest] = s.split('\n');
		const body = rest.join('\n').replace(/^-+\s*$/m, '').trim();
		if (/^report_(tns|wns|worst_slack)\b/.test(cmd) && body) {
			out.push(body);
		}
	}
	const path = sections.find(s => /^report_checks\b.*-path_delay max\b/.test(s) || /^report_checks\b(?!.*-path_delay min)/.test(s));
	if (path) {
		out.push(path.split('\n').slice(1).join('\n').replace(/^-+\s*$/m, '').trim());
	}
	return clip(out.join('\n\n') || report.trim(), max);
}

/**
 * The messages to send: the system message and the newest message always, then as much history (newest first)
 * as fits `budget` characters. The system message is cut to half the budget, the newest to what is left.
 */
export function fitHistory(system: string, history: readonly ChatMessage[], current: string, budget: number): ChatMessage[] {
	const sys = clip(system, Math.floor(budget / 2));
	const cur = clip(current, Math.max(512, budget - sys.length));
	let left = budget - sys.length - cur.length;
	const kept: ChatMessage[] = [];
	for (let i = history.length - 1; i >= 0; i--) {
		left -= history[i].content.length;
		if (left < 0) {
			break;
		}
		kept.unshift(history[i]);
	}
	// A conversation never starts with an assistant turn.
	while (kept[0]?.role === 'assistant') {
		kept.shift();
	}
	return [{ role: 'system', content: sys }, ...kept, { role: 'user', content: cur }];
}

const PROCESS: Record<string, string> = { tt: 'typical', ss: 'slow-slow', ff: 'fast-fast', sf: 'slow-fast', fs: 'fast-slow' };

/** "sky130_fd_sc_hd__tt_025C_1v80.lib" -> "tt_025C_1v80 (typical process, 25 °C, 1.80 V)"; a "typical" library -> "typical". */
export function cornerOf(liberty: string | undefined): string | undefined {
	const m = liberty && /(?<![a-z])(tt|ss|ff|sf|fs)_(n?)(\d+)C_(\d+)v(\d+)/i.exec(liberty);
	if (m) {
		return `${m[0]} (${PROCESS[m[1].toLowerCase()]} process, ${m[2] ? '-' : ''}${+m[3]} °C, ${m[4]}.${m[5]} V)`;
	}
	return liberty && /typ/i.test(liberty) ? 'typical' : undefined;
}

/** Skip the second attachment only if the selection already contains every character. */
export function coversFile(start: number, end: number, length: number, limit: number): boolean {
	return start === 0 && end === length && length <= limit;
}
