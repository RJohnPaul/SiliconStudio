// Run from the extension root after compiling (uses out/shellSession.js): node test/cockpit-shells.test.js [project]
// The cockpit's shell command catalog (media/cockpit.js, SiliconCockpitCommands) against the real shells: every command
// it generates for a project runs in a persistent dc_shell / icc2_shell / pt_shell session, launched as the cockpit
// launches them, and must not print "Error:". Each command runs with its default options and once more per
// non-default choice of its select and check options.
// With a project folder that has a passed synthesis run and a finished place-and-route run (.silicon/runs), ICC2 loads
// that synthesis netlist and PrimeTime the place-and-route outputs. Without one (default: the Johnson counter
// template), ICC2 loads the netlist DC wrote and PrimeTime the netlist, SDC, SPEF and block ICC2 wrote.
// OpenROAD from $OPENROAD, else <repo>/../.tools/bin/openroad; KLayout Python from $KLAYOUT_PYTHON, else <repo>/../.tools/pyenv/bin/python3.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ShellSession } = require('../out/shellSession');
const Commands = require('../media/cockpit.js');

const ext = fs.realpathSync(path.join(__dirname, '..'));
const tools = path.resolve(ext, '../../../.tools');
const pick = (env, bundled, fallback) => process.env[env] || (fs.existsSync(bundled) ? bundled : fallback);
const yosys = process.env.YOSYS || 'yosys';
const openroad = pick('OPENROAD', path.join(tools, 'bin', 'openroad'), 'openroad');
const python = pick('KLAYOUT_PYTHON', path.join(tools, 'pyenv', 'bin', 'python3'), '');
const source = path.resolve(process.argv[2] || path.join(ext, 'templates', 'johnson'));
const fromRuns = !!process.argv[2];
const config = JSON.parse(fs.readFileSync(path.join(source, 'silicon.json'), 'utf8'));

// The latest run of a kind with outputs/<file>; runs are named <timestamp>-<kind>-<hash>.
const runsDir = path.join(source, '.silicon', 'runs');
const runWith = (kind, file) => {
	const ids = fs.existsSync(runsDir) ? fs.readdirSync(runsDir).filter(id => id.includes(`-${kind}-`)).sort().reverse() : [];
	const id = ids.find(i => fs.existsSync(path.join(runsDir, i, 'outputs', file)));
	assert.ok(id, `${source} has no ${kind} run with outputs/${file}: run the flow first`);
	return path.join(runsDir, id, 'outputs');
};
const netlist = fromRuns ? path.join(runWith('synth', 'netlist.v'), 'netlist.v') : undefined;
const pnr = fromRuns ? path.join(runWith('pnr', 'pnr/6_final.spef'), 'pnr') : undefined;

// A copy of the project without its runs, as the shells' working directory (the cockpit starts them in the project root).
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-shells-'));
fs.cpSync(source, root, { recursive: true, filter: f => path.basename(f) !== '.silicon' });
const files = (dir, re) => fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => re.test(f)).sort().map(f => path.join(dir, f)) : [];
const exportsDir = path.join(root, 'exports');
const context = {
	root, top: config.top, platform: config.physical && config.physical.platform,
	rtlFiles: (config.sources || ['rtl']).flatMap(s => files(path.join(root, s), /\.s?v$/)),
	sdcFiles: (config.constraints || []).map(f => path.join(root, f)),
	netlist,
	final: pnr && { v: path.join(pnr, '6_final.v'), sdc: path.join(pnr, '6_final.sdc'), spef: path.join(pnr, '6_final.spef'), odb: path.join(pnr, '6_final.odb'), def: path.join(pnr, '6_final.def') },
	exportsDir,
	clockPeriodNs: 10,
	config,
	gds: !!python,
};
assert.ok(context.rtlFiles.length && context.sdcFiles.every(f => fs.existsSync(f)), 'project RTL and SDC files');

const PROMPT = { dc: 'dc_shell> ', icc2: 'icc2_shell> ', pt: 'pt_shell> ' };
const launch = kind => ({
	command: kind === 'dc' ? yosys : openroad,
	args: kind === 'dc' ? ['-q', '-c', path.join(ext, 'shells', 'dc_shell.tcl')] : ['-no_init', '-no_splash', path.join(ext, 'shells', `${kind}_shell.tcl`)],
	cwd: root,
	prompt: PROMPT[kind],
	env: {
		SILICON_PLATFORM_TCL: path.join(ext, 'platforms', 'nangate45', 'platform.tcl'),
		SILICON_OPENROAD: openroad,
		SILICON_PYTHON: python,
		SILICON_FLOW_DIR: path.join(ext, 'flow'),
	},
});

