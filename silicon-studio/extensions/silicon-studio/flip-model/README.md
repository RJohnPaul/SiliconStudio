# silicon-flip: Flip's own model

`silicon-flip` is Qwen3-1.7B (Apache-2.0, revision `70d244cc86ccca08cf5af4e1e306ecf908b1ad5e`) with a LoRA fine-tune
for Silicon Studio, served by Ollama as a Q4_K_M GGUF. It is the first model Flip tries. The extension ships it in
`models/flip/` and **Install Flip's Model** runs `ollama create silicon-flip` from there.

None of this folder ships in the extension (`.vscodeignore`). Work files go to `$FLIP_WORK`, by default
`<repo>/../.flip-work`.

## Data rules

- Prompts are the extension's own: `data/capture.js` runs the real Flip code (`out/ai/*`) against a fake Ollama and
  records the exact `/api/chat` messages for each slash command, selection and view.
- Answers come from generators over computed facts (`data/answers.js`: timing reports, lint and synth logs,
  Verilator diagnostics, the formal check), from the extension's own docs and manifests (how-to answers), or from a
  permissive open-weight teacher, `qwen3:4b-instruct` (Apache-2.0), behind automatic checks (`data/teacher.js`).
  No answers were written by a closed model and none come from a model under a non-permissive license.
- Every design is real: generated RTL (`corpus/`) that passes its self-checking testbench in Icarus and its formal
  properties in Yosys, then the real lint and synth flows (`data/designs.js`).
- Splits are by design. Whole families (Johnson, Gray, PWM) and a 10 % hash of the rest are test-only; prep refuses
  any test design in training data.
- The teacher's `/tb` testbenches never passed the checks (compile, PASS, compare outputs, FAIL on a mutant), so
  there is no `/tb` training data; `/tb` relies on the base model.

## Rebuild

Needs Apple Silicon, Node 24, Ollama, the EDA tools from `scripts/setup-eda-tools.sh`, `llama-quantize`
(`brew install llama.cpp`) and a Python venv with `train/requirements.txt`. Compile the extension first (`out/`).

```sh
cd flip-model/data
node designs.js 40 6          # designs + checks + lint/synth runs
node build.js                 # generated examples -> dataset/gen-{train,test}.jsonl
node teacher.js 80            # teacher answers behind checks (Ollama)
node prep.js                  # -> dataset/mlx/{train,valid}.jsonl; drop rows over 4000 tokens

cd $FLIP_WORK                 # stop Ollama models first: training and Ollama on the GPU at once crashes Metal
MLX_MAX_OPS_PER_BUFFER=8 MLX_MAX_MB_PER_BUFFER=64 mlx_lm.lora -c <ext>/flip-model/train/lora.yaml
mlx_lm.fuse --model models/base --adapter-path adapters/silicon-flip --save-path models/silicon-flip-fused --dequantize
python llama.cpp/convert_hf_to_gguf.py models/silicon-flip-fused --outtype bf16 --outfile gguf/silicon-flip-bf16.gguf
llama-quantize gguf/silicon-flip-bf16.gguf <ext>/models/flip/silicon-flip.gguf Q4_K_M
cd <ext>/models/flip && ollama create silicon-flip -f Modelfile

node flip-model/train/parity.js silicon-flip       # Ollama template == training template
node flip-model/eval/eval.js qwen3:4b-instruct 6
node flip-model/eval/eval.js silicon-flip 6
```

`models/base` is the base weights plus `chat_template.jinja`: the assistant turn always starts with an empty
`<think></think>` block, the same as `train/Modelfile.in`, so training and serving see identical tokens.
llama.cpp is `convert_hf_to_gguf.py` at `39e0748777b8a47d1cf513f5f094fe7fc27f62df`.

## Evaluation

`eval/eval.js` runs the probe cases plus a sample of every kind from the held-out designs and checks each answer
automatically: timing numbers must match the report, verdicts must match the slack, fixes appear only when timing
fails, `/assert` properties must prove in Yosys and catch a mutant, edits must lint and keep every line they should.
Results go to `$FLIP_WORK/eval/<model>.json`.

## Status and TODO (2026-12-11)

Done: corpus and checks, 239 designs (194 train / 45 test), generated dataset (2777 train / 136 valid rows after
dropping rows over 4000 tokens), 78 teacher general answers, chat-template parity with Ollama (SAME), extension
integration (`silicon-flip` first in `MODEL_PREFERENCE`, **Install Flip's Model** command, bundled Modelfile probe).

Blocked: LoRA training on the M2 Max (mlx 0.32.5, mlx-lm 0.32.2, macOS 15.7.4) dies with
`[METAL] Command buffer execution failed: Internal Error (0000000e)` within the first 10 to 80 iterations.
What was tried, all still failing on the 30 longest rows: batch 2 -> 1, `MLX_MAX_OPS_PER_BUFFER` 8 and 1,
`MLX_DISABLE_COMPILE=1`, no gradient checkpointing, no wired-memory limit, `max_seq_length` 3072 and 2048.
A 1024-token, 5-iteration run worked. 0x0e looks like the GPU watchdog, which fires while other apps (video
playback, the IDE) render on the same GPU.

- [ ] Retry training with the Mac otherwise idle (no video, no Ollama model loaded), or upgrade mlx / mlx-lm.
- [ ] If it still fails: `max_seq_length` 1024 with long rows split, or train on a rented GPU with the same data
      (PEFT LoRA, same hyperparameters), then fuse and convert as below.
- [ ] Fuse, convert to GGUF, quantize Q4_K_M, `ollama create silicon-flip`, run `train/parity.js`.
- [ ] `eval/eval.js` for `qwen3:4b-instruct` and `silicon-flip`; ship only if silicon-flip is at least as good and
      never contradicts computed facts.
- [ ] Ship `models/flip/` (Modelfile from `train/Modelfile.in`, GGUF, Apache-2.0 LICENSE, model card); keep the
      GGUF out of git (build artifact); update the Flip section of `SILICON_STUDIO.md`.
- [ ] Put the real benchmark numbers on the landing page (`bench` data in the landing app).
- [ ] `/tb` data: the teacher never passed the checks; consider a generator that inlines a short vector table.
