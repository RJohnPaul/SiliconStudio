"""Recover the pinned 4B Q4_K_M base as floating point tensors for local training."""
from pathlib import Path
import sys, hashlib, gguf, torch
from safetensors.torch import save_file

source, dest = Path(sys.argv[1]), Path(sys.argv[2])
with source.open('rb') as f:
    assert hashlib.file_digest(f,'sha256').hexdigest()=='85e4a5b7b8ef0e48af0e8658f5aaab9c2324c76c1641493f4d1e25fce54b18b9'
names = {
    'attn_k': 'self_attn.k_proj', 'attn_v': 'self_attn.v_proj',
    'attn_output': 'self_attn.o_proj', 'attn_q': 'self_attn.q_proj',
    'attn_k_norm': 'self_attn.k_norm', 'attn_q_norm': 'self_attn.q_norm',
    'ffn_down': 'mlp.down_proj', 'ffn_up': 'mlp.up_proj', 'ffn_gate': 'mlp.gate_proj',
    'attn_norm': 'input_layernorm', 'ffn_norm': 'post_attention_layernorm',
}
state = {}
for t in gguf.GGUFReader(str(source)).tensors:
    if t.name.startswith('blk.'):
        _, i, field, _ = t.name.split('.')
        key = f'model.layers.{i}.{names[field]}.weight'
    else:
        key = {'token_embd.weight':'model.embed_tokens.weight','output_norm.weight':'model.norm.weight'}[t.name]
    state[key] = torch.from_numpy(gguf.dequantize(t.data, t.tensor_type)).half().contiguous()
assert len(state)==398
save_file(state, str(dest/'model.safetensors'), metadata={'format':'pt'})
