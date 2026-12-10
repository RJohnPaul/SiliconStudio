// Silicon Studio - cockpit webview: one page with tabs that drives every flow step (lint, simulation, synthesis, the
// DC/ICC2/PrimeTime shells, place and route, signoff, verification, export) through buttons and forms.
// The page loads codicons/codicon.css, cockpit.css and this script; the DOM is built here. Messages follow
// src/cockpitProtocol.ts. The shell command catalog (SiliconCockpitCommands) is pure and also loads in Node:
// test/cockpit-shells.test.js runs every command it generates in the real shells.
(() => {
	'use strict';

	// ---- shell command catalog (pure: no DOM) -----------------------------------------------------------------

	const brace = s => `{${s}}`;
	const word = s => /^[\w./:+=,@%-]+$/.test(s) ? s : brace(s);
	const tclList = items => brace(items.map(word).join(' '));
	const join = (...parts) => parts.filter(p => p !== '' && p !== undefined && p !== null && p !== false).join(' ');
	const flag = (name, v) => v === true ? name : v === false || v === '' || v === undefined ? '' : `${name} ${v}`;
	// The shells run in the project folder: files inside it are written relative to it (short, portable scripts).
	const rel = (c, f) => c.root && f.startsWith(`${c.root}/`) ? f.slice(c.root.length + 1) : f;
	const file = (c, f) => brace(rel(c, f));
	const exportFile = (c, f) => file(c, `${c.exportsDir}/${f}`);
	const mkdir = c => `file mkdir ${file(c, c.exportsDir)}`;
	const num = (v, what, min, max) => {
		const n = Number(v);
		if (String(v).trim() === '' || !isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) {
			throw new Error(`${what} must be a number${min !== undefined && max !== undefined ? ` from ${min} to ${max}` : min !== undefined ? ` of at least ${min}` : ''}`);
		}
		return String(n);
	};
	const optNum = (v, what, min, max) => String(v ?? '').trim() === '' ? '' : num(v, what, min, max);
	const ident = (v, what) => {
		if (!/^[A-Za-z_][\w$]*$/.test(String(v).trim())) {
			throw new Error(`${what} must be a Verilog identifier`);
		}
		return String(v).trim();
	};
	const text = (v, what) => {
		const s = String(v ?? '').trim();
		if (!s) {
			throw new Error(`${what} is required`);
		}
		return s;
	};

	const needRtl = c => c.rtlFiles.length ? undefined : 'The project has no RTL source files.';
	const needSdc = c => c.sdcFiles.length ? undefined : 'The project has no SDC files (silicon.json "constraints").';
	const needNetlist = c => c.netlist ? undefined : 'Run Synthesis first: there is no gate-level netlist yet.';
	const needFinal = c => c.final && c.final.v && c.final.sdc && c.final.spef ? undefined : 'Run Place & Route first: there are no signoff outputs (netlist, SDC, SPEF) yet.';
	const needOdb = c => c.final && c.final.odb ? undefined : 'Run Place & Route first: there is no final database yet.';
	const needGds = c => c.gds === false ? 'GDSII needs the KLayout Python module (Silicon Studio: Set Up GDSII Export).' : undefined;
	const sdcField = { key: 'sdc', label: 'File', type: 'select', options: c => c.sdcFiles.map(f => [f, rel(c, f)]), value: c => c.sdcFiles[0] || '' };
	const designField = { key: 'design', label: 'Design', type: 'text', value: c => c.top, width: 'm' };
	const timingFields = types => [
		{ key: 'delay', label: 'Delay', type: 'select', options: types, value: 'max' },
		{ key: 'paths', label: 'Max paths', type: 'number', value: '1', min: 1, max: 1000 },
		{ key: 'nworst', label: 'N worst', type: 'number', value: '', min: 1, max: 100, placeholder: '1' },
	];
	const timing = (v, ...extra) => join('report_timing', flag('-delay_type', v.delay), flag('-max_paths', optNum(v.paths, 'Max paths', 1)), flag('-nworst', optNum(v.nworst, 'N worst', 1)), ...extra);
	const params = c => Object.entries((c.config && c.config.parameters) || {}).map(([k, v]) => `${k}=${v}`).join(',');
	const analyze = (c, format) => {
		const defines = Object.entries((c.config && c.config.defines) || {}).filter(([, v]) => v !== false).map(([k, v]) => v === true ? k : `${k}=${v}`);
		const sv = f => /\.sv$/i.test(f);
		const groups = format ? [[format, c.rtlFiles]] : [['verilog', c.rtlFiles.filter(f => !sv(f))], ['sverilog', c.rtlFiles.filter(sv)]];
		return groups.filter(([, files]) => files.length).map(([fmt, files]) => join('analyze', '-format', fmt, defines.length ? `-define ${tclList(defines)}` : '', tclList(files.map(f => rel(c, f)))));
	};
	const elaborate = (design, p) => join('elaborate', ident(design, 'Design'), String(p || '').trim() ? `-parameters ${brace(String(p).trim())}` : '');

	/**
	 * Command catalog of each shell: sections of commands. A command has inline option fields (value: default or
	 * function of the context), needs(context) (why it cannot run yet) and build(values, context), which returns one
	 * Tcl command or several that run in order. build throws an Error whose message explains an invalid option.
	 */
	const CATALOG = {
		dc: [
			{ title: 'Read Design', items: [
				{ id: 'load', label: 'Load Project RTL', icon: 'file-code', primary: true, needs: needRtl, build: (v, c) => [...analyze(c), elaborate(c.top, params(c))] },
				{ id: 'analyze', label: 'Analyze', icon: 'search', needs: needRtl, fields: [{ key: 'format', label: 'Format', type: 'select', options: [['', 'by extension'], 'verilog', 'sverilog'], value: '' }], build: (v, c) => analyze(c, v.format) },
				{ id: 'elaborate', label: 'Elaborate', icon: 'type-hierarchy', fields: [designField, { key: 'params', label: 'Parameters', type: 'text', value: params, placeholder: 'N=8,M=2', width: 'm' }], build: v => elaborate(v.design, v.params) },
				{ id: 'current_design', label: 'Current Design', icon: 'target', fields: [designField], build: v => `current_design ${ident(v.design, 'Design')}` },
				{ id: 'link', label: 'Link', icon: 'link', build: () => 'link' },
				{ id: 'check_design', label: 'Check Design', icon: 'checklist', build: () => 'check_design' },
			] },
			{ title: 'Constraints', items: [
				{ id: 'source_sdc', label: 'Source Project SDC', icon: 'go-to-file', needs: needSdc, fields: [sdcField], build: (v, c) => `source ${file(c, text(v.sdc, 'SDC file'))}` },
				{ id: 'create_clock', label: 'Create Clock', icon: 'clock', fields: [
					{ key: 'name', label: 'Name', type: 'text', value: 'clk', width: 's' },
					{ key: 'period', label: 'Period (ns)', type: 'number', value: c => String(c.clockPeriodNs || 10), min: 0.001, step: 0.1 },
					{ key: 'port', label: 'Port', type: 'text', value: 'clk', width: 's', placeholder: 'virtual' },
				], build: v => join('create_clock', '-name', word(text(v.name, 'Clock name')), '-period', num(v.period, 'Period', 0.001), String(v.port || '').trim() ? `[get_ports ${word(String(v.port).trim())}]` : '') },
				{ id: 'set_input_delay', label: 'Input Delay', icon: 'arrow-right', fields: [
					{ key: 'delay', label: 'Delay (ns)', type: 'number', value: '2', min: 0, step: 0.1 },
					{ key: 'clock', label: 'Clock', type: 'text', value: 'clk', width: 's' },
					{ key: 'ports', label: 'Ports', type: 'text', value: '[all_inputs]', width: 'l' },
				], build: v => join('set_input_delay', num(v.delay, 'Delay', 0), '-clock', word(text(v.clock, 'Clock')), text(v.ports, 'Ports')) },
				{ id: 'set_output_delay', label: 'Output Delay', icon: 'arrow-left', fields: [
					{ key: 'delay', label: 'Delay (ns)', type: 'number', value: '2', min: 0, step: 0.1 },
					{ key: 'clock', label: 'Clock', type: 'text', value: 'clk', width: 's' },
					{ key: 'ports', label: 'Ports', type: 'text', value: '[all_outputs]', width: 'l' },
				], build: v => join('set_output_delay', num(v.delay, 'Delay', 0), '-clock', word(text(v.clock, 'Clock')), text(v.ports, 'Ports')) },
				{ id: 'set_load', label: 'Output Load', icon: 'dashboard', fields: [
					{ key: 'load', label: 'Load (library units)', type: 'number', value: '1', min: 0, step: 0.1 },
					{ key: 'ports', label: 'Ports', type: 'text', value: '[all_outputs]', width: 'l' },
				], build: v => join('set_load', num(v.load, 'Load', 0), text(v.ports, 'Ports')) },
				{ id: 'set_max_area', label: 'Max Area', icon: 'symbol-ruler', fields: [{ key: 'area', label: 'Area', type: 'number', value: '0', min: 0 }], build: v => `set_max_area ${num(v.area, 'Area', 0)}` },
			] },
			{ title: 'Compile', items: [
				{ id: 'compile', label: 'Compile', icon: 'run', fields: [{ key: 'effort', label: 'Map effort', type: 'select', options: ['low', 'medium', 'high'], value: 'medium' }], build: v => join('compile', flag('-map_effort', v.effort)) },
				{ id: 'compile_ultra', label: 'Compile Ultra', icon: 'run-all', primary: true, fields: [{ key: 'noAuto', label: 'Keep hierarchy (-no_autoungroup)', type: 'check', value: false }], build: v => join('compile_ultra', flag('-no_autoungroup', !!v.noAuto)) },
			] },
			{ title: 'Reports', items: [
				{ id: 'report_area', label: 'Area', icon: 'symbol-ruler', fields: [{ key: 'hier', label: '-hierarchy', type: 'check', value: false }], build: v => join('report_area', flag('-hierarchy', !!v.hier)) },
				{ id: 'report_reference', label: 'References', icon: 'references', build: () => 'report_reference' },
				{ id: 'report_cell', label: 'Cells', icon: 'symbol-misc', build: () => 'report_cell' },
				{ id: 'report_qor', label: 'QoR', icon: 'graph', build: () => 'report_qor' },
				{ id: 'report_timing', label: 'Timing', icon: 'watch', fields: timingFields(['max', 'min']), build: v => timing(v) },
				{ id: 'report_constraint', label: 'Constraints', icon: 'warning', fields: [{ key: 'viol', label: '-all_violators', type: 'check', value: true }], build: v => join('report_constraint', flag('-all_violators', !!v.viol)) },
				{ id: 'report_power', label: 'Power', icon: 'zap', build: () => 'report_power' },
			] },
			{ title: 'Write', items: [
				{ id: 'write_verilog', label: 'Write Netlist', icon: 'save', build: (v, c) => [mkdir(c), `write -format verilog -hierarchy -output ${exportFile(c, `${c.top}_dc.v`)}`] },
				{ id: 'write_sdc', label: 'Write SDC', icon: 'save', build: (v, c) => [mkdir(c), `write_sdc ${exportFile(c, `${c.top}_dc.sdc`)}`] },
			] },
		],
		icc2: [
			{ title: 'Design Setup', items: [
				{ id: 'load', label: 'Load Synthesized Netlist', icon: 'file-code', primary: true, needs: needNetlist, build: (v, c) => [`create_lib ${exportFile(c, 'icc2_lib')}`, `read_verilog -top ${c.top} ${file(c, c.netlist)}`, 'link_block'] },
				{ id: 'read_sdc', label: 'Read Project SDC', icon: 'go-to-file', needs: needSdc, fields: [sdcField], build: (v, c) => `read_sdc ${file(c, text(v.sdc, 'SDC file'))}` },
			] },
			{ title: 'Floorplan', items: [
				{ id: 'initialize_floorplan', label: 'Initialize Floorplan', icon: 'layout', fields: [
					{ key: 'util', label: 'Utilization', type: 'number', value: c => String(phys(c).utilization ? phys(c).utilization / 100 : 0.3), min: 0.05, max: 0.95, step: 0.05 },
					{ key: 'w', label: 'Width ratio', type: 'number', value: '1', min: 0.1, step: 0.1 },
					{ key: 'h', label: 'Height ratio', type: 'number', value: c => String(phys(c).aspectRatio || 1), min: 0.1, step: 0.1 },
					{ key: 'offset', label: 'Core offset (µm)', type: 'number', value: c => String(phys(c).coreMargin ?? 2), min: 0, step: 0.5 },
				], build: v => join('initialize_floorplan', '-core_utilization', num(v.util, 'Utilization', 0.05, 0.95), '-side_ratio', brace(`${num(v.w, 'Width ratio', 0.01)} ${num(v.h, 'Height ratio', 0.01)}`), '-core_offset', num(v.offset, 'Core offset', 0)) },
				{ id: 'place_pins', label: 'Place Pins', icon: 'pinned', build: () => 'place_pins -self' },
			] },
			{ title: 'Power Grid', items: [
				{ id: 'compile_pg', label: 'Compile Power Grid', icon: 'zap', build: () => 'compile_pg' },
				{ id: 'connect_pg_net', label: 'Connect PG Nets', icon: 'plug', build: () => 'connect_pg_net -automatic' },
			] },
			{ title: 'Place, Clock & Route', items: [
				{ id: 'place_opt', label: 'Place Opt', icon: 'symbol-misc', primary: true, build: () => 'place_opt' },
				{ id: 'clock_opt', label: 'Clock Opt', icon: 'clock', build: () => 'clock_opt' },
				{ id: 'route_auto', label: 'Route Auto', icon: 'git-merge', fields: [{ key: 'iters', label: 'Max detail iterations', type: 'number', value: '', min: 1, max: 64, placeholder: 'auto' }], build: v => join('route_auto', flag('-max_detail_route_iterations', optNum(v.iters, 'Iterations', 1, 64))) },
				{ id: 'route_opt', label: 'Route Opt', icon: 'pulse', build: () => 'route_opt' },
				{ id: 'check_routes', label: 'Check Routes', icon: 'checklist', build: () => 'check_routes' },
				{ id: 'create_stdcell_fillers', label: 'Insert Fillers', icon: 'symbol-constant', build: () => 'create_stdcell_fillers' },
			] },
			{ title: 'Reports', items: [
				{ id: 'report_qor', label: 'QoR', icon: 'graph', build: () => 'report_qor' },
				{ id: 'report_utilization', label: 'Utilization', icon: 'pie-chart', build: () => 'report_utilization' },
				{ id: 'report_clock_qor', label: 'Clock QoR', icon: 'clock', build: () => 'report_clock_qor' },
				{ id: 'report_timing', label: 'Timing', icon: 'watch', fields: timingFields(['max', 'min']), build: v => timing(v) },
				{ id: 'report_power', label: 'Power', icon: 'zap', build: () => 'report_power' },
			] },
			{ title: 'Write & Save', items: [
				{ id: 'write_def', label: 'Write DEF', icon: 'save', build: (v, c) => [mkdir(c), `write_def ${exportFile(c, `${c.top}.def`)}`] },
				{ id: 'write_verilog', label: 'Write Netlist', icon: 'save', build: (v, c) => [mkdir(c), `write_verilog ${exportFile(c, `${c.top}_icc2.v`)}`] },
				{ id: 'write_parasitics', label: 'Write SPEF', icon: 'save', build: (v, c) => [mkdir(c), `write_parasitics -output ${exportFile(c, `${c.top}.spef`)}`] },
				{ id: 'write_gds', label: 'Write GDSII', icon: 'save', needs: needGds, build: (v, c) => [mkdir(c), `write_gds ${exportFile(c, `${c.top}.gds`)}`] },
				{ id: 'save_block', label: 'Save Block', icon: 'save-all', build: () => 'save_block' },
				{ id: 'gui_start', label: 'Open OpenROAD GUI', icon: 'layers', build: () => 'gui_start' },
			] },
		],
		pt: [
			{ title: 'Load Design', items: [
				{ id: 'load', label: 'Load Signoff Design', icon: 'file-code', primary: true, needs: needFinal, build: (v, c) => [`read_verilog ${file(c, c.final.v)}`, `link_design ${c.top}`, `read_sdc ${file(c, c.final.sdc)}`, `read_parasitics -format spef ${file(c, c.final.spef)}`] },
				{ id: 'load_netlist', label: 'Load Synthesized Netlist', icon: 'file-code', needs: c => needNetlist(c) || needSdc(c), build: (v, c) => [`read_verilog ${file(c, c.netlist)}`, `link_design ${c.top}`, `read_sdc ${file(c, c.sdcFiles[0])}`] },
				{ id: 'read_db', label: 'Open Placed Database', icon: 'database', needs: needOdb, build: (v, c) => `read_db ${file(c, c.final.odb)}` },
			] },
			{ title: 'Timing', items: [
				{ id: 'update_timing', label: 'Update Timing', icon: 'refresh', build: () => 'update_timing' },
				{ id: 'report_global_timing', label: 'Global Timing', icon: 'graph', primary: true, build: () => 'report_global_timing' },
				{ id: 'report_timing', label: 'Timing Paths', icon: 'watch', fields: [...timingFields(['max', 'min', 'min_max']),
					{ key: 'tran', label: 'Transition', type: 'check', value: false },
					{ key: 'cap', label: 'Capacitance', type: 'check', value: false },
					{ key: 'nets', label: 'Nets', type: 'check', value: false },
					{ key: 'pins', label: 'Input pins', type: 'check', value: false },
				], build: v => timing(v, flag('-transition_time', !!v.tran), flag('-capacitance', !!v.cap), flag('-nets', !!v.nets), flag('-input_pins', !!v.pins)) },
				{ id: 'report_constraint', label: 'Constraints', icon: 'warning', fields: [{ key: 'viol', label: '-all_violators', type: 'check', value: true }], build: v => join('report_constraint', flag('-all_violators', !!v.viol)) },
				{ id: 'report_clock', label: 'Clocks', icon: 'clock', build: () => 'report_clock' },
			] },
			{ title: 'Power', items: [
				{ id: 'report_power', label: 'Power', icon: 'zap', build: () => 'report_power' },
			] },
		],
	};
	const phys = c => (c.config && c.config.physical) || {};
	const findItem = (kind, id) => CATALOG[kind].flatMap(s => s.items).find(i => i.id === id);

	const Commands = {
		brace,
		/** Sections of the command catalog of one shell ('dc' | 'icc2' | 'pt'). */
		catalog: kind => CATALOG[kind],
		/** Default option values of a catalog command for a shell context. */
		defaults: (item, c) => Object.fromEntries((item.fields || []).map(f => [f.key, typeof f.value === 'function' ? f.value(c) : f.value])),
		/**
		 * The Tcl commands a catalog command runs, in order. The context is CockpitState.shellContext plus
		 * clockPeriodNs, config (silicon.json) and gds (false when GDSII export is unavailable). Throws when the
		 * context lacks something the command needs or an option is invalid.
		 */
		build: (kind, id, values, c) => {
			const item = findItem(kind, id);
			if (!item) {
				throw new Error(`unknown ${kind} command '${id}'`);
			}
			const missing = item.needs && item.needs(c);
			if (missing) {
				throw new Error(missing);
			}
			const out = item.build({ ...Commands.defaults(item, c), ...values }, c);
			return Array.isArray(out) ? out : [out];
		},
	};
	if (typeof module === 'object' && module.exports) {
		module.exports = Commands;
	}
	globalThis.SiliconCockpitCommands = Commands;
	if (typeof acquireVsCodeApi !== 'function') {
		return;
	}

	// ---- webview: state, persistence, DOM helpers ----------------------------------------------------------------

	const vscode = acquireVsCodeApi();
	const post = m => vscode.postMessage(m);
	const app = document.getElementById('app') || document.body.appendChild(document.createElement('div'));
	const TABS = [['overview', 'Overview', 'dashboard'], ['sim', 'Simulation', 'pulse'], ['synth', 'Synthesis', 'circuit-board'], ['timing', 'Timing', 'watch'], ['shells', 'Shells', 'terminal'],
		['impl', 'Implementation', 'layers'], ['signoff', 'Signoff', 'verified'], ['export', 'Export', 'package']];
	const SHELLS = [['dc', 'DC Shell', 'Yosys'], ['icc2', 'ICC2 Shell', 'OpenROAD'], ['pt', 'PrimeTime', 'OpenSTA']];
	const STAGES = [['floorplan', 'Floorplan'], ['pdn', 'Power grid'], ['place', 'Placement'], ['cts', 'Clock tree'], ['route', 'Routing'], ['finish', 'Signoff']];
	const TOOL_LABEL = { yosys: 'Yosys', iverilog: 'Icarus Verilog', vvp: 'vvp', verilator: 'Verilator', openroad: 'OpenROAD', klayout: 'KLayout (Python)',
		klayoutApp: 'KLayout (DRC/LVS)', magic: 'Magic', netgen: 'Netgen', make: 'GNU make', orfs: 'OpenROAD Flow Scripts', docker: 'Docker' };
	const LOG_CAP = 500;
	const TX_CAP = 150;

	const saved = vscode.getState() || {};
	const ui = {
		tab: TABS.some(t => t[0] === saved.tab) ? saved.tab : 'overview',
		shell: SHELLS.some(s => s[0] === saved.shell) ? saved.shell : 'dc',
		logOpen: saved.logOpen !== false,
		open: saved.open || {},
		input: saved.input || {},
		stash: {},
		errors: [],
		focus: undefined,
		runTo: 'finish',
		resumeFrom: 'place',
		scenario: '',
		// Timing tab: source (synth | signoff), path kind (setup | hold), selected path ("kind:endpoint"), sort, slack bin filter
		tmSource: saved.tmSource,
		tmKind: saved.tmKind === 'hold' ? 'hold' : 'setup',
		tmSel: undefined,
		tmSort: { key: 'slack', dir: 1 },
		tmBin: undefined,
	};
	const values = { dc: {}, icc2: {}, pt: {}, ...saved.values };
	const transcripts = {};
	for (const [kind] of SHELLS) {
		transcripts[kind] = ((saved.transcripts || {})[kind] || []).map(e => e.pending ? { ...e, pending: false, ok: false, output: '(no result: the view was reloaded while this command ran)' } : e);
	}
	const jobs = {};
	const histPos = { dc: -1, icc2: -1, pt: -1 };
	const forms = {};
	let state;
	let log = [];
	let seq = 0;

	const persist = () => {
		const tx = {};
		for (const [kind] of SHELLS) {
			tx[kind] = transcripts[kind].slice(-TX_CAP).map(e => e.output && e.output.length > 20000 ? { ...e, output: `${e.output.slice(0, 20000)}\n… (truncated)` } : e);
		}
		vscode.setState({ tab: ui.tab, shell: ui.shell, logOpen: ui.logOpen, open: ui.open, input: ui.input, values, transcripts: tx, tmSource: ui.tmSource, tmKind: ui.tmKind });
	};

	const PROPS = new Set(['value', 'checked', 'disabled', 'selected', 'title', 'type', 'htmlFor', 'tabIndex', 'id', 'placeholder', 'min', 'max', 'step', 'rows', 'src', 'alt', 'open', 'spellcheck', 'hidden']);
	const append = (e, kids) => {
		for (const k of kids) {
			if (Array.isArray(k)) {
				append(e, k);
			} else if (k !== undefined && k !== null && k !== false && k !== '') {
				e.appendChild(typeof k === 'object' ? k : document.createTextNode(String(k)));
			}
		}
	};
	/** Element builder: h('div.a.b', { attr, onclick, k: focus key }, ...children). Text is always set as text. */
	const h = (tag, props, ...kids) => {
		const [name, ...classes] = tag.split('.');
		const e = document.createElement(name || 'div');
		if (classes.length) {
			e.className = classes.join(' ');
		}
		for (const [k, v] of Object.entries(props || {})) {
			if (v === undefined || v === null || v === false) {
				continue;
			}
			if (k === 'class') {
				if (v) {
					e.classList.add(...String(v).split(/\s+/).filter(Boolean));
				}
			} else if (k === 'k') {
				e.dataset.k = v;
			} else if (k.startsWith('on')) {
				e.addEventListener(k.slice(2), v);
			} else if (PROPS.has(k)) {
				e[k] = v;
			} else {
				e.setAttribute(k, v === true ? '' : String(v));
			}
		}
		append(e, kids);
		return e;
	};
	/** SVG element builder: s('rect', { attr, onclick }, ...children). Attributes are set as given (never h('svg')). */
	const s = (tag, attrs, ...kids) => {
		const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
		for (const [k, v] of Object.entries(attrs || {})) {
			if (v !== undefined && v !== null && v !== false) {
				if (k.startsWith('on')) {
					e.addEventListener(k.slice(2), v);
				} else {
					e.setAttribute(k, String(v));
				}
			}
		}
		append(e, kids);
		return e;
	};
	const ic = (name, cls) => h('span', { class: `codicon codicon-${name}${cls ? ` ${cls}` : ''}`, 'aria-hidden': 'true' });
	const spin = () => ic('loading', 'codicon-modifier-spin');
	/** A button with a codicon and a label. o: kind (primary | secondary | ghost), small, disabled, title, k, data. */
	const button = (label, icon, onclick, o = {}) => h(`button.ck-btn.ck-${o.kind || 'secondary'}`, {
		type: 'button', class: o.small ? 'ck-small' : '', disabled: !!o.disabled, title: o.title, k: o.k, onclick, 'data-save': o.save, 'aria-label': o.aria,
	}, icon && ic(icon), label && h('span', null, label));
	const iconButton = (icon, label, onclick, o = {}) => h('button.ck-icon-btn', { type: 'button', title: label, 'aria-label': label, onclick, disabled: !!o.disabled, k: o.k }, ic(icon));
	const busyTitle = () => state.running ? `Wait for "${state.running.title}" to finish, or cancel it` : undefined;
	/** A button that starts a job; disabled while a job runs. */
	const runButton = (label, icon, msg, o = {}) => button(label, icon, () => typeof msg === 'function' ? msg() : post(msg), {
		...o, disabled: o.disabled || !!state.running, title: busyTitle() || o.title,
	});
	const openButton = (label, icon, target, o = {}) => button(label, icon, () => post({ type: 'open', target, stage: o.stage, runId: o.runId }), { kind: 'secondary', ...o });
	const pathButton = (label, icon, path, o = {}) => button(label, icon, () => post({ type: 'openPath', path }), { kind: 'secondary', title: path, ...o });

	const str = v => v === undefined || v === null ? '' : String(v);
	const clone = v => JSON.parse(JSON.stringify(v));
	const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
	const isNum = v => v !== undefined && v !== null && isFinite(v);
	// Rounded, without the sign of a negative zero ("-0.000").
	const round = (v, d) => Number(v).toFixed(d).replace(/^-(?=0(\.0*)?$)/, '');
	const fixed = (v, d) => isNum(v) ? round(v, d) : '—';
	const unit = (v, d, u) => isNum(v) ? `${round(v, d)} ${u}` : '—';
	const percent = v => `${v >= 0.1 || v === 0 ? round(v, 2) : Number(v).toPrecision(2)}%`;
	const count = v => isNum(v) ? Number(v).toLocaleString('en-US') : '—';
	const power = mw => !isNum(mw) ? '—' : Math.abs(mw) < 0.1 ? `${(mw * 1000).toFixed(2)} µW` : `${mw.toFixed(3)} mW`;
	const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
	const duration = ms => !isNum(ms) ? '' : ms < 1000 ? `${Math.round(ms)} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round(ms % 60000 / 1000)} s`;
	const ago = iso => {
		const s = (Date.now() - Date.parse(iso)) / 1000;
		return !isFinite(s) ? '' : s < 45 ? 'just now' : s < 5400 ? `${Math.max(1, Math.round(s / 60))} min ago` : s < 86400 * 1.5 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`;
	};
	const elapsed = iso => {
		const s = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
		return isFinite(s) ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';
	};
	const cfg = () => state.project.config;
	const tool = name => state.tools.find(t => t.name === name);
	const missingTool = (...names) => {
		const t = names.map(tool).find(x => x && x.mode === 'unavailable');
		return t ? `${TOOL_LABEL[t.name] || t.name} is not installed: ${t.detail}` : undefined;
	};

	const STATUS = {
		passed: ['pass-filled', 'ok', 'Passed'], reused: ['pass', 'ok', 'Reused'], failed: ['error', 'bad', 'Failed'], error: ['error', 'bad', 'Error'],
		inconclusive: ['warning', 'warn', 'Inconclusive'], cancelled: ['circle-slash', 'muted', 'Cancelled'], running: ['loading', 'run', 'Running'],
		unavailable: ['circle-slash', 'muted', 'Unavailable'], 'not run': ['circle-large-outline', 'muted', 'Not run'],
	};
	const tone = s => (STATUS[s] || STATUS['not run'])[1];
	const statusLabel = s => (STATUS[s] || STATUS['not run'])[2];
	const statusIcon = s => {
		const [icon, t, label] = STATUS[s] || STATUS['not run'];
		return h('span', { class: `codicon codicon-${icon} ck-tone-${t}${s === 'running' ? ' codicon-modifier-spin' : ''}`, role: 'img', 'aria-label': label, title: label });
	};
	const toneOf = (v, bad, warn) => !isNum(v) ? 'muted' : bad(v) ? 'bad' : warn && warn(v) ? 'warn' : 'ok';

	// Lines of tool output, with errors and warnings tinted.
	const lineClass = l => /^(Error|ERROR)\b|\[ERROR|\bfatal\b/.test(l) ? 'ck-line-err' : /^(Warning|WARNING)\b|\[WARNING/.test(l) ? 'ck-line-warn' : '';
	const lines = textLines => textLines.map(l => {
		const c = lineClass(l);
		return c ? h('span', { class: c }, `${l}\n`) : `${l}\n`;
	});

	// ---- render loop: rebuild the page, keeping focus, selection and scroll positions -----------------------------

	const render = () => {
		const active = document.activeElement;
		const key = ui.focus || (active && active.dataset && active.dataset.k);
		let sel;
		try {
			sel = !ui.focus && active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : undefined;
		} catch {
			sel = undefined;
		}
		const scrolls = {};
		document.querySelectorAll('[data-scroll]').forEach(e => {
			scrolls[e.dataset.scroll] = { top: e.scrollTop, bottom: e.scrollHeight - e.scrollTop - e.clientHeight < 8 };
		});
		app.replaceChildren(...view());
		document.querySelectorAll('[data-scroll]').forEach(e => {
			const s = scrolls[e.dataset.scroll];
			e.scrollTop = e.dataset.stick && (!s || s.bottom) ? e.scrollHeight : s ? s.top : 0;
		});
		const target = key && app.querySelector(`[data-k="${CSS.escape(key)}"]`);
		if (target && !target.disabled) {
			target.focus({ preventScroll: true });
			try {
				if (sel) {
					target.setSelectionRange(sel[0], sel[1]);
				} else if (ui.focus && typeof target.value === 'string') {
					target.setSelectionRange(target.value.length, target.value.length);
				}
			} catch {
				// number inputs have no selection
			}
		}
		ui.focus = undefined;
	};

	const setTab = (tab, shell) => {
		if (TABS.some(t => t[0] === tab)) {
			ui.tab = tab;
		}
		if (shell && SHELLS.some(s => s[0] === shell)) {
			ui.shell = shell;
		}
		persist();
		if (state) {
			render();
		}
	};

	const view = () => {
		if (!state) {
			return [h('div.ck-loading', null, spin(), h('span', null, 'Loading Silicon Studio…'))];
		}
		if (!state.hasProject || !state.project) {
			return [banners(), noProject()];
		}
		return [header(), tabBar(), banners(), h('main.ck-main', {
			id: 'ck-panel', role: 'tabpanel', 'aria-labelledby': `ck-tab-${ui.tab}`, 'data-scroll': `main-${ui.tab}`, class: ui.tab === 'shells' ? 'ck-main-fill' : '',
		}, PANELS[ui.tab]())];
	};

	const banners = () => ui.errors.length ? h('div.ck-banners', { role: 'alert' }, ui.errors.map(e => h('div.ck-banner', null,
		ic('error', 'ck-tone-bad'), h('span.ck-banner-text', null, e.message),
		iconButton('close', 'Dismiss', () => { ui.errors = ui.errors.filter(x => x !== e); render(); })))) : '';

	let toastTimer;
	const toast = message => {
		let t = document.getElementById('ck-toast');
		if (!t) {
			t = h('div.ck-toast', { id: 'ck-toast', role: 'status', 'aria-live': 'polite' });
			document.body.appendChild(t);
		}
		t.textContent = message;
		t.classList.add('ck-show');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => t.classList.remove('ck-show'), 4000);
	};

	// A modal in-page overlay (confirmations, image lightbox). Escape or a click outside closes it.
	const overlay = (content, onClose, labelId) => {
		const prev = document.activeElement;
		const box = h('div.ck-overlay', { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': labelId }, content);
		const close = () => {
			box.remove();
			document.removeEventListener('keydown', onKey, true);
			if (prev && prev.isConnected) {
				prev.focus();
			}
		};
		const onKey = e => {
			if (e.key === 'Escape') {
				e.preventDefault();
				onClose();
			} else if (e.key === 'Tab') {
				const items = [...box.querySelectorAll('button:not([disabled])')];
				const i = items.indexOf(document.activeElement);
				if (items.length && (e.shiftKey ? i <= 0 : i === items.length - 1)) {
					e.preventDefault();
					items[e.shiftKey ? items.length - 1 : 0].focus();
				}
			}
		};
		box.addEventListener('mousedown', e => {
			if (e.target === box) {
				onClose();
			}
		});
		document.addEventListener('keydown', onKey, true);
		document.body.appendChild(box);
		return close;
	};

	const confirmDialog = (title, message, okLabel) => new Promise(resolve => {
		const done = v => {
			close();
			resolve(v);
		};
		const ok = h('button.ck-btn.ck-primary', { type: 'button', onclick: () => done(true) }, h('span', null, okLabel));
		const close = overlay(h('div.ck-dialog', null,
			h('h2.ck-dialog-title', { id: 'ck-dialog-title' }, ic('warning', 'ck-tone-warn'), h('span', null, title)),
			h('p.ck-dialog-text', null, message),
			h('div.ck-actions.ck-actions-end', null, h('button.ck-btn.ck-secondary', { type: 'button', onclick: () => done(false) }, h('span', null, 'Cancel')), ok)), () => done(false), 'ck-dialog-title');
		ok.focus();
	});

	const lightbox = (images, index) => {
		let i = index;
		const img = h('img.ck-lightbox-img', { alt: '' });
		const caption = h('div.ck-lightbox-caption');
		const show = () => {
			img.src = images[i].src;
			img.alt = images[i].label;
			caption.textContent = `${images[i].label}  ·  ${i + 1} of ${images.length}`;
		};
		const step = d => {
			i = (i + d + images.length) % images.length;
			show();
		};
		const closeBtn = iconButton('close', 'Close', () => close());
		const nav = images.length > 1;
		const close = overlay(h('figure.ck-lightbox', { onkeydown: e => {
			if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
				e.preventDefault();
				step(e.key === 'ArrowLeft' ? -1 : 1);
			}
		} },
		h('div.ck-lightbox-bar', null, caption, nav && iconButton('arrow-left', 'Previous image', () => step(-1)), nav && iconButton('arrow-right', 'Next image', () => step(1)), closeBtn),
		h('div.ck-lightbox-stage', null, img)), () => close(), undefined);
		show();
		closeBtn.focus();
	};

	// ---- forms: drafts kept in memory, reset from the state only when not dirty ---------------------------------

	const nOrNull = v => String(v).trim() === '' ? null : Number(v);
	const range = (e, key, v, min, max, what) => {
		if (String(v).trim() !== '' && !(isFinite(Number(v)) && Number(v) >= min && Number(v) <= max)) {
			e[key] = `${what} must be a number from ${min} to ${max}`;
		}
	};
	const typed = v => /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v.trim();
	// Rows [[key, value]] -> patch for an object section: removed keys become null, an emptied section is removed.
	const kvPatch = (rows, baseRows, conv) => {
		const now = rows.filter(r => r[0].trim());
		if (same(now, baseRows)) {
			return undefined;
		}
		if (!now.length) {
			return null;
		}
		const out = {};
		for (const [k] of baseRows) {
			out[k] = null;
		}
		for (const [k, v] of now) {
			out[k.trim()] = conv(v);
		}
		return out;
	};
	const cleanList = list => list.map(s => s.trim()).filter(Boolean);
	const PIN_SIDES = ['left', 'right', 'top', 'bottom'];
	const pinList = d => d.pins.map(r => ({ side: r.side, pins: r.pins.split(/[\s,]+/).filter(Boolean) })).filter(r => r.pins.length);

	const FORMS = {
		formal: {
			from: s => {
				const f = s.project.config.formal || {};
				return { mode: f.mode === 'bmc' ? 'bmc' : 'prove', depth: str(f.depth) };
			},
			check: d => {
				const e = {};
				if (String(d.depth).trim() !== '' && !(Number.isInteger(Number(d.depth)) && Number(d.depth) >= 1 && Number(d.depth) <= 1000)) {
					e.depth = 'Depth must be a whole number of cycles from 1 to 1000';
				}
				return e;
			},
			// Without a "formal" section, saving creates one: that turns formal on in the flow (Overview card, Run Full Flow).
			// (null deletes a key, but only inside an existing section: a new one gets just the values that are set.)
			patch: (d, b) => {
				const mode = d.mode === 'bmc' ? 'bmc' : null;
				const depth = nOrNull(d.depth);
				if (!cfg().formal) {
					return { patch: { formal: { ...(mode ? { mode } : {}), ...(depth ? { depth } : {}) } } };
				}
				return { patch: d.mode !== b.mode || d.depth !== b.depth ? { formal: { mode, depth } } : {} };
			},
		},
		sim: {
			from: s => {
				const tb = s.project.config.testbench || {};
				return { top: tb.top || '', timeout: str(tb.timeoutSeconds), plusargs: [...(tb.plusargs || [])], expected: tb.expectedOutput || '' };
			},
			check: d => {
				const e = {};
				if (!/^[A-Za-z_][\w$]*$/.test(d.top.trim())) {
					e.top = 'The testbench top module must be a Verilog identifier';
				}
				range(e, 'timeout', d.timeout, 1, 86400, 'Timeout');
				if (d.plusargs.some(p => p.trim() && !p.trim().startsWith('+'))) {
					e.plusargs = 'Plusargs start with "+", e.g. +SEED=1';
				}
				return e;
			},
			patch: (d, b) => {
				const tb = {};
				if (d.top !== b.top) {
					tb.top = d.top.trim();
				}
				if (d.timeout !== b.timeout) {
					tb.timeoutSeconds = nOrNull(d.timeout);
				}
				if (!same(cleanList(d.plusargs), cleanList(b.plusargs))) {
					tb.plusargs = cleanList(d.plusargs).length ? cleanList(d.plusargs) : null;
				}
				if (d.expected !== b.expected) {
					tb.expectedOutput = d.expected.trim() || null;
				}
				return { patch: Object.keys(tb).length ? { testbench: tb } : {} };
			},
		},
		synth: {
			from: s => {
				const c = s.project.config;
				const sy = c.synthesis || {};
				return {
					top: c.top || '', target: c.physical ? c.physical.platform : 'generic', liberty: sy.liberty || '', flatten: sy.flatten !== false, abc: sy.abc !== false,
					goal: sy.abcGoal || 'timing', period: str(s.project.clockPeriodNs),
					params: Object.entries(c.parameters || {}).map(([k, v]) => [k, String(v)]),
					defines: Object.entries(c.defines || {}).map(([k, v]) => [k, v === true ? '' : String(v)]),
					extra: [...(sy.extraCommands || [])],
				};
			},
			check: d => {
				const e = {};
				range(e, 'period', d.period, 0.001, 1e6, 'Clock period');
				const bad = rows => rows.find(([k]) => k.trim() && !/^[A-Za-z_][\w$]*$/.test(k.trim()));
				if (bad(d.params)) {
					e.params = `"${bad(d.params)[0]}" is not a parameter name`;
				}
				if (bad(d.defines)) {
					e.defines = `"${bad(d.defines)[0]}" is not a macro name`;
				}
				if (d.extra.some(x => /[;\r\n#`]/.test(x))) {
					e.extra = 'One Yosys pass per row (no ";", "#" or backticks)';
				}
				return e;
			},
			patch: (d, b) => {
				const p = {};
				const sy = {};
				if (d.top !== b.top) {
					p.top = d.top;
				}
				if (d.target !== b.target) {
					p.physical = d.target === 'generic' ? null : b.target === 'generic' ? { platform: d.target, utilization: 30, aspectRatio: 1, coreMargin: 2 } : { platform: d.target };
				}
				if (d.liberty !== b.liberty) {
					sy.liberty = d.liberty.trim() || null;
				}
				for (const [key, name] of [['flatten', 'flatten'], ['abc', 'abc'], ['goal', 'abcGoal']]) {
					if (d[key] !== b[key]) {
						sy[name] = d[key];
					}
				}
				if (!same(cleanList(d.extra), cleanList(b.extra))) {
					sy.extraCommands = cleanList(d.extra).length ? cleanList(d.extra) : null;
				}
				if (Object.keys(sy).length) {
					p.synthesis = sy;
				}
				const params = kvPatch(d.params, b.params, typed);
				if (params !== undefined) {
					p.parameters = params;
				}
				const defines = kvPatch(d.defines, b.defines, v => v.trim() === '' || v.trim() === 'true' ? true : v.trim() === 'false' ? false : typed(v));
				if (defines !== undefined) {
					p.defines = defines;
				}
				const before = d.period !== b.period && d.period.trim() ? [{ type: 'setClockPeriod', periodNs: Number(d.period) }] : [];
				return { patch: p, before };
			},
		},
		impl: {
			from: s => {
				const p = s.project.config.physical || {};
				const four = a => [0, 1, 2, 3].map(i => str(a && a[i]));
				return {
					engine: p.engine || 'auto', platform: p.platform || '', mode: p.dieArea ? 'fixed' : 'util', util: str(p.utilization), aspect: str(p.aspectRatio),
					margin: str(p.coreMargin), die: four(p.dieArea), core: four(p.coreArea), density: str(p.placeDensity), minLayer: p.minRoutingLayer || '',
					maxLayer: p.maxRoutingLayer || '', cts: p.ctsBuffer || '', pins: (p.pinConstraints || []).map(c => ({ side: c.side, pins: (c.pins || []).join(', ') })),
				};
			},
			check: d => {
				const e = {};
				if (d.mode === 'util') {
					range(e, 'util', d.util, 1, 95, 'Utilization');
					range(e, 'aspect', d.aspect, 0.05, 20, 'Aspect ratio');
					range(e, 'margin', d.margin, 0, 1000, 'Core margin');
				} else {
					const rect = (a, what) => {
						if (a.some(v => v.trim() === '' || !isFinite(Number(v)))) {
							return `${what} needs four numbers: x0 y0 x1 y1`;
						}
						const [x0, y0, x1, y1] = a.map(Number);
						return x1 > x0 && y1 > y0 ? undefined : `${what}: x1 must be greater than x0 and y1 greater than y0`;
					};
					const die = rect(d.die, 'Die area');
					const coreSet = d.core.some(v => v.trim() !== '');
					const core = coreSet ? rect(d.core, 'Core area') : undefined;
					if (die) {
						e.die = die;
					}
					if (core) {
						e.core = core;
					} else if (coreSet && !die) {
						const [a, c] = [d.die.map(Number), d.core.map(Number)];
						if (c[0] < a[0] || c[1] < a[1] || c[2] > a[2] || c[3] > a[3]) {
							e.core = 'The core area must lie inside the die area';
						}
					}
				}
				range(e, 'density', d.density, 0.01, 1, 'Place density');
				const layers = state && state.project ? state.project.routingLayers : [];
				if (d.minLayer && d.maxLayer && layers.indexOf(d.minLayer) > layers.indexOf(d.maxLayer)) {
					e.layers = 'The minimum routing layer must be below the maximum';
				}
				if (d.pins.some(r => r.pins.split(/[\s,]+/).filter(Boolean).some(p => !/^[\w$.*[\]]+$/.test(p)))) {
					e.pins = 'Pins are port names separated by commas, e.g. clk, rst, data[*]';
				}
				return e;
			},
			patch: (d, b) => {
				const p = {};
				const changed = key => !same(d[key], b[key]);
				for (const [key, name] of [['engine', 'engine'], ['platform', 'platform']]) {
					if (changed(key)) {
						p[name] = d[key];
					}
				}
				if (d.mode === 'util') {
					if (b.mode === 'fixed') {
						p.dieArea = null;
						p.coreArea = null;
					}
					if (changed('util') || b.mode === 'fixed') {
						p.utilization = nOrNull(d.util);
					}
					if (changed('aspect')) {
						p.aspectRatio = nOrNull(d.aspect);
					}
					if (changed('margin')) {
						p.coreMargin = nOrNull(d.margin);
					}
				} else {
					if (changed('die') || b.mode !== 'fixed') {
						p.dieArea = d.die.map(Number);
					}
					if (changed('core') || b.mode !== 'fixed') {
						p.coreArea = d.core.every(v => v.trim() === '') ? null : d.core.map(Number);
					}
				}
				if (changed('density')) {
					p.placeDensity = nOrNull(d.density);
				}
				for (const [key, name] of [['minLayer', 'minRoutingLayer'], ['maxLayer', 'maxRoutingLayer'], ['cts', 'ctsBuffer']]) {
					if (changed(key)) {
						p[name] = d[key] || null;
					}
				}
				if (!same(pinList(d), pinList(b))) {
					p.pinConstraints = pinList(d).length ? pinList(d) : null;
				}
				return { patch: Object.keys(p).length ? { physical: p } : {} };
			},
		},
	};

	const syncForms = () => {
		for (const [name, spec] of Object.entries(FORMS)) {
			const base = spec.from(state);
			const f = forms[name];
			if (!f || !f.dirty) {
				forms[name] = { base, draft: clone(base), dirty: false };
			} else {
				f.base = base;
				f.dirty = !same(f.draft, base);
			}
		}
	};
	const errorsOf = name => FORMS[name].check(forms[name].draft);
	const refreshForm = name => {
		const errs = errorsOf(name);
		app.querySelectorAll('[data-err]').forEach(e => {
			const [form, key] = e.dataset.err.split('.');
			if (form === name) {
				e.textContent = errs[key] || '';
			}
		});
		app.querySelectorAll(`[data-save="${name}"]`).forEach(b => {
			b.disabled = !forms[name].dirty || Object.keys(errs).length > 0;
		});
		app.querySelectorAll(`[data-dirty="${name}"]`).forEach(e => {
			e.hidden = !forms[name].dirty;
		});
	};
	const touch = (name, rerender) => {
		const f = forms[name];
		f.dirty = !same(f.draft, f.base);
		if (rerender) {
			render();
		} else {
			refreshForm(name);
		}
	};
	/** Saves a form through saveConfig (deep merge); `then` runs after the save. Returns false when the form is invalid. */
	const save = (name, then) => {
		const f = forms[name];
		const errs = errorsOf(name);
		if (Object.keys(errs).length) {
			toast(Object.values(errs)[0]);
			return false;
		}
		const { patch, before } = FORMS[name].patch(f.draft, f.base);
		for (const m of before || []) {
			post(m);
		}
		if (Object.keys(patch).length || then) {
			post({ type: 'saveConfig', patch, then });
		}
		f.base = clone(f.draft);
		f.dirty = false;
		render();
		return true;
	};
	const saveThen = (name, msg) => forms[name].dirty ? save(name, msg) : post(msg);
	const saveButton = name => button('Save', 'save', () => save(name), { save: name, k: `save-${name}`, disabled: !forms[name].dirty || Object.keys(errorsOf(name)).length > 0 });
	const dirtyNote = name => h('span.ck-dirty', { 'data-dirty': name, hidden: !forms[name].dirty }, ic('circle-filled'), 'Unsaved changes');

	const fid = (form, key) => `f-${form}-${key}`;
	const errLine = (form, key) => h('div.ck-err', { 'data-err': `${form}.${key}`, role: 'alert' }, errorsOf(form)[key] || '');
	const field = (label, forId, control, o = {}) => h('div.ck-field', { class: o.cls },
		h('label.ck-label', { htmlFor: forId }, label),
		h('div.ck-control', null, control, o.hint && h('div.ck-hint', null, o.hint), o.err && errLine(...o.err)));
	const input = (form, key, o = {}) => h('input.ck-input', {
		id: fid(form, key), k: fid(form, key), type: o.type || 'text', value: forms[form].draft[key], placeholder: o.placeholder, min: o.min, max: o.max,
		step: o.step || (o.type === 'number' ? 'any' : undefined), spellcheck: false, disabled: o.disabled, class: o.cls, 'aria-label': o.aria,
		oninput: e => {
			forms[form].draft[key] = e.target.value;
			touch(form);
		},
	});
	const select = (form, key, options, o = {}) => {
		const cur = forms[form].draft[key];
		const opts = options.map(x => Array.isArray(x) ? x : [x, x]);
		return h('select.ck-select', {
			id: fid(form, key), k: fid(form, key), disabled: o.disabled, class: o.cls, 'aria-label': o.aria,
			onchange: e => o.onchange ? o.onchange(e.target.value) : (forms[form].draft[key] = e.target.value, touch(form, true)),
		}, opts.map(([v, l, off]) => h('option', { value: v, selected: v === cur, disabled: !!off }, l)));
	};
	const check = (form, key, label, o = {}) => h('label.ck-check', { title: o.title },
		h('input', { type: 'checkbox', id: fid(form, key), k: fid(form, key), checked: !!forms[form].draft[key], disabled: o.disabled, onchange: e => {
			forms[form].draft[key] = e.target.checked;
			touch(form, true);
		} }), h('span', null, label));
	const listEditor = (form, key, placeholder, addLabel) => {
		const items = forms[form].draft[key];
		return h('div.ck-rows', null, items.map((v, i) => h('div.ck-row', null,
			h('input.ck-input', { value: v, k: `${fid(form, key)}-${i}`, placeholder, spellcheck: false, 'aria-label': `${addLabel} ${i + 1}`, oninput: e => {
				items[i] = e.target.value;
				touch(form);
			} }),
			iconButton('close', `Remove ${addLabel.toLowerCase()} ${i + 1}`, () => {
				items.splice(i, 1);
				touch(form, true);
			}))),
		button(`Add ${addLabel}`, 'add', () => {
			items.push('');
			ui.focus = `${fid(form, key)}-${items.length - 1}`;
			touch(form, true);
		}, { kind: 'ghost', small: true, k: `${fid(form, key)}-add` }));
	};
	const kvEditor = (form, key, [kph, vph], addLabel) => {
		const rows = forms[form].draft[key];
		return h('div.ck-rows', null, rows.map((r, i) => h('div.ck-row', null,
			h('input.ck-input.ck-kv-key', { value: r[0], k: `${fid(form, key)}-${i}-k`, placeholder: kph, spellcheck: false, 'aria-label': `${addLabel} ${i + 1} name`, oninput: e => {
				r[0] = e.target.value;
				touch(form);
			} }),
			h('span.ck-eq', { 'aria-hidden': 'true' }, '='),
			h('input.ck-input', { value: r[1], k: `${fid(form, key)}-${i}-v`, placeholder: vph, spellcheck: false, 'aria-label': `${addLabel} ${i + 1} value`, oninput: e => {
				r[1] = e.target.value;
				touch(form);
			} }),
			iconButton('close', `Remove ${r[0] || addLabel.toLowerCase()}`, () => {
				rows.splice(i, 1);
				touch(form, true);
			}))),
		button(`Add ${addLabel}`, 'add', () => {
			rows.push(['', '']);
			ui.focus = `${fid(form, key)}-${rows.length - 1}-k`;
			touch(form, true);
		}, { kind: 'ghost', small: true, k: `${fid(form, key)}-add` }));
	};

	// ---- page parts ---------------------------------------------------------------------------------------------

	const sectionHead = (title, ...right) => h('div.ck-box-head', null, h('h2.ck-h', null, title), h('div.ck-spacer'), ...right);
	const box = (title, right, ...body) => h('section.ck-box', null, title && sectionHead(title, ...(right || [])), ...body);
	const empty = (icon, title, textContent, ...actions) => h('div.ck-empty', null, ic(icon, 'ck-empty-icon'), h('div.ck-empty-title', null, title), textContent && h('p', null, textContent), actions.length > 0 && h('div.ck-actions.ck-actions-center', null, actions));
	const metric = (label, value, o = {}) => h('div.ck-metric', { class: `ck-m-${o.tone || 'plain'}`, title: o.title },
		h('div.ck-metric-label', null, label), h('div.ck-metric-value', null, value), o.sub && h('div.ck-metric-sub', null, o.sub));
	const kvTable = (rows, caption) => h('table.ck-kvt', null, caption && h('caption', null, caption),
		h('tbody', null, rows.filter(Boolean).map(([k, v, t]) => h('tr', null, h('th', { scope: 'row' }, k), h('td', { class: t ? `ck-tone-${t}` : '' }, v)))));
	const runLine = r => r && h('div.ck-runline', null, statusIcon(r.status), h('span.ck-runline-sum', { title: r.summary }, r.summary),
		h('span.ck-muted', { 'data-ago': r.startedAt }, ago(r.startedAt)), r.stale && h('span.ck-badge.ck-badge-warn', { title: 'Inputs changed since this run' }, 'stale'));

	const header = () => {
		const p = state.project;
		const platform = p.config.physical && p.config.physical.platform;
		const r = state.running;
		return h('header.ck-header', null,
			h('div.ck-ident', null, ic('chip', 'ck-logo'), h('div.ck-ident-text', null,
				h('div.ck-name', { title: p.root }, p.name),
				h('div.ck-meta', null, h('span', null, 'top ', h('code', null, p.top || '—')),
					platform ? h('span.ck-chip', { title: 'Physical platform (process and cell library)' }, ic('layers'), platform)
						: h('span.ck-chip.ck-chip-muted', { title: 'No "physical" section: synthesis maps to generic gates or synthesis.liberty' }, 'generic gates')))),
			h('div.ck-spacer'),
			r && h('div.ck-job', { role: 'status' }, spin(), h('span.ck-job-title', { title: r.title }, r.title), h('span.ck-job-time', { 'data-elapsed': r.startedAt }, elapsed(r.startedAt)),
				button('Cancel', 'debug-stop', () => post({ type: 'cancel' }), { small: true, k: 'cancel', title: 'Stop the running job' })),
			runButton('Run Full Flow', 'run-all', { type: 'run', step: 'flow' }, { kind: 'primary', k: 'run-flow', title: 'Lint, simulate, prove properties (when configured), synthesize, check equivalence, place and route, then verify' }));
	};

	const tabAlert = tab => {
		const bad = s => s && tone(s.status) === 'bad';
		const so = state.signoff || {};
		const t = so.timing || {};
		const failing = {
			sim: bad(state.runs.sim) || bad(state.runs.lint) || bad(state.runs.formal),
			synth: bad(state.runs.synth) || bad(state.runs.equiv),
			impl: bad(state.runs.pnr),
			signoff: (t.setupWsNs < 0) || (t.holdWsNs < 0) || ((so.routing || {}).drc > 0) || (state.verify && tone(state.verify.status) === 'bad'),
			// the latest analysis: signoff once place and route has run, else post-synthesis
			timing: [tmSources().find(x => x.id === 'signoff') || tmSources()[0]].some(x => x && (x.summary.wns < 0 || x.summary.holdWs < 0)),
		}[tab];
		return failing ? h('span.ck-tab-dot', { title: 'Has failures' }) : '';
	};
	const tabBar = () => h('nav.ck-tabs', { role: 'tablist', 'aria-label': 'Cockpit sections', onkeydown: e => {
		const i = TABS.findIndex(t => t[0] === ui.tab);
		const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : undefined;
		if (next !== undefined) {
			e.preventDefault();
			const t = TABS[(next + TABS.length) % TABS.length][0];
			ui.focus = `tab-${t}`;
			setTab(t);
		}
	} }, TABS.map(([id, label, icon]) => h('button.ck-tab', {
		type: 'button', role: 'tab', id: `ck-tab-${id}`, k: `tab-${id}`, 'aria-selected': String(id === ui.tab), 'aria-controls': 'ck-panel', tabIndex: id === ui.tab ? 0 : -1,
		onclick: () => setTab(id),
	}, ic(icon), h('span', null, label), tabAlert(id))));

	const noProject = () => h('main.ck-main.ck-noproject', null, h('div.ck-hero', null,
		ic('chip', 'ck-hero-icon'),
		h('h1', null, 'No Silicon Studio Project'),
		h('p', null, 'The cockpit drives a project: a folder with a ', h('code', null, 'silicon.json'), ' file that names the RTL sources, the top module, the testbench, the constraints and the physical platform.'),
		h('ol.ck-steps', null,
			h('li', null, h('strong', null, 'Open a project folder: '), 'File › Open Folder… and pick a folder that contains silicon.json.'),
			h('li', null, h('strong', null, 'Or create one: '), 'New Project builds silicon.json, a testbench and an SDC file from your own Verilog files (or an empty starter module); the Johnson counter and PWM generator are there as examples.'),
			h('li', null, 'This page then shows every step of the flow, from lint and simulation to place and route and the GDSII export.')),
		h('div.ck-actions', null,
			button('New Project…', 'new-folder', () => post({ type: 'open', target: 'newProject' }), { kind: 'primary', k: 'new-project' }),
			openButton('Open Folder…', 'folder-opened', 'openFolder', { k: 'open-folder' }),
			openButton('Set Up Tools…', 'tools', 'setupTools', { k: 'setup-tools', title: 'Install Yosys, Icarus Verilog, Verilator, KLayout, Magic, Netgen, the sky130 PDK and OpenROAD-flow-scripts' })),
		enginesPanel()));

	// ---- overview ---------------------------------------------------------------------------------------------

	const stageOf = stage => ((state.pnr && state.pnr.stages) || []).find(s => s.stage === stage);
	const pipeline = () => {
		const runs = state.runs;
		const running = kind => state.running && state.running.kind === kind;
		const front = (kind, title, open) => {
			const r = runs[kind];
			return { id: kind, title, status: running(kind) ? 'running' : r ? r.status : 'not run', summary: r ? r.summary : 'Not run yet', when: r && r.startedAt, ms: r && r.durationMs, stale: r && r.stale, run: { type: 'run', step: kind }, open };
		};
		const pr = runs.pnr;
		const back = STAGES.map(([stage, label]) => {
			const s = stageOf(stage);
			const ran = s && s.status !== 'not run';
			return {
				id: stage, title: label, status: running('pnr') ? 'running' : s ? s.status : 'not run', summary: ran ? s.headline || statusLabel(s.status) : 'Not run yet',
				when: ran && pr && pr.startedAt, stale: ran && pr && pr.stale, run: { type: 'pnr', action: 'runTo', stage }, runTitle: `Run place and route through ${label.toLowerCase()}`,
				open: s && s.hasCheckpoint ? { label: 'Layout', icon: 'layers', msg: { type: 'open', target: 'layout', stage } } : undefined,
			};
		});
		const v = state.verify;
		const vr = runs.verify;
		const report = v && (v.checks || []).find(c => c.report);
		const gds = state.pnr && state.pnr.gds;
		return [
			{ id: 'front', title: 'Front End', cards: [
				front('lint', 'Lint', runs.lint && { label: 'Log', icon: 'output', msg: { type: 'open', target: 'runLog', runId: runs.lint.id } }),
				front('sim', 'Simulation', { label: 'Waveform', icon: 'pulse', msg: { type: 'open', target: 'waveform' }, disabled: !(state.sim && state.sim.hasWaveform), title: 'Open the VCD waveform of the last simulation' }),
				// Formal is a step of the flow once silicon.json has a "formal" section (Run Full Flow runs it then).
				cfg().formal && formalCard(front),
				front('synth', 'Synthesis', { label: 'Schematic', icon: 'circuit-board', msg: { type: 'open', target: 'schematic-gate' }, disabled: !runs.synth || runs.synth.status !== 'passed' }),
				front('equiv', 'Equivalence', runs.equiv && { label: 'Log', icon: 'output', msg: { type: 'open', target: 'equivLog' } }),
			].filter(Boolean) },
			{ id: 'back', title: 'Back End', cards: back },
			{ id: 'verify', title: 'Verification & Export', cards: [
				{ id: 'verify', title: 'Physical verification', status: running('verify') ? 'running' : v ? v.status : vr ? vr.status : 'not run', summary: v ? v.summary : vr ? vr.summary : 'DRC and LVS of the GDSII',
					when: vr && vr.startedAt, stale: vr && vr.stale, run: { type: 'run', step: 'verify' }, runTitle: 'Run DRC and LVS', open: report && { label: 'Report', icon: 'go-to-file', msg: { type: 'openPath', path: report.report } } },
				{ id: 'export', title: 'Export', status: gds ? 'passed' : 'not run', summary: gds ? `GDSII ready: ${gds.split('/').pop()}` : 'Handoff bundle; GDSII after place and route', run: { type: 'run', step: 'export' },
					runLabel: 'Export', runTitle: 'Export the handoff bundle (zip)', open: gds && { label: 'Reveal', icon: 'folder-opened', msg: { type: 'open', target: 'revealGds' } } },
			] },
		];
	};
	const card = c => h('article.ck-card', { class: `ck-card-${tone(c.status)}`, 'aria-label': `${c.title}: ${statusLabel(c.status)}` },
		h('div.ck-card-head', null, statusIcon(c.status), h('h3.ck-card-title', null, c.title), c.stale && h('span.ck-badge.ck-badge-warn', { title: 'Inputs changed since this run' }, 'stale')),
		h('p.ck-card-sum', { title: c.summary }, c.status === 'running' ? 'Running…' : c.summary),
		h('div.ck-card-meta', null, c.when ? h('span', { 'data-ago': c.when }, ago(c.when)) : h('span', null, statusLabel(c.status)), isNum(c.ms) && h('span', null, duration(c.ms))),
		h('div.ck-card-actions', null,
			runButton(c.runLabel || 'Run', 'play', c.run, { small: true, k: `card-${c.id}-run`, title: c.runTitle || `Run ${c.title.toLowerCase()}` }),
			c.open && button(c.open.label, c.open.icon, () => post(c.open.msg), { small: true, kind: 'ghost', k: `card-${c.id}-open`, disabled: c.open.disabled, title: c.open.title })));

	const progress = groups => {
		const cards = groups.flatMap(g => g.cards).filter(c => c.id !== 'export');
		const done = cards.filter(c => tone(c.status) === 'ok').length;
		const failed = cards.filter(c => tone(c.status) === 'bad').length;
		return h('div.ck-progress', null,
			h('div.ck-progress-text', null, h('strong', null, `${done} of ${cards.length}`), ' steps passed', failed ? h('span.ck-tone-bad', null, ` · ${failed} failed`) : '',
				state.runs.pnr && state.pnr && state.pnr.scenario ? h('span.ck-muted', null, ` · scenario ${state.pnr.scenario}`) : ''),
			h('div.ck-progress-bar', { role: 'img', 'aria-label': `${done} of ${cards.length} steps passed` }, cards.map(c => h('span', { class: `ck-seg-${tone(c.status)}`, title: `${c.title}: ${statusLabel(c.status)}` }))));
	};

	const enginesPanel = () => box('Engines', [
		state.tools.some(t => t.mode === 'unavailable') && button('Set Up Tools', 'tools', () => post({ type: 'open', target: 'setupTools' }), { kind: 'ghost', small: true, k: 'engines-setup' }),
		button('Engine Status', 'info', () => post({ type: 'open', target: 'engineStatus' }), { kind: 'ghost', small: true, k: 'engines' })].filter(Boolean),
		h('ul.ck-tools', null, state.tools.map(t => h('li.ck-tool', { title: t.detail },
			h('span.ck-dot', { class: `ck-dot-${t.mode}`, role: 'img', 'aria-label': t.mode }),
			h('span.ck-tool-name', null, TOOL_LABEL[t.name] || t.name),
			h('span.ck-tool-ver', null, t.mode === 'unavailable' ? 'not installed' : `${t.version || ''}${t.mode === 'wasm' ? ' (wasm)' : ''}`)))));

	const logPanel = () => h('section.ck-box.ck-log', null,
		h('div.ck-box-head', null,
			h('button.ck-disclosure', { type: 'button', 'aria-expanded': String(ui.logOpen), k: 'log-toggle', onclick: () => {
				ui.logOpen = !ui.logOpen;
				persist();
				render();
			} }, ic(ui.logOpen ? 'chevron-down' : 'chevron-right'), h('h2.ck-h', null, 'Log')),
			h('span.ck-count', { id: 'ck-log-count' }, plural(log.length, 'line')),
			state.running && h('span.ck-live', null, h('span.ck-live-dot'), 'live'),
			h('div.ck-spacer'),
			button('Clear', 'clear-all', () => {
				log = [];
				render();
			}, { kind: 'ghost', small: true, disabled: !log.length, k: 'log-clear' })),
		ui.logOpen && h('pre.ck-log-body', { id: 'ck-log', 'data-scroll': 'log', 'data-stick': '1', tabIndex: 0, 'aria-label': 'Job log' },
			log.length ? lines(log) : h('span.ck-muted', null, 'No output yet. The output of the running job appears here.')));

	const appendLog = more => {
		if (!Array.isArray(more) || !more.length) {
			return;
		}
		log.push(...more.map(String));
		const drop = Math.max(0, log.length - LOG_CAP);
		log.splice(0, drop);
		const body = document.getElementById('ck-log');
		if (body) {
			const stick = body.scrollHeight - body.scrollTop - body.clientHeight < 8;
			if (body.firstChild && body.firstChild.nodeType === 1 && body.firstChild.classList.contains('ck-muted')) {
				body.replaceChildren();
			}
			append(body, lines(more.slice(-LOG_CAP)));
			while (body.childNodes.length > LOG_CAP) {
				body.firstChild.remove();
			}
			if (stick) {
				body.scrollTop = body.scrollHeight;
			}
		}
		const n = document.getElementById('ck-log-count');
		if (n) {
			n.textContent = plural(log.length, 'line');
		}
	};

	const overviewTab = () => {
		const groups = pipeline();
		return [
			h('div.ck-overview', null,
				h('div.ck-pipeline', null, progress(groups), groups.map(g => h('section.ck-group', { class: `ck-group-${g.id}`, 'aria-label': g.title },
					h('h2.ck-h', null, g.title), h('div.ck-cards', { class: `ck-cards-${g.cards.length}` }, g.cards.map(card))))),
				h('aside.ck-side', null, enginesPanel())),
			logPanel(),
		];
	};

	// ---- simulation ---------------------------------------------------------------------------------------------

	const VERDICT = { passed: 'PASS', failed: 'FAIL', inconclusive: 'No Verdict', error: 'Error', cancelled: 'Cancelled', running: 'Running' };
	const simTab = () => {
		const p = state.project;
		const tb = p.config.testbench;
		const r = state.runs.sim;
		const sim = state.sim;
		const settings = box('Testbench', [dirtyNote('sim')], !tb
			? empty('beaker', 'No Testbench Configured', 'Add a "testbench" section to silicon.json, e.g. { "sources": ["tb/top_tb.v"], "top": "top_tb" }.', openButton('Open silicon.json', 'go-to-file', 'config'))
			: [
				h('div.ck-form', null,
					field('Top module', fid('sim', 'top'), input('sim', 'top', { placeholder: 'testbench module' }), { err: ['sim', 'top'] }),
					field('Timeout (s)', fid('sim', 'timeout'), input('sim', 'timeout', { type: 'number', min: 1, placeholder: '120', cls: 'ck-w-n' }), { hint: 'The simulation is stopped after this time.', err: ['sim', 'timeout'] }),
					field('Plusargs', `${fid('sim', 'plusargs')}-add`, listEditor('sim', 'plusargs', '+NAME=value', 'Plusarg'), { err: ['sim', 'plusargs'] }),
					field('Expected output', fid('sim', 'expected'), input('sim', 'expected', { placeholder: `tb/${tb.top || 'top'}.expected` }),
						{ hint: 'A file with the lines the testbench must print ($display / $monitor); each run is compared with it line by line.' }),
					field('Testbench files', undefined, (p.tbFiles || []).length ? h('ul.ck-files', null, p.tbFiles.map(f => h('li', null, ic('file-code'), h('code', null, f)))) : h('span.ck-muted', null, 'No testbench files found'))),
				h('div.ck-actions', null,
					saveButton('sim'),
					runButton('Run Lint', 'checklist', () => saveThen('sim', { type: 'run', step: 'lint' }), { k: 'sim-lint', disabled: !!missingTool('verilator', 'iverilog') && !!missingTool('yosys') }),
					runButton('Run Simulation', 'play', () => saveThen('sim', { type: 'run', step: 'sim' }), { kind: 'primary', k: 'sim-run', disabled: !!missingTool('iverilog', 'vvp'), title: missingTool('iverilog', 'vvp') || 'Compile with Icarus Verilog and run the testbench' }),
					openButton('Open Waveform', 'pulse', 'waveform', { disabled: !(sim && sim.hasWaveform), title: 'Open the VCD written by $dumpfile/$dumpvars', k: 'sim-wave' }),
					runButton('Use Current Output as Expected', 'pass', { type: 'acceptGolden' }, { k: 'sim-golden', disabled: !(sim && sim.lines && sim.lines.length), title: 'Write the last output as the expected output (golden file)' })),
			]);
		return [h('div.ck-split', null, settings, h('div.ck-stack', null, simResult(r, sim))), formalSection()];
	};
	const simResult = (r, sim) => {
		if (!r && !sim) {
			return box('Output', null, empty('pulse', 'No Simulation Yet', 'Run Simulation compiles the RTL and the testbench with Icarus Verilog, runs it and shows what the testbench prints.'));
		}
		const status = state.running && state.running.kind === 'sim' ? 'running' : r ? r.status : 'not run';
		const g = sim && sim.golden;
		const diff = g && !g.matched && g.firstDifference;
		const out = (sim && sim.lines) || [];
		return [
			h('div.ck-verdict', { class: `ck-verdict-${tone(status)}`, role: 'status' }, statusIcon(status),
				h('div.ck-verdict-text', null, h('strong', null, VERDICT[status] || statusLabel(status)), r && h('span', null, r.summary)),
				r && h('span.ck-muted', { 'data-ago': r.startedAt }, ago(r.startedAt)), r && r.stale && h('span.ck-badge.ck-badge-warn', { title: 'Sources changed since this run' }, 'stale')),
			g && (g.matched
				? h('div.ck-golden.ck-golden-ok', null, ic('pass', 'ck-tone-ok'), h('span', null, 'Matches ', h('code', null, g.file), `: ${g.compared} of ${g.expected} lines`))
				: h('div.ck-golden.ck-golden-bad', null,
					h('div.ck-golden-head', null, ic('diff', 'ck-tone-bad'), h('span', null, 'Differs from ', h('code', null, g.file), diff ? ` at line ${diff.line}` : '', ` · ${g.compared} of ${g.expected} expected lines compared`)),
					diff && h('div.ck-diff', null,
						h('span.ck-diff-label', null, 'Expected'), h('code.ck-diff-exp', null, diff.expected || '(nothing)'),
						h('span.ck-diff-label', null, 'Actual'), h('code.ck-diff-act', null, diff.actual || '(nothing)')))),
			box('Console', [h('span.ck-count', null, plural(out.length, 'line')), sim && sim.endTime && h('span.ck-muted', null, `ended at ${sim.endTime}`)],
				out.length ? h('div.ck-console', { 'data-scroll': 'sim-console', role: 'log', tabIndex: 0 }, out.map((l, i) => h('div.ck-cline', { class: diff && diff.line === i + 1 ? 'ck-cline-bad' : '' },
					h('span.ck-ln', { 'aria-hidden': 'true' }, i + 1), h('span.ck-ctext', null, l || ' '))))
					: h('p.ck-muted.ck-pad', null, 'The testbench printed nothing ($display / $monitor).')),
		];
	};

	// ---- formal verification (in the Simulation tab) -------------------------------------------------------------

	const FORMAL_VERDICT = { proven: ['Proven', 'ok'], failed: ['Counterexample', 'bad'], bounded: ['Not Proven', 'warn'], none: ['No Properties', 'warn'], error: ['Error', 'bad'] };
	const formalTop = () => (cfg().formal && cfg().formal.top) || state.project.top;
	const formalCard = front => {
		const f = state.formal;
		const c = front('formal', 'Formal', f && f.hasCex
			? { label: 'Trace', icon: 'pulse', msg: { type: 'open', target: 'waveform', runId: f.id }, title: 'Open the counterexample trace in the waveform viewer' }
			: state.runs.formal && { label: 'Log', icon: 'output', msg: { type: 'open', target: 'runLog', runId: state.runs.formal.id } });
		return { ...c, runTitle: 'Prove the assert() properties (Yosys SAT)', summary: state.runs.formal ? c.summary : 'Prove assert() properties with Yosys SAT' };
	};
	const formalForm = () => {
		const d = forms.formal.draft;
		const bmc = d.mode === 'bmc';
		return box('Formal Verification', [dirtyNote('formal')],
			h('p.ck-hint.ck-formal-intro', null, 'Proves the ', h('code', null, 'assert()'), ' properties of ', h('code', null, formalTop()), ' under its ', h('code', null, 'assume()'),
				' constraints with Yosys SAT. Properties go inside ', h('code', null, '`ifdef FORMAL'), '.',
				!cfg().formal ? ' Saving or running here adds a "formal" section to silicon.json, so Run Full Flow includes it.' : ''),
			h('div.ck-form', null,
				field('Method', 'f-formal-mode-prove', h('div.ck-seg.ck-seg-small', { role: 'radiogroup', 'aria-label': 'Method' }, [['prove', 'Prove (k-induction)'], ['bmc', 'Bounded (BMC)']].map(([m, l]) => h('button.ck-seg-btn', {
					type: 'button', role: 'radio', id: `f-formal-mode-${m}`, k: `f-formal-mode-${m}`, 'aria-checked': String(d.mode === m), onclick: () => {
						d.mode = m;
						touch('formal', true);
					},
				}, l))), { hint: bmc ? 'Searches for a counterexample within the depth. Passing is not a proof.' : 'Proves the properties hold in every cycle, with induction lengths up to the max depth.' }),
				field(bmc ? 'Depth (cycles)' : 'Max induction depth', fid('formal', 'depth'), input('formal', 'depth', { type: 'number', min: 1, max: 1000, step: 1, placeholder: '20', cls: 'ck-w-n' }), { err: ['formal', 'depth'] })),
			h('div.ck-actions', null,
				saveButton('formal'),
				runButton('Run Formal', 'verified', () => forms.formal.dirty || !cfg().formal ? save('formal', { type: 'run', step: 'formal' }) : post({ type: 'run', step: 'formal' }), { kind: 'primary', k: 'formal-run', disabled: !!missingTool('yosys'), title: missingTool('yosys') || 'Run yosys sat on the RTL and its properties' }),
				h('button.ck-btn.ck-secondary.ck-flip-btn', { type: 'button', k: 'formal-flip', title: `Ask Flip, the on-device assistant, to write assert() properties for ${formalTop()}`,
					onclick: () => post({ type: 'formal.ask' }) }, flipIcon(), h('span', null, 'Write Properties with Flip'))));
	};
	const formalResult = () => {
		const f = state.formal;
		const running = state.running && state.running.kind === 'formal';
		if (!f && !running) {
			return box('Result', null, empty('verified', 'No Formal Run Yet', 'Run Formal checks every assert() in the design. Without properties yet, Flip can write some from the RTL.'));
		}
		if (!f) {
			return h('div.ck-verdict.ck-verdict-run', { role: 'status' }, statusIcon('running'), h('div.ck-verdict-text', null, h('strong', null, 'Running'), h('span', null, 'Proving properties…')));
		}
		const [label, t] = FORMAL_VERDICT[f.result] || FORMAL_VERDICT.error;
		const status = running ? 'running' : f.status;
		const r = state.runs.formal;
		const shown = f.result === 'bounded' && f.mode === 'bmc' ? ['No Counterexample', 'ok'] : [label, t];
		return [
			h('div.ck-verdict', { class: `ck-verdict-${running ? 'run' : shown[1]}`, role: 'status' }, statusIcon(status),
				h('div.ck-verdict-text', null, h('strong', null, running ? 'Running' : shown[0]), h('span', null, f.summary)),
				r && h('span.ck-muted', { 'data-ago': r.startedAt }, ago(r.startedAt)), r && r.stale && h('span.ck-badge.ck-badge-warn', { title: 'Sources changed since this run' }, 'stale')),
			h('div.ck-metrics.ck-formal-metrics', null,
				metric('Assertions', count(f.assertions), { tone: f.assertions ? 'plain' : 'warn' }),
				f.result === 'proven' ? metric('Induction', `k = ${f.steps}`, { sub: `of ${f.depth} max`, title: 'Induction length that closed the proof' })
					: f.result === 'failed' ? metric('Fails at', `cycle ${f.steps}`, { tone: 'bad', sub: plural(f.failed.length || 1, 'assertion') })
						: f.result === 'bounded' ? metric(f.mode === 'bmc' ? 'Checked' : 'Bounded', plural(f.depth, 'cycle'), { tone: f.mode === 'prove' ? 'warn' : 'plain' }) : '',
				metric('Method', f.mode === 'bmc' ? 'BMC' : 'k-induction', { sub: h('code', null, f.top) })),
			f.result === 'failed' && f.failed.length > 0 && box('Failing Assertions', [h('span.ck-count', null, `cycle ${f.steps}`)],
				h('ul.ck-asserts', null, f.failed.map((a, i) => h('li.ck-assert', null, ic('error', 'ck-tone-bad'),
					h('code.ck-assert-expr', { title: a.expr || '' }, a.expr || 'assert(…)'),
					a.path ? h('button.ck-link.ck-assert-loc', { type: 'button', k: `formal-loc-${i}`, title: `Open ${a.file}:${a.line}`, onclick: () => post({ type: 'openPath', path: a.path, line: a.line }) },
						`${a.file.split('/').pop()}:${a.line}`) : h('span.ck-muted', null, a.file ? `${a.file}:${a.line}` : ''))))),
			f.result === 'bounded' && f.mode === 'prove' && h('div.ck-note.ck-note-warn', null, ic('info'), h('span', null,
				`No counterexample in ${plural(f.depth, 'cycle')}, but induction did not close. Raise the depth, or add assertions that describe the reachable states (invariants).`)),
			h('div.ck-actions', null,
				f.hasCex && openButton('Open Counterexample', 'pulse', 'waveform', { runId: f.id, kind: 'primary', k: 'formal-cex', title: 'Open cex.vcd in the waveform viewer: time = cycle' }),
				openButton('Open Log', 'output', 'runLog', { runId: f.id, k: 'formal-log' })),
		];
	};
	const formalSection = () => h('div.ck-split.ck-formal', null, formalForm(), h('div.ck-stack', null, formalResult()));

	// ---- synthesis ----------------------------------------------------------------------------------------------

	const synthTab = () => {
		const p = state.project;
		const f = forms.synth;
		const d = f.draft;
		const generic = d.target === 'generic';
		const modules = p.modules.includes(d.top) || !d.top ? p.modules : [d.top, ...p.modules];
		const onTarget = async v => {
			if (v === 'generic' && f.base.target !== 'generic') {
				const ok = await confirmDialog('Switch to Generic Gates?', 'Saving this removes the "physical" section from silicon.json (platform, floorplan settings and scenarios). Synthesis then maps to generic gates or to the Liberty file you give, and place and route is no longer available.', 'Switch to Generic');
				if (!ok) {
					render();
					return;
				}
			}
			d.target = v;
			touch('synth', true);
		};
		const sdc = p.sdcFiles[0];
		const settings = box('Synthesis Settings', [dirtyNote('synth')],
			h('div.ck-form', null,
				field('Top module', fid('synth', 'top'), select('synth', 'top', modules.length ? modules : [['', 'no modules found']])),
				field('Target', fid('synth', 'target'), select('synth', 'target', [...p.platforms.map(x => [x, `${x} cell library`]), ['generic', 'Generic gates (no cell library)']], { onchange: onTarget }),
					{ hint: generic ? 'Without a platform, synthesis stops at the netlist.' : 'Maps to the platform\'s standard cells, ready for place and route.' }),
				generic && field('Liberty file', fid('synth', 'liberty'), input('synth', 'liberty', { placeholder: 'lib/cells.lib (optional)' }), { hint: 'Optional .lib for technology mapping and area. Leave empty for generic gates.' }),
				field('Options', fid('synth', 'flatten'), h('div.ck-checks', null,
					check('synth', 'flatten', 'Flatten hierarchy'),
					check('synth', 'abc', 'ABC logic optimization and mapping'))),
				field('ABC goal', fid('synth', 'goal'), select('synth', 'goal', [['timing', 'Timing (clock period as delay target)'], ['area', 'Area (no delay target)']], { disabled: !d.abc }),
					{ hint: d.abc ? 'Timing-driven mapping uses the SDC clock period as ABC\'s delay target.' : 'ABC is off.' }),
				field('Clock period (ns)', fid('synth', 'period'), h('div.ck-inline', null, input('synth', 'period', { type: 'number', min: 0.001, step: 0.1, placeholder: '10', cls: 'ck-w-n' }),
					isNum(Number(d.period)) && Number(d.period) > 0 && h('span.ck-muted', null, `${(1000 / Number(d.period)).toFixed(1)} MHz`),
					sdc && openButton('Open SDC', 'go-to-file', 'sdc', { kind: 'ghost', small: true, k: 'synth-sdc' })),
				{ hint: sdc ? h('span', null, 'create_clock in ', h('code', null, sdc), '; saving updates the SDC file.') : 'No SDC file yet; saving a period creates the clock constraint.', err: ['synth', 'period'] }),
				field('Parameters', `${fid('synth', 'params')}-add`, kvEditor('synth', 'params', ['NAME', 'value'], 'Parameter'), { hint: 'Top-level parameter overrides (lint, synthesis, equivalence).', err: ['synth', 'params'] }),
				field('Defines', `${fid('synth', 'defines')}-add`, kvEditor('synth', 'defines', ['MACRO', 'value (empty = defined)'], 'Define'), { err: ['synth', 'defines'] }),
				field('Extra Yosys passes', `${fid('synth', 'extra')}-add`, listEditor('synth', 'extra', 'opt -full', 'Pass'), { hint: 'Run after mapping. Only optimization, mapping and report passes are allowed (opt, abc, stat, …).', err: ['synth', 'extra'] })),
			h('div.ck-actions', null,
				saveButton('synth'),
				runButton('Synthesize', 'run', () => saveThen('synth', { type: 'run', step: 'synth' }), { kind: 'primary', k: 'synth-run', disabled: !!missingTool('yosys'), title: missingTool('yosys') || 'Save and synthesize with Yosys + ABC' }),
				runButton('Check Equivalence', 'diff', () => saveThen('synth', { type: 'run', step: 'equiv' }), { k: 'synth-equiv', disabled: !state.runs.synth, title: state.runs.synth ? 'Prove the netlist equivalent to the RTL' : 'Synthesize first' })));
		return h('div.ck-split', null, settings, h('div.ck-stack', null, synthResults()));
	};
	const synthResults = () => {
		const r = state.runs.synth;
		const s = state.synth;
		if (!r || !s) {
			return box('Results', null, empty('circuit-board', 'Not Synthesized Yet', 'Synthesize maps the RTL to standard cells and reports cells, area and the cell types used.'));
		}
		const types = [...(s.cellTypes || [])].sort((a, b) => (b.area || 0) - (a.area || 0) || b.count - a.count);
		const total = types.reduce((n, t) => n + (t.area || 0), 0);
		const eq = state.runs.equiv;
		const lib = s.liberty && s.liberty.split(/[\s/]/).pop();
		const target = s.platform ? `${s.platform}${lib ? ` · ${lib}` : ''}` : lib || 'generic gates';
		return [
			box('Results', [h('span.ck-chip', { title: 'Mapped to' }, ic('layers'), target)],
				runLine(r),
				h('div.ck-metrics', null,
					metric('Cells', count(s.cells)),
					metric('Area', isNum(s.area) ? `${fixed(s.area, 2)} µm²` : '—'),
					metric('Sequential area', isNum(s.sequentialArea) ? `${fixed(s.sequentialArea, 2)} µm²` : '—', { sub: isNum(s.area) && s.area > 0 && isNum(s.sequentialArea) ? `${(100 * s.sequentialArea / s.area).toFixed(1)}% of area` : undefined }),
					metric('Generic gates', count(s.genericCells), { sub: 'before mapping' }),
					metric('Wires', count(s.wires)),
					metric('RTL cells', count(s.rtlCells), { sub: 'word-level' })),
				h('div.ck-chips', null, h('span.ck-chip', null, s.flatten ? 'flattened' : 'hierarchical'), h('span.ck-chip', null, s.abc ? `ABC: ${s.abcGoal}` : 'no ABC'))),
			box('Cell Types', [h('span.ck-count', null, plural(types.length, 'type'))], types.length ? h('table.ck-table', null,
				h('thead', null, h('tr', null, h('th', null, 'Cell'), h('th.ck-num', null, 'Count'), h('th.ck-num', null, 'Area (µm²)'), h('th', { class: 'ck-bar-col' }, 'Share'))),
				h('tbody', null, types.map(t => h('tr', null, h('td', null, h('code', null, t.type)), h('td.ck-num', null, count(t.count)), h('td.ck-num', null, fixed(t.area, 3)),
					h('td', { class: 'ck-bar-col' }, h('span.ck-bar', null, h('span', { style: `width:${total > 0 && t.area ? Math.max(2, 100 * t.area / total).toFixed(1) : 0}%` }))))))) : h('p.ck-muted.ck-pad', null, 'No cells.')),
			box('Equivalence', null, eq ? runLine(eq) : h('p.ck-muted', null, 'Not checked yet: Check Equivalence proves the netlist matches the RTL.'),
				h('div.ck-actions', null,
					openButton('Gate-level Schematic', 'circuit-board', 'schematic-gate', { k: 'sy-gate' }),
					openButton('Logic Schematic', 'type-hierarchy', 'schematic-logic', { k: 'sy-logic' }),
					openButton('RTL Schematic', 'symbol-structure', 'schematic-rtl', { k: 'sy-rtl' }),
					openButton('Netlist', 'file-code', 'netlist', { k: 'sy-netlist' }),
					openButton('Full Report', 'output', 'synthReport', { k: 'sy-report' }),
					eq && openButton('Equivalence Log', 'output', 'equivLog', { k: 'sy-eqlog' }))),
		];
	};

	// ---- shells -----------------------------------------------------------------------------------------------

	const shellCtx = () => ({ ...state.shellContext, clockPeriodNs: state.project.clockPeriodNs, config: state.project.config, gds: (tool('klayout') || {}).mode !== 'unavailable' });
	const fieldOptions = (f, c) => (typeof f.options === 'function' ? f.options(c) : f.options).map(o => Array.isArray(o) ? o : [o, o]);
	const itemValues = (kind, item, c) => {
		const v = { ...Commands.defaults(item, c), ...(values[kind][item.id] || {}) };
		for (const f of item.fields || []) {
			if (f.type === 'select' && !fieldOptions(f, c).some(([x]) => x === v[f.key])) {
				v[f.key] = Commands.defaults(item, c)[f.key];
			}
		}
		return v;
	};
	const compose = (kind, item, c) => {
		try {
			return { lines: Commands.build(kind, item.id, itemValues(kind, item, c), c) };
		} catch (err) {
			return { problem: err.message };
		}
	};
	const shellReady = kind => state.shells[kind] && state.shells[kind].available;

	const sendCommand = (kind, command) => {
		const id = `${kind}-${Date.now().toString(36)}-${++seq}`;
		transcripts[kind].push({ id, command, pending: true });
		jobs[kind].current = id;
		post({ type: 'shell.exec', shell: kind, id, command });
	};
	/** Runs commands one after another in a shell; each waits for the previous result and an error stops the rest. */
	const execAll = (kind, commands) => {
		if (jobs[kind] || !commands.length) {
			return;
		}
		jobs[kind] = { rest: commands.slice(1) };
		sendCommand(kind, commands[0]);
		histPos[kind] = -1;
		persist();
		render();
	};
	const onShellResult = m => {
		const tx = transcripts[m.shell];
		if (!tx) {
			return;
		}
		let entry = tx.find(e => e.id === m.id);
		if (!entry) {
			entry = { id: m.id, command: m.command };
			tx.push(entry);
		}
		Object.assign(entry, { pending: false, output: m.output, ok: !!m.ok, ms: m.durationMs });
		const job = jobs[m.shell];
		if (job && job.current === m.id) {
			if (m.ok && job.rest.length) {
				sendCommand(m.shell, job.rest.shift());
			} else {
				if (!m.ok && job.rest.length) {
					entry.skipped = job.rest.length;
				}
				jobs[m.shell] = undefined;
			}
		}
		tx.splice(0, Math.max(0, tx.length - TX_CAP));
		persist();
		if (ui.tab === 'shells') {
			render();
		}
	};
	const runItem = (kind, item) => {
		const { lines: cmds, problem } = compose(kind, item, shellCtx());
		if (problem) {
			toast(problem);
		} else {
			execAll(kind, cmds);
		}
	};
	const updatePreview = (kind, item) => {
		const { lines: cmds, problem } = compose(kind, item, shellCtx());
		const pv = document.getElementById(`pv-${kind}-${item.id}`);
		if (pv) {
			pv.textContent = problem || cmds.join('\n');
			pv.classList.toggle('ck-preview-bad', !!problem);
		}
		const btn = app.querySelector(`[data-k="cmd-${kind}-${item.id}"]`);
		if (btn) {
			btn.disabled = !!problem || !!jobs[kind];
		}
	};
	const cmdField = (kind, item, f, v, c) => {
		const id = `opt-${kind}-${item.id}-${f.key}`;
		const set = val => {
			(values[kind][item.id] = values[kind][item.id] || {})[f.key] = val;
			persist();
			updatePreview(kind, item);
		};
		if (f.type === 'check') {
			return h('label.ck-opt.ck-opt-check', null, h('input', { type: 'checkbox', id, k: id, checked: !!v[f.key], onchange: e => set(e.target.checked) }), h('span', null, f.label));
		}
		const control = f.type === 'select'
			? h('select.ck-select.ck-small-ctl', { id, k: id, onchange: e => set(e.target.value) }, fieldOptions(f, c).map(([x, l]) => h('option', { value: x, selected: x === v[f.key] }, l)))
			: h('input.ck-input.ck-small-ctl', {
				id, k: id, type: f.type === 'number' ? 'number' : 'text', class: `ck-w-${f.width || (f.type === 'number' ? 'n' : 'm')}`, value: str(v[f.key]), min: f.min, max: f.max,
				step: f.step || (f.type === 'number' ? 'any' : undefined), placeholder: f.placeholder, spellcheck: false,
				oninput: e => set(e.target.value), onkeydown: e => {
					if (e.key === 'Enter') {
						e.preventDefault();
						runItem(kind, item);
					}
				},
			});
		return h('label.ck-opt', { htmlFor: id }, h('span.ck-opt-label', null, f.label), control);
	};
	const cmdItem = (kind, item, c) => {
		const missing = item.needs && item.needs(c);
		const { lines: cmds, problem } = missing ? { problem: missing } : compose(kind, item, c);
		const busy = !!jobs[kind];
		return h('div.ck-cmd', { class: missing ? 'ck-cmd-off' : '' },
			h('div.ck-cmd-head', null,
				h(`button.ck-btn.ck-cmd-btn.ck-${item.primary ? 'primary' : 'secondary'}`, {
					type: 'button', k: `cmd-${kind}-${item.id}`, disabled: !!problem || busy, title: missing || (busy ? 'Wait for the running command to finish' : problem || undefined),
					onclick: () => runItem(kind, item),
				}, ic(item.icon || 'play'), h('span', null, item.label), cmds && cmds.length > 1 && h('span.ck-cmd-steps', null, `${cmds.length} steps`)),
				(item.fields || []).length && !missing ? h('div.ck-cmd-fields', null, item.fields.map(f => cmdField(kind, item, f, itemValues(kind, item, c), c))) : ''),
			h('code.ck-preview', { id: `pv-${kind}-${item.id}`, class: problem ? 'ck-preview-bad' : '' }, missing ? h('span', null, ic('info'), ` ${missing}`) : problem || cmds.join('\n')));
	};
	const catalogView = kind => {
		const c = shellCtx();
		return CATALOG[kind].map(sec => {
			const key = `cat-${kind}-${sec.title}`;
			return h('details.ck-sec', { open: ui.open[key] !== false, ontoggle: e => {
				ui.open[key] = e.target.open;
				persist();
			} }, h('summary', null, ic('chevron-right', 'ck-sec-chevron'), h('span.ck-sec-title', null, sec.title), h('span.ck-count', null, sec.items.length)),
			h('div.ck-sec-body', null, sec.items.map(item => cmdItem(kind, item, c))));
		});
	};
	const txCard = (kind, e, prompt) => {
		if (!e.command) {
			return h('pre.ck-tx-banner', { 'aria-label': 'Shell banner' }, lines((e.output || '').split('\n')));
		}
		const open = !e.collapsed;
		return h('div.ck-tx', { class: e.pending ? 'ck-tx-pending' : e.ok ? 'ck-tx-ok' : 'ck-tx-bad' },
			h('div.ck-tx-head', null,
				iconButton(open ? 'chevron-down' : 'chevron-right', open ? 'Collapse output' : 'Expand output', () => {
					e.collapsed = open;
					persist();
					render();
				}, { k: `tx-${e.id}`, disabled: !e.output }),
				h('code.ck-tx-cmd', { title: e.command }, h('span.ck-prompt', null, prompt), e.command),
				h('span.ck-tx-meta', null, e.pending ? [spin(), ' running'] : duration(e.ms)),
				!e.pending && h('span.ck-badge', { class: e.ok ? 'ck-badge-ok' : 'ck-badge-bad' }, e.ok ? 'ok' : 'error')),
			open && e.output && h('pre.ck-tx-out', null, e.output.length > 200000 ? e.output : lines(e.output.split('\n'))),
			e.skipped && h('div.ck-tx-note', null, ic('debug-step-over'), ` ${plural(e.skipped, 'remaining command')} of this action not run`));
	};
	const copyText = t => {
		const fallback = () => {
			const ta = h('textarea', { value: t });
			document.body.appendChild(ta);
			ta.select();
			document.execCommand('copy');
			ta.remove();
			toast('Transcript copied');
		};
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(t).then(() => toast('Transcript copied'), fallback);
		} else {
			fallback();
		}
	};
	const runInput = kind => {
		const cmd = (ui.input[kind] || '').trim();
		if (!cmd || jobs[kind]) {
			return;
		}
		ui.input[kind] = '';
		ui.focus = `cmd-${kind}`;
		execAll(kind, [cmd]);
	};
	const recall = (kind, dir, ta) => {
		const cmds = [...new Set(transcripts[kind].map(e => e.command).filter(Boolean).reverse())];
		const pos = Math.max(-1, Math.min(cmds.length - 1, histPos[kind] + dir));
		if (histPos[kind] === -1 && pos === 0) {
			ui.stash[kind] = ta.value;
		}
		histPos[kind] = pos;
		ta.value = pos < 0 ? ui.stash[kind] || '' : cmds[pos];
		ui.input[kind] = ta.value;
		ta.rows = Math.min(6, ta.value.split('\n').length);
		ta.setSelectionRange(ta.value.length, ta.value.length);
	};
	const shellInput = (kind, prompt, label) => {
		const value = ui.input[kind] || '';
		return h('div.ck-cmdbar', null,
			h('span.ck-prompt.ck-cmdbar-prompt', { 'aria-hidden': 'true' }, prompt.trim()),
			h('textarea.ck-input.ck-cmdline', {
				k: `cmd-${kind}`, rows: Math.min(6, value.split('\n').length), value, spellcheck: false, 'aria-label': `${label} command`,
				placeholder: 'Type a command: Enter runs it, Shift+Enter adds a line, ↑ ↓ recall history',
				oninput: e => {
					ui.input[kind] = e.target.value;
					e.target.rows = Math.min(6, e.target.value.split('\n').length);
				},
				onkeydown: e => {
					const ta = e.target;
					if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
						e.preventDefault();
						runInput(kind);
					} else if ((e.key === 'ArrowUp' && !ta.value.slice(0, ta.selectionStart).includes('\n')) || (e.key === 'ArrowDown' && !ta.value.slice(ta.selectionEnd).includes('\n'))) {
						e.preventDefault();
						recall(kind, e.key === 'ArrowUp' ? 1 : -1, ta);
					}
				},
			}),
			button('Run', 'play', () => runInput(kind), { kind: 'primary', small: true, disabled: !!jobs[kind], k: `cmd-run-${kind}`, title: jobs[kind] ? 'Wait for the running command to finish' : 'Run (Enter)' }));
	};
	const SHELL_STATUS = { ready: ['ok', 'Ready'], busy: ['run', 'Busy'], starting: ['run', 'Starting…'], stopped: ['muted', 'Stopped'] };
	const shellsTab = () => {
		const kind = ui.shell;
		const sh = state.shells[kind];
		const [, label, engine] = SHELLS.find(s => s[0] === kind);
		const prompt = sh.prompt || `${kind}_shell> `;
		const [t, statusText] = !sh.available ? ['bad', 'Unavailable'] : SHELL_STATUS[sh.status] || SHELL_STATUS.stopped;
		const tx = transcripts[kind];
		const okCommands = tx.filter(e => e.ok && !e.pending && e.command).map(e => e.command);
		const subtabs = h('div.ck-seg', { role: 'tablist', 'aria-label': 'Shell' }, SHELLS.map(([k, l, eng]) => {
			const s = state.shells[k];
			return h('button.ck-seg-btn', { type: 'button', role: 'tab', 'aria-selected': String(k === kind), k: `shell-${k}`, onclick: () => {
				ui.shell = k;
				persist();
				render();
			} }, h('span.ck-dot', { class: `ck-dot-${!s.available ? 'unavailable' : s.status === 'ready' || s.status === 'busy' ? 'native' : s.status}` }), h('span', null, l), h('span.ck-muted', null, eng));
		}));
		const bar = h('div.ck-shellbar', null,
			h('span.ck-pill', { class: `ck-pill-${t}` }, sh.status === 'busy' || sh.status === 'starting' ? spin() : h('span.ck-dot'), statusText),
			h('code.ck-prompt-chip', { title: 'Prompt' }, prompt.trim()),
			h('span.ck-shell-detail', { title: sh.detail }, sh.available ? sh.detail || `${label} on ${engine}` : ''),
			h('div.ck-spacer'),
			sh.available && sh.status === 'stopped' && button('Start', 'play', () => post({ type: 'shell', action: 'start', shell: kind }), { small: true, k: `sh-start-${kind}`, title: 'Start the shell (the first command also starts it)' }),
			sh.available && sh.status !== 'stopped' && button('Restart', 'debug-restart', () => post({ type: 'shell', action: 'restart', shell: kind }), { small: true, k: `sh-restart-${kind}`, title: 'Restart the shell: the loaded design is lost' }),
			sh.available && sh.status !== 'stopped' && button('Stop', 'debug-stop', () => post({ type: 'shell', action: 'stop', shell: kind }), { small: true, k: `sh-stop-${kind}` }));
		if (!sh.available) {
			return h('div.ck-shells', null, subtabs, bar, box(null, null, empty('debug-disconnect', `${label} Is Unavailable`, sh.detail || `${engine} is not installed natively.`, openButton('Engine Status', 'info', 'engineStatus'))));
		}
		return h('div.ck-shells', null, subtabs, bar, h('div.ck-shell', null,
			h('div.ck-catalog', { 'data-scroll': `cat-${kind}`, 'aria-label': `${label} commands` }, catalogView(kind)),
			h('div.ck-term', null,
				h('div.ck-term-bar', null, h('h2.ck-h', null, 'Transcript'), h('span.ck-count', null, plural(tx.filter(e => e.command).length, 'command')), h('div.ck-spacer'),
					button('Clear', 'clear-all', () => {
						transcripts[kind] = tx.filter(e => e.pending);
						persist();
						render();
					}, { kind: 'ghost', small: true, disabled: !tx.length, k: `tx-clear-${kind}` }),
					button('Save as Script', 'save', () => post({ type: 'shell.save', shell: kind, commands: okCommands }), { kind: 'ghost', small: true, disabled: !okCommands.length, k: `tx-save-${kind}`, title: `Save the ${okCommands.length} successful commands as scripts/${kind}_session.tcl` }),
					button('Copy Output', 'copy', () => copyText(tx.map(e => e.command ? `${prompt}${e.command}\n${e.output || ''}` : e.output || '').join('\n')), { kind: 'ghost', small: true, disabled: !tx.length, k: `tx-copy-${kind}` })),
				h('div.ck-tx-list', { 'data-scroll': `tx-${kind}`, 'data-stick': '1', role: 'log', 'aria-label': `${label} transcript` }, tx.length ? tx.map(e => txCard(kind, e, prompt))
					: empty('terminal', 'No Commands Yet', `Pick a command on the left (start with ${CATALOG[kind][0].items[0].label}) or type one below. Each command and its output appear here.`)),
				shellInput(kind, prompt, label))));
	};

	// ---- implementation -----------------------------------------------------------------------------------------

	const scenarioText = s => (s.dieArea ? [`die ${s.dieArea[2] - s.dieArea[0]} × ${s.dieArea[3] - s.dieArea[1]} µm`] : [
		isNum(s.utilization) && `util ${s.utilization}%`, isNum(s.aspectRatio) && `aspect ${s.aspectRatio}`, isNum(s.coreMargin) && `margin ${s.coreMargin} µm`,
	]).concat([isNum(s.placeDensity) && `density ${s.placeDensity}`, s.pinConstraints && s.pinConstraints.length && plural(s.pinConstraints.length, 'pin constraint')]).filter(Boolean).join(' · ') || 'platform defaults';
	const scenarioFrom = (d, name) => {
		const s = { name };
		if (d.mode === 'fixed') {
			s.dieArea = d.die.map(Number);
			if (d.core.some(v => v.trim() !== '')) {
				s.coreArea = d.core.map(Number);
			}
		} else {
			for (const [key, prop] of [['util', 'utilization'], ['aspect', 'aspectRatio'], ['margin', 'coreMargin']]) {
				if (d[key].trim() !== '') {
					s[prop] = Number(d[key]);
				}
			}
		}
		if (d.density.trim() !== '') {
			s.placeDensity = Number(d.density);
		}
		if (pinList(d).length) {
			s.pinConstraints = pinList(d);
		}
		return s;
	};
	const rectInputs = (key, label) => h('div.ck-rect', { role: 'group', 'aria-label': label }, ['x0', 'y0', 'x1', 'y1'].map((n, i) => h('label.ck-rect-cell', null, h('span', null, n),
		h('input.ck-input', { type: 'number', step: 'any', value: forms.impl.draft[key][i], k: `${fid('impl', key)}-${i}`, id: i === 0 ? fid('impl', key) : undefined, 'aria-label': `${label} ${n}`, oninput: e => {
			forms.impl.draft[key][i] = e.target.value;
			touch('impl');
		} }))));
	const implTab = () => {
		const p = state.project;
		const phys = p.config.physical;
		if (!phys) {
			return box(null, null, empty('layers', 'No Physical Implementation', 'Place and route needs a platform (process and standard cells). Pick one to add a "physical" section to silicon.json with default floorplan settings.',
				...p.platforms.map(x => button(`Use ${x}`, 'add', () => post({ type: 'saveConfig', patch: { physical: { platform: x, utilization: 30, aspectRatio: 1, coreMargin: 2 } } }), { kind: x === p.platforms[0] ? 'primary' : 'secondary', k: `impl-use-${x}` }))));
		}
		const f = forms.impl;
		const d = f.draft;
		const layerOpts = [['', 'Platform default'], ...p.routingLayers.map(l => [l, l])];
		const util = Number(d.util);
		const settings = box('Physical Settings', [dirtyNote('impl')],
			h('div.ck-form', null,
				field('Engine', fid('impl', 'engine'), select('impl', 'engine', state.physicalEngines.map(e => [e.id, e.available ? e.label : `${e.label} (unavailable)`, !e.available && e.id !== d.engine])),
					{ hint: (state.physicalEngines.find(e => e.id === d.engine) || {}).detail }),
				field('Platform', fid('impl', 'platform'), select('impl', 'platform', p.platforms)),
				field('Floorplan', 'impl-mode-util', h('div.ck-seg.ck-seg-small', { role: 'radiogroup', 'aria-label': 'Floorplan mode' }, [['util', 'Utilization'], ['fixed', 'Fixed die']].map(([m, l]) => h('button.ck-seg-btn', {
					type: 'button', role: 'radio', id: `impl-mode-${m}`, k: `impl-mode-${m}`, 'aria-checked': String(d.mode === m), onclick: () => {
						d.mode = m;
						touch('impl', true);
					},
				}, l)))),
				d.mode === 'util' ? [
					field('Utilization (%)', fid('impl', 'util'), h('div.ck-inline', null,
						h('input.ck-range', { type: 'range', min: 1, max: 95, step: 1, value: isNum(util) && d.util !== '' ? util : 30, k: 'impl-util-range', 'aria-label': 'Utilization slider', oninput: e => {
							d.util = e.target.value;
							const n = document.getElementById(fid('impl', 'util'));
							if (n) {
								n.value = d.util;
							}
							touch('impl');
						} }),
						input('impl', 'util', { type: 'number', min: 1, max: 95, placeholder: 'default', cls: 'ck-w-n' })), { hint: 'Cell area / core area; sets the die size.', err: ['impl', 'util'] }),
					field('Aspect ratio', fid('impl', 'aspect'), input('impl', 'aspect', { type: 'number', min: 0.05, step: 0.1, placeholder: '1', cls: 'ck-w-n' }), { hint: 'Core height / width (1 = square).', err: ['impl', 'aspect'] }),
					field('Core margin (µm)', fid('impl', 'margin'), input('impl', 'margin', { type: 'number', min: 0, step: 0.5, placeholder: '2', cls: 'ck-w-n' }), { hint: 'Space between the core and the die edge.', err: ['impl', 'margin'] }),
				] : [
					field('Die area (µm)', fid('impl', 'die'), rectInputs('die', 'Die area'), { err: ['impl', 'die'] }),
					field('Core area (µm)', fid('impl', 'core'), rectInputs('core', 'Core area'), { hint: 'Optional; inside the die area.', err: ['impl', 'core'] }),
				],
				field('Place density', fid('impl', 'density'), input('impl', 'density', { type: 'number', min: 0.01, max: 1, step: 0.05, placeholder: 'platform default', cls: 'ck-w-m' }), { hint: 'Global placement target density (0..1).', err: ['impl', 'density'] }),
				field('Routing layers', fid('impl', 'minLayer'), h('div.ck-inline', null, select('impl', 'minLayer', layerOpts, { aria: 'Minimum routing layer' }), h('span.ck-muted', null, 'to'), select('impl', 'maxLayer', layerOpts, { aria: 'Maximum routing layer' })), { err: ['impl', 'layers'] }),
				field('CTS buffer', fid('impl', 'cts'), select('impl', 'cts', [['', 'Platform default'], ...p.ctsBuffers.map(b => [b, b])])),
				field('Pin constraints', `${fid('impl', 'pins')}-add`, h('div.ck-rows', null, d.pins.map((r, i) => h('div.ck-row', null,
					h('select.ck-select', { k: `${fid('impl', 'pins')}-${i}-side`, 'aria-label': `Side of pin group ${i + 1}`, onchange: e => {
						r.side = e.target.value;
						touch('impl', true);
					} }, PIN_SIDES.map(s => h('option', { value: s, selected: s === r.side }, s))),
					h('input.ck-input', { value: r.pins, k: `${fid('impl', 'pins')}-${i}`, placeholder: 'clk, rst', spellcheck: false, 'aria-label': `Pins of group ${i + 1}`, oninput: e => {
						r.pins = e.target.value;
						touch('impl');
					} }),
					iconButton('close', `Remove pin group ${i + 1}`, () => {
						d.pins.splice(i, 1);
						touch('impl', true);
					}))), button('Add Pin Group', 'add', () => {
					d.pins.push({ side: 'left', pins: '' });
					ui.focus = `${fid('impl', 'pins')}-${d.pins.length - 1}`;
					touch('impl', true);
				}, { kind: 'ghost', small: true, k: `${fid('impl', 'pins')}-add` })), { hint: 'IO pins placed on a die side; others are placed freely.', err: ['impl', 'pins'] })),
			h('div.ck-actions', null, saveButton('impl')));
		return h('div.ck-split', null, h('div.ck-stack', null, settings, scenariosBox(phys)), h('div.ck-stack', null, runBox(), stagesBox(), galleryBox()));
	};
	const scenariosBox = phys => {
		const list = phys.scenarios || [];
		const active = phys.activeScenario;
		const name = ui.scenario.trim();
		const bad = name && !/^[\w.-]+$/.test(name) ? 'Use letters, digits, ".", "-" or "_"' : '';
		const exists = name && list.some(s => s.name === name);
		const activate = n => post({ type: 'saveConfig', patch: { physical: { activeScenario: n } } });
		const row = (n, desc, isActive, s) => h('li.ck-scn', { class: isActive ? 'ck-scn-active' : '' },
			h('span', { class: `codicon codicon-${isActive ? 'pass-filled ck-tone-ok' : 'circle-large-outline ck-muted'}`, 'aria-hidden': 'true' }),
			h('div.ck-scn-text', null, h('div.ck-scn-name', null, n), h('div.ck-muted', null, desc)),
			isActive ? h('span.ck-badge', null, 'active') : button('Activate', undefined, () => activate(s ? s.name : null), { kind: 'ghost', small: true, k: `scn-act-${n}` }),
			s && iconButton('trash', `Delete scenario ${s.name}`, async () => {
				if (await confirmDialog('Delete Scenario?', `"${s.name}" (${scenarioText(s)}) is removed from silicon.json. Runs made with it are kept.`, 'Delete')) {
					post({ type: 'saveConfig', patch: { physical: { scenarios: list.filter(x => x !== s), ...(active === s.name ? { activeScenario: null } : {}) } } });
				}
			}, { k: `scn-del-${n}` }));
		return box('Floorplan Scenarios', [runButton('Explore Scenarios', 'compass', { type: 'pnr', action: 'explore' }, { kind: 'ghost', small: true, k: 'scn-explore', disabled: !list.length, title: list.length ? 'Run place and route for every scenario and compare them' : 'Save at least one scenario first' })],
			h('ul.ck-scns', null, row('Default', 'The settings above', !active, undefined), list.map(s => row(s.name, scenarioText(s), active === s.name, s))),
			active && h('p.ck-note', null, ic('info'), ` Runs use scenario "${active}": its values override the settings above.`),
			h('div.ck-scn-new', null,
				h('label.ck-label', { htmlFor: 'impl-scn-name' }, 'Save current settings as'),
				h('div.ck-inline', null,
					h('input.ck-input', { id: 'impl-scn-name', k: 'impl-scn-name', value: ui.scenario, placeholder: 'scenario name, e.g. util50-wide', spellcheck: false, oninput: e => {
						ui.scenario = e.target.value;
						const v = e.target.value.trim();
						const msg = document.getElementById('impl-scn-err');
						if (msg) {
							msg.textContent = v && !/^[\w.-]+$/.test(v) ? 'Use letters, digits, ".", "-" or "_"' : '';
						}
						const b = app.querySelector('[data-k="impl-scn-save"]');
						if (b) {
							b.disabled = !v || !/^[\w.-]+$/.test(v) || Object.keys(errorsOf('impl')).length > 0;
						}
					}, onkeydown: e => {
						if (e.key === 'Enter') {
							e.preventDefault();
							app.querySelector('[data-k="impl-scn-save"]').click();
						}
					} }),
					button(exists ? 'Replace' : 'Save Scenario', 'add', () => {
						const n = ui.scenario.trim();
						if (!/^[\w.-]+$/.test(n)) {
							return;
						}
						post({ type: 'saveConfig', patch: { physical: { scenarios: [...list.filter(s => s.name !== n), scenarioFrom(forms.impl.draft, n)] } } });
						ui.scenario = '';
						toast(`Scenario "${n}" saved`);
					}, { small: true, k: 'impl-scn-save', disabled: !name || !!bad || Object.keys(errorsOf('impl')).length > 0 })),
				h('div.ck-err', { id: 'impl-scn-err', role: 'alert' }, bad)));
	};
	const stageSelect = (key, label) => h('select.ck-select', { 'aria-label': label, k: `impl-${key}`, onchange: e => {
		ui[key] = e.target.value;
	} }, STAGES.map(([s, l]) => h('option', { value: s, selected: ui[key] === s }, l)));
	const runBox = () => {
		const noTool = missingTool('openroad');
		const has = !!state.runs.pnr;
		return box('Place & Route', state.runs.pnr ? [state.pnr && state.pnr.scenario && h('span.ck-chip', null, ic('compass'), state.pnr.scenario), state.pnr && h('span.ck-chip', { title: 'Physical engine of this run' }, state.pnr.engine === 'orfs' ? 'ORFS' : 'built-in flow')] : null,
			state.runs.pnr ? runLine(state.runs.pnr) : h('p.ck-muted', null, 'Not run yet. The flow takes the synthesized netlist to a routed, signed-off GDSII.'),
			noTool && h('p.ck-note.ck-note-warn', null, ic('warning'), ` ${noTool}`),
			h('div.ck-actions', null,
				runButton('Run Place & Route', 'run-all', () => saveThen('impl', { type: 'pnr', action: 'run' }), { kind: 'primary', k: 'pnr-run', disabled: !!noTool, title: 'Save the settings and run every stage' }),
				h('div.ck-combo', null, runButton('Run Through', 'play', () => saveThen('impl', { type: 'pnr', action: 'runTo', stage: ui.runTo }), { k: 'pnr-to', disabled: !!noTool }), stageSelect('runTo', 'Last stage to run')),
				h('div.ck-combo', null, runButton('Re-run From', 'debug-restart', () => saveThen('impl', { type: 'pnr', action: 'resume', stage: ui.resumeFrom }), { k: 'pnr-from', disabled: !!noTool || !has, title: has ? 'Start from the previous run\'s checkpoint' : 'Needs a previous run' }), stageSelect('resumeFrom', 'First stage to re-run'))),
			h('div.ck-actions', null,
				openButton('Physical Report', 'output', 'physicalReport', { kind: 'ghost', small: true, disabled: !has, k: 'pnr-report' }),
				openButton('OpenROAD GUI', 'layers', 'openroadGui', { kind: 'ghost', small: true, disabled: !has || !!noTool, k: 'pnr-gui', title: 'Open the final design in the OpenROAD Qt GUI' }),
				openButton('Reveal GDSII', 'folder-opened', 'revealGds', { kind: 'ghost', small: true, disabled: !(state.pnr && state.pnr.gds), k: 'pnr-gds' })));
	};
	const stagesBox = () => {
		const stages = STAGES.map(([stage, label]) => stageOf(stage) || { stage, label, status: 'not run', headline: '', hasCheckpoint: false });
		const running = state.running && state.running.kind === 'pnr';
		return box('Stages', null, h('table.ck-table.ck-stages', null,
			h('thead', null, h('tr', null, h('th', null, 'Stage'), h('th', null, 'Status'), h('th', null, 'Result'), h('th.ck-num', null, h('span.ck-sr', null, 'Layout')))),
			h('tbody', null, stages.map(s => {
				const st = running ? 'running' : s.status;
				return h('tr', null,
					h('td', null, h('span.ck-cell-icon', null, statusIcon(st), STAGES.find(x => x[0] === s.stage)[1])),
					h('td', { class: `ck-tone-${tone(st)}` }, statusLabel(st)),
					h('td.ck-muted', null, s.headline || '—'),
					h('td.ck-num', null, s.hasCheckpoint ? openButton('Layout', 'layers', 'layout', { stage: s.stage, kind: 'ghost', small: true, k: `stage-${s.stage}-layout`, title: `Open the layout after ${s.label}` }) : ''));
			}))));
	};
	const galleryBox = () => {
		const imgs = (state.pnr && state.pnr.images) || [];
		return box('Layout Snapshots', [imgs.length ? h('span.ck-count', null, plural(imgs.length, 'image')) : ''], imgs.length ? h('div.ck-gallery', null, imgs.map((im, i) => h('button.ck-thumb', {
			type: 'button', k: `thumb-${i}`, title: `Enlarge ${im.label}`, onclick: () => lightbox(imgs, i),
		}, h('span.ck-thumb-img', null, h('img', { src: im.src, alt: im.label, loading: 'lazy' })), h('span.ck-thumb-cap', null, im.label))))
			: h('p.ck-muted', null, 'Images of each stage (floorplan, placement, clock tree, routing, congestion) appear after place and route.'));
	};

	// ---- signoff ------------------------------------------------------------------------------------------------

	const ns = v => unit(v, 3, 'ns');
	const signoffTab = () => {
		const so = state.signoff;
		if (!so) {
			return [box(null, null, empty('verified', 'No Signoff Results Yet', 'After place and route, timing on extracted parasitics (OpenRCX + OpenSTA), power, IR drop, area and routing results appear here.',
				runButton('Run Place & Route', 'run-all', { type: 'pnr', action: 'run' }, { kind: 'primary', k: 'so-pnr', disabled: !!missingTool('openroad') }))), verifyBox()];
		}
		const t = so.timing || {};
		const pw = so.power || {};
		const ir = so.irDrop || {};
		const ar = so.area || {};
		const rt = so.routing || {};
		const neg = v => v < 0;
		const viol = v => v > 0;
		const target = isNum(t.periodNs) && t.periodNs > 0 ? 1000 / t.periodNs : undefined;
		const pct = isNum(ir.vddWorstPct) ? ir.vddWorstPct : isNum(ir.vddWorstMv) && isNum(ir.supplyV) && ir.supplyV > 0 ? ir.vddWorstMv / 10 / ir.supplyV : undefined;
		const vcd = pw.vcd;
		return [
			h('div.ck-metrics.ck-metrics-wide', null,
				metric('Worst setup slack', ns(t.setupWsNs), { tone: toneOf(t.setupWsNs, neg), sub: isNum(t.setupViolations) ? (t.setupViolations ? `${plural(t.setupViolations, 'violating endpoint')} · TNS ${ns(t.setupTnsNs)}` : 'no violations') : undefined }),
				metric('Worst hold slack', ns(t.holdWsNs), { tone: toneOf(t.holdWsNs, neg), sub: isNum(t.holdViolations) ? (t.holdViolations ? `${plural(t.holdViolations, 'violating endpoint')} · TNS ${ns(t.holdTnsNs)}` : 'no violations') : undefined }),
				metric('Fmax', isNum(t.fmaxMhz) ? `${fixed(t.fmaxMhz, 0)} MHz` : '—', { tone: toneOf(t.fmaxMhz, v => target !== undefined && v < target), sub: target !== undefined ? `target ${target.toFixed(0)} MHz (${t.periodNs} ns)` : undefined }),
				metric('Total power', power(pw.totalMw), { sub: vcd ? `${power(vcd.totalMw)} with simulation activity` : 'vectorless (default activity)' }),
				metric('IR drop (VDD worst)', isNum(ir.vddWorstMv) ? `${fixed(ir.vddWorstMv, ir.vddWorstMv < 1 ? 3 : 1)} mV` : '—', { tone: toneOf(pct, v => v > 5, v => v > 2.5), sub: isNum(pct) ? `${percent(pct)} of ${ir.supplyV} V` : 'not analyzed' }),
				metric('Die', isNum(ar.dieWidthUm) ? `${fixed(ar.dieWidthUm, 2)} × ${fixed(ar.dieHeightUm, 2)} µm` : '—', { sub: isNum(ar.utilizationPct) ? `${fixed(ar.utilizationPct, 1)}% utilization · ${count(ar.instances)} instances` : undefined }),
				metric('Router DRC', count(rt.drc), { tone: toneOf(rt.drc, viol), sub: isNum(rt.drc) ? (rt.drc ? 'violations after detailed routing' : 'clean after detailed routing') : undefined }),
				metric('Antenna', count(rt.antenna), { tone: toneOf(rt.antenna, viol), sub: isNum(rt.antenna) ? (rt.antenna ? 'violating nets' : 'no violations') : undefined })),
			h('div.ck-grid2', null,
				box('Timing', null, kvTable([
					['Clock period', ns(t.periodNs)], ['Setup WNS', ns(t.setupWsNs), toneOf(t.setupWsNs, neg)], ['Setup TNS', ns(t.setupTnsNs), toneOf(t.setupTnsNs, neg)],
					['Setup violations', count(t.setupViolations), toneOf(t.setupViolations, viol)], ['Hold WNS', ns(t.holdWsNs), toneOf(t.holdWsNs, neg)], ['Hold TNS', ns(t.holdTnsNs), toneOf(t.holdTnsNs, neg)],
					['Hold violations', count(t.holdViolations), toneOf(t.holdViolations, viol)], ['Fmax', isNum(t.fmaxMhz) ? `${fixed(t.fmaxMhz, 1)} MHz` : '—'], ['Clock skew', ns(t.clockSkewNs)],
				])),
				box('Power', null, h('table.ck-table.ck-power', null,
					h('thead', null, h('tr', null, h('th', null, ''), h('th.ck-num', null, 'Vectorless'), h('th.ck-num', null, 'Simulation activity'))),
					h('tbody', null, [['Internal', 'internalMw'], ['Switching', 'switchingMw'], ['Leakage', 'leakageMw'], ['Total', 'totalMw']].map(([l, k]) => h('tr', { class: k === 'totalMw' ? 'ck-total' : '' },
						h('th', { scope: 'row' }, l), h('td.ck-num', null, power(pw[k])), h('td.ck-num', null, vcd ? power(vcd[k]) : '—'))))),
				h('p.ck-hint', null, vcd ? h('span', null, 'Activity from ', h('code', null, vcd.source), '; vectorless uses default switching activity.') : 'No simulation activity: run the simulation with $dumpvars for VCD-based power.')),
				box('IR Drop', null, kvTable([['Supply', unit(ir.supplyV, 2, 'V')], ['VDD worst drop', unit(ir.vddWorstMv, 3, 'mV')], ['VDD average drop', unit(ir.vddAvgMv, 3, 'mV')],
					['VDD worst (% of supply)', isNum(pct) ? percent(pct) : '—', toneOf(pct, v => v > 5, v => v > 2.5)], ['VSS worst bounce', unit(ir.vssWorstMv, 3, 'mV')]])),
				box('Area', null, kvTable([['Die size', isNum(ar.dieWidthUm) ? `${fixed(ar.dieWidthUm, 3)} × ${fixed(ar.dieHeightUm, 3)} µm` : '—'], ['Die area', unit(ar.dieAreaUm2, 2, 'µm²')],
					['Core area', unit(ar.coreAreaUm2, 2, 'µm²')], ['Cell area', unit(ar.cellAreaUm2, 2, 'µm²')], ['Utilization', unit(ar.utilizationPct, 1, '%')], ['Instances', count(ar.instances)]])),
				box('Routing', null, kvTable([['DRC violations', count(rt.drc), toneOf(rt.drc, viol)], ['Antenna violations', count(rt.antenna), toneOf(rt.antenna, viol)],
					['Wirelength', unit(rt.wirelengthUm, 1, 'µm')], ['Vias', count(rt.vias)]])),
				so.reports && so.reports.length ? box('Reports', null, h('ul.ck-links', null, so.reports.map((r, i) => h('li', null, h('button.ck-link', { type: 'button', k: `report-${i}`, title: r.path, onclick: () => post({ type: 'openPath', path: r.path }) }, ic('go-to-file'), h('span', null, r.label)))))) : ''),
			verifyBox(),
		];
	};
	const verifyBox = () => {
		const v = state.verify;
		const status = state.running && state.running.kind === 'verify' ? 'running' : v ? v.status : 'not run';
		return box('Physical Verification', [runButton('Run DRC + LVS', 'checklist', { type: 'run', step: 'verify' }, { kind: v ? 'secondary' : 'primary', small: true, k: 'verify-run', disabled: !(state.pnr && state.pnr.gds), title: state.pnr && state.pnr.gds ? 'Check the GDSII against the design rules and the netlist' : 'Needs a GDSII from place and route' })],
			v ? [h('div.ck-runline', null, statusIcon(status), h('span.ck-runline-sum', null, v.summary), state.runs.verify && h('span.ck-muted', { 'data-ago': state.runs.verify.startedAt }, ago(state.runs.verify.startedAt))),
				h('ul.ck-checks-list', null, (v.checks || []).map((c, i) => {
					const key = `verify-${c.name}`;
					const open = !!ui.open[key];
					const details = c.details || [];
					return h('li.ck-vcheck', { class: `ck-vcheck-${tone(c.status === 'not run' ? 'not run' : c.status)}` },
						h('div.ck-vcheck-head', null, statusIcon(c.status), h('strong.ck-vcheck-name', null, c.name), h('span.ck-chip', null, c.engine),
							h('span.ck-vcheck-sum', { title: c.summary }, c.summary), h('div.ck-spacer'),
							details.length > 0 && button(open ? 'Hide Rules' : `Rules (${details.length})`, open ? 'chevron-up' : 'chevron-down', () => {
								ui.open[key] = !open;
								persist();
								render();
							}, { kind: 'ghost', small: true, k: `vc-${i}-rules` }),
							c.report && button('Open Report', 'go-to-file', () => post({ type: 'openPath', path: c.report }), { kind: 'ghost', small: true, k: `vc-${i}-report`, title: c.report })),
						open && details.length > 0 && h('table.ck-table.ck-rules', null,
							h('thead', null, h('tr', null, h('th', null, 'Rule'), h('th.ck-num', null, 'Count'), h('th', null, 'Description'))),
							h('tbody', null, details.map(r => h('tr', null, h('td', null, h('code', null, r.rule)), h('td.ck-num', { class: r.count ? 'ck-tone-bad' : '' }, count(r.count)), h('td.ck-muted', null, r.description || ''))))));
				}))]
				: h('p.ck-muted', null, 'DRC checks the GDSII geometry against the platform rules (KLayout or Magic); LVS compares the extracted layout netlist with the design netlist (KLayout or Netgen).'));
	};

	// ---- timing -------------------------------------------------------------------------------------------------

	const TM_SOURCES = [['synth', 'Post-synthesis', 'Synthesize first: synthesis runs a quick STA (ideal clocks) when OpenROAD is installed'], ['signoff', 'Signoff', 'Run place and route for signoff timing on extracted parasitics']];
	const tmSources = () => (state.timing && state.timing.sources) || [];
	const tmSource = () => {
		const all = tmSources();
		return all.find(x => x.id === ui.tmSource) || all.find(x => x.id === 'signoff') || all[0];
	};
	const tmTone = (v, src) => toneOf(v, x => x < 0, x => x < ((src.histogram && src.histogram.warnNs) || 0));
	// Axis labels: "−0.05", "0", "0.1" (a true minus sign, no float noise).
	const tick = v => String(+Number(v).toFixed(4)).replace(/^-/, '\u2212');
	const inBin = (v, b, last) => v >= b.lo - 1e-9 && (v < b.hi - 1e-9 || (last && v <= b.hi + 1e-9));
	const sameBin = (a, b) => !!a && !!b && a.lo === b.lo && a.hi === b.hi;
	const setBin = b => {
		ui.tmBin = sameBin(ui.tmBin, b) ? undefined : { lo: b.lo, hi: b.hi, last: b.last };
		if (ui.tmBin) {
			ui.tmKind = 'setup';
			ui.tmSel = undefined;
		}
		persist();
		render();
	};

	/** Endpoint setup slack histogram: SVG bars on a 1000 x 100 canvas stretched to the box, HTML axis labels. */
	const slackChart = src => {
		const hg = src.histogram;
		const bins = hg.bins;
		const lo = bins[0].lo;
		const hi = bins[bins.length - 1].hi;
		const X = v => (v - lo) / (hi - lo) * 1000;
		const Y = c => 100 - c / hg.countMax * 100;
		const gap = Math.min(4, 1000 / bins.length * 0.12);
		const sel = ui.tmBin;
		const bars = bins.map((b, i) => {
			if (!b.count) {
				return '';
			}
			const bin = { ...b, last: i === bins.length - 1 };
			const tip = `${tick(b.lo)} to ${tick(b.hi)} ns: ${plural(b.count, 'endpoint')}${b.tone === 'bad' ? ' (violating)' : b.tone === 'warn' ? ' (tight)' : ''}`;
			const top = Math.min(Y(b.count), 96); // a few endpoints next to hundreds must still show
			return s('rect', {
				class: `ck-hist-bar ck-hist-${b.tone}${sel ? (sameBin(sel, b) ? ' ck-hist-sel' : ' ck-hist-dim') : ''}`,
				x: X(b.lo) + gap / 2, y: top, width: Math.max(1, X(b.hi) - X(b.lo) - gap), height: 100 - top,
				tabindex: 0, role: 'button', 'aria-label': `${tip}. Filter the path table.`, 'aria-pressed': String(sameBin(sel, b)), 'data-k': `tm-bin-${i}`,
				onclick: () => setBin(bin),
				onkeydown: e => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						ui.focus = `tm-bin-${i}`;
						setBin(bin);
					}
				},
			}, s('title', null, tip));
		});
		const zero = lo < 0 && hi > 0;
		return h('div.ck-hist', null,
			h('div.ck-hist-y', { 'aria-hidden': 'true' }, hg.countTicks.map(t => h('span', { style: `top:${Y(t)}%` }, String(t)))),
			h('div.ck-hist-plot', null,
				s('svg', { class: 'ck-hist-svg', viewBox: '0 0 1000 100', preserveAspectRatio: 'none', role: 'group', 'aria-label': `Setup slack of ${plural(src.summary.endpoints, 'endpoint')}, ${tick(lo)} to ${tick(hi)} ns` },
					hg.countTicks.map(t => s('line', { class: 'ck-hist-grid', x1: 0, x2: 1000, y1: Y(t), y2: Y(t), 'vector-effect': 'non-scaling-stroke' })),
					zero && s('line', { class: 'ck-hist-zero', x1: X(0), x2: X(0), y1: 0, y2: 100, 'vector-effect': 'non-scaling-stroke' }),
					bars)),
			h('div.ck-hist-x', { 'aria-hidden': 'true' }, hg.ticks.map(t => h('span', { class: t === 0 ? 'ck-hist-x0' : '', style: `left:${X(t) / 10}%` }, tick(t)))),
			h('div.ck-hist-foot', null,
				h('span.ck-muted', null, 'Setup slack per endpoint (ns)'),
				h('div.ck-spacer'),
				h('span.ck-hist-key', null, h('i.ck-hist-swatch.ck-hist-bad'), 'Violating'),
				h('span.ck-hist-key', null, h('i.ck-hist-swatch.ck-hist-warn'), `Tight (< ${tick(hg.warnNs)} ns)`),
				h('span.ck-hist-key', null, h('i.ck-hist-swatch.ck-hist-ok'), 'Met')));
	};

	const TM_COLS = [
		['rank', '#', true, x => x.i], ['path', 'Startpoint → Endpoint', false, x => `${x.p.startpoint} ${x.p.endpoint}`], ['group', 'Group', false, x => x.p.group],
		['slack', 'Slack', true, x => x.p.slack], ['arrival', 'Arrival', true, x => x.p.arrival, 'ck-tm-opt'], ['required', 'Required', true, x => x.p.required, 'ck-tm-opt'], ['levels', 'Levels', true, x => x.p.levels],
	];
	/** The listed paths of the current kind, filtered by the slack bin and sorted; i is the index in the source's list. */
	const tmRows = src => {
		const kind = ui.tmKind;
		const paths = src[kind] || [];
		const bin = kind === 'setup' && ui.tmBin;
		const col = TM_COLS.find(c => c[0] === ui.tmSort.key) || TM_COLS[3];
		return paths.map((p, i) => ({ p, i })).filter(x => !bin || inBin(x.p.slack, bin, bin.last)).sort((a, b) => {
			const va = col[3](a);
			const vb = col[3](b);
			return (typeof va === 'string' ? va.localeCompare(vb) : va - vb) * ui.tmSort.dir || a.i - b.i;
		});
	};
	const pathKey = p => `${p.kind}:${p.endpoint}`;
	const selectPath = (p, focus) => {
		ui.tmSel = pathKey(p);
		ui.focus = focus;
		render();
	};

	const pathTable = (src, rows, selected) => {
		const sortBy = key => {
			ui.tmSort = ui.tmSort.key === key ? { key, dir: -ui.tmSort.dir } : { key, dir: 1 };
			render();
		};
		const move = (e, at) => {
			const next = e.key === 'ArrowDown' ? at + 1 : e.key === 'ArrowUp' ? at - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : undefined;
			if (next !== undefined && rows[next]) {
				e.preventDefault();
				selectPath(rows[next].p, `tm-row-${rows[next].i}`);
			} else if (e.key === 'Enter' || e.key === ' ') {
				e.preventDefault();
				selectPath(rows[at].p, `tm-row-${rows[at].i}`);
			}
		};
		return h('div.ck-tm-scroll', { 'data-scroll': `tm-paths-${src.id}-${ui.tmKind}` }, h('table.ck-table.ck-tm-paths', { 'aria-label': `Worst ${ui.tmKind} paths` },
			h('thead', null, h('tr', null, TM_COLS.map(([key, label, numeric, , cls]) => {
				const on = ui.tmSort.key === key;
				return h('th', { class: `${numeric ? 'ck-num' : ''} ${cls || ''}`, 'aria-sort': on ? (ui.tmSort.dir > 0 ? 'ascending' : 'descending') : undefined, scope: 'col' },
					h('button.ck-tm-sort', { type: 'button', k: `tm-sort-${key}`, title: `Sort by ${label === '#' ? 'rank' : label.toLowerCase()}`, onclick: () => sortBy(key) },
						h('span', null, label), on ? ic(ui.tmSort.dir > 0 ? 'arrow-small-up' : 'arrow-small-down') : ''));
			}))),
			h('tbody', null, rows.map((x, at) => {
				const p = x.p;
				const on = selected && pathKey(p) === pathKey(selected);
				return h('tr.ck-tm-row', { class: on ? 'ck-tm-on' : '', tabIndex: on || (!selected && at === 0) ? 0 : -1, k: `tm-row-${x.i}`, 'aria-selected': String(!!on),
					onclick: () => selectPath(p, `tm-row-${x.i}`), onkeydown: e => move(e, at) },
				h('td.ck-num.ck-muted', null, String(x.i + 1)),
				h('td.ck-tm-ends', null, h('code', { title: p.startpoint }, p.startpoint), h('span.ck-tm-arrow', { 'aria-label': 'to' }, '→'), h('code', { title: p.endpoint }, p.endpoint)),
				h('td.ck-muted', null, p.group || '—'),
				h('td.ck-num', { class: `ck-tone-${tmTone(p.slack, src)} ck-tm-slack` }, fixed(p.slack, 3)),
				h('td.ck-num.ck-tm-opt', null, fixed(p.arrival, 3)),
				h('td.ck-num.ck-tm-opt', null, fixed(p.required, 3)),
				h('td.ck-num', null, String(p.levels)));
			}))));
	};

	const flipIcon = () => {
		const span = h('span.ck-flip-icon', { 'aria-hidden': 'true' });
		if (globalThis.SiliconFlip) {
			globalThis.SiliconFlip.mount(span, { size: 18, title: '' });
		} else {
			span.appendChild(ic('sparkle'));
		}
		return span;
	};

	const pathDetail = (src, p, index) => {
		const total = p.arrival - p.launch;
		const worst = Math.max(...p.stages.map(st => st.incr));
		const reveal = instance => post({ type: 'timing.reveal', source: src.id, instance });
		const endInstance = [...p.stages].reverse().find(st => st.instance);
		return box(`Path #${index + 1}`, [
			h('span.ck-chip', null, p.kind === 'setup' ? 'Setup' : 'Hold'),
			p.group && !(p.group === p.launchClock && p.group === p.captureClock) && h('span.ck-chip', { title: 'Path group' }, p.group),
			(p.launchClock || p.captureClock) && h('span.ck-chip', { title: 'Launch clock → capture clock' }, ic('watch'), p.launchClock === p.captureClock ? p.launchClock : `${p.launchClock || 'none'} → ${p.captureClock || 'none'}`)],
		h('div.ck-tm-route', null, h('code', { title: p.startpoint }, p.startpoint), h('span.ck-tm-arrow', { 'aria-label': 'to' }, '→'), h('code', { title: p.endpoint }, p.endpoint)),
		h('div.ck-metrics', null,
			metric('Slack', ns(p.slack), { tone: tmTone(p.slack, src), sub: p.slack < 0 ? 'violated' : 'met' }),
			metric('Arrival', ns(p.arrival), { sub: 'data arrives' }),
			metric('Required', ns(p.required), { sub: p.kind === 'setup' ? 'must arrive by' : 'must not arrive before' }),
			metric('Logic levels', String(p.levels), { sub: plural(p.stages.length, 'pin') }),
			metric('Clock latency', ns(p.launch), { sub: p.launch ? 'at the launch flop' : 'ideal clock' })),
		h('div.ck-tm-scroll.ck-tm-stages-wrap', { 'data-scroll': 'tm-stages' }, h('table.ck-table.ck-tm-stages', { 'aria-label': 'Path stages' },
			h('thead', null, h('tr', null, h('th', null, 'Pin'), h('th', null, 'Cell'), h('th.ck-tm-opt', null, 'Net'), h('th.ck-num', null, 'Fanout'),
				h('th.ck-num', null, 'Incr'), h('th.ck-num', null, 'Arrival'), h('th.ck-num.ck-tm-opt', null, 'Slew'), h('th', { class: 'ck-bar-col' }, 'Share of delay'))),
			h('tbody', null, p.stages.map((st, i) => {
				const share = total > 0 && st.incr > 0 ? 100 * st.incr / total : 0;
				const hot = st.incr > 0 && st.incr === worst;
				return h('tr', { class: st.cap === undefined && st.instance ? 'ck-tm-in' : '' },
					h('td.ck-tm-pin', null, st.instance
						? h('button.ck-link', { type: 'button', k: `tm-pin-${i}`, title: `Reveal ${st.instance} in the netlist`, onclick: () => reveal(st.instance) }, h('code', null, st.pin))
						: h('code', { title: 'top-level port' }, st.pin)),
					h('td', null, st.instance ? h('code', null, st.cell) : h('span.ck-muted', null, 'port')),
					h('td.ck-tm-opt.ck-tm-net', null, st.net ? h('code', { title: st.net }, st.net) : ''),
					h('td.ck-num', null, st.fanout !== undefined ? String(st.fanout) : ''),
					h('td.ck-num', { class: hot ? 'ck-tm-hot' : '' }, fixed(st.incr, 3)),
					h('td.ck-num', null, fixed(st.arrival, 3)),
					h('td.ck-num.ck-tm-opt', null, fixed(st.slew, 3)),
					h('td', { class: 'ck-bar-col', title: share ? `${share.toFixed(1)}% of the path delay` : '' }, h('span.ck-bar', { class: hot ? 'ck-bar-hot' : '' }, h('span', { style: `width:${share ? Math.max(1.5, share).toFixed(1) : 0}%` }))));
			})))),
		h('div.ck-actions', null,
			h('button.ck-btn.ck-primary.ck-flip-btn', { type: 'button', k: 'tm-ask', title: 'Ask Flip, the on-device assistant, to explain this path and suggest fixes',
				onclick: () => post({ type: 'timing.ask', source: src.id, kind: p.kind, index }) }, flipIcon(), h('span', null, 'Ask Flip')),
			endInstance && button('Reveal in Netlist', 'go-to-file', () => reveal(endInstance.instance), { k: 'tm-reveal', title: `Open the ${src.id === 'synth' ? 'synthesized' : 'final'} netlist at ${endInstance.instance}` }),
			h('span.ck-hint.ck-tm-units', null, 'Times in ns · click a pin to open its instance')));
	};

	const timingTab = () => {
		const src = tmSource();
		if (!src) {
			const platform = state.project.config.physical && state.project.config.physical.platform;
			return box(null, null, empty('watch', 'No Timing Results Yet',
				platform ? 'Synthesis runs a quick static timing analysis with ideal clocks when OpenROAD is installed; place and route adds signoff timing on extracted parasitics. Both need a create_clock in the SDC.'
					: 'Static timing analysis needs a physical platform (set the Target in Synthesis) and a create_clock in the SDC.',
				runButton('Synthesize', 'run', { type: 'run', step: 'synth' }, { kind: 'primary', k: 'tm-synth', disabled: !!missingTool('yosys') }),
				runButton('Run Place & Route', 'run-all', { type: 'pnr', action: 'run' }, { k: 'tm-pnr', disabled: !platform || !!missingTool('openroad') })));
		}
		const sum = src.summary;
		const target = isNum(sum.periodNs) && sum.periodNs > 0 ? 1000 / sum.periodNs : undefined;
		const run = state.runs[src.id === 'synth' ? 'synth' : 'pnr'];
		const sources = tmSources();
		const bar = h('div.ck-tm-bar', null,
			h('div.ck-seg', { role: 'radiogroup', 'aria-label': 'Timing results' }, TM_SOURCES.map(([id, label, missing]) => {
				const has = sources.some(x => x.id === id);
				return h('button.ck-seg-btn', { type: 'button', role: 'radio', k: `tm-src-${id}`, 'aria-checked': String(src.id === id), disabled: !has, title: has ? sources.find(x => x.id === id).detail : missing,
					onclick: () => {
						ui.tmSource = id;
						ui.tmSel = undefined;
						ui.tmBin = undefined;
						persist();
						render();
					} }, ic(id === 'synth' ? 'circuit-board' : 'verified'), h('span', null, label));
			})),
			h('div.ck-tm-meta', null, h('span', null, src.detail), h('span.ck-muted', { 'data-ago': src.startedAt }, ago(src.startedAt)), isNum(src.durationMs) && h('span.ck-muted', null, duration(src.durationMs)),
				src.stale && h('span.ck-badge.ck-badge-warn', { title: 'Inputs changed since this run' }, 'stale')),
			h('div.ck-spacer'),
			src.id === 'synth'
				? runButton('Re-run Synthesis', 'refresh', { type: 'run', step: 'synth' }, { small: true, k: 'tm-rerun' })
				: runButton('Re-run Place & Route', 'refresh', { type: 'pnr', action: 'run' }, { small: true, k: 'tm-rerun' }),
			run && run.id !== src.runId && h('span.ck-badge.ck-badge-warn', { title: `The latest run (${run.id}) wrote no timing results; these come from run ${src.runId}` }, 'older run'));
		const kpis = h('div.ck-metrics.ck-metrics-wide.ck-tm-kpis', null,
			metric('WNS', ns(sum.wns), { tone: tmTone(sum.wns, src), sub: isNum(sum.wns) ? (sum.wns < 0 ? 'worst setup slack, violated' : 'worst setup slack, met') : 'no constrained paths' }),
			metric('TNS', ns(sum.tns), { tone: toneOf(sum.tns, v => v < 0), sub: 'total negative setup slack' }),
			metric('Failing endpoints', isNum(sum.failing) ? `${count(sum.failing)} / ${count(sum.endpoints)}` : '—', { tone: toneOf(sum.failing, v => v > 0), sub: sum.failing ? 'setup violations' : 'all endpoints meet setup' }),
			metric('Fmax', isNum(sum.fmaxMhz) ? `${fixed(sum.fmaxMhz, 0)} MHz` : '—', { tone: toneOf(sum.fmaxMhz, v => target !== undefined && v < target), sub: target !== undefined ? `target ${target.toFixed(0)} MHz (${sum.clock || 'clock'} ${+sum.periodNs.toFixed(4)} ns)` : 'no clock period' }),
			metric('Worst hold slack', ns(sum.holdWs), { tone: toneOf(sum.holdWs, v => v < 0), sub: isNum(sum.holdFailing) && sum.holdFailing > 0 ? `${plural(sum.holdFailing, 'violating endpoint')}` : src.id === 'synth' ? 'ideal clocks, before clock tree' : 'no hold violations' }));
		const hist = box('Endpoint Slack', [h('span.ck-count', null, plural(sum.endpoints, 'endpoint')),
			ui.tmBin && button(`${tick(ui.tmBin.lo)} to ${tick(ui.tmBin.hi)} ns`, 'close', () => setBin(ui.tmBin), { kind: 'ghost', small: true, k: 'tm-bin-clear', title: 'Clear the slack filter' })].filter(Boolean),
		src.histogram ? slackChart(src) : h('p.ck-muted', null, 'No constrained endpoints: add a create_clock (and input/output delays) to the SDC.'));
		const rows = tmRows(src);
		const all = src[ui.tmKind] || [];
		const selected = (rows.find(x => pathKey(x.p) === ui.tmSel) || rows[0] || {}).p;
		const paths = box('Critical Paths', [
			h('div.ck-seg.ck-seg-small', { role: 'radiogroup', 'aria-label': 'Path type' }, [['setup', 'Setup', src.setup], ['hold', 'Hold', src.hold]].map(([kind, label, list]) => h('button.ck-seg-btn', {
				type: 'button', role: 'radio', k: `tm-kind-${kind}`, 'aria-checked': String(ui.tmKind === kind), onclick: () => {
					ui.tmKind = kind;
					ui.tmSel = undefined;
					persist();
					render();
				} }, label, h('span.ck-muted', null, String((list || []).length))))),
			h('span.ck-count', null, rows.length < all.length ? `${rows.length} of ${all.length} in range` : `worst ${all.length}`)],
		rows.length ? pathTable(src, rows, selected)
			: h('p.ck-muted.ck-pad', null, all.length ? 'No listed path falls in this slack range: the table holds only the worst paths. Clear the filter to see them.' : `No ${ui.tmKind} paths: nothing is constrained.`));
		return [h('div.ck-stack', null, bar, kpis), h('div.ck-tm-grid', null, h('div.ck-stack', null, hist, paths), selected ? pathDetail(src, selected, src[selected.kind].indexOf(selected)) : '')];
	};

	// ---- export ------------------------------------------------------------------------------------------------

	const exportTab = () => {
		const pnr = state.pnr || {};
		const root = `${state.project.root}/`;
		const file = (label, path, actions) => h('div.ck-filerow', null, ic('file-binary', 'ck-muted'), h('div.ck-filerow-text', null, h('strong', null, label),
			path ? h('code.ck-path', { title: path }, path.startsWith(root) ? path.slice(root.length) : path) : h('span.ck-muted', null, 'not written yet')), h('div.ck-actions', null, actions));
		return h('div.ck-split.ck-split-even', null,
			h('div.ck-stack', null,
				box('Handoff Bundle', null,
					h('p', null, 'One zip with everything another team needs: the RTL, testbench and constraints, the synthesized netlist, the physical outputs (GDSII, DEF, SPEF, reports and images), each run\'s manifest, and a SHA-256 manifest.json of every file.'),
					h('div.ck-actions', null, runButton('Export Handoff Bundle', 'package', { type: 'run', step: 'export' }, { kind: 'primary', k: 'export-run' }))),
				box('Layout Files', null,
					file('GDSII', pnr.gds, [openButton('Open Layout', 'layers', 'layout', { stage: 'finish', small: true, disabled: !pnr.gds, k: 'ex-layout' }), openButton('Reveal', 'folder-opened', 'revealGds', { small: true, disabled: !pnr.gds, k: 'ex-reveal' })]),
					file('OASIS', pnr.oas, [pathButton('Open', 'go-to-file', pnr.oas, { small: true, disabled: !pnr.oas, k: 'ex-oas' })]),
					h('p.ck-hint', null, 'GDSII is merged by KLayout from the routed DEF and the cell layouts. A generated layout is not manufacturing-ready without the foundry\'s signoff decks.'))),
			box('Project', null,
				h('div.ck-tiles', null,
					[['config', 'Open silicon.json', 'json', 'The project file the forms edit'], ['runHistory', 'Run History', 'history', 'Every run with its inputs, outputs and logs'],
						['compareRuns', 'Compare Runs', 'diff', 'Metrics of two runs side by side'], ['engineStatus', 'Engine Status', 'info', 'The tools each step uses']].map(([target, label, icon, desc]) =>
						h('button.ck-tile', { type: 'button', k: `ex-${target}`, onclick: () => post({ type: 'open', target }) }, ic(icon), h('span.ck-tile-label', null, label), h('span.ck-tile-desc', null, desc))))));
	};

	const PANELS = { overview: overviewTab, sim: simTab, synth: synthTab, timing: timingTab, shells: shellsTab, impl: implTab, signoff: signoffTab, export: exportTab };

	// ---- messages -----------------------------------------------------------------------------------------------

	window.addEventListener('message', e => {
		const m = e.data;
		if (!m || typeof m.type !== 'string') {
			return;
		}
		switch (m.type) {
			case 'state':
				state = m.state;
				log = (state.log || []).slice(-LOG_CAP);
				if (state.hasProject && state.project) {
					syncForms();
				}
				render();
				break;
			case 'log':
				appendLog(m.lines);
				break;
			case 'shell.result':
				onShellResult(m);
				break;
			case 'shell.status':
				if (state && state.shells[m.shell]) {
					state.shells[m.shell].status = m.status;
					if (m.detail !== undefined) {
						state.shells[m.shell].detail = m.detail;
					}
					if (ui.tab === 'shells') {
						render();
					}
				}
				break;
			case 'tab':
				setTab(m.tab, m.shell);
				break;
			case 'error':
				ui.errors.push({ message: String(m.message) });
				if (state) {
					render();
				}
				break;
			case 'toast':
				toast(String(m.message));
				break;
		}
	});

	// Relative times and the running job's clock tick without re-rendering.
	setInterval(() => {
		document.querySelectorAll('[data-elapsed]').forEach(e => {
			e.textContent = elapsed(e.dataset.elapsed);
		});
	}, 1000);
	setInterval(() => {
		document.querySelectorAll('[data-ago]').forEach(e => {
			e.textContent = ago(e.dataset.ago);
		});
	}, 30000);

	render();
	post({ type: 'ready' });
})();
