"""Silicon Studio, Flip: LoRA training on a CUDA GPU (Google Colab or any Linux box), the same run as train/lora.yaml.

MLX training dies on the M2 Max with a Metal command-buffer error (0000000e), so this trains with PyTorch + PEFT on
the same data and settings: Qwen3-1.7B at the pinned revision, LoRA rank 16 on every attention and MLP projection
(MLX scale 10 = alpha 160), dropout 0.05, AdamW at 1e-4 with 15 warmup updates and cosine decay to 1e-6, batch 1 x 8
accumulation, loss on the answers only, rows over the token budget dropped (never truncated).

Prompts and answers are tokenized separately and concatenated, exactly as Ollama sees them: the prompt is rendered
by train/chat_template.jinja up to the assistant's empty <think></think> block (the Modelfile TEMPLATE renders the
same text; train/parity.js checks it), and the answer is its content plus <|im_end|>.

    python colab_train.py --data <dir with train.jsonl, valid.jsonl> --out runs/tapeout [--merge]

Outputs: <out>/adapter (PEFT LoRA, ~70 MB) and, with --merge, <out>/merged (fp16 Hugging Face model with the
template, ready for llama.cpp convert_hf_to_gguf.py).
"""
import argparse
import json
import math
import os
import random
import shutil
import time

import torch
from peft import LoraConfig, get_peft_model, set_peft_model_state_dict
from safetensors.torch import load_file
from transformers import AutoModelForCausalLM, AutoTokenizer

HERE = os.path.dirname(os.path.abspath(__file__))
BASE = 'Qwen/Qwen3-1.7B'
REVISION = '70d244cc86ccca08cf5af4e1e306ecf908b1ad5e'

p = argparse.ArgumentParser()
p.add_argument('--data', required=True)
p.add_argument('--out', default='runs/tapeout')
p.add_argument('--model', default=BASE, help='Hugging Face id or a local folder (models/base)')
p.add_argument('--template', default=os.path.join(HERE, 'chat_template.jinja'))
p.add_argument('--max-tokens', type=int, default=2048)
p.add_argument('--epochs', type=float, default=1.0)
p.add_argument('--lr', type=float, default=1e-4)
p.add_argument('--accum', type=int, default=8)
p.add_argument('--max-steps', type=int, default=0, help='stop after this many rows (smoke test)')
p.add_argument('--merge', action='store_true')
p.add_argument('--save-every', type=int, default=50, help='checkpoint (adapter + optimizer) every N updates')
p.add_argument('--core', action='store_true', help='Tune only the last six layers of the Core base')
p.add_argument('--resume', action='store_true', help='continue from <out>/ckpt')
p.add_argument('--mps-bf16', action='store_true', help='bf16 autocast on Apple GPUs (weights and LoRA stay fp32)')
p.add_argument('--seed', type=int, default=7)
args = p.parse_args()

random.seed(args.seed)
torch.manual_seed(args.seed)
device = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
bf16 = device == 'cuda' and torch.cuda.is_bf16_supported()
dtype = torch.bfloat16 if bf16 else torch.float16 if device == 'cuda' else torch.float32
print(f'device {device}, {dtype}')

kw = {} if os.path.isdir(args.model) else {'revision': REVISION}
tok = AutoTokenizer.from_pretrained(args.model, **kw)
with open(args.template) as f:
    tok.chat_template = f.read()
END = tok.convert_tokens_to_ids('<|im_end|>')


def encode(messages):
    """Prompt ids (masked) + answer ids (trained), as Ollama renders and the model generates them."""
    prompt = tok.apply_chat_template(messages[:-1], tokenize=False, add_generation_prompt=True)
    p_ids = tok(prompt, add_special_tokens=False)['input_ids']
    a_ids = tok(messages[-1]['content'], add_special_tokens=False)['input_ids'] + [END]
    return p_ids + a_ids, [-100] * len(p_ids) + a_ids


def load(split):
    rows, dropped = [], 0
    with open(os.path.join(args.data, f'{split}.jsonl')) as f:
        for line in f:
            msgs = json.loads(line)['messages']
            assert msgs[-1]['role'] == 'assistant', 'every row must end with the answer'
            ids, labels = encode(msgs)
            if len(ids) > args.max_tokens:
                dropped += 1
                continue
            rows.append((ids, labels))
    print(f'{split}: {len(rows)} rows, {dropped} dropped over {args.max_tokens} tokens')
    return rows


train, valid = load('train'), load('valid')

model = AutoModelForCausalLM.from_pretrained(args.model, dtype=dtype, **kw).to(device)
model.config.use_cache = False
if not args.core:
    model.gradient_checkpointing_enable()
    model.enable_input_require_grads()
