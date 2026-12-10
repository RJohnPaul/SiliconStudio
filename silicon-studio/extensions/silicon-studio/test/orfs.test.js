// Run from the extension root after compiling (npm run gulp compile-extension:silicon-studio): node test/orfs.test.js
// Self-check for src/orfs.ts: the generated config.mk and make command lines, and, when an OpenROAD-flow-scripts
// checkout exists ($ORFS_FLOW_DIR, else <repo>/../.tools/src/OpenROAD-flow-scripts/flow), the Johnson counter
// netlist taken through every stage with GNU make and imported under Silicon Studio's names.
// Tools: $OPENROAD (else <repo>/../.tools/bin/openroad), $YOSYS, $GMAKE, $ORFS_PYTHON (else <repo>/../.tools/pyenv) or PATH.
'use strict';
const assert = require('assert');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ext = fs.realpathSync(path.join(__dirname, '..'));
const { orfsConfigMk, orfsPlan, importOrfsResults, detectOrfs, ORFS_STAGE_TARGETS, ORFS_DOCKER_FLOW_DIR } = require(path.join(ext, 'out', 'orfs'));
const tools = path.resolve(ext, '../../../.tools');

// The netlist Silicon Studio's synthesis writes for the Johnson counter on nangate45.
const NETLIST = `module johnson_counter(clk, rst, q);
  input clk;
  wire clk;
  input rst;
  wire rst;
  output [3:0] q;
  wire [3:0] q;
  wire _0_;
  wire _1_;
  wire _2_;
  wire _3_;
  wire _4_;
  INV_X1 _5_ (.A(rst), .ZN(_1_));
  DFFR_X1 _6_ (.CK(clk), .D(_0_), .Q(q[0]), .QN(_2_), .RN(_1_));
  DFFR_X1 _7_ (.CK(clk), .D(q[0]), .Q(q[1]), .QN(_3_), .RN(_1_));
  DFFR_X1 _8_ (.CK(clk), .D(q[1]), .Q(q[2]), .QN(_4_), .RN(_1_));
  DFFR_X1 _9_ (.CK(clk), .D(q[2]), .Q(q[3]), .QN(_0_), .RN(_1_));
endmodule
`;
const SDC = `create_clock -name clk -period 10 [get_ports clk]
set_input_delay 2 -clock clk [get_ports rst]
set_output_delay 2 -clock clk [get_ports q]
`;

