import type { Guide } from './guides';
export const studies: Guide[] = [
  {
    slug: 'pwm-study',
    group: 'Research',
    title: 'What do two bits cost?',
    summary:
      'A controlled PWM experiment on Nangate45. Reducing counter width from eight bits to six saved 24.9% of the mapped cell area and removed three quarters of the available duty settings.',
    topics: [
      {
        title: 'Question and scope',
        body: 'A controller needs at least 50 distinct duty settings. Would the eight-bit template spend area on precision we can give up? We compared three widths on a single Apple M2 Max. Six bits was the smallest tested width that met this requirement. The answer also depends on whether the downstream circuit can accept a different repetition rate.',
      },
      {
        title: 'How the generator works',
        body: 'On each enabled rising edge a W-bit counter advances modulo 2ᵂ. A comparator tests the previous count against an unsigned threshold. A register captures the gated comparison. With a stable duty value D and enable held high, the output is high for D clocks out of every 2ᵂ. The output register shifts the pulse in time but preserves the count over a full period.',
        code: 'period = 2^W × 10 ns\nhigh fraction = D / 2^W\nmaximum high fraction = 1 − 1 / 2^W',
      },
      {
        title: 'Experimental controls',
        body: 'We kept a 10 ns clock, 2 ns input and output delays, 30% target utilization, a square floorplan and two OpenROAD threads. We used Yosys 0.70+post, the Nangate45 typical library, the built-in OpenROAD flow and KLayout 0.30.12. We set both the synthesis parameter and testbench WIDTH for each run. The stock testbench overrides the DUT width with four, so changing only silicon.json would have left simulation testing a different design.',
      },
      {
        title: 'From source to measurements',
        body: 'The bench tests duty settings in increments of five plus the maximum, measuring two periods after a settling period. Each width passed that sample and an induction check against its own mapped implementation. The proof compares RTL and netlist at a fixed width. Two widths intentionally produce different waveforms. We recorded area after technology mapping and timing after routing and extraction.',
        code: 'Width   Cells   Area µm²   Setup ns   Hold ns\n    4      38     60.382     +7.840    +0.115\n    6      58     90.440     +7.815    +0.116\n    8      77    120.498     +7.735    +0.115',
      },
      {
        title: 'Where the area went',
        body: 'The six-bit design removed 19 of 77 cells. The mapped area fell by 30.058 µm². Sequential cells account for 9.044 µm² of that reduction. Other mapped cells account for the remaining 21.014 µm². The smaller counter also feeds a narrower comparator and increment circuit. These figures sum library cell areas before physical implementation. Die area depends on placement, power distribution and routing space.',
      },
      {
        title: 'The frequency tradeoff',
        body: 'At 100 MHz the eight-bit output repeats at 390.625 kHz. Six bits raises that to 1.5625 MHz. A quarter-duty pulse uses threshold 64 in the first design and 16 in the second. The high fraction survives the change, while pulse duration falls from 640 ns to 160 ns. A system that requires the original frequency would need a revised timebase and another implementation run.',
      },
      {
        title: 'Limits and replication',
        body: 'All three runs produced GDSII and OASIS with zero router violations and passed the bundled FreePDK45 DRC deck. Nangate45 has no bundled LVS check. One run per width at one corner cannot establish timing yield, power savings or fabrication readiness. Reproduce the sweep in a compiled checkout with the desktop engines configured. The JSON records synthesis and routing IDs for each measurement.',
        code: 'for bits in 8 6 4; do\n  STUDIO_PWM_BITS=$bits STUDIO_KEEP_TEST=1 node silicon-studio/extensions/silicon-studio/scripts/verify-flow.cjs || break\ndone',
      },
    ],
  },
  {
    slug: 'rust-study',
    group: 'Research',
    title: 'Where Rust speeds up Studio',
    summary:
      'Studio 1.141.4 uses Rust to process timing data on Mac and Windows. At 5,000 synthetic endpoints, the histogram took 32.53 µs on an M2 Max, down from 87.25 µs in v1.',
    topics: [
      {
        title: 'Where time goes',
        body: 'Silicon Studio runs a TypeScript extension inside an Electron editor. Yosys and OpenROAD run as separate processes. In the eight-bit PWM study, synthesis took 689 ms and the place-and-route run took 7,144 ms. The timing histogram runs when interpreting a report. Speeding up that calculation leaves the engine work unchanged.',
      },
      {
        title: 'How the chart works',
        body: 'Studio reads the worst setup slack for each exported endpoint, locates the extrema, selects rounded bin boundaries and counts samples. Negative bins signal violations. For this 10 ns clock, bins starting below 1 ns receive a warning if they are still nonnegative. The result includes axis ticks, labels and counts.',
      },
      {
        title: 'Inputs and controls',
        body: 'The first dataset contains the ten endpoint slacks from the eight-bit PWM route. The second is a deterministic synthetic array at the default export cap of 5,000. The third stresses the code with 100,000 values, beyond the default export. Every implementation received the same values, a 1 ns warning threshold and a target of 32 bins. The driver checked every boundary, tone, count and axis tick against v1 before accepting results.',
      },
      {
        title: 'Measurement protocol',
        body: 'We used an Apple M2 Max, Node 24.21.0 and rustc 1.100.1 with optimization enabled. Each implementation ran three warm-up batches followed by 21 timed batches. A batch contained 2,000, 200 or 10 charts respectively. Bars show the median batch time divided by batch size. Process startup, serialization, report parsing and drawing are outside the timer. The Rust prototype assumes finite, nonempty inputs and uses numeric rounding for these datasets.',
      },
      {
        title: 'Results',
        body: 'The eight-bit PWM report had ten endpoints. Its chart took about 9 µs in both releases. At 5,000 synthetic endpoints the integrated path cut median time by 62.7% compared with v1, including the copy to WebAssembly. At 100,000 it took 0.301 ms, down from 1.728 ms. The standalone Rust prototype reached 4.48 µs at 5,000 endpoints. That prototype omits the editor interface and uses a narrower input contract. All measurements are from one Mac.',
      },
      {
        title: 'A safer way to find the range',
        body: 'The original code filtered values into another array and passed the entire array as individual arguments to Math.min and Math.max. Large arrays can exhaust the engine’s argument limit. The revision scans for finite extrema and bins the original values directly. A separate regression checks a report with 250,000 finite endpoints and one missing value.',
      },
      {
        title: 'Architecture decision',
        body: 'Both installers ship the same Rust code compiled to WebAssembly. On the default chart, Rust scans the range and counts values for 1,024 through 262,144 endpoints. TypeScript computes the axis labels and colors. Small reports, oversized arrays, custom bin targets and environments without WebAssembly use the TypeScript fallback. We timed warm calls and excluded one-time module loading. The result measures chart computation only. Editor startup and full RTL-to-GDSII speed remain separate questions.',
      },
      {
        title: 'Repeat the experiment',
        body: 'Download the benchmark archive from Research, extract it and open a terminal in the folder containing research. Put Node 24 and rustc on your path. The driver compiles the Rust file in a temporary directory and emits all samples as JSON. Compare several sessions on the same machine before drawing conclusions about small differences.',
        code: 'node research/compare.mjs > run.json',
      },
    ],
  },
];