// Default values plus one variant per non-default select option and per toggled check box.
const variants = item => {
	const base = Commands.defaults(item, context);
	const out = [{}];
	for (const f of item.fields || []) {
		if (f.type === 'check') {
			out.push({ [f.key]: !base[f.key] });
		} else if (f.type === 'select') {
			const options = (typeof f.options === 'function' ? f.options(context) : f.options).map(o => Array.isArray(o) ? o[0] : o);
			out.push(...options.filter(o => o !== base[f.key]).map(o => ({ [f.key]: o })));
		}
	}
	return out;
};

const SKIP = new Set(['icc2.gui_start']);
// Commands that are alternatives to each other: the shells map a design once (compile after compile_ultra fails) and
// pt_shell loads one design per session. The catalog order runs the main one; every other alternative and option
// variant runs in a fresh session after the setup commands and before the follow-up commands.
const ALTERNATIVES = {
	dc: { items: ['compile', 'compile_ultra'], main: 'compile_ultra', setup: ['load', 'source_sdc'], after: ['report_qor'] },
	pt: { items: ['load', 'load_netlist', 'read_db'], main: 'load', setup: [], after: ['update_timing', 'report_global_timing'] },
};
const failures = [];
let commands = 0;

// Runs steps [{ item, values }] in one new shell session; a failed command skips the rest of its step.
async function session(kind, steps) {
	const shell = new ShellSession(() => launch(kind), () => undefined);
	const banner = await shell.start();
	assert.ok(banner.ok, `${kind} banner: ${banner.output}`);
	for (const { item, values } of steps) {
		const label = `${kind} ${item.label}${Object.keys(values).length ? ` ${JSON.stringify(values)}` : ''}`;
		let tcl;
		try {
			tcl = Commands.build(kind, item.id, values, context);
		} catch (e) {
			failures.push(`${label}: cannot build: ${e.message}`);
			continue;
		}
		for (const command of tcl) {
			commands++;
			const r = await shell.exec(command);
			const bad = !r.ok || /Error:/.test(r.output);
			console.log(`${bad ? 'FAIL' : 'ok  '} ${kind} ${command}  (${r.durationMs} ms)`);
			if (bad) {
				failures.push(`${label}\n  ${PROMPT[kind]}${command}\n${r.output.split('\n').slice(-12).map(l => `    ${l}`).join('\n')}`);
				break;
			}
		}
	}
	shell.stop();
}

async function runShell(kind) {
	const items = Commands.catalog(kind).flatMap(s => s.items).filter(i => !SKIP.has(`${kind}.${i.id}`));
	const byId = id => items.find(i => i.id === id);
	const alt = ALTERNATIVES[kind] || { items: [], setup: [], after: [] };
	const main = [];
	const extra = [];
	for (const item of items) {
		for (const values of variants(item)) {
			const isMain = !alt.items.includes(item.id) || (item.id === alt.main && !Object.keys(values).length);
			(isMain ? main : extra).push({ item, values });
		}
	}
	await session(kind, main);
	const step = id => ({ item: byId(id), values: {} });
	for (const s of extra) {
		await session(kind, [...alt.setup.map(step), s, ...alt.after.map(step)]);
	}
}

(async () => {
	const top = config.top;
	await runShell('dc');
	context.netlist = context.netlist || path.join(exportsDir, `${top}_dc.v`);
	await runShell('icc2');
	context.final = context.final || {
		v: path.join(exportsDir, `${top}_icc2.v`), sdc: path.join(exportsDir, `${top}_dc.sdc`), spef: path.join(exportsDir, `${top}.spef`),
		odb: path.join(exportsDir, 'icc2_lib', `${top}.odb`), def: path.join(exportsDir, `${top}.def`),
	};
	await runShell('pt');
	const written = [`${top}_dc.v`, `${top}_dc.sdc`, `${top}.def`, `${top}_icc2.v`, `${top}.spef`, `icc2_lib/${top}.odb`, ...python ? [`${top}.gds`] : []]
		.filter(f => !(fs.existsSync(path.join(exportsDir, f)) && fs.statSync(path.join(exportsDir, f)).size > 0));
	if (written.length) {
		failures.push(`not written to ${exportsDir}: ${written.join(', ')}`);
	}
	fs.rmSync(root, { recursive: true, force: true });
	if (failures.length) {
		console.error(`\n${failures.length} failure(s):\n${failures.join('\n\n')}`);
		process.exit(1);
	}
	console.log(`cockpit-shells: ok (${commands} commands)`);
})().catch(e => {
	console.error(e);
	process.exit(1);
});
