/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — OpenROAD-flow-scripts (ORFS) as the implementation engine: the design config.mk,
 *  the make command line (native GNU make or the openroad/orfs Docker image), and the import of ORFS
 *  checkpoints, metrics and reports under Silicon Studio's stage names (flows.ts PNR_CHECKPOINT).
 *  Written against ORFS commit bf3f9b3 (flow/Makefile, flow/scripts/variables.mk, BSD-3-Clause).
 *  No 'vscode' import: usable from tests and other tools.
 *--------------------------------------------------------------------------------------------*/

import * as fs from 'fs';
import * as path from 'path';

type Stage = 'floorplan' | 'pdn' | 'place' | 'cts' | 'route' | 'finish';
type Metrics = Record<string, number | null>;

/** A make invocation that runs ORFS targets, to be spawned without a shell (see engine.exec). */
export interface OrfsRunPlan {
	cwd: string;
	command: string;
	args: string[];
	/** Extra environment, merged over process.env by the caller. */
	env: Record<string, string>;
	/** Absolute path of the design config.mk the run reads. */
	configMk: string;
	/** Absolute WORK_HOME: ORFS writes results/, logs/, reports/ and objects/ under it. */
	workDir: string;
}

/** The ORFS flow directory inside the official image. */
export const ORFS_DOCKER_FLOW_DIR = '/OpenROAD-flow-scripts/flow';
/** Default image, as in ORFS flow/util/docker_shell; pin a tag (openroad/orfs:<version>) for reproducible runs. */
export const ORFS_DOCKER_IMAGE = 'openroad/orfs:latest';

/**
 * The make targets that run each Silicon Studio stage. Each target builds the previous stages it needs,
 * except do-finish (the supported "no dependency check" entry point), so finish runs after route.
 * ORFS's own 'finish' target also merges the GDSII with the KLayout desktop app; do-finish stops before
 * that, add 'gds' (with KLAYOUT_CMD) or merge 6_final.def with flow/def2gds.py.
 */
export const ORFS_STAGE_TARGETS: Record<'floorplan' | 'pdn' | 'place' | 'cts' | 'route' | 'finish', string[]> = {
	floorplan: ['2_1_floorplan'],
	pdn: ['floorplan'],
	place: ['place'],
	cts: ['cts'],
	route: ['route'],
	finish: ['do-finish'],
};

/** ORFS steps (logs/<step>.log and .json) of each stage, in order. */
const STEPS: Record<Stage, string[]> = {
	floorplan: ['2_1_floorplan'],
	pdn: ['2_2_floorplan_macro', '2_3_floorplan_tapcell', '2_4_floorplan_pdn'],
	place: ['3_1_place_gp_skip_io', '3_2_place_iop', '3_3_place_gp', '3_4_place_resized', '3_5_place_dp'],
	cts: ['4_1_cts'],
	route: ['5_1_grt', '5_2_route', '5_3_fillcell'],
	finish: ['6_1_fill', '6_report'],
};

/** ORFS result file -> Silicon Studio checkpoint name, per stage; the first file marks the stage complete. */
const RESULTS: Record<Stage, [string, string][]> = {
	floorplan: [['2_1_floorplan.odb', '2_floorplan.odb']],
	pdn: [['2_floorplan.odb', '3_pdn.odb']],
	place: [['3_place.odb', '4_place.odb']],
	cts: [['4_cts.odb', '5_cts.odb']],
	route: [['5_route.odb', '6_route.odb']],
	finish: ['6_final.odb', '6_final.def', '6_final.v', '6_final.sdc', '6_final.spef', '6_final.gds'].map(f => [f, f]),
};

const UNSAFE = /[$`#;\\\n\r]/;

function literal(value: string | number, what: string): string {
	if (typeof value === 'number' && !Number.isFinite(value)) {
		throw new Error(`ORFS config: ${what} must be a finite number, not ${value}`);
	}
	const text = String(value);
	if (UNSAFE.test(text)) {
		throw new Error(`ORFS config: ${what} "${text}" contains a character make cannot take literally ($ \` # ; \\ or a line break)`);
	}
	return text;
}

