/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — message protocol between the extension (src/cockpit.ts) and the cockpit
 *  webview (media/cockpit.js). Types only: the webview is plain JavaScript and follows this file.
 *--------------------------------------------------------------------------------------------*/

import type { TimingModel } from './timing';

export type CockpitTab = 'overview' | 'sim' | 'synth' | 'timing' | 'shells' | 'impl' | 'signoff' | 'export';
export type ShellKind = 'dc' | 'icc2' | 'pt';
export type StepKind = 'lint' | 'sim' | 'synth' | 'equiv' | 'pnr' | 'verify' | 'formal';
export type RunStatus = 'running' | 'passed' | 'failed' | 'inconclusive' | 'error' | 'cancelled';
export type PnrStageName = 'floorplan' | 'pdn' | 'place' | 'cts' | 'route' | 'finish';

/** The latest run of one kind, as the cards and tables show it. */
export interface RunSummary {
	id: string;
	status: RunStatus;
	summary: string;
	/** ISO timestamp */
	startedAt: string;
	durationMs?: number;
	/** inputs changed since the run */
	stale: boolean;
	notes: string[];
}

export interface ToolState {
	/** yosys, iverilog, vvp, verilator, openroad, klayout (Python module), klayoutApp (batch binary for DRC/LVS decks), magic, netgen, orfs, docker */
	name: string;
	mode: 'native' | 'wasm' | 'unavailable';
	version: string;
	detail: string;
}

export interface ShellState {
	/** the engine (yosys for dc, openroad for icc2/pt) is installed natively */
	available: boolean;
	detail: string;
	status: 'stopped' | 'starting' | 'ready' | 'busy';
	/** e.g. "dc_shell> " */
	prompt: string;
}

export interface VerifyCheck {
	/** e.g. "DRC", "LVS", "Antenna", "Router DRC" */
	name: string;
	/** e.g. "KLayout (FreePDK45.lydrc)", "Magic + sky130A", "Netgen", "TritonRoute" */
	engine: string;
	status: 'passed' | 'failed' | 'unavailable' | 'error' | 'not run';
	summary: string;
	/** violations per rule / category (DRC) or per mismatch kind (LVS) */
	details?: { rule: string; count: number; description?: string }[];
	/** absolute path of the report / marker database, openable with { type: 'openPath' } */
	report?: string;
}

/** One static timing analysis the Timing tab can show (times in ns, see src/timing.ts). */
export interface TimingSource extends TimingModel {
	/** 'synth': post-synthesis netlist, ideal clocks, no wires; 'signoff': after place and route with extracted parasitics */
	id: 'synth' | 'signoff';
	label: string;
	detail: string;
	runId: string;
	/** ISO timestamp of the run */
	startedAt: string;
	durationMs?: number;
	stale: boolean;
}

export interface CockpitState {
	hasProject: boolean;
	project?: {
		name: string;
		top: string;
		/** absolute project folder */
		root: string;
		/** module names declared in the RTL sources (top-module choices) */
		modules: string[];
		/** platforms bundled with the extension, e.g. ['nangate45', 'sky130hd'] */
		platforms: string[];
		/** silicon.json as written (see ProjectConfig in src/project.ts); the forms edit it through 'saveConfig' */
		config: Record<string, any>;
		/** period of the first create_clock in the SDC files, ns */
		clockPeriodNs?: number;
		/** project-relative */
		rtlFiles: string[];
		tbFiles: string[];
		sdcFiles: string[];
		/** routing layers of the platform, bottom to top (choices for min/max routing layer) */
		routingLayers: string[];
		/** clock buffer cells of the platform (choices for the CTS buffer) */
		ctsBuffers: string[];
	};
	tools: ToolState[];
	/** the job that is running now, if any */
	running?: { kind: StepKind; title: string; startedAt: string };
	/** last lines of the job output (newest last); 'log' messages append to it */
	log: string[];
	runs: Partial<Record<StepKind, RunSummary>>;
	sim?: {
		/** what the testbench printed ($display/$monitor lines), simulator chatter removed */
		lines: string[];
		endTime?: string;
		hasWaveform: boolean;
		/** comparison with testbench.expectedOutput (golden output) */
		golden?: { file: string; matched: boolean; expected: number; compared: number; firstDifference?: { line: number; expected: string; actual: string } };
	};
	synth?: {
		platform?: string;
		liberty?: string;
		cells?: number;
		area?: number;
		sequentialArea?: number;
		genericCells?: number;
		wires?: number;
		rtlCells?: number;
		cellTypes: { type: string; count: number; area?: number }[];
		flatten: boolean;
		abc: boolean;
		abcGoal: 'timing' | 'area';
	};
	pnr?: {
		id: string;
		scenario?: string;
		/** 'builtin' (Silicon Studio's OpenROAD stage scripts) or 'orfs' (OpenROAD-flow-scripts) */
		engine: string;
		stages: { stage: PnrStageName; label: string; status: 'passed' | 'failed' | 'reused' | 'not run'; headline: string; hasCheckpoint: boolean }[];
		/** layout snapshots; src is a webview URI */
		images: { stage: PnrStageName; label: string; src: string }[];
		/** absolute paths when written */
		gds?: string;
		oas?: string;
	};
	signoff?: {
		timing?: { periodNs?: number; setupWsNs?: number; setupTnsNs?: number; holdWsNs?: number; holdTnsNs?: number; setupViolations?: number; holdViolations?: number; fmaxMhz?: number; clockSkewNs?: number };
		power?: { totalMw?: number; internalMw?: number; switchingMw?: number; leakageMw?: number; vcd?: { totalMw?: number; internalMw?: number; switchingMw?: number; leakageMw?: number; source: string } };
		irDrop?: { supplyV?: number; vddWorstMv?: number; vddAvgMv?: number; vddWorstPct?: number; vssWorstMv?: number };
		area?: { dieWidthUm?: number; dieHeightUm?: number; dieAreaUm2?: number; coreAreaUm2?: number; cellAreaUm2?: number; utilizationPct?: number; instances?: number };
		routing?: { drc?: number; antenna?: number; wirelengthUm?: number; vias?: number };
		/** absolute paths of report files (finish.rpt, 6_final_timing.html, ir drop report, ...) */
		reports: { label: string; path: string }[];
	};
	verify?: { id: string; status: RunStatus; summary: string; checks: VerifyCheck[] };
	/** latest formal verification run (metrics.formal of src/flows.ts) */
	formal?: {
		id: string;
		status: RunStatus;
		summary: string;
		/** proven, failed (counterexample), bounded (no counterexample within depth, not proven), none (no assertions), error */
		result: 'proven' | 'failed' | 'bounded' | 'none' | 'error';
		mode: 'prove' | 'bmc';
		depth: number;
		top: string;
		/** proven: induction length k; failed: cycle of the failure; bounded: cycles checked */
		steps?: number;
		assertions: number;
		/** failing assertions; path is absolute (project file, or the run snapshot when the file is gone) */
		failed: { file?: string; line?: number; expr?: string; path?: string }[];
		hasCex: boolean;
	};
	/** static timing results, post-synthesis first; absent when no run wrote timing_paths.json */
	timing?: { sources: TimingSource[] };
	shells: Record<ShellKind, ShellState>;
	/** absolute paths the shell command builders fill in (Tcl-brace them: {path}) */
	shellContext: {
		root: string;
		top: string;
		platform?: string;
		rtlFiles: string[];
		sdcFiles: string[];
		/** gate-level netlist of the latest passed synthesis */
		netlist?: string;
		/** signoff outputs of the latest finished place and route */
		final?: { v?: string; sdc?: string; spef?: string; odb?: string; def?: string };
		exportsDir: string;
	};
	physicalEngines: { id: 'auto' | 'builtin' | 'orfs'; label: string; available: boolean; detail: string }[];
}

