/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — collects Flip's context from the workspace: project facts and latest runs, the editor
 *  (file around the cursor, selection, problems), module sources, run results and timing reports.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { RunRecord, RunStore } from '../engine';
import { sdcClock, type VerifyResult } from '../flows';
import { expandEntries, rtlSources, testbenchSources, type RunKind } from '../project';
import type { StudioServices } from '../services';
import { timingRuns } from '../cockpit';
import { parseTiming, timingFacts, violatedChecks } from '../timing';
import { KIND_LABEL, latestPnr, Staleness } from '../views';
import { clip, cornerOf, DiagnosticFact, excerpt, formatDiagnostics, ProjectFacts, RunFact, timingExcerpt } from './context';
import { attachment } from './prompts';

/** Editor text sent around the cursor or selection. */
export const EDITOR_CHARS = 6000;

export interface Attachment {
	/** short label for the chip, e.g. counter.v:12-20 */
	label: string;
	/** what the model reads */
	text: string;
}

const KINDS = Object.keys(KIND_LABEL) as RunKind[];

function latest(store: RunStore, kind: RunKind): RunRecord | undefined {
	return kind === 'pnr' ? latestPnr(store) : store.latest(kind);
}

const n = (v: unknown, digits = 3) => typeof v === 'number' && isFinite(v) ? +v.toFixed(digits) : undefined;

/** Key numbers that a run's one-line summary leaves out. */
function runDetail(run: RunRecord): string | undefined {
	if (run.kind !== 'pnr') {
		return undefined;
	}
	const f = (run.metrics?.stages as Record<string, Record<string, unknown>> | undefined)?.finish;
	// OpenSTA's WNS is clamped to 0 when timing is met (the summary has the real slack): only negative totals are news.
	const neg = (v: unknown) => (n(v) ?? 0) < 0;
	const parts = [
		neg(f?.setup_tns_ns) && `setup TNS ${n(f?.setup_tns_ns)} ns`,
		n(f?.hold_ws_ns) !== undefined && `hold slack ${n(f?.hold_ws_ns)} ns`,
		neg(f?.hold_tns_ns) && `hold TNS ${n(f?.hold_tns_ns)} ns`,
	];
	return parts.filter(Boolean).join(', ') || undefined;
}

export interface RunState {
	facts: RunFact[];
	failing: boolean;
	allPassed: boolean;
	lintFailed: boolean;
	hasTiming: boolean;
}

export function runState(store: RunStore | undefined): RunState {
	const runs = store ? KINDS.flatMap(k => latest(store, k) ?? []) : [];
	return {
		facts: runs.map(r => ({ label: KIND_LABEL[r.kind], status: r.status, summary: r.summary, detail: runDetail(r) })),
		failing: runs.some(r => r.status === 'failed' || r.status === 'error'),
		allPassed: runs.length > 0 && runs.every(r => r.status === 'passed'),
		lintFailed: runs.some(r => r.kind === 'lint' && r.status === 'failed'),
		hasTiming: runs.some(r => r.kind === 'pnr' || r.kind === 'synth'),
	};
}

export function projectFacts(services: StudioServices): ProjectFacts | undefined {
	const store = services.store();
	if (!store) {
		return undefined;
	}
	const { root, config } = store.project;
	let clockNs: number | undefined;
	try {
		const ps = sdcClock(root, config).periodPs;
		clockNs = ps === undefined ? undefined : ps / 1000;
	} catch {
		// unreadable constraints: leave the clock out
	}
	const running = services.running();
	return {
		name: config.name,
		top: config.top,
		platform: config.physical?.platform,
		clockNs,
		rtl: rtlSources(root, config),
		testbench: testbenchSources(root, config),
		testbenchTop: config.testbench?.top,
		constraints: expandEntries(root, config.constraints).files,
		runs: runState(store).facts,
		running: running && KIND_LABEL[running],
	};
}

export function fenceLanguage(doc: vscode.TextDocument): string {
	return /\.sdc$/i.test(doc.fileName) ? 'sdc' : doc.languageId === 'plaintext' ? '' : doc.languageId;
}

