/*---------------------------------------------------------------------------------------------
 *  Silicon Studio — Flip: template parity. The same messages through Ollama /api/chat (the
 *  Modelfile TEMPLATE) and through /api/generate raw with the training template rendered by
 *  the base tokenizer (models/base/chat_template.jinja) must give the same prompt token count
 *  and the same greedy output.   node parity.js <ollama-model>
 *--------------------------------------------------------------------------------------------*/
'use strict';
const cp = require('child_process');
const path = require('path');

const WORK = process.env.FLIP_WORK || path.resolve(__dirname, '../../../../../.flip-work');
const PY = path.resolve(WORK, '../.tools/mlx/bin/python');
const model = process.argv[2];
const convos = [
	[{ role: 'system', content: 'You are Flip.' }, { role: 'user', content: 'Explain a D flip-flop in one sentence.' }],
	[{ role: 'system', content: 'You are Flip.' }, { role: 'user', content: 'Hi' }, { role: 'assistant', content: 'Hello! How can I help?' }, { role: 'user', content: 'What is setup time?' }],
];
const render = msgs => cp.execFileSync(PY, ['-c', `import json,sys
from transformers import AutoTokenizer
t = AutoTokenizer.from_pretrained(sys.argv[1])
print(t.apply_chat_template(json.loads(sys.argv[2]), tokenize=False, add_generation_prompt=True), end='')`, path.join(WORK, 'models/base'), JSON.stringify(msgs)], { encoding: 'utf8' });
const post = async (api, body) => (await fetch(`http://127.0.0.1:11434/api/${api}`, { method: 'POST', body: JSON.stringify({ model, stream: false, options: { temperature: 0, seed: 1, num_predict: 40 }, ...body }) })).json();

(async () => {
	let ok = true;
	for (const messages of convos) {
		const a = await post('chat', { messages });
		const b = await post('generate', { prompt: render(messages), raw: true });
		const same = a.prompt_eval_count === b.prompt_eval_count && a.message.content === b.response;
		ok &&= same;
		console.log(same ? 'SAME' : 'DIFFERENT', a.prompt_eval_count, b.prompt_eval_count, JSON.stringify(a.message.content.slice(0, 80)), same ? '' : JSON.stringify(b.response.slice(0, 80)));
	}
	process.exit(ok ? 0 : 1);
})();