/** extension -> webview */
export type ToWebview =
	| { type: 'state'; state: CockpitState }
	| { type: 'log'; lines: string[] }
	| { type: 'shell.result'; shell: ShellKind; id: string; command: string; output: string; ok: boolean; durationMs: number }
	| { type: 'shell.status'; shell: ShellKind; status: ShellState['status']; detail?: string }
	| { type: 'tab'; tab: CockpitTab; shell?: ShellKind }
	| { type: 'error'; message: string }
	| { type: 'toast'; message: string };

/** What a cockpit button can open (mapped to Silicon Studio commands by the extension). */
export type OpenTarget =
	| 'waveform' | 'schematic-gate' | 'schematic-logic' | 'schematic-rtl' | 'netlist' | 'synthReport' | 'equivLog'
	| 'physicalReport' | 'layout' | 'openroadGui' | 'revealGds' | 'config' | 'runLog' | 'sdc' | 'engineStatus' | 'compareRuns' | 'runHistory'
	| 'newProject' | 'openFolder' | 'setupTools';

/** webview -> extension */
export type FromWebview =
	| { type: 'ready' }
	| { type: 'run'; step: 'lint' | 'sim' | 'synth' | 'equiv' | 'formal' | 'flow' | 'verify' | 'export' }
	| { type: 'pnr'; action: 'run' | 'runTo' | 'resume' | 'explore'; stage?: PnrStageName }
	| { type: 'cancel' }
	/** Deep-merges into silicon.json: objects merge, arrays and scalars replace, null deletes the key. */
	| { type: 'saveConfig'; patch: Record<string, any>; then?: FromWebview }
	| { type: 'open'; target: OpenTarget; stage?: PnrStageName; runId?: string }
	/** absolute path inside the project folder (or a run of it); text files open at line (1-based) when given */
	| { type: 'openPath'; path: string; line?: number }
	/** asks Flip to write formal properties for the formal top (siliconStudio.ai.ask with /assert) */
	| { type: 'formal.ask' }
	/** writes the last simulation's output as testbench.expectedOutput (creating tb/<tb top>.expected when unset) */
	| { type: 'acceptGolden' }
	| { type: 'setClockPeriod'; periodNs: number }
	| { type: 'shell'; action: 'start' | 'stop' | 'restart'; shell: ShellKind }
	| { type: 'shell.exec'; shell: ShellKind; id: string; command: string }
	/** saves commands as a Tcl script in the project (scripts/<shell>_session.tcl) and opens it */
	| { type: 'shell.save'; shell: ShellKind; commands: string[] }
	/** Timing tab: a path of sources[source].setup|hold[index], opened in the netlist or sent to Flip with its stage table */
	| { type: 'timing.reveal'; source: TimingSource['id']; instance: string }
	| { type: 'timing.ask'; source: TimingSource['id']; kind: 'setup' | 'hold'; index: number };
