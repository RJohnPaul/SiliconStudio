/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip dataset, step 4: merge generator and teacher examples into the MLX
 *  chat format. Test designs never reach training; ~6 % of training designs (by hash) become
 *  the validation set. Writes $FLIP_WORK/dataset/mlx/{train,valid}.jsonl and stats.json.
 *--------------------------------------------------------------------------------------------*/
'use strict';
const fs = require('fs');
const path = require('path');
const { WORK } = require('./designs');
const { sha } = require('../corpus/lib');

const DS = path.join(WORK, 'dataset');
const read = f => fs.existsSync(path.join(DS, f)) ? fs.readFileSync(path.join(DS, f), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
const all = [...read('gen-train.jsonl'), ...read('teacher-train.jsonl')].filter(x => x.split === 'train');
const testDesigns = new Set([...read('gen-test.jsonl')].map(x => x.design));
const leaked = all.filter(x => testDesigns.has(x.design));
if (leaked.length) {
	throw new Error(`test designs in training data: ${[...new Set(leaked.map(x => x.design))].join(', ')}`);
}
const isValid = x => parseInt(sha(`flip-valid:${x.design === 'howto' || x.design === 'general' ? x.id : x.design}`).slice(0, 2), 16) < 16;
const out = { train: [], valid: [] };
for (const x of all) {
	out[isValid(x) ? 'valid' : 'train'].push({ messages: x.messages.map(({ role, content }) => ({ role, content })) });
}
// Deterministic shuffle so a batch mixes kinds.
const order = a => a.map(x => [sha(JSON.stringify(x)).slice(0, 12), x]).sort((p, q) => p[0] < q[0] ? -1 : 1).map(p => p[1]);
fs.mkdirSync(path.join(DS, 'mlx'), { recursive: true });
for (const s of ['train', 'valid']) {
	fs.writeFileSync(path.join(DS, 'mlx', `${s}.jsonl`), order(out[s]).map(x => JSON.stringify(x)).join('\n') + '\n');
}
const stats = {};
all.forEach(x => stats[x.kind] = (stats[x.kind] ?? 0) + 1);
fs.writeFileSync(path.join(DS, 'stats.json'), JSON.stringify({ train: out.train.length, valid: out.valid.length, kinds: stats }, null, 1));
console.log({ train: out.train.length, valid: out.valid.length, kinds: stats });