export function fileLabel(doc: vscode.TextDocument): string {
	return doc.isUntitled ? doc.fileName : path.basename(doc.fileName);
}

/** The file around the cursor (or selection), up to EDITOR_CHARS. */
export function fileAttachment(editor: vscode.TextEditor, max = EDITOR_CHARS): Attachment {
	const doc = editor.document;
	const sel = editor.selection;
	const ex = excerpt(doc.getText(), doc.offsetAt(sel.start), doc.offsetAt(sel.end), max);
	const where = ex.whole ? '' : ` (lines ${ex.firstLine}-${ex.lastLine} of ${doc.lineCount})`;
	return { label: fileLabel(doc), text: attachment(`File ${vscode.workspace.asRelativePath(doc.uri)}${where}`, ex.text, fenceLanguage(doc)) };
}

export function selectionLabel(editor: vscode.TextEditor): string {
	const s = editor.selection;
	const end = s.end.character === 0 && s.end.line > s.start.line ? s.end.line : s.end.line + 1;
	return `${fileLabel(editor.document)}:${s.start.line + 1}${end > s.start.line + 1 ? `-${end}` : ''}`;
}

export function selectionAttachment(editor: vscode.TextEditor, max = EDITOR_CHARS): Attachment | undefined {
	if (editor.selection.isEmpty) {
		return undefined;
	}
	const label = selectionLabel(editor);
	return { label, text: attachment(`Selected code (${label})`, clip(editor.document.getText(editor.selection), max), fenceLanguage(editor.document)) };
}

export function diagnosticsOf(uri: vscode.Uri): DiagnosticFact[] {
	const sev = ['error', 'warning', 'info', 'hint'];
	return vscode.languages.getDiagnostics(uri)
		.sort((a, b) => a.severity - b.severity || a.range.start.line - b.range.start.line)
		.map(d => ({ line: d.range.start.line + 1, severity: sev[d.severity], message: d.message, source: d.source }));
}

/** The first project (or open) file that declares `module <name>`. */
export function moduleSource(store: RunStore | undefined, name: string): { file: string; text: string } | undefined {
	const re = new RegExp(`^\\s*module\\s+${name.replace(/[^\w$]/g, '')}\\b`, 'm');
	const candidates: string[] = store ? rtlSources(store.project.root, store.project.config).map(f => store.project.abs(f)) : [];
	for (const doc of vscode.workspace.textDocuments) {
		if (/^(verilog|systemverilog)$/.test(doc.languageId) && !candidates.includes(doc.fileName)) {
			candidates.push(doc.fileName);
		}
	}
	for (const file of candidates) {
		try {
			const open = vscode.workspace.textDocuments.find(d => d.fileName === file);
			const text = open?.getText() ?? fs.readFileSync(file, 'utf8');
			if (re.test(text)) {
				return { file, text };
			}
		} catch {
			// unreadable
		}
	}
	return undefined;
}

/** The first module a Verilog text declares. */
export function firstModule(text: string): string | undefined {
	return /^\s*module\s+([A-Za-z_][\w$]*)/m.exec(text)?.[1];
}

function readRunFile(store: RunStore, run: RunRecord, rel: string): string | undefined {
	try {
		return fs.readFileSync(path.join(store.runDir(run.id), rel), 'utf8');
	} catch {
		return undefined;
	}
}

