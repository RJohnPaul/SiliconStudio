import type { Guide, Topic } from './guides';
const part = (title: string, body: string, code?: string): Topic => ({ title, body, code });
const chapter = (
  group: string,
  slug: string,
  title: string,
  summary: string,
  ...topics: Topic[]
): Guide => ({ group, slug, title, summary, topics });
const lab = 'RTL workshops',
  impl = 'Physical design',
  verify = 'Verification lab',
  ops = 'Studio operations';
export const manual = [
  chapter(
    lab,
    'fifo',
    'FIFO boundary cases',
    'Use a queue of four words to distinguish an attempted transfer from an accepted one.',
    part(
      'Build a reference queue',
      'Create an eight-bit Synchronous FIFO. Reset it, then push four distinct words on consecutive clocks. Keep a paper queue of accepted words. Observe dout before each rising edge. The first word remains visible until a pop succeeds. An empty queue drives zero, which is also a valid word. Check empty before interpreting dout.',
      'push only    11 → 22 → 33 → 44\noccupancy     1    2    3    4\nfront        11   11   11   11'
    ),
    part(
      'Try both controls at full',
      'Hold push and pop high with din set to 55. Admission uses the old full flag. The pop consumes 11 and the push misses. The queue now contains 22, 33 and 44. Repeat the request with a fresh word and check that occupancy stays at three.',
      'wire take = pop && !empty;\nwire put  = push && !full;'
    ),
    part(
      'Force wraparound',
      'Drain the queue and request both operations while empty. Only the incoming transfer succeeds. Repeat this sequence six times with unique data. A pointer error often passes a single fill and drain but corrupts the next lap. Compare every consumed word against the oldest accepted one.'
    )
  ),
  chapter(
    lab,
    'alu',
    'Carry, borrow and overflow',
    'Use four bits to expose three meanings of the same high bit.',
    part(
      'Predict the fifth bit',
      'Create a Registered ALU with width four. Drive op 0, a = 15 and b = 1 before a rising edge. Sample at the following falling edge. The five-bit sum is 10000, so result wraps to zero and carry becomes one.',
      "op = 0; a = 4'hf; b = 1;\n@(negedge clk);\nif ({carry,result} !== 5'b10000) $fatal(1);"
    ),
    part(
      'Interpret subtraction',
      'Select op 1 with zero minus one. The widened subtraction wraps to 11111. Studio uses that upper bit as borrow. Reverse the operands. One minus zero gives 00001. Write both cases into your regression so a change in flag convention cannot pass unnoticed.'
    ),
    part(
      'Separate signed overflow',
      'Add 7 and 1. The output is 1000 with carry clear. That pattern is eight unsigned and minus eight in four-bit two’s complement. A signed interface would need an overflow flag. For addition, flag it when equal-sign operands produce a different sign.'
    )
  ),
  chapter(
    lab,
    'arbiter',
    'Priority and starvation',
    'Exercise every input on the four-lane arbiter and identify a request that can wait forever.',
    part(
      'Decode the lowest set bit',
      'Drive 1010. Inverting the four request bits and adding one gives 0110. The bitwise AND retains 0010. The grant register captures that value on the next rising edge. For an idle request the same operation gives zero.',
      "request = 4'b1010;\n@(negedge clk);\nif (grant !== 4'b0010) $fatal(1);"
    ),
    part(
      'Make an independent oracle',
      'Test all sixteen input patterns. Scan from lane zero and stop at the first request. Compare this prediction with grant after the register updates. Include reset while all requests are high and check for zero on the next sample.',
      'expected = 0;\nfor (j = 0; j < 4; j = j + 1)\n  if (request[j] && !expected) expected[j] = 1;'
    ),
    part(
      'Demonstrate starvation',
      'Hold lanes zero and three high for sixteen clocks. Count wins by lane. Lane three receives none, even though the circuit satisfies fixed priority. If the interface promises bounded wait, try rotating priority after an accepted grant and specify how the pointer behaves during idle cycles.'
    )
  ),
  chapter(
    lab,
    'serializer',
    'Serial transmission',
    'Observe how load, busy and the shift register share a clock.',
    part(
      'Send an asymmetric word',
      'Create an eight-bit Serial transmitter. Drive 0x96 and load while idle. At the first falling edge after acceptance, sample bit_out. Read one bit per falling edge while busy is high. Reading the word backwards is easy to spot with this pattern.',
      'input     1 0 0 1 0 1 1 0\nbit index 0 1 2 3 4 5 6 7\nwire      0 1 1 0 1 0 0 1'
    ),
    part(
      'Challenge a transfer',
      'Change din to the complement immediately after acceptance and keep load asserted through the remaining busy samples. Verify the outgoing bits still match the original word. Deassert load before returning to idle to avoid starting another transfer.'
    ),
    part(
      'Test a non-power-of-two width',
      'Repeat at width five. The remaining-bit counter must represent five as well as zero. Count exactly five busy samples, then check for idle. Reset midway through another word and check that the transmitter can accept a new word after reset.'
    )
  ),
  chapter(
    verify,
    'bench',
    'Write a self-checking bench',
    'Turn a waveform inspection into a repeatable pass or failure.',
    part(
      'Avoid a sample race',
      'For the generated positive-edge designs, drive inputs on one falling edge and check results at the next. This allows the rising edge and nonblocking assignments to finish. If the interface has more latency, delay the prediction by the same number of accepted transfers.'
    ),
    part(
      'Catch unknown bits',
      'Use case inequality so an X or Z produces a failure. Include the cycle, input and expected value. This fragment belongs inside a testbench with an existing clock and prediction.',
      '@(negedge clk);\nif (result !== expected)\n  $fatal(1, "cycle=%0d expected=%h got=%h", cycle, expected, result);'
    ),
    part(
      'Prove the test can fail',
      'Temporarily flip the predicted low bit on cycle three. Check that the log stops at that cycle. Restore the prediction and run again. Print PASS only after all comparisons complete and end the simulation with $finish.'
    )
  ),
  chapter(
    verify,
    'reset',
    'Reset and unknown states',
    'Find the first point where a known input becomes an unknown output.',
    part(
      'Check the reset style',
      'The generated examples use a synchronous active-high reset. A pulse between clock edges can be missed entirely. Hold reset through two rising edges, deassert on a falling edge and inspect the next two rising edges.',
      'rst = 1;\nrepeat (2) @(negedge clk);\nrst = 0;'
    ),
    part(
      'Follow validity',
      'The FIFO resets pointers and occupancy. Its memory can contain unknown values until written. Use the empty flag to decide when a read is meaningful. Follow the first unknown from the output through its select signal to the selected storage element.'
    ),
    part(
      'Reset under load',
      'In the FIFO, push two words, reset with push high, then deassert push before leaving reset. Empty must be high. Push a third distinctive word and read it back. This catches stale pointers even when the reset flags look correct.'
    )
  ),
  chapter(
    verify,
    'sdc',
    'Clock and I/O budgets',
    'Read the constraints that turn a PWM simulation into a static timing problem.',
    part(
      'Match the clock port',
      'The PWM example targets 100 MHz. Its 10 ns clock attaches to the top-level clk port. Inspect the timing report for that name and period. The simulator gets its waveform from the testbench, so editing the SDC alone leaves simulated edge spacing unchanged.',
      'create_clock -name clk -period 10.0 [get_ports clk]'
    ),
    part(
      'Reserve external time',
      'The example models inputs arriving 2 ns after the clock and reserves 2 ns for the output interface. A simple one-cycle input-to-register path starts with 8 ns before setup and clock effects. The two allowances belong to different path classes.',
      'set_input_delay  2.0 -clock clk [get_ports {rst en duty[*]}]\nset_output_delay 2.0 -clock clk [get_ports out]'
    ),
    part(
      'Check coverage',
      'Inspect one input path, one register path and one output path. Confirm that each endpoint has a required time. For a real interface derive minimum and maximum delays from its launch and capture specifications. A single example delay cannot establish those bounds.'
    )
  ),
  chapter(
    verify,
    'timing-json',
    'Audit a timing report',
    'Reconstruct a Timing tab result directly from an OpenSTA export.',
    part(
      'Locate the correct run',
      'Use outputs/sta/timing_paths.json from synthesis or outputs/pnr/reports/timing_paths.json from the completed built-in flow. Save both with their run IDs. A report from a previous constraint set can look plausible while describing another design.'
    ),
    part(
      'Count endpoints once',
      'Each endpoints entry contains a pin name and its worst setup slack in nanoseconds. The default writer caps the list at 5,000. Count negative entries for the exported subset and use the run metrics for full-design totals. Sum only those negative values for total negative slack. The detailed checks list can contain several paths to one endpoint.',
      "import json, sys\nr = json.load(open(sys.argv[1]))\ns = [v for _, v in r['endpoints'] if v is not None]\nprint(len(s), min(s, default=None), sum(v for v in s if v < 0))"
    ),
    part(
      'Watch the units',
      'Detailed path delays in the OpenSTA checks use seconds. Multiply by one billion to compare with a metric ending in _ns. Never apply that conversion twice to the endpoint array. Small differences at the last decimal can come from rounding.'
    )
  ),
  chapter(
    impl,
    'mapping',
    'Read a mapped netlist',
    'Trace one behavioral operation into standard cells and explain the area total.',
    part(
      'Find the operator',
      'Start with the PWM counter increment and comparator. Synthesize once and inspect the generic logic. Follow the comparator result into the output register. Hierarchy can disappear during flattening, so follow connectivity if an RTL instance name is gone.'
    ),
    part(
      'Read the library result',
      'The mapped report counts each selected library cell. Its area sums library weights for those cells. Two designs with equal counts can have very different totals if one uses more registers or stronger drivers. Keep the library and corner fixed for a comparison.'
    ),
    part(
      'Explain the delta',
      'In the eight-bit PWM run, sequential area was 40.698 of 120.498. At six bits it was 31.654 of 90.440. Removing two counter bits saved 9.044 in sequential area. The remaining 21.014 of the difference came from other mapped logic.'
    )
  ),
  chapter(
    impl,
    'power-grid',
    'Power grid checkpoints',
    'Separate supply connectivity problems from signal routing failures.',
    part(
      'Inspect the floorplan',
      'Open the floorplan image and locate rows, boundary and pin access. A cell must fit on legal rows. Check the platform and core margins before changing a grid pattern. The built-in flow stores this checkpoint as 2_floorplan.odb.'
    ),
    part(
      'Follow one supply',
      'Compare the PDN image and 3_pdn.odb with the floorplan. Follow a rail to a strap and look for a connecting via at the layer transition. A crossing in a flattened image can hide a missing connection. Review the PDN log for disconnected shapes.'
    ),
    part(
      'Qualify a voltage estimate',
      'When a finish IR-drop report exists, record the supply voltage, modeled activity and source locations alongside the worst drop. A quiet test vector can hide a high-current case. Keep estimates tied to their assumptions when comparing runs.'
    )
  ),
  chapter(
    impl,
    'cts',
    'Inspect the clock tree',
    'Track the transition from an ideal clock to routed clock paths.',
    part(
      'Capture the baseline',
      'Find a register pair in synthesis timing and record launch and capture pins. Reopen the same pair after placement. If the worst path changes, keep the original pair in your notes so path selection does not obscure the comparison.'
    ),
    part(
      'Read insertion delay',
      'Compare 4_place.odb and 5_cts.odb. Locate a new buffer on the clock net and trace its descendants. The clock arrival at each leaf includes its entire route from the source. The difference between two leaf arrivals contributes skew.'
    ),
    part(
      'Check both directions',
      'If capture arrives 80 ps later and launch is unchanged, a simple same-clock setup check gains 80 ps while hold loses 80 ps. Compare actual setup and hold reports after routing because data delays can change at the same time.'
    )
  ),
  chapter(
    impl,
    'route-debug',
    'Debug a routing violation',
    'Walk backward from a geometry marker to a physical design decision.',
    part(
      'Classify the error',
      'Open reports/6_route_drc.rpt under outputs/pnr. Record the rule, layer, bounding box and nets from the first marker. Group nearby markers. Several spacing errors near one pin can have a single access problem.'
    ),
    part(
      'Inspect the neighborhood',
      'Compare placement congestion, routed tracks and adjacent layers at the same location. A narrow channel suggests a floorplan experiment. Repeated failures at boundary pins suggest checking pin assignments. Save the original run before adjusting either.'
    ),
    part(
      'Retest one change',
      'Lower target utilization while holding the clock and library constant. Rerun from floorplan. Compare marker count, wire length, worst setup and worst hold. Verify the resulting stream separately with the available KLayout deck.'
    )
  ),
  chapter(
    impl,
    'handoff',
    'GDSII handoff checklist',
    'Assemble a reviewable package from one completed built-in run.',
    part(
      'Keep outputs together',
      'Use one run directory. DEF describes placement and routing, SPEF captures extracted parasitics, and the stream files contain geometry. Check that all expected outputs are nonempty and belong to the intended top.',
      'outputs/pnr/\n  6_final.def\n  6_final.spef\n  6_final.gds\n  6_final.oas\n  6_final.odb'
    ),
    part(
      'Compare independent checks',
      'Router checks apply during implementation. KLayout DRC applies the selected rules to geometry. LVS checks extracted connectivity against a reference. The bundled Sky130 HD flow offers both KLayout checks. Label Nangate45 LVS unavailable with the bundled decks.'
    ),
    part(
      'Write a review manifest',
      'Record the RTL revision, parameters, SDC, platform, tool versions and run IDs. Include verdicts and report paths for simulation, equivalence, setup, hold, DRC and LVS. Mark missing checks explicitly. Fabrication requires the target process owner’s acceptance criteria.'
    )
  ),
  chapter(
    ops,
    'windows-setup',
    'Windows setup recovery',
    'Diagnose the Windows x64 preview without deleting a Linux distribution.',
    part(
      'Verify the download',
      'Compare the first field of the release checksum with the PowerShell result. The Windows preview is unsigned. Use the release EXE on Windows 11 x64 with AVX2 and hardware virtualization enabled.',
      'Get-FileHash .\\Silicon-Studio-1.141.4-Setup-x64.exe -Algorithm SHA256'
    ),
    part(
      'Check the WSL environment',
      'Approve elevation if WSL installation requests it, then restart when prompted and sign back into the same Windows account. Look for SiliconStudio-EDA-1 with version 2. If it exists, inspect the flow log before retrying setup.',
      'wsl --status\nwsl --list --verbose\nGet-Content "$HOME\\.silicon-studio\\tools\\setup-Flow.log" -Tail 40'
    ),
    part(
      'Recover the failed step',
      'Use Set Up Tools → RTL to GDSII after resolving the earliest failed check. Setup verifies a PWM project before enabling detection. Use a local drive for projects. The editor uninstaller retains WSL data and model files. Avoid unregistering an existing distribution during troubleshooting.'
    )
  ),
  chapter(
    ops,
    'mac-setup',
    'Apple Silicon preflight',
    'Confirm which tools Studio actually finds before starting a long run.',
    part(
      'Check the machine',
      'Use macOS 14 or later and the arm64 disk image. Compare the local SHA-256 with the release checksum. The Mac build has an ad-hoc signature and lacks notarization. Review its origin before granting launch approval.',
      'uname -m\nshasum -a 256 Silicon-Studio-1.141.4-arm64.dmg'
    ),
    part(
      'Check the build prerequisites',
      'Check the developer tools path and Homebrew installation. Open Set Up Tools → Install Missing Engines in Studio. OpenROAD ships with the app. Use Show Engine Status to compare the selected binaries with your terminal environment.',
      'xcode-select -p\nbrew --version\ncommand -v iverilog yosys verilator'
    ),
    part(
      'Separate tool failures',
      'Run Simulate on PWM first, then Synthesize and Place & Route. A successful synthesis can use a different engine from layout export. If routing finishes without a stream file, check the KLayout Python import and GDS merge log.'
    )
  ),
  chapter(
    ops,
    'flip-review',
    'Review a Flip answer',
    'Use the local assistant as a source of testable predictions.',
    part(
      'Ask for a failure case',
      'Open the generated arbiter and ask for a review. The built-in answers cover unchanged examples. An edited design or follow-up can use the configured model. Save the prompt and identify the exact version of the RTL being discussed.',
      '/review arbiter\n/testplan arbiter'
    ),
    part(
      'Demand an observable result',
      'Ask which grant should appear after two consecutive requests of 1001. Check the priority contract against the waveform. If Flip proposes a fairness fix, ask whether that changes a fixed-priority requirement before applying an edit.'
    ),
    part(
      'Verify the evidence',
      'For a report question, compare the attached run ID with the run in Cockpit. Check the tool verdict and units in the underlying report. If the model attributes a routed delay to synthesis, ask again with the exact stage and endpoint.'
    )
  ),
];
