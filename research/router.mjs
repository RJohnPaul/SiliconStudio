// Compare a persistent extension with a native helper launched on demand.
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  writeFileSync,
  copyFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { cpus, tmpdir } from "node:os";
import assert from "node:assert/strict";
import model from "../silicon-studio/extensions/silicon-studio/out/ai/reportWeights.js";
import router from "../silicon-studio/extensions/silicon-studio/out/ai/reports.js";
const dir = mkdtempSync(tmpdir() + "/router-");
const questions = [
  "Did synthesis succeed?",
  "Are there unused ports here?",
  "Show the last sim output",
  "Which property failed yesterday?",
  "How fast is the fastest clock?",
  "Are there antenna violations?",
  "Did CTS succeed?",
  "Create a FIFO",
];
try {
  copyFileSync("research/router.rs", dir + "/router.rs");
  const rows = Object.entries(model.weights).map(
    ([key, w], i) =>
      JSON.stringify(key) +
      "=>Some((" +
      i +
      ",[" +
      w.map((n) => n + "f64").join(",") +
      "])),",
  );
  writeFileSync(
    dir + "/weights.rs",
    "fn lookup(key:&str)->Option<(usize,[f64;8])>{match key{" +
      rows.join("\n") +
      "_=>None}}",
  );
  const exe = dir + "/router";
  execFileSync("rustc", ["-O", dir + "/router.rs", "-o", exe]);
  execFileSync("rustc", [
    "-O",
    "--crate-type=cdylib",
    "--target=wasm32-unknown-unknown",
    dir + "/router.rs",
    "-o",
    exe + ".wasm",
  ]);
  const { instance } = await WebAssembly.instantiate(
    readFileSync(exe + ".wasm"),
  );
  const { route, INPUT, memory } = instance.exports;
  const encoder = new TextEncoder();
  const cases = [];
  for (const size of [1, 8, 800]) {
    const lines = Array.from({ length: size }, (_, i) => questions[i % 8]);
    const input = lines.join("\n") + "\n";
    const studio = () =>
      lines.map((q) => model.labels.indexOf(router.reportsFor(q)[0] ?? "none"));
    const rust = () =>
      execFileSync(exe, [], { input, encoding: "utf8" })
        .trim()
        .split("\n")
        .map(Number);
    const wasm = () =>
      lines.map((q) => {
        const override = router.explicitReports(q);
        if (override.length) return model.labels.indexOf(override[0]);
        if (q.length > 600 || q.includes("```")) return 7;
        return route(
          encoder.encodeInto(
            q,
            new Uint8Array(memory.buffer, INPUT.value, 2400),
          ).written,
        );
      });
    const samples = [];
    for (let i = 0; i < 24; i++) {
      const sample = {};
      const outputs = (i % 2 ? [studio, rust, wasm] : [wasm, rust, studio]).map(
        (fn) => {
          const start = performance.now(),
            result = fn();
          sample[fn.name] = (performance.now() - start) * 1000;
          return result;
        },
      );
      assert.deepEqual(outputs[0], outputs[1]);
      assert.deepEqual(outputs[2], outputs[1]);
      if (i >= 3) samples.push(sample);
    }
    cases.push({ size, samples });
  }
  console.log(
    JSON.stringify(
      {
        cpu: cpus()[0].model,
        node: process.version,
        rust: execFileSync("rustc", ["-V"], { encoding: "utf8" }).trim(),
        questions,
        cases,
      },
      null,
      2,
    ),
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
