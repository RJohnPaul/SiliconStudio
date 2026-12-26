See [Tapeout Bolt and Core](CORE.md) for the Mac 1.141.7 model options. The following record describes the original training of Bolt.

# Tapeout: Flip's own model

**Tapeout** (`tapeout` in Ollama) is Silicon Studio's chip-design model: a 1.7B-parameter model built on the
Qwen3-1.7B architecture (Apache-2.0, revision `70d244cc86ccca08cf5af4e1e306ecf908b1ad5e`) with a LoRA fine-tune
for Silicon Studio, served by Ollama as a Q4_K_M GGUF. It is the first model Flip tries. The extension ships it in
`models/flip/` and **Install Flip's Model** runs `ollama create tapeout` from there.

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
  properties in Yosys, then the real lint and synth flows (`data/designs.js`). Twenty families: counters
  (`corpus/families/counters.js`: binary, up/down, BCD, Johnson, ring, Gray, LFSR, clock divider, PWM, timer) and
  datapath and control (`corpus/families/datapath.js`: adder, multiplexer, priority encoder, comparator, parity,
  ALU, shift register, edge detector, sequence detector, accumulator).
- Splits are by design. Whole families (Johnson, Gray, PWM, comparator) and a 10 % hash of the rest are
  test-only; prep refuses any test design in training data.
- `/tb` answers are generated, not taught: a single-file testbench whose expected values come from the design's
  reference model (`tbAnswer` in `data/build.js`). It is kept only if it PASSes in Icarus on the design and FAILs
  on a one-edit mutant. The teacher's testbenches never passed those checks.

## Rebuild

Needs Apple Silicon, Node 24, Ollama, the EDA tools from `scripts/setup-eda-tools.sh`, `llama-quantize`
(`brew install llama.cpp`) and a Python venv with `train/requirements.txt`. Compile the extension first (`out/`).

```sh
cd flip-model/data
node designs.js 40 6          # designs + checks + lint/synth runs (add family,family to rebuild only those)
node build.js                 # generated examples -> dataset/gen-{train,test}.jsonl
node teacher.js 80            # teacher answers behind checks (Ollama)
node prep.js                  # -> dataset/mlx/{train,valid}.jsonl

cd $FLIP_WORK                 # stop Ollama models first: training and Ollama on the GPU at once crashes Metal
python <ext>/flip-model/train/fit.py 2048   # drop rows over 2048 tokens -> dataset/mlx-2048, lora-2048.yaml
PYTORCH_ENABLE_MPS_FALLBACK=1 caffeinate -i -s python <ext>/flip-model/train/colab_train.py \
  --data dataset/mlx-2048 --model models/base --out runs/tapeout --merge --resume   # ~7.5 h on an M2 Max
python llama.cpp/convert_hf_to_gguf.py runs/tapeout/merged --outtype bf16 --outfile gguf/tapeout-bf16.gguf
llama-quantize gguf/tapeout-bf16.gguf <ext>/models/flip/tapeout.gguf Q4_K_M
cd <ext>/models/flip && ollama create tapeout -f Modelfile

node flip-model/train/parity.js tapeout       # Ollama template == training template
node flip-model/eval/eval.js qwen3:4b-instruct 6
node flip-model/eval/eval.js tapeout 6
```

`models/base` is the base weights plus `chat_template.jinja`: the assistant turn always starts with an empty
`<think></think>` block, the same as `train/Modelfile.in`, so training and serving see identical tokens.
llama.cpp is `convert_hf_to_gguf.py` at `39e0748777b8a47d1cf513f5f094fe7fc27f62df`.

## Training on Colab (or any CUDA GPU)

MLX training crashes on this Mac (see Status), so `train/colab_train.py` runs the same training with PyTorch + PEFT:
same base and revision, LoRA rank 16 on every attention and MLP projection (alpha 160 = MLX scale 10), dropout 0.05,
AdamW 1e-4 with warmup and cosine decay to 1e-6, batch 1 × 8 accumulation, loss on answers only, rows over the token
budget dropped. Prompts are tokenized up to the assistant's empty `<think></think>` block with
`train/chat_template.jinja` (a copy of the one in `models/base`) and the answer is appended as generated tokens plus
`<|im_end|>`, which is what Ollama renders and samples.

1. On the Mac, in `$FLIP_WORK`: `python <ext>/flip-model/train/fit.py 2048`, then
   `zip -j flip-data.zip dataset/mlx-2048/train.jsonl dataset/mlx-2048/valid.jsonl`.
2. Open `train/tapeout_colab.ipynb` in Colab with a GPU runtime (T4 is enough), upload `flip-data.zip`, run all.
   It fetches only `colab_train.py` and `chat_template.jinja` from GitHub.
