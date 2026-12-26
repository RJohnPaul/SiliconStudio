# Timing histogram benchmark

From the parent of the research folder, use Node 24.21 and rustc 1.100.1 on PATH. Run this in a terminal with the system idle.

    node research/compare.mjs > run.json

The repository version loads the v1 source from commit b6989e5f via Git and the revised source from the checkout. The downloadable archive includes both source files and runs offline. The driver compiles a temporary optimized Rust executable, checks the chart output against v1 and measures four implementations separately. CLI startup, input transfer, report parsing and drawing are excluded. Rust specializes in finite, nonempty arrays with a 1 ns warning threshold and 32 target bins. It is a prototype for this experiment.

The first array comes from the eight-bit Nangate45 PWM route in pwm.json. The two deterministic stress cases cover the default export cap and a larger imported dataset. Each measurement is the mean latency in one batch. The driver discards three warm-ups and reports the median across 21 batches, in microseconds per chart. CPU frequency and other processes can affect results.

## Desktop acceleration in 1.141.5

The fourth series, studio, uses the compiled desktop module. This includes copying endpoint values into WebAssembly and assembling the chart in TypeScript. The revised series runs the TypeScript fallback in an ES module without CommonJS require. The standalone prototype uses a separate native process with its own internal timer. The desktop module is preloaded before timing.

For a source checkout, compile the extension first with the TypeScript compiler in silicon-studio/node_modules. Rebuild the included kernel with Rust 1.100.1 by running the following from the repository root.

    rustup target add wasm32-unknown-unknown
    silicon-studio/extensions/silicon-studio/scripts/build-timing.sh
    python3 research/archive.py

The downloadable archive already contains the JavaScript, Rust source and WebAssembly needed to run the comparison.

## Flip experiments

Run from the repository root with the Studio extension compiled and Node 24. The scripts in flip-experiments.zip overlay the research directory and require the matching checkout. For routing, install rustc and the wasm32-unknown-unknown target. For prompt replay, run Ollama locally with tapeout installed. Only the bundled PWM template files are sent to localhost. Check the recorded digest before comparing runs.

    node research/router.mjs > router-run.json
    node research/flip-context.mjs > context-run.json

Times in router.json are microseconds per batch. Drop round zero per file in flip-context.json and take the median by compact flag. Server durations include generation and can reflect prompt caching. The saved round 2 evaluation summary and testbench audit are historical data, separate from this replay.
