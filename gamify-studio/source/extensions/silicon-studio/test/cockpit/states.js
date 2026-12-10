// Silicon Studio - sample CockpitState messages (src/cockpitProtocol.ts) for test/cockpit/harness.html.
// a: no project; b: the Johnson counter fully run (numbers of a real nangate45 run); c: place and route running;
// d: failures (golden mismatch, negative slack, DRC violations, failed LVS). Images are the PNGs of a real run in
// the project folder given by ?jt=<folder> (default below); the page only needs them for the snapshots.
(() => {
	'use strict';
	const q = new URLSearchParams(location.search);
	const JT = q.get('jt') || '/private/tmp/claude-501/-Users-johnpaul-Desktop-nithishprojj/171e1498-e119-454a-bde0-6bb2fce98890/scratchpad/jt';
	const RUNS = `${JT}/.silicon/runs`;
	const ID = { lint: '20261020T113348-lint-4441', sim: '20261020T113348-sim-31d8', synth: '20261020T113348-synth-be42', equiv: '20261020T113349-equiv-516b', pnr: '20261020T113349-pnr-e80f', verify: '20261020T113356-verify-2c7a' };
	const PNR = `${RUNS}/${ID.pnr}/outputs/pnr`;
	const clone = v => JSON.parse(JSON.stringify(v));
	const ago = s => new Date(Date.now() - s * 1000).toISOString();

	const tools = [
		{ name: 'yosys', mode: 'native', version: '0.70+post', detail: '/opt/homebrew/bin/yosys' },
		{ name: 'iverilog', mode: 'native', version: '13.0', detail: '/opt/homebrew/bin/iverilog' },
		{ name: 'vvp', mode: 'native', version: '13.0', detail: '/opt/homebrew/bin/vvp' },
		{ name: 'verilator', mode: 'native', version: '5.052', detail: '/opt/homebrew/bin/verilator' },
		{ name: 'openroad', mode: 'native', version: '2.0', detail: '~/.tools/bin/openroad' },
		{ name: 'klayout', mode: 'native', version: '0.30.12', detail: 'klayout Python module (~/.tools/pyenv)' },
		{ name: 'klayoutApp', mode: 'unavailable', version: '', detail: 'klayout not found on PATH; DRC uses the Python module' },
		{ name: 'magic', mode: 'unavailable', version: '', detail: 'magic not found on PATH' },
		{ name: 'netgen', mode: 'unavailable', version: '', detail: 'netgen not found on PATH' },
		{ name: 'orfs', mode: 'unavailable', version: '', detail: 'Set siliconStudio.orfs.path to an OpenROAD-flow-scripts checkout' },
		{ name: 'docker', mode: 'native', version: '27.3', detail: '/usr/local/bin/docker' },
	];
	const shells = status => ({
		dc: { available: true, detail: 'yosys 0.70+post', status: status.dc || 'stopped', prompt: 'dc_shell> ' },
		icc2: { available: true, detail: 'openroad 2.0', status: status.icc2 || 'stopped', prompt: 'icc2_shell> ' },
		pt: { available: true, detail: 'openroad 2.0', status: status.pt || 'stopped', prompt: 'pt_shell> ' },
	});
	const physicalEngines = [
		{ id: 'builtin', label: 'Silicon Studio OpenROAD scripts', available: true, detail: 'OpenROAD 2.0' },
		{ id: 'orfs', label: 'OpenROAD-flow-scripts', available: false, detail: 'Set siliconStudio.orfs.path to an OpenROAD-flow-scripts checkout' },
	];

	const config = {
		id: '7594b0a0-5f70-4852-bbc5-1421b3437e48', name: 'johnson_counter', top: 'johnson_counter', sources: ['rtl'],
		testbench: { sources: ['tb/johnson_counter_tb.v'], top: 'johnson_counter_tb', timeoutSeconds: 60, expectedOutput: 'tb/johnson_counter.expected' },
		lint: { engine: 'auto' }, synthesis: { flatten: true, abc: true, abcGoal: 'timing' }, constraints: ['constraints/johnson_counter.sdc'],
		physical: {
			platform: 'nangate45', utilization: 30, aspectRatio: 1, coreMargin: 2,
			scenarios: [
				{ name: 'util30-square', utilization: 30, aspectRatio: 1 },
				{ name: 'util50-wide', utilization: 50, aspectRatio: 0.5, pinConstraints: [{ side: 'left', pins: ['clk', 'rst'] }, { side: 'right', pins: ['q[0]', 'q[1]', 'q[2]', 'q[3]'] }] },
			],
		},
		verification: { drc: true, lvs: true, engine: 'auto' },
	};
	const project = {
		name: 'johnson_counter', top: 'johnson_counter', root: JT, modules: ['johnson_counter'], platforms: ['nangate45', 'sky130hd'], config, clockPeriodNs: 10,
		rtlFiles: ['rtl/johnson_counter.v'], tbFiles: ['tb/johnson_counter_tb.v'], sdcFiles: ['constraints/johnson_counter.sdc'],
		routingLayers: ['metal1', 'metal2', 'metal3', 'metal4', 'metal5', 'metal6', 'metal7', 'metal8', 'metal9', 'metal10'],
		ctsBuffers: ['CLKBUF_X1', 'CLKBUF_X2', 'CLKBUF_X3'],
	};
	const run = (kind, status, summary, secondsAgo, durationMs, notes = []) => ({ id: ID[kind], status, summary, startedAt: ago(secondsAgo), durationMs, stale: false, notes });
	const consoleLines = ['0001', '0011', '0111', '1111', '1110', '1100', '1000', '0000', '0001', '0011'].map((v, i) => `Time=${16000 + i * 10000} | Reset=0 | Q=${v}`);

	const STAGE_LABEL = { floorplan: 'Floorplan', pdn: 'Power grid', place: 'Placement', cts: 'Clock tree', route: 'Routing', finish: 'Extraction & signoff timing' };
	const stages = (headlines, status = {}) => Object.entries(STAGE_LABEL).map(([stage, label]) => ({
		stage, label, status: status[stage] || (headlines[stage] ? 'passed' : 'not run'), headline: headlines[stage] || '', hasCheckpoint: !!headlines[stage],
	}));
	const HEADLINES = { floorplan: '12.53×12.53 µm, 41.8% util', pdn: 'grid connected, 38 shapes', place: '59 µm HPWL, 7.878 ns slack', cts: '-0.000 ns skew, 7.823 ns slack', route: '0 DRC, 72 µm', finish: '7.824 ns slack, 0.008 mW' };
	const IMAGES = [['floorplan', 'floorplan'], ['pdn', 'pdn'], ['place', 'place'], ['place', 'place_congestion'], ['cts', 'cts'], ['route', 'route'], ['route', 'route_clock'], ['route', 'route_congestion'], ['finish', 'finish'], ['finish', 'finish_placement']]
		.map(([stage, f]) => ({ stage, label: `${STAGE_LABEL[stage]}${f === stage ? '' : ` — ${f.slice(stage.length + 1).replace(/_/g, ' ')}`}`, src: `file://${PNR}/images/${f}.png` }));
	const reports = [['Timing, power and area (finish.rpt)', 'finish.rpt'], ['Interactive timing report (HTML)', '6_final_timing.html'], ['IR drop (PDNSim)', 'finish_ir_drop.rpt'],
		['Power with simulation activity', 'finish_power_vcd.rpt'], ['Routing DRC (TritonRoute)', '6_route_drc.rpt'], ['Antenna check', '6_route_antennas.rpt']].map(([label, f]) => ({ label, path: `${PNR}/reports/${f}` }));

	const shellContext = {
		root: JT, top: 'johnson_counter', platform: 'nangate45', rtlFiles: [`${JT}/rtl/johnson_counter.v`], sdcFiles: [`${JT}/constraints/johnson_counter.sdc`],
		netlist: `${RUNS}/${ID.synth}/outputs/netlist.v`,
		final: { v: `${PNR}/6_final.v`, sdc: `${PNR}/6_final.sdc`, spef: `${PNR}/6_final.spef`, odb: `${PNR}/6_final.odb`, def: `${PNR}/6_final.def` },
		exportsDir: `${JT}/exports`,
	};

	const flowLog = [
		'[11:33:48] Lint: verilator --lint-only -Wall rtl/johnson_counter.v',
		'[11:33:48] Lint passed: 0 errors, 0 warnings (verilator + yosys)',
		'[11:33:48] Simulation: iverilog -g2012 -o sim.vvp ... && vvp sim.vvp',
		'[11:33:48] Simulation passed: output matches tb/johnson_counter.expected (10 lines)',
		'[11:33:48] Synthesis: yosys (nangate45, flatten, ABC timing 10000 ps)',
		'Warning: Liberty cell FILLCELL_X1 has no function; it is ignored for mapping',
		'[11:33:49] Synthesis passed: 5 cells, area 21.81',
		'[11:33:49] Equivalence: proven by induction (depth 5)',
		'[11:33:49] Place & route: floorplan → pdn → place → cts → route → finish',
		'[INFO GRT-0018] Total wirelength: 72 um',
		'[INFO DRT-0198] Complete detail routing. Total number of violations = 0.',
		'[11:33:53] Place & route finished: util 41.8% · 0 DRC · setup slack 7.824 ns · fmax 460 MHz',
		'[11:33:56] Physical verification: DRC passed (KLayout, FreePDK45.lydrc); LVS unavailable for nangate45',
	];

	const signoff = {
		timing: { periodNs: 10, setupWsNs: 7.824026093, setupTnsNs: 0, holdWsNs: 0.05925330533, holdTnsNs: 0, setupViolations: 0, holdViolations: 0, fmaxMhz: 459.5643004, clockSkewNs: -0.0003052246042 },
		power: {
			totalMw: 0.007683603144, internalMw: 0.006068867151, switchingMw: 0.001058706857, leakageMw: 0.0005560294198,
			vcd: { totalMw: 0.007357793947, internalMw: 0.005728815268, switchingMw: 0.0010554553, leakageMw: 0.0005735230957, source: `simulation ${ID.sim} (johnson_counter_tb/uut)` },
		},
		irDrop: { supplyV: 1.1, vddWorstMv: 0.0243, vddAvgMv: 0.0212, vddWorstPct: 0.002209090909, vssWorstMv: 0.0498 },
		area: { dieWidthUm: 12.525, dieHeightUm: 12.525, dieAreaUm2: 156.875625, coreAreaUm2: 58.52, cellAreaUm2: 32.452, utilizationPct: 55.45454545, instances: 45 },
		routing: { drc: 0, antenna: 0, wirelengthUm: 72, vias: 70 },
		reports,
	};

	const b = {
		hasProject: true, project, tools, log: flowLog,
		runs: {
			lint: run('lint', 'passed', '0 errors, 0 warnings (verilator + yosys)', 5400, 67),
			sim: run('sim', 'passed', 'Output matches tb/johnson_counter.expected (10 lines)', 5399, 20),
			synth: run('synth', 'passed', '5 cells, area 21.81 (nangate45 NangateOpenCellLibrary_typical.lib), 0 warnings', 5398, 258),
			equiv: run('equiv', 'passed', 'Proven equivalent: all 4 equivalence points proven by induction (depth 5)', 5397, 82),
			pnr: run('pnr', 'passed', 'util 41.8% · 0 DRC · setup slack 7.824 ns · fmax 460 MHz · 0.008 mW', 5396, 4106, [
				`Signoff power also uses the switching activity of simulation run ${ID.sim} (instance johnson_counter_tb/uut).`,
				'A generated GDSII is not manufacturing-ready: run Physical Verification (DRC/LVS) and a foundry signoff before tape-out.']),
			verify: run('verify', 'passed', 'DRC clean (KLayout); LVS unavailable for nangate45', 5390, 3120),
		},
		sim: { lines: consoleLines, endTime: '110 ns', hasWaveform: true, golden: { file: 'tb/johnson_counter.expected', matched: true, expected: 10, compared: 10 } },
		synth: {
			platform: 'nangate45', liberty: 'nangate45 NangateOpenCellLibrary_typical.lib', cells: 5, area: 21.812, sequentialArea: 21.28, genericCells: 5, wires: 8, rtlCells: 2,
			cellTypes: [{ type: 'DFFR_X1', count: 4, area: 21.28 }, { type: 'INV_X1', count: 1, area: 0.532 }], flatten: true, abc: true, abcGoal: 'timing',
		},
		pnr: { id: ID.pnr, engine: 'builtin', stages: stages(HEADLINES), images: IMAGES, gds: `${PNR}/6_final.gds` },
		signoff,
		verify: {
			id: ID.verify, status: 'passed', summary: 'DRC clean (KLayout); LVS unavailable for nangate45',
			checks: [
				{ name: 'DRC', engine: 'KLayout (FreePDK45.lydrc)', status: 'passed', summary: '0 violations in 6_final.gds', details: [], report: `${RUNS}/${ID.verify}/outputs/drc.lyrdb` },
				{ name: 'LVS', engine: 'KLayout', status: 'unavailable', summary: 'nangate45 has no LVS deck (the platform ships no device extraction rules)' },
				{ name: 'Router DRC', engine: 'TritonRoute', status: 'passed', summary: '0 violations after detailed routing', report: `${PNR}/reports/6_route_drc.rpt` },
				{ name: 'Antenna', engine: 'OpenROAD', status: 'passed', summary: '0 violating nets', report: `${PNR}/reports/6_route_antennas.rpt` },
			],
		},
		shells: shells({ dc: 'ready', pt: 'ready' }), shellContext, physicalEngines,
	};

	const a = {
		hasProject: false, tools, log: [], runs: {}, shells: shells({}), physicalEngines,
		shellContext: { root: '', top: '', rtlFiles: [], sdcFiles: [], exportsDir: '' },
	};

	const c = clone(b);
	c.running = { kind: 'pnr', title: 'Place & Route (johnson_counter, scenario util50-wide)', startedAt: ago(37) };
	// The store lists finished runs only: while a run is in progress the cockpit shows the previous one.
	c.project.config.physical.activeScenario = 'util50-wide';
	c.runs.sim.stale = true;
	c.log = [
		'[14:55:02] Place & route (scenario util50-wide): floorplan → pdn → place → cts → route → finish',
		'[INFO IFP-0001] Added 4 rows of 86 site FreePDK45_38x28_10R_NP_162NW_34O.',
		'[INFO PPL-0001] Number of available slots 112',
		'[INFO PPL-0002] Number of I/O             6',
		'[INFO PDN-0001] Inserting grid: grid',
		'[INFO GPL-0002] DBU: 2000',
		'[INFO GPL-0006] NumInstances: 15',
		'[NesterovSolve] Iter:  1 overflow: 0.912 HPWL: 60120000',
		'[NesterovSolve] Iter: 10 overflow: 0.643 HPWL: 59240000',
		'[NesterovSolve] Finished with Overflow: 0.098',
		'[INFO DPL-0034] Detailed placement done.',
		'[WARNING STA-1212] set_input_delay on clock port clk ignored',
		'[INFO CTS-0007] Net "clk" found for clock "clk".',
		'[INFO CTS-0010]  Clock net "clk" has 4 sinks.',
		'[INFO CTS-0018]     Created 3 clock buffers.',
	];
	c.shells = shells({ icc2: 'busy' });

	const d = clone(b);
	const bad = ['0001', '0011', '0111', '1111', '1101', '1011', '0111', '1111', '1110', '1101'];
	d.project = { ...d.project, clockPeriodNs: 2 };
	d.sim = { lines: bad.map((v, i) => `Time=${16000 + i * 10000} | Reset=0 | Q=${v}`), endTime: '110 ns', hasWaveform: true,
		golden: { file: 'tb/johnson_counter.expected', matched: false, expected: 10, compared: 10, firstDifference: { line: 5, expected: 'Time=56000 | Reset=0 | Q=1110', actual: 'Time=56000 | Reset=0 | Q=1101' } } };
	d.runs.sim = { ...d.runs.sim, status: 'failed', summary: 'Output differs from tb/johnson_counter.expected at line 5 (6 of 10 lines differ)' };
	d.runs.lint = { ...d.runs.lint, summary: '0 errors, 2 warnings (verilator + yosys)', notes: ['%Warning-WIDTHTRUNC: rtl/johnson_counter.v:11: Operator ASSIGNDLY expects 4 bits'] };
	d.runs.synth = { ...d.runs.synth, stale: true };
	d.runs.pnr = { ...d.runs.pnr, status: 'failed', summary: '4 setup violations (WNS -0.412 ns) · 3 DRC · fmax 413 MHz' };
	d.pnr.stages = stages({ ...HEADLINES, route: '3 DRC, 74 µm', finish: '-0.412 ns slack, 0.039 mW' });
	d.signoff = clone(signoff);
	Object.assign(d.signoff.timing, { periodNs: 2, setupWsNs: -0.412, setupTnsNs: -1.384, setupViolations: 4, holdWsNs: 0.021, fmaxMhz: 413.2 });
	Object.assign(d.signoff.routing, { drc: 3, antenna: 1 });
	Object.assign(d.signoff.irDrop, { vddWorstMv: 41.3, vddAvgMv: 18.2, vddWorstPct: 3.75, vssWorstMv: 36.9 });
	d.signoff.power.totalMw = 0.0391;
	d.verify = {
		id: ID.verify, status: 'failed', summary: 'DRC: 7 violations in 3 rules; LVS: netlists do not match',
		checks: [
			{ name: 'DRC', engine: 'KLayout (FreePDK45.lydrc)', status: 'failed', summary: '7 violations in 3 rules', report: `${RUNS}/${ID.verify}/outputs/drc.lyrdb`, details: [
				{ rule: 'METAL1.2', count: 4, description: 'metal1 spacing < 0.065 µm' },
				{ rule: 'VIA1.4', count: 2, description: 'metal1 enclosure of via1 < 0.035 µm on two opposite sides' },
				{ rule: 'METAL2.1', count: 1, description: 'metal2 width < 0.07 µm' },
				{ rule: 'POLY.1', count: 0, description: 'poly width < 0.05 µm' },
			] },
			{ name: 'LVS', engine: 'KLayout', status: 'failed', summary: 'Netlists do not match: 1 net and 2 devices unmatched', report: `${RUNS}/${ID.verify}/outputs/lvs.lvsdb`, details: [
				{ rule: 'Unmatched nets', count: 1, description: 'q[2] is shorted to q[3] in the layout' },
				{ rule: 'Unmatched devices', count: 2, description: 'DFFR_X1 instances _7_ and _8_' },
			] },
			{ name: 'Router DRC', engine: 'TritonRoute', status: 'failed', summary: '3 violations after detailed routing', report: `${PNR}/reports/6_route_drc.rpt` },
			{ name: 'Antenna', engine: 'OpenROAD', status: 'error', summary: 'antenna check failed: no antenna rules in the technology LEF' },
		],
	};

	window.COCKPIT_STATES = { a, b, c, d };
})();
