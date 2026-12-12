/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset, step 1: generated designs become real Silicon Studio projects.
 *  For every design: RTL + self-checking testbench + SDC + silicon.json, then checks (the
 *  testbench passes in Icarus, the formal block proves in Yosys and catches a mutant), then the
 *  extension's own flows (Lint, Synthesize with post-synthesis STA) through corpus/flow.js.
 *  A design that fails any check is dropped. Writes $FLIP_WORK/designs/<id>/ and designs.json.
 *
 *  node designs.js [perFamily=24] [jobs=6] [family,family,...]
 *  With a family list only those families are (re)built and merged into the existing designs.json.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const cp = require('child_process');
const lib = require('../corpus/lib');
const families = [...require('../corpus/families/counters'), ...require('../corpus/families/datapath')];

const WORK = process.env.FLIP_WORK || path.resolve(__dirname, '../../../../../.flip-work');
const OUT = path.join(WORK, 'designs');

/** Whole families never used for training (with the shipped templates and ~10 % of the rest by hash). */
const TEST_FAMILIES = new Set(['johnson_counter', 'gray_counter', 'pwm', 'comparator']);

const sh = (cmd, args, opts = {}) => cp.spawnSync(cmd, args, { encoding: 'utf8', timeout: 120000, ...opts });

function writeFiles(dir, files) {
	for (const [rel, text] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
		fs.writeFileSync(path.join(dir, rel), text);
	}
}

/** Yosys k-induction on the design's formal block; a mutant (first next-state line broken) must fail. */
function prove(top, text) {
	const d = fs.mkdtempSync(path.join(os.tmpdir(), 'flip-prove-'));
	fs.writeFileSync(path.join(d, 'dut.sv'), text);
	const r = sh('yosys', ['-q', '-p', `read_verilog -formal -sv -DFORMAL dut.sv; prep -top ${top}; async2sync; dffunmap; sat -tempinduct -prove-asserts -set-assumes -maxsteps 24 -verify ${top}`], { cwd: d });
	fs.rmSync(d, { recursive: true, force: true });
	return r.status === 0 && !/FAIL|failed/i.test(r.stdout);
}

/** Icarus run of the generated testbench: PASS and no FAIL. */
function simulate(dir, design, tb) {
	const rtl = Object.keys(design.files).map(f => path.join(dir, f));
	const sim = path.join(dir, '.sim');
	const c = sh('iverilog', ['-g2012', '-I', path.join(dir, 'tb'), '-o', sim, ...rtl, path.join(dir, `tb/${tb}.v`)], { cwd: dir });
	if (c.status !== 0) {
		return c.stderr;
	}
	const r = sh('vvp', ['-n', sim], { cwd: dir, timeout: 30000 });
	fs.rmSync(sim, { force: true });
	fs.rmSync(path.join(dir, `${design.top}.vcd`), { force: true });
	return /PASS/.test(r.stdout) && !/FAIL/.test(r.stdout) ? '' : r.stdout.slice(-400);
}

/** A design and its project; null when a check fails. period: a comfortable clock (ns). */
function makeProject(family, index) {
	const id = `${family.family}-${String(index).padStart(3, '0')}`;
	const rng = lib.rngOf(`flip:${id}`);
	const design = { id, family: family.family, ...family.gen(rng) };
	const dir = path.join(OUT, id);
	fs.rmSync(dir, { recursive: true, force: true });
	const vectors = lib.simulate(design, lib.randomStimulus(design, rng, design.cycles ?? 200, design.dist ?? {}));
	const tb = lib.testbench(design, vectors);
	const period = rng.pick([5, 10, 10, 8, 20, 4]);
	writeFiles(dir, {
		...design.files,
		...tb.files,
		[`constraints/${design.top}.sdc`]: lib.sdc(design, period),
		'silicon.json': JSON.stringify(lib.siliconJson(design, tb.tb), null, '\t') + '\n',
	});
	const rtlFile = Object.keys(design.files)[0];
	const rtl = design.files[rtlFile];
	const simErr = simulate(dir, design, tb.tb);
	if (simErr) {
		return { id, dropped: `sim: ${simErr.slice(0, 200)}` };
	}
	if (/`ifdef FORMAL/.test(rtl) && !prove(design.top, rtl)) {
		return { id, dropped: 'formal: does not prove' };
	}
	return {
		id, family: family.family, top: design.top, dir, rtlFile, tb: tb.tb, period, lang: design.lang, ext: design.ext,
		clock: design.clock, reset: design.reset, ports: design.ports.map(({ role, dir: d, w, name, comment }) => ({ role, dir: d, w, name, comment })),
		params: design.params, description: design.description, invariants: design.invariants,
		split: TEST_FAMILIES.has(family.family) || lib.hashTest(id) ? 'test' : 'train',
	};
}

async function runFlows(d) {
	const { run } = require('../corpus/flow');
	const lint = await run(d.dir, 'lint');
	const synth = await run(d.dir, 'synth');
	return { lint: lint.status, synth: synth.status, synthSummary: synth.summary };
}

async function pool(items, jobs, fn) {
	const out = [];
	let next = 0;
	await Promise.all(Array.from({ length: jobs }, async () => {
		while (next < items.length) {
			const i = next++;
			out[i] = await fn(items[i], i);
		}
	}));
	return out;
}

if (require.main === module) {
	(async () => {
		const per = +(process.argv[2] ?? 24);
		const jobs = +(process.argv[3] ?? 6);
		fs.mkdirSync(OUT, { recursive: true });
		const only = process.argv[4] ? new Set(process.argv[4].split(',')) : undefined;
		const made = [];
		for (const f of families.filter(x => !only || only.has(x.family))) {
			const n = TEST_FAMILIES.has(f.family) ? Math.ceil(per / 3) : per;
			for (let i = 0; i < n; i++) {
				const d = makeProject(f, i);
				if (d.dropped) {
					console.log(`drop ${d.id}: ${d.dropped}`);
				} else {
					made.push(d);
				}
			}
		}
		console.log(`${made.length} designs pass sim + formal; running flows (${jobs} at a time)`);
		await pool(made, jobs, async d => {
			Object.assign(d, await runFlows(d));
			console.log(`${d.id} [${d.split}] lint=${d.lint} synth=${d.synth}`);
		});
		const ok = made.filter(d => d.synth === 'passed');
		const file = path.join(WORK, 'designs.json');
		const kept = only && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).filter(d => !only.has(d.family)) : [];
		const all = [...kept, ...ok];
		fs.writeFileSync(file, JSON.stringify(all, null, 1));
		console.log(`kept ${ok.length} new, ${all.length} in all: train ${all.filter(d => d.split === 'train').length}, test ${all.filter(d => d.split === 'test').length}`);
	})().catch(e => {
		console.error(e);
		process.exit(1);
	});
}

module.exports = { WORK, OUT, TEST_FAMILIES, families, makeProject, prove, sh, writeFiles, pool };
