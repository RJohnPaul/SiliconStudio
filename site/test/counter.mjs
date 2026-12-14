import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { widths, clocks, project, trace } from '../src/components/docs/counter.ts';

const cwd = mkdtempSync(join(tmpdir(), 'silicon-docs-'));
try {
  for (const width of widths)
    for (const clock of clocks)
      for (const fault of [false, true]) {
        const files = project(width, clock, fault);
        writeFileSync(join(cwd, 'dut.v'), files['rtl/johnson_counter.v']);
        writeFileSync(join(cwd, 'tb.v'), files['tb/johnson_counter_tb.v']);
        const compile = spawnSync('iverilog', ['-g2012', '-o', 'sim', 'dut.v', 'tb.v'], {
          cwd,
          encoding: 'utf8',
        });
        assert.equal(compile.status, 0, compile.stderr);
        const run = spawnSync('vvp', ['sim'], { cwd, encoding: 'utf8', timeout: 3000 });
        assert.equal(run.status, fault ? 1 : 0, run.stdout);
        assert.match(run.stdout, fault ? /FAIL cycle 1/ : /PASS/);
        assert.deepEqual(
          Array.from(run.stdout.matchAll(/q=([01]+)/g), (m) => m[1]),
          trace(width, fault).slice(1, fault ? 2 : undefined)
        );
      }
  console.log('All 32 variants agree with Icarus through the last sampled cycle.');
} finally {
  rmSync(cwd, { recursive: true, force: true });
}