3. Bring back `merged/` (Drive is faster than the browser for 3.4 GB) and convert from step `convert_hf_to_gguf.py`
   above; `mlx_lm.fuse` is not needed.

The same script runs on Apple's MPS backend (`--model models/base`), in fp32: `--mps-bf16` was slower and ended
with a worse validation loss on a 40-row test. It saves a checkpoint every 50 updates; `--resume` continues from it.
This is how the shipped Tapeout was trained (free Colab sessions were reclaimed before the run could finish).

## Evaluation

`eval/eval.js` runs the probe cases plus a sample of every kind from the held-out designs and checks each answer
automatically: timing numbers must match the report, verdicts must match the slack, fixes appear only when timing
fails, `/assert` properties must prove in Yosys and catch a mutant, testbenches must PASS on the design and FAIL
on a mutant, edits must lint and keep every line they should.
Results go to `$FLIP_WORK/eval/<model>.json`.

## Status and TODO (2026-12-12, round 2)

Done:

- 613 designs (514 train / 99 test) in twenty families. Every design's properties prove with `sat -tempinduct
  -verify` and catch a mutant. Without `-verify`, Yosys exits 0 on a failed proof, so earlier checks passed
  everything.
- Dataset: 7,982 train and 416 valid rows over 21 kinds. Testbenches are shorter (at most 20 clocked vectors), so
  465 tb rows survive the 2048-token cut (117 before). How-to rows cover every phrasing of every command, plus
  compound command-and-setting questions.
  `fit.py 2048` keeps 7,256 / 386 rows.
- Trained on the M2 Max with `colab_train.py` (MPS, fp32): 907 updates in 7.3 h, validation loss 2.57 -> 0.015.
- Converted to Q4_K_M (1.1 GB) and created in Ollama as `tapeout`. The packaged app ships `models/flip/`.

Held-out eval (`eval.js <model> 6`, 121 cases, all checked by programs, with the fixed formal checks):

| Kind | tapeout (round 2) | tapeout (round 1) | qwen3:4b-instruct |
|---|---|---|---|
| timing (numbers, verdict, fixes) | 38/38 | 38/38 | 25/38 |
| write RTL from a spec | 5/6 | 5/6 | 0/6 |
| instantiation template | 6/6 | 6/6 | 0/6 |
| inline edit | 6/7 | 7/7 | 4/7 |
| fix | 5/7 | 6/7 | 5/7 |
| explain | 13/13 | 12/13 | 13/13 |
| sdc, synth, lint, path, refusal | 26/27 | 26/27 | 26/27 |
| assert | 4/7 | 3/7 | 1/7 |
| how-to | 1/2 | 0/2 | 0/2 |
| testbench | 0/8 | 0/8 | 2/8 |
| **Total** | **104/121 (86 %)** | **103/121 (85 %)** | **76/121 (63 %)** |
| Median answer time | 2.4 s | 1.6 s | 4.8 s |

Round 1 and qwen3:4b-instruct are the round-1 answers rescored with the fixed checks (`eval.js <model> --rescore`);
the test designs were regenerated for round 2, so those two columns ran on the previous set.
MLX training still crashes this Mac with Metal error 0000000e (mlx 0.32.5, mlx-lm 0.32.2, macOS 15.7.4), so MLX
is not used.

TODO:

- [ ] `/tb`: still 0/8. Half the answers never close the testbench and run to the token limit (about 19 min each
      in the eval); the rest fail to compile (SystemVerilog literals, syntax). Cap `num_predict` for `/tb` and
      train on a tb format that Icarus compiles as-is.
- [ ] `/assert`: 3 of 7 property sets do not prove.
- [ ] How-to: one of two still invents a command id.
- [ ] Rerun the full eval for round 1 and qwen3:4b-instruct on the round-2 test set.

## Local report selection

Flip uses a separate multinomial logistic regression model for short free-form questions. It chooses one
of synthesis, lint, simulation, formal, timing, physical verification or no report. Explicit timing and
signoff terms retain priority and can select both reports. Low-confidence predictions abstain. This
only reads existing runs and never starts an EDA job.

The training set is 168 short phrases in `train/reports.js`. The trainer uses binary word and word-pair
features, full-batch optimization and fixed rounding. It requires Node and compiled extension output.
From the extension directory, run these commands to reproduce the weights and check routing.

```sh
../../node_modules/.bin/tsc -p .
node flip-model/train/reports.js
../../node_modules/.bin/tsc -p .
node --test test/reportRouting.test.js
```

The 40 handwritten questions measure report selection against the previous explicit rules. They cover
a small vocabulary and do not measure Tapeout's answer accuracy. The language model weights are unchanged.
