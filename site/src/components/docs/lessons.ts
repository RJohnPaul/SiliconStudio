import type { Guide } from './guides';
import { models } from './models';

const exercises = [
  {
    title: 'Plan a route between banks',
    body: 'Lift the blocks and look at the blue channels. Imagine moving the memory banks closer to the logic. Some paths would get shorter, but fewer tracks would fit in each channel. In a real floorplan, compare congestion and worst slack before choosing the denser placement.',
  },
  {
    title: 'Find an isolated crossing',
    body: 'Rotate the stack until you can see between the tracks. Find two crossing wires with no copper post between them. They remain separate nets. Now find a post and follow the connected pair. In a layout viewer, select one net and toggle adjacent layers to repeat the exercise.',
  },
  {
    title: 'Predict the effect of skew',
    body: 'Add the detour and locate the affected sinks. For a same-edge hold check, a later capture clock can make hold harder to meet. For a next-edge setup check it can give the data more time. If the delayed branch drives the launching register instead, the effects reverse.',
  },
  {
    title: 'Count the interfaces',
    body: 'Lift both dies and count the contacts at either end of each trace. Eight lanes use sixteen endpoints. Removing one contact breaks a lane even if its trace is intact. Inspect the assembled view again to see which features disappear under the dies.',
  },
];
export const visualGuides: Guide[] = models.map((m, i) => ({
  slug: m.slug,
  group: '3D explorations',
  title: m.title,
  summary: m.intro,
  topics: [exercises[i], ...m.parts.map((p) => ({ title: p.name, body: p.body }))],
}));
export const workshops: Guide[] = [
  {
    slug: 'pwm',
    group: 'Design & verify',
    title: 'Build a PWM generator',
    summary:
      'Use the bundled PWM template to connect a counter, a comparator and a registered output.',
    topics: [
      {
        title: 'Trace the hierarchy',
        body: 'Create a PWM project. Open pwm.v and find u_counter and u_cmp. The counter produces count, the comparator tests count against duty, and the output register captures the enabled comparison on a rising edge. Use Go to Definition on each module type to inspect its ports.',
      },
      {
        title: 'Predict the waveform',
        body: 'With WIDTH set to 8 and en held high, the counter wraps every 256 cycles. Set duty to 64. After reset and startup, expect 64 high samples in each full period, or 25%. The register samples the comparison from before the active edge.',
        code: 'assign lt = (a < b);\n// In the output register, outside reset\n// out <= lt & en;',
      },
      {
        title: 'Test the boundaries',
        body: 'Hold each test value constant for a full period after startup. At zero the output stays low. At 255 the output is high for 255 of 256 cycles. An eight-bit threshold cannot encode 256. Decide how a specification requiring continuous high output should represent that case.',
      },
    ],
  },
  {
    slug: 'debug',
    group: 'Design & verify',
    title: 'Debug a waveform',
    summary:
      'Use a controlled stimulus change to distinguish a design bug from a testbench assumption.',
    topics: [
      {
        title: 'Establish a baseline',
        body: 'Open the PWM template, run Simulate and add clk, rst, en, count and out to the waveform. Record the run ID. Find a rising edge with reset inactive and enable high. Compare the counter just before and after the edge.',
      },
      {
        title: 'Apply a force',
        body: 'Double-click en in the waveform viewer or select it and press E. Set it to zero away from a rising edge. Choose Apply & Re-simulate. With reset inactive, count should hold and the registered output should go low at the next rising edge.',
      },
      {
        title: 'Return to the testbench',
        body: 'Choose Release at a later time and re-simulate. Inspect the next driven value. If the result differs from the original run, check the accumulated counter state as well as the input stimulus. Releasing an input does not rewind the design.',
      },
    ],
  },
  {
    slug: 'equivalence',
    group: 'Design & verify',
    title: 'Check equivalence',
    summary: 'Check whether synthesis preserved the observable behavior of your RTL.',
    topics: [
      {
        title: 'Start with the right pair',
        body: 'Synthesize the current top module and confirm the run is fresh. Match parameters, defines and reset assumptions before comparing the mapped netlist with the source. Two different configurations can legitimately compute different results.',
      },
      {
        title: 'Read the verdict',
        body: 'Run Equivalence. Silicon Studio uses Yosys induction and a bounded comparison from reset. A bounded pass means the explored cycles matched. An inconclusive result leaves the question open. Only a completed proof supports the proven verdict under the modeled assumptions.',
      },
      {
        title: 'Trace the first divergence',
        body: 'For a counterexample, identify the earliest mismatching output. Work backward to its register inputs, then inspect reset values and signed widths. Reproduce the sequence in a small testbench before modifying the design.',
      },
    ],
  },
  {
    slug: 'scenarios',
    group: 'Implementation',
    title: 'Floorplan experiments',
    summary: 'Compare two utilization targets while holding the RTL, library and clock fixed.',
    topics: [
      {
        title: 'Define two scenarios',
        body: 'Merge these entries into the physical section of silicon.json. Keep the aspect ratio fixed. The lower utilization target leaves more space for routing and buffers.',
        code: JSON.stringify(
          {
            physical: {
              platform: 'nangate45',
              scenarios: [
                { name: 'roomy', utilization: 30, aspectRatio: 1 },
                { name: 'compact', utilization: 55, aspectRatio: 1 },
              ],
            },
          },
          null,
          2
        ),
      },
      {
        title: 'Compare placement',
        body: 'Route both scenarios from the same synthesis result. Record die area, utilization and congestion. A smaller die can reduce wire length while leaving less room to resolve local congestion. Inspect the densest region rather than relying on the average.',
      },
      {
        title: 'Choose with evidence',
        body: 'Check route violations, setup and hold in each result. For each scenario, open Compare timing reports with the synthesis and signoff files. Compare how much margin each route consumes relative to the same synthesis baseline.',
      },
    ],
  },
  {
    slug: 'shells',
    group: 'Reference',
    title: 'Tcl shell recipes',
    summary:
      'Use the DC, ICC2 and PrimeTime-style command interfaces with the open-source engines.',
    topics: [
      {
        title: 'Inspect a mapped design',
        body: 'From the terminal plus menu choose DC Shell. After analyzing, elaborating and compiling the design, inspect the cell mix and area. Yosys provides the underlying synthesis results.',
        code: 'report_area\nreport_reference\nreport_qor',
      },
      {
        title: 'Review routing',
        body: 'Open ICC2 Shell with the routed block loaded. Inspect the route checks and quality report. Follow any problem net into the OpenROAD layout for a closer look.',
        code: 'check_routes\nreport_qor',
      },
      {
        title: 'Review timing constraints',
        body: 'Use PrimeTime Shell with the timing design and its constraints loaded. Check that the expected clock exists before interpreting a path report. OpenSTA provides the timing calculations.',
        code: 'update_timing\nreport_clock\nreport_timing -delay_type max\nreport_timing -delay_type min\nreport_constraint -all_violators',
      },
    ],
  },
  {
    slug: 'troubleshooting',
    group: 'Reference',
    title: 'Troubleshooting',
    summary: 'Find the earliest failing stage and isolate one cause at a time.',
    topics: [
      {
        title: 'Top module not found',
        body: 'Check the spelling and case of top in silicon.json against the module declaration. Confirm sources includes its folder and verify any conditional defines. Keep the testbench top in the separate testbench section.',
      },
      {
        title: 'No paths reported',
        body: 'Check whether the design contains registers and whether the SDC clock targets the actual top-level port. A combinational design needs appropriate external timing constraints. Rebuild and check that paths are constrained before interpreting zero violations.',
      },
      {
        title: 'Simulation ends without a verdict',
        body: 'Open the simulator log and look for a self-check. A waveform alone records activity. Have the testbench compare output values, report FAIL on a mismatch and print PASS only after every check succeeds.',
      },
      {
        title: 'Flip cannot connect',
        body: 'Start Ollama and check the local model list. Confirm the configured endpoint reaches your local service and the configured model is installed. Select an installed chat model and try a short prompt before attaching reports.',
        code: 'ollama list',
      },
    ],
  },
];
