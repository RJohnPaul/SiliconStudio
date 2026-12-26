# Tapeout Core 1 and Bolt

Studio 1.141.7 for Apple Silicon offers two local Ollama installations from **Choose Flip’s Model**. Automatic selection prefers Bolt, then Core, then the legacy tapeout name. Existing explicit selections remain available.

| Model | Ollama name | Weights | Use |
|---|---|---|---|
| Bolt | tapeout-bolt | 1.7B Q4_K_M, bundled | Fast report and RTL assistance. Same weights as round 2 Tapeout. |
| Core | tapeout-core | 4B Q4_K_M, 2,497,276,480 bytes | Optional model for broader questions. Requires about 5 GB free during setup. |

Core setup downloads two release parts, checks SHA-256 over the concatenated file, registers the model locally and removes the temporary copy. No project files are part of the download. Ollama must be running locally. If you install manually, download both parts, their checksum file, Core.Modelfile and the license and notice from the release into a fresh directory.

    cat Tapeout-Core-Q4_K_M.gguf.01 Tapeout-Core-Q4_K_M.gguf.02 > Tapeout-Core-Q4_K_M.gguf
    shasum -a 256 -c Tapeout-Core-Q4_K_M.gguf.sha256
    mv Tapeout-Core-Q4_K_M.gguf tapeout-core.gguf
    ollama create tapeout-core -f Core.Modelfile

## Core training record

Core uses the Qwen3-4B-Instruct-2507 architecture and the local Ollama qwen3:4b-instruct Q4_K_M weight blob. The script checks its SHA-256 before dequantization. Tokenizer and configuration files come from [Qwen](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507/tree/cdbee75f17c01a7cc42f958dc650907174af0554). Qwen weights and both derivatives are Apache-2.0. The [license and modification notice](../resources/tapeout) ship in the app.

This focused adaptation uses ten generated instruction patterns, each with twelve numerical variations. The generator was authored for this release. No user projects or private reports are included. Twenty validation examples use two different numbers in the same patterns. Some answers repeat across splits. Validation loss measures template fit. It cannot demonstrate generalization.

On Apple M2 Max, PyTorch MPS trained 1,400,832 parameters with rank 8 LoRA, alpha 16, dropout 0.05 on q, v, output and MLP down projections in layers 30–35. Two passes over 120 examples gave 60 AdamW updates at effective batch size four. Validation loss before export fell from 4.821 to 1.790. We merged the adapter, converted to FP16 GGUF and requantized to Q4_K_M. Both quantization passes can affect quality.

## Reproduction

Use train/requirements.txt plus PEFT, the llama.cpp converter described in README.md, and llama-quantize. From the extension directory set T to the absolute path to flip-model/train. In a scratch directory place the pinned config.json, generation_config.json, merges.txt, vocab.json, tokenizer.json and tokenizer_config.json in base/. Set BLOB to the original model file shown by ollama show qwen3:4b-instruct --modelfile and LLAMA to the llama.cpp checkout.

    python "$T/core_base.py" "$BLOB" base
    python "$T/core_data.py" examples
    python "$T/colab_train.py" --core --model base --template "$T/core.jinja" --data examples --out run --lr 0.00018 --accum 4 --epochs 2 --merge
    python "$LLAMA/convert_hf_to_gguf.py" run/merged --outtype f16 --outfile fp16.gguf
    llama-quantize fp16.gguf tapeout-core.gguf Q4_K_M
    cp "$T/../../resources/tapeout/Core.Modelfile" .
    ollama create tapeout-core -f Core.Modelfile

For evaluation, use a compiled Studio checkout. From the repository root run the following. These scripts replace the local website results. Keep the release samples if you need a reference.

    node research/tapeout-eval.mjs tapeout-bolt tapeout-core qwen3:4b-instruct
    node research/core-probes.mjs

The original 121-case round 2 suite covers Bolt only. The new 20-question exact-answer test is sensitive to verbosity. The eight transfer probes check for terms and can accept incorrect answers. Both models sometimes invent command names. Use /help for the command list, /slack for timing facts and /status for saved runs. Check generated RTL independently before use.
