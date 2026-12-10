// Silicon Studio - a mock of the VS Code webview API for test/cockpit/harness.html: answers 'ready' with a sample state
// (states.js, ?state=a|b|c|d), selects ?tab= / ?shell=, answers 'shell.exec' with canned output of the real shells after
// ~300 ms, applies 'saveConfig' patches (deep merge) and re-sends the state, and posts the unrequested shell results the
// extension sends (a 'start-' banner, an 'ext-' command from "Run Tcl Script in Shell…"). ?light selects Light Modern.
(() => {
	'use strict';
	const q = new URLSearchParams(location.search);
	const light = q.has('light');
	document.documentElement.classList.toggle('light', light);
	document.addEventListener('DOMContentLoaded', () => document.body.classList.add(light ? 'vscode-light' : 'vscode-dark'));

	const which = q.get('state') || 'b';
	let state = JSON.parse(JSON.stringify(window.COCKPIT_STATES[which] || window.COCKPIT_STATES.b));
	const send = (m, delay = 0) => setTimeout(() => window.postMessage(m, '*'), delay);
	const sendState = () => send({ type: 'state', state: JSON.parse(JSON.stringify(state)) });

	// Output of the real shells for the Johnson counter (captured with src/shellSession.ts), by command name.
	const HEADER = (report, tool) => `********************************************************\nReport    : ${report}\nDesign    : johnson_counter\nGenerated : Silicon Studio ${tool}, Tue Oct 20 11:40:12 2026\n********************************************************\n`;
	const DC = 'dc_shell (Yosys)';
	const PT = 'pt_shell (OpenSTA)';
	const TIMING_TABLE = 'Check                WNS    TNS  Violations\n-------------------------------------------\nSetup (max delay)  7.824  0.000           0\nHold (min delay)   0.059  0.000           0\n-------------------------------------------\n\nDesign rule      Violations\n---------------------------\nmax_transition            0\nmax_capacitance           0\nmax_fanout                0\n---------------------------\n1';
	const CANNED = {
		analyze: "Analyzed verilog file 'johnson_counter.v'\n1",
		elaborate: "Elaborated design 'johnson_counter'\n1",
		source: '',
		create_clock: '',
		compile_ultra: "Mapping 'johnson_counter' to NangateOpenCellLibrary_typical.lib (flattened) ...\ncompile_ultra finished: 5 cells, total cell area 21.812\n1",
		report_area: `${HEADER('area', DC)}\nLibrary(s) used:\n\n    NangateOpenCellLibrary (file: platforms/nangate45/lib/NangateOpenCellLibrary_typical.lib)\n\nNumber of ports:                     6\nNumber of nets:                      11\nNumber of cells:                     5\nNumber of combinational cells:       1\nNumber of sequential cells:          4\nNumber of buf/inv:                   1\nNumber of references:                2\n\nCombinational area:                  0.532000\nBuf/Inv area:                        0.532000\nNoncombinational area:               21.280000\nNet Interconnect area:               undefined (no wire load model)\n\nTotal cell area:                     21.812000\nTotal area:                          undefined\n1`,
		report_qor: `${HEADER('qor', DC)}\nTiming\n\n${TIMING_TABLE.replace('7.824', '7.902').replace('0.059', '0.058').slice(0, -2)}\n\nCell count and area\n\nLeaf cell count:                     5\nClocks:                              clk\nCombinational area:                  0.532000\nNoncombinational area:               21.280000\nTotal cell area:                     21.812000\n1`,
		report_reference: `${HEADER('reference', DC)}\nAttributes: n - noncombinational, h - hierarchical, u - unmapped\n\nReference  Library                 Unit area  Count  Total area  Attributes\n---------------------------------------------------------------------------\nDFFR_X1    NangateOpenCellLibrary   5.320000      4   21.280000  n\nINV_X1     NangateOpenCellLibrary   0.532000      1    0.532000\n---------------------------------------------------------------------------\nTotal 2 references                           21.812000\n1`,
		report_power: `${HEADER('power', DC)}\nGroup                  Internal  Switching    Leakage      Total\n                          Power      Power      Power      Power (Watts)\n----------------------------------------------------------------\nSequential             3.24e-06   0.00e+00   3.39e-07   3.58e-06  98.2%\nCombinational          1.00e-08   4.30e-08   1.44e-08   6.74e-08   1.8%\n----------------------------------------------------------------\nTotal                  3.25e-06   4.30e-08   3.53e-07   3.65e-06 100.0%\n1`,
		report_timing: `${HEADER('timing', DC)}\nStartpoint: _8_ (rising edge-triggered flip-flop clocked by clk)\nEndpoint: q[0] (output port clocked by clk)\nPath Group: clk\nPath Type: max\n\n   Delay     Time   Description\n-----------------------------------------------------------\n   0.000    0.000   clock clk (rise edge)\n   0.000    0.000   clock network delay (ideal)\n   0.000    0.000 ^ _8_/CK (DFFR_X1)\n   0.098    0.098 v _8_/Q (DFFR_X1)\n   0.000    0.098 v q[0] (out)\n            0.098   data arrival time\n\n  10.000   10.000   clock clk (rise edge)\n   0.000   10.000   clock network delay (ideal)\n  -2.000    8.000   output external delay\n            8.000   data required time\n-----------------------------------------------------------\n            8.000   data required time\n           -0.098   data arrival time\n-----------------------------------------------------------\n            7.902   slack (MET)\n1`,
		read_verilog: "Information: read Verilog '6_final.v'.\n1",
		link_design: "[INFO ODB-0227] LEF file: stub.lef, created 1 layers, 135 library cells\nInformation: linked design 'johnson_counter' (13 cells) with NangateOpenCellLibrary_typical.lib.\n1",
		read_sdc: '',
		read_parasitics: "Information: annotated parasitics from '6_final.spef'.\n1",
		report_global_timing: `${HEADER('global_timing', PT)}\n${TIMING_TABLE}`,
		report_clock: `${HEADER('clock', PT)}\nClock                   Period          Waveform\n----------------------------------------------------\nclk                      10.00        0.00      5.00\n1`,
		create_lib: "Information: created library 'exports/icc2_lib' (technology nangate45)\n1",
		place_opt: '[INFO GPL-0006] NumInstances: 15\n[NesterovSolve] Finished with Overflow: 0.099\n[INFO DPL-0034] Detailed placement done.\nplace_opt finished: 20 cells, utilization 48.6%\n1',
	};
	const PROMPT = { dc: 'dc_shell> ', icc2: 'icc2_shell> ', pt: 'pt_shell> ' };
	const answer = command => {
		const name = command.trim().split(/\s+/)[0];
		if (name in CANNED) {
			return { output: CANNED[name], ok: true };
		}
		if (/^(help|man|history|set|puts|file|current_design|link|check_design|set_\w+|place_pins|compile_pg|connect_pg_net|clock_opt|route_\w+|check_routes|create_stdcell_fillers|write\w*|save_block|update_timing|report_\w+|link_block|initialize_floorplan|compile)$/.test(name)) {
			return { output: `${name} done (harness)\n1`, ok: true };
		}
		return { output: `Error: invalid command name "${name}"`, ok: false };
	};

	// Unrequested results: the banner after a start, and commands the extension ran ("Run Tcl Script in Shell…").
	const SEED = {
		dc: [
			['start-1', '', 'Silicon Studio dc_shell (Yosys 0.70+post): Design Compiler-style commands on Yosys.\nType "help" for the command list, "man <command>" for its syntax.'],
			['dc-1', `analyze -format verilog {${state.shellContext.root}/rtl/johnson_counter.v}`],
			['dc-2', 'elaborate johnson_counter'],
			['dc-3', `source {${state.shellContext.root}/constraints/johnson_counter.sdc}`],
			['dc-4', 'compile_ultra'],
			['dc-5', 'report_qor'],
			['dc-6', 'report_cell -nosuch'],
			['ext-1', 'report_reference'],
		],
		icc2: [],
		pt: [
			['start-2', '', 'Silicon Studio pt_shell (OpenSTA in OpenROAD 2.0): PrimeTime-style commands.\nType "help" for the command list.'],
			['ext-2', `read_verilog {${(state.shellContext.final || {}).v}}`],
			['ext-3', 'link_design johnson_counter'],
			['ext-4', 'report_global_timing'],
		],
	};
	const CANNED_ERRORS = { 'report_cell -nosuch': "Error: report_cell: unknown option '-nosuch'" };

	const deepMerge = (target, patch) => {
		for (const [k, v] of Object.entries(patch)) {
			if (v === null) {
				delete target[k];
			} else if (v && typeof v === 'object' && !Array.isArray(v) && target[k] && typeof target[k] === 'object' && !Array.isArray(target[k])) {
				deepMerge(target[k], v);
			} else {
				target[k] = v;
			}
		}
		return target;
	};

	const handle = m => {
		console.log(`[harness] ${JSON.stringify(m).slice(0, 300)}`);
		switch (m.type) {
			case 'ready': {
				sendState();
				const tab = q.get('tab');
				if (tab) {
					send({ type: 'tab', tab, shell: q.get('shell') || undefined });
				}
				if (state.hasProject && which !== 'a') {
					let t = 50;
					for (const [kind, entries] of Object.entries(SEED)) {
						for (const [id, command, banner] of entries) {
							const r = banner !== undefined ? { output: banner, ok: true } : CANNED_ERRORS[command] ? { output: CANNED_ERRORS[command], ok: false } : answer(command);
							send({ type: 'shell.result', shell: kind, id, command, durationMs: 40 + command.length * 3, ...r }, t += 10);
						}
					}
				}
				if (which === 'd') {
					send({ type: 'error', message: 'Not saved: physical.utilization must be between 1 and 95 (got 120).' }, 80);
				}
				if (which === 'c') {
					const more = ['[INFO GRT-0001] Minimum degree: 2', '[INFO GRT-0018] Total wirelength: 74 um', '[INFO DRT-0195] Start detail routing.', '[INFO DRT-0199]   Number of violations = 3.'];
					more.forEach((l, i) => send({ type: 'log', lines: [l] }, 200 + i * 150));
				}
				clicks();
				return;
			}
			case 'shell.exec': {
				send({ type: 'shell.status', shell: m.shell, status: 'busy' });
				const r = answer(m.command);
				send({ type: 'shell.result', shell: m.shell, id: m.id, command: m.command, durationMs: 300, ...r }, 300);
				send({ type: 'shell.status', shell: m.shell, status: 'ready' }, 310);
				return;
			}
			case 'shell':
				if (m.action === 'stop') {
					send({ type: 'shell.status', shell: m.shell, status: 'stopped', detail: 'exited with code 0' });
				} else {
					send({ type: 'shell.status', shell: m.shell, status: 'starting' });
					send({ type: 'shell.status', shell: m.shell, status: 'ready' }, 200);
					send({ type: 'shell.result', shell: m.shell, id: `start-${Date.now()}`, command: '', output: `Silicon Studio ${PROMPT[m.shell].trim().slice(0, -1)} (harness)`, ok: true, durationMs: 150 }, 210);
				}
				return;
			case 'saveConfig':
				deepMerge(state.project.config, m.patch);
				sendState();
				if (m.then) {
					handle(m.then);
				}
				return;
			case 'setClockPeriod':
				state.project.clockPeriodNs = m.periodNs;
				send({ type: 'toast', message: `Clock period set to ${m.periodNs} ns in constraints/johnson_counter.sdc.` });
				sendState();
				return;
			case 'timing.ask':
				send({ type: 'toast', message: `harness: siliconStudio.ai.ask with ${m.kind} path #${m.index + 1} of the ${m.source} timing` });
				return;
			case 'formal.ask':
				send({ type: 'toast', message: 'harness: siliconStudio.ai.ask /assert (Write formal properties)' });
				return;
			case 'openPath':
				send({ type: 'toast', message: `harness: open ${m.path.split('/').pop()}${m.line ? `:${m.line}` : ''}` });
				return;
			case 'timing.reveal':
				send({ type: 'toast', message: `harness: reveal ${m.instance} in the ${m.source === 'synth' ? 'synthesized' : 'final'} netlist` });
				return;
			default:
				send({ type: 'toast', message: `harness: ${m.type}${m.step ? ` ${m.step}` : ''}${m.action ? ` ${m.action}` : ''}${m.target ? ` ${m.target}` : ''}` });
		}
	};

	// ?click=<data-k>,... clicks those elements one after another once the page has rendered.
	const clicks = () => {
		const keys = (q.get('click') || '').split(',').filter(Boolean);
		keys.forEach((k, i) => setTimeout(() => {
			const e = document.querySelector(`[data-k="${CSS.escape(k)}"]`);
			console.log(`[harness] click ${k}: ${e ? 'ok' : 'not found'}`);
			if (e) {
				e.dispatchEvent(new MouseEvent('click', { bubbles: true })); // SVG elements have no click()
			}
		}, 400 + i * 500));
	};

	let saved = null;
	window.acquireVsCodeApi = () => ({
		postMessage: m => setTimeout(() => handle(m), 0),
		getState: () => saved,
		setState: s => {
			saved = s;
		},
	});
	window.addEventListener('error', e => console.log(`[harness] page error: ${e.message} at ${e.filename}:${e.lineno}`));
})();