function word(value: string, what: string): string {
	if (literal(value, what) === '' || /\s/.test(value)) {
		throw new Error(`ORFS config: ${what} "${value}" must be non-empty without whitespace (make splits values at whitespace)`);
	}
	return value;
}

function file(value: string, what: string): string {
	if (!path.isAbsolute(value)) {
		throw new Error(`ORFS config: ${what} "${value}" must be an absolute path (make runs in the ORFS flow directory)`);
	}
	return word(value, what);
}

function rect(r: number[], what: string): string {
	if (r.length !== 4 || r[2] <= r[0] || r[3] <= r[1]) {
		throw new Error(`ORFS config: ${what} must be [x0, y0, x1, y1] in microns with x1 > x0 and y1 > y0`);
	}
	return r.map((v, i) => literal(v, `${what}[${i}]`)).join(' ');
}

/**
 * The text of an ORFS design config.mk (DESIGN_CONFIG). Every value is checked: make syntax characters
 * ($ ` # ; backslash, line breaks) throw, and paths must be absolute and free of whitespace.
 * `netlist` (a gate-level netlist, e.g. Silicon Studio's equivalence-checked synthesis output) makes ORFS
 * skip its own synthesis (SYNTH_NETLIST_FILES); otherwise ORFS synthesizes `verilog`.
 * The floorplan is fixed by dieArea (coreArea defaults to dieArea inset by coreMargin) or sized by utilization.
 * The text also makes make write two Tcl files next to the config.mk: the IO pin constraints, and a
 * hook that stops the final report from opening the Qt GUI for screenshots.
 */
