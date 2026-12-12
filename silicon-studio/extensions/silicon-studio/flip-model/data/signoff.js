/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset: /signoff examples from real physical verification. About a
 *  fifth of the designs go through Place & Route on sky130hd (some on nangate45, which has no
 *  LVS deck), then KLayout DRC/LVS and Magic DRC + Netgen LVS: once clean, and on copies whose
 *  GDSII has defects from inject.py. The prompts come from Flip's real code (capture.js), the
 *  answers from answers.signoffAnswer, which reads only the checkers' facts.
 *    node signoff.js runs <shard> <shards>   build $FLIP_WORK/pv/<design>/<variant> with their runs
 *    node signoff.js build                   capture and merge into gen-{train,test}.jsonl
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const { WORK } = require('./designs');
const lib = require('../corpus/lib');

const PV = path.join(WORK, 'pv');
const DS = path.join(WORK, 'dataset');
const PY = process.env.KLAYOUT_PYTHON ?? path.resolve(__dirname, '../../../../../.tools/pyenv/bin/python');
const KINDS = new Set(['signoff', 'signoffq']);
const DEFECTS = ['spacing', 'width', 'area', 'short', 'open', 'spacing,open', 'width,short', 'area,spacing'];
const QUESTIONS = ['Is my layout ready for tape-out?', 'Is DRC clean?', 'Does LVS pass?', 'What do these DRC errors mean?', 'Why does LVS fail?', 'Which timing corner was checked, and is that enough for signoff?', 'What does signoff still need?', 'Can I tape out this GDSII?'];

const byte = (s, i = 0) => parseInt(lib.sha(s).slice(i, i + 2), 16);
const picked = d => byte(`pv:${d.id}`) < 52;
const designs = () => JSON.parse(fs.readFileSync(path.join(WORK, 'designs.json'), 'utf8')).filter(picked);

/** The variants of one design: clean, two defect sets, and a nangate45 run for about a third. */
function variants(d) {
	const a = byte(`pv:${d.id}`, 2) % DEFECTS.length;
	const b = (a + 1 + byte(`pv:${d.id}`, 4) % (DEFECTS.length - 1)) % DEFECTS.length;
	return ['clean', DEFECTS[a], DEFECTS[b], ...(byte(`pv:${d.id}`, 6) < 85 ? ['nangate45'] : [])];
}

async function runs(d) {
	const { run, storeOf } = require('../corpus/flow');
	const base = (platform, dir) => {
		fs.rmSync(dir, { recursive: true, force: true });
		fs.cpSync(d.dir, dir, { recursive: true, filter: s => !s.includes(`${path.sep}.silicon`) });
		const c = JSON.parse(fs.readFileSync(path.join(dir, 'silicon.json'), 'utf8'));
		c.physical = { ...c.physical, platform };
		fs.writeFileSync(path.join(dir, 'silicon.json'), JSON.stringify(c, null, '\t'));
		return dir;
	};
	const pnr = async dir => {
		const s = await run(dir, 'synth');
		if (s.status !== 'passed') {
			return s;
		}
		const p = await run(dir, 'pnr', { basedOn: s, pnr: {} });
		if (p.status === 'passed' || !/Utilization/.test(p.summary)) {
			return p;
		}
		// Pin-heavy designs with few cells: a larger core.
		const file = path.join(dir, 'silicon.json');
		const c = JSON.parse(fs.readFileSync(file, 'utf8'));
		c.physical.utilization = 10;
		fs.writeFileSync(file, JSON.stringify(c, null, '\t'));
		return run(dir, 'pnr', { basedOn: s, pnr: {} });
	};
	const sky = base('sky130hd', path.join(PV, d.id, 'clean'));
	// A run that misses timing still writes the GDSII: that layout is worth verifying too.
	const routed = r => r.status === 'passed' || /GDSII written/.test(r.summary ?? '');
	const p = await pnr(sky);
	if (!routed(p)) {
		return `${d.id}: place and route ${p.status}: ${p.summary}`;
	}
	const done = [];
	for (const v of variants(d)) {
		let dir = sky;
		if (v === 'nangate45') {
			dir = base('nangate45', path.join(PV, d.id, v));
			const q = await pnr(dir);
			if (!routed(q)) {
				continue;
			}
		} else if (v !== 'clean') {
			dir = path.join(PV, d.id, v.replace(/,/g, '+'));
			fs.rmSync(dir, { recursive: true, force: true });
			fs.cpSync(sky, dir, { recursive: true });
			const store = storeOf(dir);
			const gds = path.join(store.runDir(store.latest('pnr').id), 'outputs/pnr/6_final.gds');
			cp.execFileSync(PY, [path.join(__dirname, 'inject.py'), gds, gds, `${d.id}:${v}`, v]);
		}
		const store = storeOf(dir);
		const r = await run(dir, 'verify', { basedOn: store.latest('pnr') });
		done.push(`${v} ${r.status}`);
	}
	return `${d.id}: ${done.join(', ')}`;
}

async function build() {
	const C = require('./capture');
	const A = require('./answers');
	await C.start();
	const rows = [];
	for (const d of designs()) {
		for (const v of variants(d)) {
			const dir = path.join(PV, d.id, v.replace(/,/g, '+'));
			if (!fs.existsSync(path.join(dir, '.silicon')) || !new C.RunStore(C.loadProject(dir), '0').latest('verify')) {
				continue;
			}
			const id = `${d.id}:${v}`;
			let r = await C.capture(dir, undefined, h => h.send('/signoff'));
			rows.push({ id: `${id}:signoff`, kind: 'signoff', design: d.id, split: d.split, messages: [...r.messages, { role: 'assistant', content: A.signoffAnswer(r.messages.at(-1).content, id) }] });
			const facts = A.parseSignoffFacts(r.messages.at(-1).content);
			const fails = n => facts.checks.some(c => c.name === n && c.status === 'failed');
			const qs = QUESTIONS.filter(q => !(/errors mean/.test(q) && !fails('DRC')) && !(/LVS fail/.test(q) && !fails('LVS')));
			const q = A.pickOf(`${id}:q`)(qs);
			r = await C.capture(dir, undefined, h => h.send(q));
			rows.push({ id: `${id}:signoffq`, kind: 'signoffq', design: d.id, split: d.split, messages: [...r.messages, { role: 'assistant', content: A.signoffAnswer(r.messages.at(-1).content, id, q) }] });
		}
	}
	for (const split of ['train', 'test']) {
		const file = path.join(DS, `gen-${split}.jsonl`);
		const old = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(x => !KINDS.has(x.kind));
		const add = rows.filter(x => x.split === split);
		fs.writeFileSync(file, [...old, ...add].map(x => JSON.stringify(x)).join('\n') + '\n');
		console.log(`${split}: ${add.length} signoff rows (${old.length} others kept)`);
	}
	C.stop();
}

if (require.main === module) {
	(async () => {
		if (process.argv[2] === 'runs') {
			const [shard, shards] = [+process.argv[3] || 0, +process.argv[4] || 1];
			const list = designs().filter((_, i) => i % shards === shard);
			for (const d of list) {
				try {
					console.log(await runs(d));
				} catch (e) {
					console.log(`${d.id}: ${e.message}`);
				}
			}
		} else if (process.argv[2] === 'build') {
			await build();
		} else {
			console.log(`${designs().length} designs; usage: node signoff.js runs <shard> <shards> | build`);
		}
		process.exit(0);
	})().catch(e => {
		console.error(e);
		process.exit(1);
	});
}

module.exports = { variants, designs, runs };
