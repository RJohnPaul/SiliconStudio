"""Silicon Studio, Flip training step: fit the dataset to a token budget and write the run's LoRA config.

Rows longer than the budget are dropped, never truncated: a cut-off row would teach the model answers that stop
mid-sentence. The 4096-token runs died with a Metal command-buffer error (0000000e) on this M2 Max, so the default
budget is 2048. The config is train/lora.yaml with the data path, max_seq_length and one epoch of iterations
(the cosine schedule counts optimizer updates: iters / grad_accumulation_steps) filled in.

    cd $FLIP_WORK && python <ext>/flip-model/train/fit.py [max_tokens=2048] [epochs=1]
    -> dataset/mlx-<max_tokens>/{train,valid}.jsonl and lora-<max_tokens>.yaml
"""
import json
import os
import sys

import yaml
from transformers import AutoTokenizer

HERE = os.path.dirname(os.path.abspath(__file__))
budget = int(sys.argv[1]) if len(sys.argv) > 1 else 2048
epochs = float(sys.argv[2]) if len(sys.argv) > 2 else 1.0

tok = AutoTokenizer.from_pretrained('models/base')
out_dir = f'dataset/mlx-{budget}'
os.makedirs(out_dir, exist_ok=True)

counts = {}
for split in ('train', 'valid'):
    kept, dropped = [], 0
    with open(f'dataset/mlx/{split}.jsonl') as f:
        for line in f:
            row = json.loads(line)
            text = tok.apply_chat_template(row['messages'], tokenize=False)
            if len(tok(text)['input_ids']) <= budget:
                kept.append(line if line.endswith('\n') else line + '\n')
            else:
                dropped += 1
    with open(f'{out_dir}/{split}.jsonl', 'w') as f:
        f.writelines(kept)
    counts[split] = (len(kept), dropped)
    print(f'{split}: kept {len(kept)}, dropped {dropped} over {budget} tokens')

with open(os.path.join(HERE, 'lora.yaml')) as f:
    cfg = yaml.safe_load(f)
iters = int(counts['train'][0] * epochs / cfg['batch_size'])
updates = max(1, iters // cfg['grad_accumulation_steps'])
cfg['data'] = out_dir
cfg['max_seq_length'] = budget
cfg['iters'] = iters
cfg['lr_schedule']['arguments'][1] = updates
cfg['save_every'] = max(1, iters // 8)
cfg['steps_per_eval'] = max(1, iters // 4)
with open(f'lora-{budget}.yaml', 'w') as f:
    yaml.safe_dump(cfg, f, sort_keys=False)
print(f'lora-{budget}.yaml: {iters} iterations, {updates} optimizer updates')