export function orfsConfigMk(o: {
	design: string; platform: string; netlist?: string; verilog?: string[]; sdc: string[];
	floorplan: {
		utilization?: number; aspectRatio?: number; coreMargin?: number; dieArea?: number[]; coreArea?: number[]; placeDensity?: number;
		pinConstraints?: { side: 'left' | 'right' | 'top' | 'bottom'; pins: string[] }[];
	};
	minRoutingLayer?: string; maxRoutingLayer?: string; extra?: Record<string, string>;
}): string {
	if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(o.design)) {
		throw new Error(`ORFS config: design "${o.design}" must be a plain Verilog module name`);
	}
	if (!o.netlist && !o.verilog?.length) {
		throw new Error('ORFS config: give a netlist or Verilog files');
	}
	if (o.sdc.length !== 1) {
		throw new Error(`ORFS config: ORFS reads exactly one SDC file (SDC_FILE), got ${o.sdc.length}; merge the constraint files into one`);
	}
	const fp = o.floorplan;
	const vars: [string, string | undefined][] = [
		['DESIGN_NAME', o.design],
		['PLATFORM', word(o.platform, 'platform')],
		['SYNTH_NETLIST_FILES', o.netlist && file(o.netlist, 'netlist')],
		['VERILOG_FILES', o.verilog?.map(f => file(f, 'Verilog file')).join(' ')],
		['SDC_FILE', file(o.sdc[0], 'SDC file')],
	];
	// Silicon Studio's core margin default (flows.ts) for both floorplan styles; ORFS's own is 1 um.
	const margin = fp.coreMargin ?? 2;
	if (fp.dieArea) {
		const [x0, y0, x1, y1] = fp.dieArea;
		vars.push(['DIE_AREA', rect(fp.dieArea, 'dieArea')], ['CORE_AREA', rect(fp.coreArea ?? [x0 + margin, y0 + margin, x1 - margin, y1 - margin], 'coreArea')]);
	} else if (fp.utilization !== undefined) {
		vars.push(['CORE_UTILIZATION', literal(fp.utilization, 'utilization')], ['CORE_ASPECT_RATIO', literal(fp.aspectRatio ?? 1, 'aspectRatio')], ['CORE_MARGIN', literal(margin, 'coreMargin')]);
	} else {
		throw new Error('ORFS config: the floorplan needs utilization or dieArea');
	}
	vars.push(
		['PLACE_DENSITY', fp.placeDensity === undefined ? undefined : literal(fp.placeDensity, 'placeDensity')],
		['MIN_ROUTING_LAYER', o.minRoutingLayer && word(o.minRoutingLayer, 'minRoutingLayer')],
		['MAX_ROUTING_LAYER', o.maxRoutingLayer && word(o.maxRoutingLayer, 'maxRoutingLayer')],
	);
	const pins = (fp.pinConstraints ?? []).map(c => {
		if (!['left', 'right', 'top', 'bottom'].includes(c.side) || !c.pins.length) {
			throw new Error('ORFS config: pin constraints need a side (left/right/top/bottom) and pin names');
		}
		const names = c.pins.map(p => {
			if (/[{}]/.test(p)) {
				throw new Error(`ORFS config: pin name "${p}" must not contain braces`);
			}
			return word(p, 'pin name');
		});
		return `set_io_pin_constraint -region ${c.side}:* -pin_names {${names.join(' ')}}`;
	});
	const extra = Object.entries(o.extra ?? {}).map(([k, v]): [string, string] => {
		if (!/^[A-Z_][A-Z0-9_]*$/.test(k)) {
			throw new Error(`ORFS config: "${k}" is not an ORFS variable name`);
		}
		return [k, literal(v, k)];
	});
	const set = ([k, v]: [string, string | undefined]) => v === undefined ? [] : [`override export ${k} = ${v}`];
	// make writes the Tcl file next to the config.mk, only when its text changed: IO_CONSTRAINTS is a
	// floorplan prerequisite, so rewriting it on every make would rerun the whole flow.
	const tclFile = (variable: string, name: string, lines: string[]) => {
		const target = `$(dir $(DESIGN_CONFIG))${name}`;
		return [
			`define SILICON_${variable}`, ...lines, 'endef',
			`ifneq ($(file <${target}),$(SILICON_${variable}))`, `$(file >${target},$(SILICON_${variable}))`, 'endif',
			`override export ${variable} = ${target}`,
		];
	};
	return [
		'# OpenROAD-flow-scripts design configuration, generated by Silicon Studio.',
		'# "override": ORFS includes the platform config.mk after this file, and its plain',
		'# assignments (MIN_ROUTING_LAYER = metal2, ...) would otherwise replace these values.',
		...vars.flatMap(set),
		...(pins.length ? tclFile('IO_CONSTRAINTS', 'orfs_io_constraints.tcl', pins) : []),
		'# The final report screenshots the layout through the Qt GUI when OpenROAD has one; GUI builds without',
		'# Qt\'s "offscreen" plugin (macOS) abort there (GUI-0077), so this hook reports the GUI as absent.',
		...tclFile('PRE_FINAL_REPORT_TCL', 'orfs_no_gui_images.tcl', ['proc ::ord::openroad_gui_compiled {} { return 0 }']),
		...extra.flatMap(set),
		'',
	].join('\n');
}

/**
 * The command that runs `targets` (see ORFS_STAGE_TARGETS) for one design, without a shell.
 * local: GNU make 4.x (macOS /usr/bin/make 3.81 cannot read the ORFS Makefile) in the ORFS checkout `flowDir`,
 * with the given tool paths. docker: the official image, `flowDir` being the flow directory inside it
 * (ORFS_DOCKER_FLOW_DIR); workDir, the config.mk directory and `mounts` (every other input the config.mk
 * names) are bind-mounted at the same paths. Create workDir before spawning.
 */