// --- config.mk: every value lands as an override (the platform config.mk is read after it) -------------------
const mk = orfsConfigMk({
	design: 'top', platform: 'nangate45', netlist: '/w/netlist.v', sdc: ['/w/top.sdc'],
	floorplan: { dieArea: [0, 0, 30, 30], coreMargin: 3, placeDensity: 0.6, pinConstraints: [{ side: 'left', pins: ['clk', 'rst'] }, { side: 'right', pins: ['q[0]', 'q[1]'] }] },
	maxRoutingLayer: 'metal6', extra: { PLACE_PINS_ARGS: '-min_distance 2' },
});
assert.deepStrictEqual(mk.split('\n').filter(l => l && !l.startsWith('#')), [
	'override export DESIGN_NAME = top',
	'override export PLATFORM = nangate45',
	'override export SYNTH_NETLIST_FILES = /w/netlist.v',
	'override export SDC_FILE = /w/top.sdc',
	'override export DIE_AREA = 0 0 30 30',
	'override export CORE_AREA = 3 3 27 27',
	'override export PLACE_DENSITY = 0.6',
	'override export MAX_ROUTING_LAYER = metal6',
	'define SILICON_IO_CONSTRAINTS',
	'set_io_pin_constraint -region left:* -pin_names {clk rst}',
	'set_io_pin_constraint -region right:* -pin_names {q[0] q[1]}',
	'endef',
	'ifneq ($(file <$(dir $(DESIGN_CONFIG))orfs_io_constraints.tcl),$(SILICON_IO_CONSTRAINTS))',
	'$(file >$(dir $(DESIGN_CONFIG))orfs_io_constraints.tcl,$(SILICON_IO_CONSTRAINTS))',
	'endif',
	'override export IO_CONSTRAINTS = $(dir $(DESIGN_CONFIG))orfs_io_constraints.tcl',
	'define SILICON_PRE_FINAL_REPORT_TCL',
	'proc ::ord::openroad_gui_compiled {} { return 0 }',
	'endef',
	'ifneq ($(file <$(dir $(DESIGN_CONFIG))orfs_no_gui_images.tcl),$(SILICON_PRE_FINAL_REPORT_TCL))',
	'$(file >$(dir $(DESIGN_CONFIG))orfs_no_gui_images.tcl,$(SILICON_PRE_FINAL_REPORT_TCL))',
	'endif',
	'override export PRE_FINAL_REPORT_TCL = $(dir $(DESIGN_CONFIG))orfs_no_gui_images.tcl',
	'override export PLACE_PINS_ARGS = -min_distance 2',
]);
const base = { design: 'top', platform: 'nangate45', verilog: ['/w/a.v', '/w/b.v'], sdc: ['/w/top.sdc'], floorplan: { utilization: 30 } };
assert.deepStrictEqual(orfsConfigMk(base).split('\n').filter(l => /FILES|CORE_/.test(l)), [
	'override export VERILOG_FILES = /w/a.v /w/b.v', 'override export CORE_UTILIZATION = 30', 'override export CORE_ASPECT_RATIO = 1', 'override export CORE_MARGIN = 2',
]);
for (const [change, message] of [
	[{ verilog: ['/w/$(shell touch x).v'] }, /contains a character make cannot take literally/],
	[{ verilog: ['/w/a b.v'] }, /without whitespace/],
	[{ verilog: ['rel/a.v'] }, /must be an absolute path/],
	[{ verilog: [] }, /give a netlist or Verilog files/],
	[{ sdc: ['/w/a.sdc', '/w/b.sdc'] }, /exactly one SDC file/],
	[{ design: 'a-b' }, /plain Verilog module name/],
	[{ floorplan: {} }, /needs utilization or dieArea/],
	[{ floorplan: { dieArea: [0, 0, 10] } }, /dieArea must be \[x0, y0, x1, y1\]/],
	[{ floorplan: { utilization: NaN } }, /utilization must be a finite number/],
	[{ floorplan: { utilization: 30, pinConstraints: [{ side: 'left', pins: ['a;b'] }] } }, /make cannot take literally/],
	[{ floorplan: { utilization: 30, pinConstraints: [{ side: 'middle', pins: ['a'] }] } }, /need a side/],
	[{ minRoutingLayer: 'metal2 metal3' }, /without whitespace/],
	[{ extra: { lower: 'x' } }, /not an ORFS variable name/],
	...['a#b', 'a`b`', 'a\\b', 'a\nb', '$(X)'].map(v => [{ extra: { X: v } }, /make cannot take literally/]),
]) {
	assert.throws(() => orfsConfigMk({ ...base, ...change }), message, JSON.stringify(change));
}

// --- command lines: spawned without a shell ------------------------------------------------------------------
assert.deepStrictEqual(orfsPlan({ flowDir: '/orfs/flow', mode: 'local', workDir: '/w/orfs', configMkPath: '/w/config.mk', targets: ['place'], openroad: '/t/openroad', yosys: '/t/yosys', python: '/t/python3', threads: 4 }), {
	cwd: '/w/orfs', command: 'gmake', env: {}, configMk: '/w/config.mk', workDir: '/w/orfs',
	args: ['-C', '/orfs/flow', 'DESIGN_CONFIG=/w/config.mk', 'WORK_HOME=/w/orfs', 'NUM_CORES=4', 'OPENROAD_EXE=/t/openroad', 'YOSYS_EXE=/t/yosys', 'PYTHON_EXE=/t/python3', 'place'],
});
const docker = orfsPlan({ flowDir: ORFS_DOCKER_FLOW_DIR, mode: 'docker', image: 'openroad/orfs:v3', workDir: '/w/orfs', configMkPath: '/w/cfg/config.mk', mounts: ['/w/inputs', '/w/orfs'], targets: ['route', 'do-finish'] });
assert.deepStrictEqual([docker.command, ...docker.args], [
	'docker', 'run', '--rm', ...(process.getuid ? ['-u', `${process.getuid()}:${process.getgid()}`] : []),
	'-v', '/w/orfs:/w/orfs', '-v', '/w/cfg:/w/cfg', '-v', '/w/inputs:/w/inputs', 'openroad/orfs:v3',
	'make', '-C', '/OpenROAD-flow-scripts/flow', 'DESIGN_CONFIG=/w/cfg/config.mk', 'WORK_HOME=/w/orfs', 'route', 'do-finish',
]);
assert.throws(() => orfsPlan({ flowDir: '/f', mode: 'local', workDir: '/w/my work', configMkPath: '/w/c.mk', targets: ['place'] }), /without whitespace/);
assert.throws(() => orfsPlan({ flowDir: '/f', mode: 'local', workDir: '/w', configMkPath: '/w/c.mk', targets: ['place'], openroad: '/$(x)/openroad' }), /make cannot take literally/);
assert.strictEqual(detectOrfs(ext).ok, false);