/** A run's result for the model: status, summary, tool messages and, when it failed, the end of its log. */
export function runAttachment(store: RunStore, run: RunRecord): string {
	const lines = [`${KIND_LABEL[run.kind]} run ${run.id}: ${run.status}`, `Summary: ${run.summary}`];
	if (new Staleness(store).isStale(run)) {
		lines.push('The design or settings changed after this run. These results may be out of date.');
	}
	if (run.diagnostics.errors || run.diagnostics.warnings) {
		lines.push(`${run.diagnostics.errors} errors, ${run.diagnostics.warnings} warnings`);
	}
	try {
		const msgs = JSON.parse(readRunFile(store, run, 'logs/diagnostics.json') ?? '[]') as { tool: string; severity: string; message: string; file?: string; line?: number; code?: string }[];
		lines.push(...msgs.slice(0, 25).map(m => `- ${m.severity}${m.code ? ` ${m.code}` : ''} (${m.tool})${m.file ? ` ${m.file}${m.line ? `:${m.line}` : ''}` : ''}: ${m.message.split('\n')[0]}`));
		if (msgs.length > 25) {
			lines.push(`- (+${msgs.length - 25} more)`);
		}
	} catch {
		// no tool messages
	}
	if (run.kind === 'pnr' && run.metrics) {
		const { platform, scenario, floorplan, stages } = run.metrics;
		lines.push('Physical run metrics (missing values are unknown): ' + JSON.stringify({ platform, scenario, floorplan, stages }).slice(0, 4000));
	}
	if (run.kind === 'synth' && run.metrics) {
		const mapped = (run.metrics.mapped ?? run.metrics.generic) as { cellsByType?: Record<string, number> } | undefined;
		const cells = Object.entries(mapped?.cellsByType ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 15);
		if (cells.length) {
			lines.push(`Cells by type: ${cells.map(([c, k]) => `${c} ${k}`).join(', ')}`);
		}
	}
	let text = lines.join('\n');
	if (run.status === 'failed' || run.status === 'error') {
		const log = run.outputs.find(o => /^logs\/.*\.log$/.test(o.path));
		const tail = log && readRunFile(store, run, log.path);
		if (tail) {
			text += `\n\nEnd of ${path.basename(log.path)}:\n${clip(tail.trim(), 2000, 'tail')}`;
		}
	}
	return text;
}

/** Timing facts (verdicts, clock, fmax, worst paths) cut to stay well inside a small model's context. */
export const TIMING_CHARS = 7000;

/**
 * The latest timing results, from the timing_paths.json files the Timing tab reads: signoff facts first, short
 * post-synthesis facts next to them (or in full when there is no signoff yet). Older runs without the JSON fall
 * back to the P&R summary and an excerpt of the OpenSTA text report, else the synthesis summary.
 */