export function orfsPlan(o: {
	flowDir: string; mode: 'local' | 'docker'; image?: string; makeCommand?: string; workDir: string; configMkPath: string;
	targets: string[]; openroad?: string; yosys?: string; klayout?: string; threads?: number;
	/** PYTHON_EXE; ORFS otherwise takes the first python3 on PATH. */
	python?: string;
	/** docker: further host directories to mount. */
	mounts?: string[];
}): OrfsRunPlan {
	const workDir = word(path.resolve(o.workDir), 'workDir');
	const configMk = word(path.resolve(o.configMkPath), 'configMkPath');
	if (!o.targets.length) {
		throw new Error('ORFS: no make targets');
	}
	const vars = Object.entries({
		DESIGN_CONFIG: configMk, WORK_HOME: workDir, NUM_CORES: o.threads,
		OPENROAD_EXE: o.openroad, YOSYS_EXE: o.yosys, KLAYOUT_CMD: o.klayout, PYTHON_EXE: o.python,
	}).filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== '').map(([k, v]) => `${k}=${literal(v, k)}`);
	const make = ['-C', word(o.flowDir, 'flowDir'), ...vars, ...o.targets.map(t => word(t, 'target'))];
	if (o.mode === 'local') {
		return { cwd: workDir, command: o.makeCommand ?? 'gmake', args: make, env: {}, configMk, workDir };
	}
	// As flow/util/docker_shell: run as the calling user so the results stay owned by them.
	const user = process.getuid && process.getgid ? ['-u', `${process.getuid()}:${process.getgid()}`] : [];
	const mounts = [...new Set([workDir, path.dirname(configMk), ...(o.mounts ?? []).map(m => path.resolve(m))])].flatMap(d => ['-v', `${d}:${d}`]);
	return { cwd: workDir, command: 'docker', args: ['run', '--rm', ...user, ...mounts, o.image ?? ORFS_DOCKER_IMAGE, o.makeCommand ?? 'make', ...make], env: {}, configMk, workDir };
}

/** Whether `flowDir` is an ORFS flow directory, with the checkout's git commit when it has one. */
export function detectOrfs(flowDir: string): { ok: boolean; detail: string; version?: string } {
	const missing = ['Makefile', 'scripts/variables.mk', 'scripts/flow.sh'].filter(f => !fs.existsSync(path.join(flowDir, f)));
	if (missing.length) {
		return { ok: false, detail: `${flowDir} is not an OpenROAD-flow-scripts flow directory (missing ${missing.join(', ')})` };
	}
	return { ok: true, detail: flowDir, version: gitCommit(path.join(flowDir, '..', '.git')) };
}

function gitCommit(git: string): string | undefined {
	try {
		const head = fs.readFileSync(path.join(git, 'HEAD'), 'utf8').trim();
		const ref = /^ref: (?<ref>\S+)$/.exec(head)?.groups?.ref;
		if (!ref) {
			return head;
		}
		if (fs.existsSync(path.join(git, ref))) {
			return fs.readFileSync(path.join(git, ref), 'utf8').trim();
		}
		return fs.readFileSync(path.join(git, 'packed-refs'), 'utf8').split('\n').find(l => l.endsWith(` ${ref}`))?.split(' ')[0];
	} catch {
		return undefined;
	}
}

function num(v: unknown, scale = 1): number | null {
	// STA reports an unconstrained slack as ~1e30; toPrecision drops the binary noise of the unit scaling
	return typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e29 ? Number((v * scale).toPrecision(12)) : null;
}

function readJson(file: string): Record<string, unknown> {
	try {
		return JSON.parse(fs.readFileSync(file, 'utf8'));
	} catch {
		return {};
	}
}

function areaMetrics(m: Record<string, unknown>, p: string): Metrics {
	return {
		die_area_um2: num(m[`${p}__design__die__area`]),
		core_area_um2: num(m[`${p}__design__core__area`]),
		cell_area_um2: num(m[`${p}__design__instance__area`]),
		utilization_pct: num(m[`${p}__design__instance__utilization`], 100),
		instance_count: num(m[`${p}__design__instance__count`]),
	};
}

