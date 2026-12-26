// Run from repository root after compiling the Studio extension.
import { readFileSync } from "node:fs";
import { cpus } from "node:os";
import prompts from "../silicon-studio/extensions/silicon-studio/out/ai/prompts.js";
const host = "http://127.0.0.1:11434/api/";
const { models } = await (await fetch(host + "tags")).json();
const { digest } = models.find((m) => m.name === "tapeout:latest");
const samples = [];
for (const name of ["pwm", "counter", "comparator"]) {
  const rtl = readFileSync(
    "silicon-studio/extensions/silicon-studio/templates/pwm/rtl/" + name + ".v",
    "utf8",
  );
  const selected = prompts.attachment(
    "Selected code (" + name + ".v:1-" + rtl.trimEnd().split("\n").length + ")",
    rtl,
    "verilog",
  );
  const file = prompts.attachment("File rtl/" + name + ".v", rtl, "verilog");
  for (let round = 0; round < 4; round++) {
    for (const compact of [!!(round % 2), !(round % 2)]) {
      const content = [
        "What is the module name? Answer with one identifier.",
        selected,
        ...(compact ? [] : [file]),
      ].join("\n\n");
      const response = await fetch(host + "chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "tapeout",
          stream: false,
          options: { temperature: 0, num_ctx: 4096, num_predict: 24 },
          messages: [
            { role: "system", content: prompts.SYSTEM },
            { role: "user", content },
          ],
        }),
      });
      const r = await response.json();
      if (!r.message) throw Error(JSON.stringify(r));
      samples.push({
        name,
        round,
        compact,
        tokens: r.prompt_eval_count,
        prefillMs: r.prompt_eval_duration / 1e6,
        totalMs: r.total_duration / 1e6,
        answer: r.message.content,
      });
    }
  }
}
console.log(JSON.stringify({ cpu: cpus()[0].model, digest, samples }, null, 2));
