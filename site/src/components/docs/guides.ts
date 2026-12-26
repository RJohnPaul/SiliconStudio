import { manual } from './manual';
import { papers, library } from './papers';
import { pathwayGuide } from './pathway/operation';
import { visualGuides, workshops } from './lessons';
export type Topic = { title: string; body: string; code?: string };
export type Guide = {
  slug: string;
  group: string;
  title: string;
  summary: string;
  topics: Topic[];
};
export const url = (slug: string) => (slug ? '/docs/' + slug : '/docs');
const coreGuides: Guide[] = [
  {
    slug: 'counter',
    group: 'Start here',
    title: 'Johnson counter lab',
    summary:
      'Inspect a clock cycle, break the feedback loop, then take the same design into Silicon Studio.',
    topics: [
      {
        title: 'Read the waveform',
        body: 'At reset every bit is zero. Each rising edge shifts the bits left and puts the inverted high bit into q[0]. A four-bit Johnson counter visits eight states before returning to zero. Select an edge in the trace to inspect its binary value. Changing frequency scales the time between edges without changing the sequence.',
      },
      {
        title: 'Make the test fail',
        body: 'Enable the feedback fault to remove the inverter. The register stays at zero after reset. The testbench compares each sample with an independent table and stops on the first mismatch. Download the faulty version to reproduce the failure, then restore the ~ operator in the RTL and run Simulate again.',
      },
      {
        title: 'Continue in the IDE',
        body: 'Unzip the project and open the folder containing silicon.json. Run Lint, then Simulate. Look for PASS and compare the VCD with the preview. The browser models ideal register transitions. Run Synthesis and Place & Route in the IDE to measure actual timing.',
      },
    ],
  },
  {
    slug: 'install',
    group: 'Start here',
    title: 'Install Silicon Studio',
    summary: 'Run your first design on Apple Silicon or Windows x64.',
    topics: [
      {
        title: 'Windows x64',
        body: 'Run the Setup EXE on Windows 11 x64 with hardware virtualization enabled. Allow WSL 2 setup and restart if requested. Setup imports the bundled tools, runs a PWM design through GDSII and logs the result. Work on a local drive. Set Up Tools retries the checks.',
      },
      {
        title: 'Install on Mac',
        body: 'Use Download to open the release section. Choose the Silicon Studio arm64 DMG, open it and drag the app into Applications. If macOS blocks the launch, verify the release source before using the macOS Privacy & Security controls to open it.',
      },
      {
        title: 'Set up the Mac toolchain',
        body: 'Open Silicon Studio and choose Set Up Tools. The installer uses Homebrew for tools including Icarus Verilog, Verilator, Yosys and KLayout. OpenROAD and a WebAssembly build of Yosys ship with the app. Check the tool status on Home before starting a run.',
      },
      {
        title: 'Run a first project',
        body: 'Open the Silicon Studio view and create a PWM project on nangate45, or open the unzipped counter lab. Start with Simulate, then choose Run Full Flow. Open Cockpit to inspect each stage and its log. A missing tool can skip a check, so review individual verdicts.',
      },
    ],
  },
  {
    slug: 'project',
    group: 'Start here',
    title: 'Configure silicon.json',
    summary: 'Describe the design, simulation and clock in a single project file.',
    topics: [
      {
        title: 'Declare the top module',
        body: 'Put silicon.json at the project root. The top field matches the RTL module name exactly. Source paths are relative to this folder. Keep testbench files out of synthesis sources.',
        code: JSON.stringify(
          {
            name: 'counter',
            top: 'johnson_counter',
            sources: ['rtl'],
            testbench: { top: 'johnson_counter_tb', sources: ['tb'] },
            constraints: ['constraints/clock.sdc'],
            physical: { platform: 'nangate45' },
          },
          null,
          2
        ),
      },
      {
        title: 'Choose a platform',
        body: 'Use nangate45 for a compact teaching example. For the SkyWater flow select sky130hd and install the matching PDK. Rebuild after switching platforms because the library cells, delays and layout rules change.',
      },
      {
        title: 'Track stale results',
        body: 'A run records its inputs, tool versions and command lines. If a source or setting changes, check the stale indicator and rerun the affected stages before comparing results. An older routed layout can refer to a different synthesis netlist.',
      },
    ],
  },
  {
    slug: 'signals',
    group: 'Design & verify',
    title: 'Navigate RTL',
    summary: 'Explore a Verilog or SystemVerilog module directly in the editor.',
    topics: [
      {
        title: 'Open Signal Map',
        body: 'In a .v or .sv file press ⌘⌥G on Mac or Ctrl+Alt+G elsewhere. Search by signal, direction, width or module. Arrow keys preview each declaration. Enter selects it and Escape restores the original view. The port count above a module limits the picker to that module.',
      },
      {
        title: 'Instantiate a module',
        body: 'Select Copy instance and paste the named connections into the parent module. Update each signal and parameter to match the parent scope. Run lint to find unconnected pins or mismatched bus widths.',
      },
      {
        title: 'Customize the workbench',
        body: 'Open Preferences → Color Theme and select Silicon Copper, Dark or Light. Choose Silicon Traces under File Icon Theme to distinguish constraints, waveforms and layout files in Explorer.',
      },
    ],
  },
  {
    slug: 'simulation',
    group: 'Design & verify',
    title: 'Simulation & formal proof',
    summary: 'Check expected values with Icarus and investigate counterexamples with Yosys.',
    topics: [
      {
        title: 'Read a VCD waveform',
        body: 'Run Simulate. In the waveform viewer add clk, rst and q. Zoom to reset release, then advance one rising edge. For the default counter the first output is 0001. If the trace is empty, check the testbench scope and dump calls.',
        code: 'initial begin\n    $dumpfile("johnson_counter.vcd");\n    $dumpvars(0, johnson_counter_tb);\nend',
      },
      {
        title: 'Debug a mismatch',
        body: 'Start with the first FAIL line. Compare the expected and actual bus values at that edge. Sample after nonblocking assignments settle. Check the reset polarity and the clock period before changing the RTL.',
      },
      {
        title: 'Check properties',
        body: 'Use Formal Verification on a project with assertions. Inspect a failing counterexample in the waveform viewer. A bounded pass covers only the explored depth. Check the proof status and assumptions before treating a property as proven.',
      },
    ],
  },
  {
    slug: 'timing',
    group: 'Implementation',
    title: 'Synthesis & timing',
    summary: 'Map RTL to cells and read setup and hold slack in the Timing Explorer.',
    topics: [
      {
        title: 'Set the clock in SDC',
        body: 'Clock period in nanoseconds equals 1000 divided by frequency in MHz. For a 100 MHz target, constrain the top-level clk port to 10 ns and keep the testbench period consistent. Specify I/O delays using the external timing budget.',
        code: 'create_clock -name clk -period 10 [get_ports clk]',
      },
      {
        title: 'Inspect synthesis',
        body: 'Run Synthesize and inspect the mapped cell count, area and warnings. Unexpected latches can indicate an incomplete combinational assignment. Use the gate-level schematic to trace a cell back to the RTL. Check equivalence after logic optimization.',
      },
      {
        title: 'Interpret WNS and TNS',
        body: 'Open Timing Explorer and select a timing corner. Negative slack means a violation. WNS identifies the worst negative slack and TNS aggregates negative endpoint slack. Zero TNS alone does not confirm that every path was constrained.',
      },
      {
        title: 'Separate setup from hold',
        body: 'For setup, inspect the longest stages on the data path and consider restructuring or pipelining logic. For hold, inspect clock skew and short data paths after routing. Increasing the period does not fix a same-edge hold failure. Compare signoff timing with the post-synthesis estimate.',
      },
    ],
  },
  {
    slug: 'compare',
    group: 'Implementation',
    title: 'Compare timing reports',
    summary:
      'Compare OpenSTA results before and after routing. Your files stay in this browser tab.',
    topics: [
      {
        title: 'Load a pair of reports',
        body: 'Start with the recorded ring counter example or choose two timing_paths.json files. Selecting your first file clears both samples. In the project folder, show hidden files with ⌘⇧. on Mac. Find the matching synthesis and place-and-route runs under .silicon/runs.',
        code: '<synthesis run>/outputs/sta/timing_paths.json\n<route run>/outputs/pnr/reports/timing_paths.json',
      },
      {
        title: 'Read the change',
        body: 'Compare the same design revision, timing corner and target clock. The synthesis estimate uses ideal clocks. The routed design includes propagated clocks and extracted wiring. In the sample, setup margin drops by about 0.65 ns while hold margin grows by 0.06 ns. Both remain positive.',
      },
      {
        title: 'Investigate a regression',
        body: 'A negative worst slack indicates a violation. Open that run in Timing Explorer and inspect its limiting path. Missing metrics appear as dashes. Estimated fmax comes from the report and does not guarantee every clock domain will meet timing.',
      },
    ],
  },
  {
    slug: 'layout',
    group: 'Implementation',
    title: 'Route & export GDSII',
    summary: 'Inspect the physical layout and review verification evidence before exporting.',
    topics: [
      {
        title: 'Place and route',
        body: 'After synthesis, run Place & Route. Follow floorplan, power grid, placement, clock tree and routing in Cockpit. Use the layout viewer to isolate a layer and select congested nets. If routing fails, try a lower utilization scenario and compare the resulting area and slack.',
      },
      {
        title: 'Check DRC and LVS',
        body: 'Generate the layout stream, then run Physical Verification. DRC checks geometry against a rule deck. LVS compares the extracted layout connectivity with the reference netlist. Inspect skipped checks, platform and rule deck availability before interpreting a clean result.',
      },
      {
        title: 'Export the bundle',
        body: 'Confirm the run is current and review the signoff timing, layout and verification logs. Use Export to collect the available artifacts. A teaching platform run is useful for learning the flow and does not establish fabrication readiness.',
      },
    ],
  },
  {
    slug: 'flip',
    group: 'Reference',
    title: 'Ask Flip',
    summary: 'Set up local inference and ask questions grounded in your project reports.',
    topics: [
      {
        title: 'Connect Ollama',
        body: 'Start Ollama and open Choose Flip’s Model. On Mac 1.141.7, install Tapeout Bolt from the app or download Tapeout Core (2.5 GB). Select either model by name to switch. Automatic prefers Bolt. Keep the endpoint on localhost for on-device inference.',
        code: 'ollama pull qwen3:4b-instruct',
      },
      {
        title: 'Ask about a run',
        body: 'Press ⌘L and ask “How many cells did synthesis map?” Flip can attach a relevant existing report using a small local classifier. Check the attachment label and run ID. If the report is stale, rerun the step before relying on the answer.',
      },
      {
        title: 'Use slash commands',
        body: 'Use /explain for selected RTL, /tb for a testbench and /assert for properties. /lint and /synth start runs. /status lists saved runs and /slack shows timing facts without generation. /timing and /signoff explain results. Use ⌘I to propose an edit and inspect the diff. Simulate generated testbenches and check that a deliberate bug makes them fail.',
      },
    ],
  },
];

export const guides: Guide[] = [
  ...visualGuides,
  pathwayGuide,
  library,
  ...papers,
  ...['Start here', 'Design & verify', 'Implementation', 'Reference'].flatMap((group) =>
    [...coreGuides, ...workshops].filter((g) => g.group === group)
  ),
  ...manual,
];