model = get_peft_model(model, LoraConfig(
    r=8 if args.core else 16, lora_alpha=16 if args.core else 160,
    layers_to_transform=list(range(30,36)) if args.core else None, lora_dropout=0.05, bias='none', task_type='CAUSAL_LM',
    target_modules=['q_proj','v_proj','o_proj','down_proj'] if args.core else ['q_proj', 'k_proj', 'v_proj', 'o_proj', 'gate_proj', 'up_proj', 'down_proj'],
))
model.print_trainable_parameters()

rows = int(len(train) * args.epochs)
if args.max_steps:
    rows = min(rows, args.max_steps)
updates = max(1, math.ceil(rows / args.accum))
warmup = min(15, updates // 10 + 1)
params = [x for x in model.parameters() if x.requires_grad]
opt = torch.optim.AdamW(params, lr=args.lr, weight_decay=0.0)


def lr_at(step):
    if step < warmup:
        return args.lr * (step + 1) / warmup
    t = (step - warmup) / max(1, updates - warmup)
    return 1e-6 + 0.5 * (args.lr - 1e-6) * (1 + math.cos(math.pi * min(1.0, t)))


scaler = torch.amp.GradScaler('cuda', enabled=device == 'cuda' and not bf16)


def loss_of(ids, labels):
    x = torch.tensor([ids], device=device)
    y = torch.tensor([labels], device=device)
    with torch.autocast(device_type=device, dtype=torch.bfloat16 if device == 'mps' else dtype, enabled=device == 'cuda' or (device == 'mps' and args.mps_bf16)):
        return model(input_ids=x, labels=y).loss


@torch.no_grad()
def evaluate(n=25):
    model.eval()
    sample = valid[:n]
    total = sum(loss_of(i, l).item() for i, l in sample) / max(1, len(sample))
    model.train()
    return total


order = []
while len(order) < rows:
    epoch = list(range(len(train)))
    random.shuffle(epoch)
    order += epoch
order = order[:rows]

os.makedirs(args.out, exist_ok=True)
CKPT = os.path.join(args.out, 'ckpt')


def checkpoint(step, k):
    """Adapter plus optimizer state and position, written to a temp folder then swapped in, so a crash never leaves half a checkpoint."""
    tmp = CKPT + '.tmp'
    model.save_pretrained(tmp)
    torch.save({'step': step, 'k': k, 'opt': opt.state_dict(), 'scaler': scaler.state_dict()}, os.path.join(tmp, 'state.pt'))
    shutil.rmtree(CKPT, ignore_errors=True)
    os.replace(tmp, CKPT)


step0, k0 = 0, 0
if args.resume and os.path.isdir(CKPT):
    set_peft_model_state_dict(model, load_file(os.path.join(CKPT, 'adapter_model.safetensors'), device=device))
    st = torch.load(os.path.join(CKPT, 'state.pt'), map_location=device, weights_only=False)
    opt.load_state_dict(st['opt'])
    scaler.load_state_dict(st['scaler'])
    step0, k0 = st['step'], st['k']
    print(f'resumed at update {step0}, row {k0}')
print(f'{rows} rows, {updates} optimizer updates (batch 1 x {args.accum}), valid loss {evaluate():.3f}')
model.train()
start, run, step = time.time(), 0.0, step0
for k, i in enumerate(order, 1):
    if k <= k0:
        continue
    loss = loss_of(*train[i]) / args.accum
    scaler.scale(loss).backward()
    run += loss.item()
    if k % args.accum == 0 or k == rows:
        for g in opt.param_groups:
            g['lr'] = lr_at(step)
        scaler.unscale_(opt)
        torch.nn.utils.clip_grad_norm_(params, 1.0)
        scaler.step(opt)
        scaler.update()
        opt.zero_grad(set_to_none=True)
        step += 1
        if step % 5 == 0 or step == updates:
            print(f'update {step}/{updates}  loss {run / 5:.3f}  lr {lr_at(step - 1):.2e}  {(time.time() - start) / 60:.1f} min', flush=True)
            run = 0.0
        if step % max(1, updates // 4) == 0 and step < updates:
            print(f'  valid loss {evaluate():.3f}', flush=True)
        if step % args.save_every == 0 and step < updates:
            checkpoint(step, k)

print(f'final valid loss {evaluate():.3f}')
model.save_pretrained(os.path.join(args.out, 'adapter'))
tok.save_pretrained(os.path.join(args.out, 'adapter'))
print(f'adapter -> {args.out}/adapter')

if args.merge:
    merged = model.merge_and_unload()
    merged.config.use_cache = True
    merged.to(torch.float16).save_pretrained(os.path.join(args.out, 'merged'), safe_serialization=True)
    tok.save_pretrained(os.path.join(args.out, 'merged'))
    print(f'merged fp16 model -> {args.out}/merged')