export function timingAttachment(store: RunStore): (Attachment & { violated?: ('setup' | 'hold')[]; unchecked?: string }) | undefined {
	const sources = timingRuns(store).flatMap(s => {
		try {
			return [{ ...s, model: parseTiming(fs.readFileSync(s.file, 'utf8')) }];
		} catch {
			return [];
		}
	});
	const signoff = sources.find(s => s.id === 'signoff');
	const synth = sources.find(s => s.id === 'synth');
	const main = signoff ?? synth;
	if (main) {
		const ms = main.model.summary;
		if (ms.wns === undefined && ms.holdWs === undefined) {
			// Nothing was timed: small models then invent a verdict and an fmax, so Flip answers this itself.
			return {
				label: `Timing (${main.run.id})`, text: '',
				unchecked: `OpenSTA timed no paths in the ${main.label.toLowerCase()} run ${main.run.id}: ${ms.periodNs === undefined ? 'no clock is constrained' : `clock ${ms.clock ?? '?'} constrains no path`}, so timing is not checked yet: it is neither met nor violated, and there is no slack or fmax. Add \`create_clock\` for the clock port (and \`set_input_delay\` / \`set_output_delay\` for the other ports) to the SDC file, run **Synthesis** again and ask me again. \`/sdc\` writes these constraints for you.`,
			};
		}
		const stale = new Staleness(store).isStale(main.run) ? '\nNote: the design or settings changed after this run, so these results may be out of date.' : '';
		const parts = [`## ${main.label} timing (${main.id === 'signoff' ? 'place and route' : 'synthesis'} run ${main.run.id}; ${main.detail.toLowerCase()})${stale}`, timingFacts(main.model, { source: main.label.toLowerCase() })];
		const ss = synth?.model.summary;
		if (signoff && ss) {
			// One line, worded so that it cannot be taken for a signoff verdict.
			const v = (x: number | undefined) => x === undefined ? 'no data' : `${x < 0 ? '' : '+'}${x.toFixed(3)} ns`;
			parts.push(`For comparison, post-synthesis estimate (ideal clocks, no wires): worst setup slack ${v(ss.wns)}, worst hold slack ${v(ss.holdWs)}${ss.fmaxMhz !== undefined ? `, fmax ${+ss.fmaxMhz.toFixed(1)} MHz` : ''}.`);
		} else if (!signoff) {
			parts.push('There is no place and route run with signoff timing yet: these are estimates without wires. Run Place & Route for signoff timing.');
		}
		return { label: `Timing (${main.run.id})`, text: clip(parts.join('\n\n'), TIMING_CHARS), violated: violatedChecks(main.model) };
	}
	const pnr = latestPnr(store);
	if (pnr) {
		const rpt = pnr.outputs.map(o => o.path).sort((a, b) => Number(!/finish\.rpt$/.test(a)) - Number(!/finish\.rpt$/.test(b))).find(p => /\.rpt$/.test(p));
		const report = rpt && readRunFile(store, pnr, rpt);
		const detail = runDetail(pnr);
		return {
			label: `Timing (${pnr.id})`,
			text: [`Place & route run ${pnr.id}: ${pnr.status} — ${pnr.summary}${detail ? ` (${detail})` : ''}`, report && attachment(`OpenSTA report ${path.basename(rpt!)} (excerpt)`, timingExcerpt(report))].filter(Boolean).join('\n\n'),
		};
	}
	const run = store.latest('synth');
	return run && { label: `Synthesis (${run.id})`, text: `${runAttachment(store, run)}\n(No place and route run yet, so there is no static timing report. Run Place & Route for real slack numbers.)` };
}

export function diagnosticsAttachment(doc: vscode.TextDocument): Attachment | undefined {
	const diags = diagnosticsOf(doc.uri);
	return diags.length ? { label: `${diags.length} problem${diags.length === 1 ? '' : 's'}`, text: `### Problems in ${fileLabel(doc)}\n${formatDiagnostics(diags)}` } : undefined;
}

/**
 * The latest physical verification for /signoff: every check with its rules, the place and route result and the one
 * timing corner, so the model never has to guess what was checked.
 */
export function signoffAttachment(store: RunStore): Attachment | undefined {
	const run = store.latest('verify');
	if (!run) {
		return undefined;
	}
	const checks = (run.metrics?.checks ?? []) as VerifyResult[];
	const stale = new Staleness(store).isStale(run) ? ' Note: the design or settings changed after this run, so these results may be out of date.' : '';
	const lines = [`## Physical verification run ${run.id}: ${run.status}${run.metrics?.platform ? ` (platform ${run.metrics.platform})` : ''}.${stale}`];
	for (const c of checks) {
		lines.push(`- ${c.name} (${c.engine}): ${c.status.toUpperCase()}: ${c.summary}`);
		for (const d of (c.details ?? []).slice(0, 12)) {
			lines.push(`  - rule ${d.rule}${d.description && d.description !== d.rule ? ` (${d.description})` : ''}: ${d.count} marker${d.count === 1 ? '' : 's'}`);
		}
	}
	const pnr = latestPnr(store);
	if (pnr) {
		lines.push(`Place & route run ${pnr.id}: ${pnr.status} — ${pnr.summary}`);
	}
	const liberty = store.latest('synth')?.metrics?.liberty as string | undefined;
	const corner = cornerOf(liberty);
	lines.push(corner
		? `Timing corner: only ${corner} was analysed (${liberty}). No slow or fast corner was checked.`
		: 'Timing corner: one liberty corner was analysed; no slow or fast corner was checked.');
	lines.push('The DRC and LVS decks are the open-source platform decks: a clean result is not a foundry signoff.');
	return { label: `Physical verification (${run.id})`, text: clip(lines.join('\n'), TIMING_CHARS) };
}
