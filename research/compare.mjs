// Run from the repository root with Node 24, Git and rustc.
import { execFileSync as exec } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir, cpus } from "node:os";
import { join } from "node:path";
import { stripTypeScriptTypes } from "node:module";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const local = existsSync("research/original.ts");
const { slackHistogram: revised } = await import(
  local
    ? "./revised.ts"
    : "../silicon-studio/extensions/silicon-studio/src/timing.ts"
);

const {default: studio} = await import(local ? './out/timing.cjs' : '../silicon-studio/extensions/silicon-studio/out/timing.js');
assert.equal(studio.timingBackend(), 'rust-wasm');
const code = local
  ? readFileSync("research/original.ts", "utf8")
  : exec(
      "git",
      [
        "show",
        "b6989e5fd0a3cfebf56872c35812579b1d88d673:silicon-studio/extensions/silicon-studio/src/timing.ts",
      ],
      { encoding: "utf8" },
    );
const { slackHistogram: original } = await import(
  "data:text/javascript;base64," +
    Buffer.from(stripTypeScriptTypes(code)).toString("base64")
);
const tmp = mkdtempSync(join(tmpdir(), "studio-"));
const binary = join(tmp, "histogram");
const pwm = [
  7.735034, 7.836043, 7.864055, 7.864855, 7.865256, 7.881045, 7.881273, 7.88135,
  7.881449, 7.882576,
];
const synthetic = (n) =>
  Array.from({ length: n }, (_, i) => (((i * 7919) % 10007) - 2000) / 1000);
function measure(fn, values, reps) {
  const result = [];
  let sum = 0;
  for (let r = 0; r < 24; r++) {
    const start = performance.now();
    for (let j = 0; j < reps; j++) sum += fn(values, 1).countMax;
    const us = ((performance.now() - start) * 1000) / reps;
    if (r >= 3) result.push(us);
  }
  assert(sum > 0);
  return result;
}
const output = {
  cpu: cpus()[0].model,
  node: process.version,
  rust: exec("rustc", ["--version"], { encoding: "utf8" }).trim(),
  unit: "µs per histogram",
  cases: [],
};
try {
  exec("rustc", ["-O", "research/histogram.rs", "-o", binary]);
  for (const [values, reps] of [
    [pwm, 2000],
    [synthetic(5000), 200],
    [synthetic(100000), 10],
  ]) {
    const expected = original(values, 1);
    assert.deepEqual(revised(values, 1), expected);
    assert.deepEqual(studio.slackHistogram(values, 1), expected);
    const [bins, ticks, step, counts, rust] = JSON.parse(
      exec(binary, [String(reps)], { input: values.join(" ") }),
    );
    assert.deepEqual(
      [bins, ticks, step, counts],
      [
        expected.bins.map((b) => [b.lo, b.hi, b.count, b.tone]),
        expected.ticks,
        expected.step,
        expected.countTicks,
      ],
    );
    const samples = {
      original: measure(original, values, reps),
      revised: measure(revised, values, reps),
      studio: measure(studio.slackHistogram, values, reps),
      rust,
    };
    const median = Object.fromEntries(
      Object.entries(samples).map(([key, a]) => [
        key,
        [...a].sort((x, y) => x - y)[10],
      ]),
    );
    output.cases.push({ endpoints: values.length, reps, median, samples });
  }
  console.log(JSON.stringify(output, null, 2));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