// --- end to end: the Johnson netlist through every stage --------------------------------------------------------
const which = name => [...(process.env.PATH ?? '').split(path.delimiter), '/opt/homebrew/bin', '/usr/local/bin'].map(d => path.join(d, name)).find(f => fs.existsSync(f));
const flowDir = process.env.ORFS_FLOW_DIR || path.join(tools, 'src', 'OpenROAD-flow-scripts', 'flow');
const exe = {
	openroad: process.env.OPENROAD || [path.join(tools, 'bin', 'openroad')].find(f => fs.existsSync(f)) || which('openroad'),
	yosys: process.env.YOSYS || which('yosys'),
	gmake: process.env.GMAKE || which('gmake'),
	python: process.env.ORFS_PYTHON || [path.join(tools, 'pyenv', 'bin', 'python3')].find(f => fs.existsSync(f)) || which('python3'),
};
const orfs = detectOrfs(flowDir);
const missing = Object.entries(exe).filter(([, v]) => !v).map(([k]) => k);
if (!orfs.ok || missing.length) {
	console.log(`orfs.test.js: unit checks passed; end-to-end skipped (${orfs.ok ? `missing ${missing.join(', ')}` : orfs.detail})`);
	process.exit(0);
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orfs-'));
fs.writeFileSync(path.join(dir, 'johnson_counter.v'), NETLIST);
fs.writeFileSync(path.join(dir, 'johnson_counter.sdc'), SDC);
const configMkPath = path.join(dir, 'config.mk');
fs.writeFileSync(configMkPath, orfsConfigMk({
	design: 'johnson_counter', platform: 'nangate45', netlist: path.join(dir, 'johnson_counter.v'), sdc: [path.join(dir, 'johnson_counter.sdc')],
	floorplan: { utilization: 30, aspectRatio: 1, coreMargin: 2, placeDensity: 0.6, pinConstraints: [{ side: 'left', pins: ['clk', 'rst'] }, { side: 'right', pins: ['q[0]', 'q[1]', 'q[2]', 'q[3]'] }] },
	// ORFS's nangate45 strap pitches do not fit a 12 um core; Silicon Studio's copy scales them down
	extra: { PDN_TCL: path.join(ext, 'platforms', 'nangate45', 'grid_strategy-M1-M4-M7.tcl') },
}));
const workDir = path.join(dir, 'orfs');
fs.mkdirSync(workDir);
const results = path.join(workDir, 'results', 'nangate45', 'johnson_counter', 'base');
const seconds = {};
let floorplanTime;
for (const [stage, targets] of Object.entries(ORFS_STAGE_TARGETS)) {
	const plan = orfsPlan({ flowDir, mode: 'local', makeCommand: exe.gmake, workDir, configMkPath, targets, openroad: exe.openroad, yosys: exe.yosys, python: exe.python });
	const started = Date.now();
	const r = cp.spawnSync(plan.command, plan.args, { cwd: plan.cwd, env: { ...process.env, ...plan.env }, encoding: 'utf8', maxBuffer: 1 << 28 });
	assert.strictEqual(r.status, 0, `${stage}: ${plan.command} ${plan.args.join(' ')} failed:\n${(r.stdout + r.stderr).slice(-4000)}`);
	seconds[stage] = (Date.now() - started) / 1000;
	floorplanTime ??= fs.statSync(path.join(results, '2_1_floorplan.odb')).mtimeMs;
}
const outDir = path.join(dir, 'pnr');
const reportDir = path.join(outDir, 'reports');
const imported = importOrfsResults({ workDir, platform: 'nangate45', design: 'johnson_counter', outDir, reportDir });
const s = imported.stages;
const pinEdges = Object.fromEntries(fs.readFileSync(path.join(results, '3_2_place_iop.tcl'), 'utf8').split('#Edge: ').slice(1)
	.map(section => [section.split('\n')[0], [...section.matchAll(/-pin_name \{(?<pin>[^}]+)\}/g)].map(m => m.groups.pin).sort()]));