function timingMetrics(m: Record<string, unknown>, p: string): Metrics {
	const setup = num(m[`${p}__timing__setup__ws`]);
	const hold = num(m[`${p}__timing__hold__ws`]);
	return {
		setup_ws_ns: setup, setup_wns_ns: setup === null ? null : Math.min(setup, 0), setup_tns_ns: num(m[`${p}__timing__setup__tns`]),
		hold_ws_ns: hold, hold_wns_ns: hold === null ? null : Math.min(hold, 0), hold_tns_ns: num(m[`${p}__timing__hold__tns`]),
		setup_violations: num(m[`${p}__timing__drv__setup_violation_count`]),
		hold_violations: num(m[`${p}__timing__drv__hold_violation_count`]),
	};
}

/** Silicon Studio's metric keys (flow/<stage>.tcl write_metrics) from the ORFS metrics of the stage's steps; null when ORFS has no counterpart. */
const METRICS: Record<Stage, (m: Record<string, unknown>) => Metrics> = {
	floorplan: m => ({
		...areaMetrics(m, 'floorplan'), stdcell_count: num(m.floorplan__design__instance__count__stdcell), tapcell_count: null,
		io_pins: num(m.floorplan__design__io), rows: num(m.floorplan__design__rows), blockages: null,
	}),
	// ORFS pdn.tcl does not run check_power_grid
	pdn: () => ({ pdn_shapes: null, power_grid_ok: null }),
	place: m => {
		// legalized HPWL, then the improve_placement change
		const legalized = num(m.detailedplace__dpl__route__wirelength__estimated);
		return {
			...areaMetrics(m, 'detailedplace'), ...timingMetrics(m, 'detailedplace'),
			hpwl_um: legalized === null ? null : legalized + (num(m.detailedplace__dpo__hpwl__delta) ?? 0),
			place_density: null, repair_buffers: null,
		};
	},
	cts: m => ({
		...areaMetrics(m, 'cts'), ...timingMetrics(m, 'cts'),
		clock_skew_setup_ns: num(m.cts__clock__skew__setup), clock_skew_hold_ns: num(m.cts__clock__skew__hold),
		hold_buffers: num(m.cts__design__instance__count__hold_buffer),
	}),
	route: m => ({
		...areaMetrics(m, 'globalroute'), wirelength_um: num(m.detailedroute__route__wirelength), vias: num(m.detailedroute__route__vias),
		grt_overflow: null, drc_violations: num(m.detailedroute__route__drc_errors), antenna_violations: num(m.detailedroute__antenna__violating__nets),
	}),
	finish: m => ({
		...areaMetrics(m, 'finish'), ...timingMetrics(m, 'finish'),
		clock_skew_setup_ns: num(m.finish__clock__skew__setup), fmax_mhz: num(m.finish__timing__fmax, 1e-6),
		power_total_mw: num(m.finish__power__total, 1e3), power_internal_mw: num(m.finish__power__internal__total, 1e3),
		power_switching_mw: num(m.finish__power__switching__total, 1e3), power_leakage_mw: num(m.finish__power__leakage__total, 1e3),
		max_slew_violations: num(m.finish__timing__drv__max_slew), max_cap_violations: num(m.finish__timing__drv__max_cap),
		max_fanout_violations: num(m.finish__timing__drv__max_fanout),
	}),
};

/**
 * Clock sinks and inserted clock buffers from an ORFS CTS log (TritonCTS prints "Total number of sinks: N" and
 * "Created N clock buffers" per clock net; summed), null when the log does not report them. ORFS metrics carry neither.
 */
function ctsCounts(log: string): Metrics {
	const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
	const sum = (pattern: RegExp) => {
		const counts = [...text.matchAll(pattern)].map(m => Number(m.groups?.n));
		return counts.length ? counts.reduce((a, n) => a + n, 0) : null;
	};
	return { clock_sinks: sum(/Total number of sinks: (?<n>\d+)/g), clock_buffers: sum(/Created (?<n>\d+) clock buffers/g) };
}