assert.deepStrictEqual({
	netlistReused: fs.readFileSync(path.join(results, '1_2_yosys.v'), 'utf8') === NETLIST,
	// later stages' make runs must not redo the floorplan
	floorplanKept: fs.statSync(path.join(results, '2_1_floorplan.odb')).mtimeMs === floorplanTime,
	checkpoints: Object.keys(imported.checkpoints).sort(),
	copied: Object.keys(imported.checkpoints).every(f => fs.existsSync(path.join(outDir, f))),
	stages: Object.keys(s),
	metricFiles: Object.keys(s).every(st => JSON.stringify(JSON.parse(fs.readFileSync(path.join(reportDir, `${st}.metrics.json`), 'utf8'))) === JSON.stringify(s[st])),
	orfsReports: fs.readdirSync(reportDir).includes('orfs_5_route_drc.rpt') && fs.readdirSync(reportDir).includes('orfs_6_report.json'),
	pinEdges: { LEFT: pinEdges.LEFT, RIGHT: pinEdges.RIGHT },
	die: s.floorplan.die_width_um > 0 && s.floorplan.die_area_um2 > 0 && s.floorplan.utilization_pct > 0,
	drc: s.route.drc_violations,
	routed: s.route.wirelength_um > 0,
	timingMet: s.finish.setup_ws_ns > 0 && s.finish.hold_ws_ns > 0 && s.finish.fmax_mhz > 100,
	violations: [s.finish.setup_violations, s.finish.hold_violations],
	power: s.finish.power_total_mw > 0,
}, {
	netlistReused: true,
	floorplanKept: true,
	checkpoints: ['2_floorplan.odb', '3_pdn.odb', '4_place.odb', '5_cts.odb', '6_final.def', '6_final.odb', '6_final.sdc', '6_final.spef', '6_final.v', '6_route.odb'],
	copied: true,
	stages: ['floorplan', 'pdn', 'place', 'cts', 'route', 'finish'],
	metricFiles: true,
	orfsReports: true,
	pinEdges: { LEFT: ['clk', 'rst'], RIGHT: ['q[0]', 'q[1]', 'q[2]', 'q[3]'] },
	die: true,
	drc: 0,
	routed: true,
	timingMet: true,
	violations: [0, 0],
	power: true,
});

// The final DEF merges into GDSII with Silicon Studio's KLayout-module script, as after the built-in flow.
if (cp.spawnSync(exe.python, ['-c', 'import klayout.db'], { encoding: 'utf8' }).status === 0) {
	const gds = path.join(outDir, '6_final.gds');
	const r = cp.spawnSync(exe.python, [path.join(ext, 'flow', 'def2gds.py'), '--platform-tcl-json', path.join(ext, 'platforms', 'nangate45', 'platform.json'), '--def', path.join(outDir, '6_final.def'), '--out', gds, '--top', 'johnson_counter'], { encoding: 'utf8' });
	assert.ok(r.status === 0 && fs.statSync(gds).size > 0, `def2gds.py failed:\n${r.stdout}${r.stderr}`);
}
const f = (v, d = 3) => typeof v === 'number' ? v.toFixed(d) : String(v);
console.log(`orfs.test.js: passed (ORFS ${orfs.version?.slice(0, 7) ?? 'unknown'}; die ${f(s.floorplan.die_width_um)}x${f(s.floorplan.die_height_um)} um, util ${f(s.finish.utilization_pct, 1)}%, ` +
	`${s.route.drc_violations} DRC, setup slack ${f(s.finish.setup_ws_ns)} ns, hold slack ${f(s.finish.hold_ws_ns)} ns, ${f(s.finish.power_total_mw, 5)} mW; ` +
	`make seconds ${Object.entries(seconds).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')})`);
fs.rmSync(dir, { recursive: true, force: true });