/** Wall-clock seconds of an ORFS step log (scripts/run_command.py "Elapsed time: [h:]mm:ss.ff"), null without one. */
function elapsed(log: string): number | null {
	const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
	const m = [...text.matchAll(/Elapsed time: (?:(?<h>\d+):)?(?<m>\d+):(?<s>[\d.]+)\[h:\]min:sec/g)].pop()?.groups;
	return m ? Number(m.h ?? 0) * 3600 + Number(m.m) * 60 + Number(m.s) : null;
}

/**
 * Imports an ORFS run (WORK_HOME `workDir`) into Silicon Studio's layout: checkpoints are copied into outDir
 * under Silicon Studio's names (flows.ts PNR_CHECKPOINT) plus the 6_final.def/.v/.sdc/.spef/.gds results,
 * <reportDir>/<stage>.metrics.json is written for every completed stage with Silicon Studio's keys, and ORFS
 * reports and step metrics are copied into reportDir as orfs_<name>. Returns the stage metrics, the
 * checkpoints (Silicon Studio name -> ORFS file) and the ORFS step logs.
 */
export function importOrfsResults(o: { workDir: string; platform: string; design: string; variant?: string; outDir: string; reportDir: string }): { stages: Record<string, Record<string, number | null>>; checkpoints: Record<string, string>; logs: string[] } {
	const sub = path.join(o.platform, o.design, o.variant ?? 'base');
	const [results, logDir, reports] = ['results', 'logs', 'reports'].map(d => path.join(o.workDir, d, sub));
	for (const d of [o.outDir, o.reportDir]) {
		fs.mkdirSync(d, { recursive: true });
	}
	const listing = (dir: string) => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile()).sort() : [];
	const checkpoints: Record<string, string> = {};
	const stages: Record<string, Metrics> = {};
	// The die never changes after the floorplan; ORFS metrics only carry its area.
	const die = /Die BBox:\s*\(\s*(?<x0>[-\d.]+)\s+(?<y0>[-\d.]+)\s*\)\s*\(\s*(?<x1>[-\d.]+)\s+(?<y1>[-\d.]+)\s*\)/.exec(fs.existsSync(path.join(logDir, '2_1_floorplan.log')) ? fs.readFileSync(path.join(logDir, '2_1_floorplan.log'), 'utf8') : '')?.groups;
	const size = die ? { die_width_um: Number(die.x1) - Number(die.x0), die_height_um: Number(die.y1) - Number(die.y0) } : { die_width_um: null, die_height_um: null };
	for (const stage of Object.keys(STEPS) as Stage[]) {
		if (!fs.existsSync(path.join(results, RESULTS[stage][0][0]))) {
			continue;
		}
		for (const [from, to] of RESULTS[stage].filter(([from]) => fs.existsSync(path.join(results, from)))) {
			fs.copyFileSync(path.join(results, from), path.join(o.outDir, to));
			checkpoints[to] = path.join(results, from);
		}
		const raw = Object.assign({}, ...STEPS[stage].map(s => readJson(path.join(logDir, `${s}.json`))));
		const times = STEPS[stage].map(s => elapsed(path.join(logDir, `${s}.log`)));
		const runtime = times.every(t => t === null) ? null : Math.round(times.reduce<number>((a, t) => a + (t ?? 0), 0) * 100) / 100;
		const extra = stage === 'cts' ? ctsCounts(path.join(logDir, '4_1_cts.log')) : {};
		stages[stage] = { ...size, ...METRICS[stage](raw), ...extra, runtime_s: runtime };
		fs.writeFileSync(path.join(o.reportDir, `${stage}.metrics.json`), JSON.stringify(stages[stage], null, 2) + '\n');
	}
	for (const f of listing(reports)) {
		fs.copyFileSync(path.join(reports, f), path.join(o.reportDir, `orfs_${f}`));
	}
	for (const f of listing(logDir).filter(f => f.endsWith('.json'))) {
		fs.copyFileSync(path.join(logDir, f), path.join(o.reportDir, `orfs_${f}`));
	}
	return { stages, checkpoints, logs: listing(logDir).filter(f => f.endsWith('.log')).map(f => path.join(logDir, f)) };
}
