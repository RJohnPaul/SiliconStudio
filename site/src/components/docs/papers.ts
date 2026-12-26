import type { Guide } from './guides';
import { studies } from './studies';

const root =
  'https://github.com/RJohnPaul/SiliconStudio/blob/v1.141.6/silicon-studio/extensions/silicon-studio/';
const notes = 'https://computationstructures.org/notes/';
const citations = {
  pair: ['All twenty answers and generation samples', '/research/tapeout-pair.json'],
  transfer: ['Eight follow-up transcripts and rubric', '/research/core-probes.json'],
  coreTraining: [
    'Training instructions and pinned model digest',
    'https://github.com/RJohnPaul/SiliconStudio/blob/v1.141.7/silicon-studio/extensions/silicon-studio/flip-model/CORE.md',
  ],
  coreQwen: [
    'Qwen3-4B-Instruct-2507 model card',
    'https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507',
  ],
  summary: ['Round 2 evaluation totals', '/research/tapeout-summary.json'],
  training: ['Training and split record', root + 'flip-model/README.md'],
  evaluation: ['Studio evaluation harness', root + 'flip-model/eval/eval.js'],
  card: [
    'Anthropic · Opus 4.7 system card, reporting reference',
    'https://www-cdn.anthropic.com/files/4zrzovbb/website/037f06850df7fbe871e206dad004c3db5fd50340.pdf',
  ],
  failures: ['Testbench failure stages', '/research/testbench-audit.json'],
  verilogeval: ['Liu et al. · VerilogEval', 'https://arxiv.org/abs/2309.07544'],
  chatApi: ['Ollama · Chat API', 'https://docs.ollama.com/api/chat'],
  contextRun: ['Tapeout prompt replay samples', '/research/flip-context.json'],
  routerRun: ['Routing latency samples', '/research/router.json'],
  scripts: ['Experiment scripts', '/research/flip-experiments.zip'],
  zed: ['Zed extension development', 'https://zed.dev/docs/extensions/developing-extensions'],
  lapce: ['Lapce editor source', 'https://github.com/lapce/lapce'],
  packaging: [
    'TSMC · CoWoS packaging',
    'https://3dfabric.tsmc.com/english/dedicatedFoundry/technology/cowos.htm',
  ],
  extrusion: ['KLayout · 2.5D view', 'https://www.klayout.de/doc/about/25d_view.html'],
  power: [
    'Computation Structures · CMOS dynamic power',
    'https://computationstructures.org/videos/tradeoffs/lecture.pdf#page=5',
  ],
  sync: [
    'Computation Structures · Synchronization',
    'https://computationstructures.org/lectures/fsm/fsm.html',
  ],
  overview: [
    'Studio project and design goals',
    'https://github.com/RJohnPaul/SiliconStudio/tree/v1.141.6',
  ],
  runs: ['Run store and tool detection', root + 'src/engine.ts'],
  flow: ['Studio flow controller', root + 'src/flows.ts'],
  flip: ['Report selection logic', root + 'src/ai/reports.ts'],
  wsl: ['Windows path translation', root + 'src/wsl.ts'],
  rtl: ['Template generator and reference benches', root + 'src/designs.ts'],
  time: ['Timing Explorer source', root + 'src/timing.ts'],
  rust: ['Rust histogram kernel', root + 'rust/timing.rs'],
  pwm: [
    'PWM circuit and testbench',
    'https://github.com/RJohnPaul/SiliconStudio/tree/v1.141.6/silicon-studio/extensions/silicon-studio/templates/pwm',
  ],
  lab: ['Download four RTL experiments and results', '/research/rtl-labs.zip'],
  data: ['Measured PWM results', '/research/pwm.json'],
  bench: ['Benchmark code and instructions', '/research/benchmark.zip'],
  active: [
    'Freeman et al. (2014) · Active learning in STEM',
    'https://pubmed.ncbi.nlm.nih.gov/24821756/',
  ],
  physics: [
    'Deslauriers et al. (2011) · Large physics classes',
    'https://pubmed.ncbi.nlm.nih.gov/21566198/',
  ],
  recall: [
    'Karpicke & Blunt (2011) · Retrieval practice',
    'https://pubmed.ncbi.nlm.nih.gov/21252317/',
  ],
  levels: ['Computation Structures · Digital abstraction', notes + 'digitalabstraction/notes.html'],
  memory: ['Computation Structures · Sequential logic', notes + 'sequential_logic/notes.html'],
  trade: ['Computation Structures · Design tradeoffs', notes + 'tradeoffs/notes.html'],
  rc: [
    'MIT OpenCourseWare · RC circuits',
    'https://ocw.mit.edu/courses/8-022-physics-ii-electricity-and-magnetism-fall-2004/46de97e4978fc003565f683871741451_lecture9.pdf#page=4',
  ],
  sta: ['OpenSTA · Timing inputs and analysis', 'https://github.com/The-OpenROAD-Project/OpenSTA'],
  rcx: [
    'OpenROAD · Parasitic extraction',
    'https://openroad.readthedocs.io/en/latest/main/openroad/rcx/README.html',
  ],
  physical: [
    'OpenROAD · Physical design tutorial',
    'https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts/blob/master/docs/tutorials/FlowTutorial.md',
  ],
  amd: [
    'AMD · Vivado licensing options',
    'https://www.amd.com/en/products/software/adaptive-socs-and-fpgas/vivado/vivado-licensing-options.html',
  ],
  micro: [
    'Microchip · Libero license comparison, p. 9',
    'https://ww1.microchip.com/downloads/aemdocuments/documents/fpga/ProductDocuments/UserGuides/libero_soc_brochure.pdf#page=9',
  ],
  setup: [
    'Studio installation and verification',
    'https://github.com/RJohnPaul/SiliconStudio/blob/v1.141.6/docs/desktop-setup.md',
  ],
};
type Ref = keyof typeof citations;
export type Paper = Guide & {
  track: string;
  kind: string;
  references: string[][];
  practice: string;
  question: string;
  answer: string;
};
const flipTrack = 'Flip research',
  architecture = 'Inside Studio',
  learning = 'Teaching & learning',
  access = 'Open tools in class',
  electrical = 'Electrical engineering',
  chip = 'Physical chip design',
  experiments = 'Measured studies';
function paper(
  track: string,
  slug: string,
  title: string,
  summary: string,
  refs: Ref[],
  practice: string,
  question: string,
  answer: string,
  ...parts: [string, string, string?][]
): Paper {
  const kind =
    track === experiments
      ? 'Simulation study'
      : track === architecture
        ? 'Source analysis'
        : track === learning
          ? 'Teaching proposal'
          : track === access
            ? 'Course guide'
            : 'Worked example';
  return {
    track,
    slug: 'research/' + slug,
    group: 'Research',
    kind,
    title,
    summary,
    references: refs.map((k) => citations[k]),
    practice,
    question,
    answer,
    topics: parts.map(([title, body, code]) => ({ title, body, code })),
  };
}

export const papers: Paper[] = [
  {
    ...paper(
      flipTrack,
      'bolt-core',
      'Tapeout Bolt and Core · A two-model system card',
      'In a local M2 Max trial, Bolt generated 129 tokens per second and Core generated 42. Core returned the correct short answer on 13 of 20 new questions. We publish the prompts and every response.',
      ['pair', 'transfer', 'coreTraining', 'coreQwen'],
      'flip',
      'Did this experiment establish that fine-tuning made Core more accurate than the original 4B model?',
      'No. The two 4B systems passed the same 13 questions. Training loss and answer accuracy measure different things.',
      [
        'Choosing a model',
        'Bolt is the original round 2 Tapeout 1.7B under a new name. It suits low-latency work with supplied report facts. Core adapts a 4B instruction model for broader design questions. Studio 1.141.7 for Apple Silicon includes Bolt and downloads Core on request. Both run through local Ollama. Use /help to see supported commands.',
      ],
      [
        'How Core was trained',
        'We recovered floating-point weights from the Q4_K_M version of Qwen3-4B-Instruct-2507, trained a rank-eight adapter in the final six transformer blocks, merged the changes and quantized again. The adapter adjusted 1,400,832 parameters in the query, value, output and MLP down projections. Requantization can change weights elsewhere too.',
      ],
      [
        'Data and validation',
        'Ten generated patterns cover timing, constraints, saved results, DRC and LVS, enabled registers, testbench faults and clock-domain crossings. Twelve numeric variations per pattern gave 120 examples. We made two passes with 60 optimizer updates. Loss on 20 other numeric variations fell from 4.821 to 1.790. Repeated answers make this a template-fitting check. It cannot predict performance on unfamiliar RTL.',
      ],
      [
        'Paired generation test',
        'We tested each installed model on one Apple M2 Max using the Studio system prompt, a 4,096-token context, temperature zero and seed seven. Each generated 128 tokens four times on a request for a long flow explanation. We report median decode throughput after dropping the first run. Load time, prompt processing and interface latency are excluded.',
        'Model                Tokens/s   Exact answers\nBolt 1.7B               128.6            0/20\nCore 4B                  41.7           13/20\nQwen3 4B Instruct        39.7           13/20',
      ],
      [
        'What counts as a correct answer',
        'We asked for a single value or term on twenty new digital design questions with a 48-token limit. The grader tolerates simple formatting and case changes. Bolt added explanations even when it gave the right value. Reading the answers manually, seven contain the requested correct conclusion, including the Gray code and LFSR items. That count ignores reasoning quality. Its zero exact matches reflect both format and factual errors. The original 104/121 score used a different suite.',
      ],
      [
        'Failure cases',
        'Both 4B models missed the same seven exact answers. Core returned a positive value for negative setup slack and confused blocking and nonblocking assignments. In eight follow-up prompts, six Core replies and two Bolt replies contained the target terms. Term matching can accept a wrong explanation. Neither model reliably recalled /status or /slack. Type those commands directly to read the saved results.',
      ],
      [
        'Limits and next checks',
        'This is a small, single-host comparison with fixed prompt ordering. It does not establish a gain over the 4B base or measure full testbench generation. Run simulation, lint and formal checks on generated code. Recheck stale timing after edits. Keep tool reports as the source of design measurements.',
      ]
    ),
    kind: 'System card',
  },

  {
    ...paper(
      flipTrack,
      'tapeout-card',
      'Tapeout 1.7B · Round 2 model card',
      'Flip’s local language model passed 104 of 121 checks. The task breakdown explains when to trust a report summary and where to insist on a tool run.',
      ['summary', 'training', 'evaluation', 'card'],
      'flip',
      'Can an 86% suite score predict whether a generated testbench will work?',
      'The aggregate weights each case equally. All eight testbench cases failed, while timing accounts for 38 successes.',
      [
        'Intended use',
        'Tapeout assists an RTL designer inside Silicon Studio. It can explain supplied facts, draft changes and suggest verification steps. A separate classifier retrieves reports. The user still needs to check the run ID, reproduce a failure and verify edits with the appropriate engine. This report covers the saved round 2 evaluation from December 12, 2026.',
      ],
      [
        'Model and data',
        'The training record describes a Qwen3-1.7B base with a low-rank adapter, converted to Q4_K_M for local Ollama use. The corpus contains 613 designs across twenty families. The split held back 99 designs including the Johnson, Gray, PWM and comparator families. Related examples can still share generator patterns, coding style and instructions.',
      ],
      [
        'Training accounting',
        'The generator produced 7,982 training and 416 validation examples. The 2,048-token filter retained 7,256 and 386 respectively. The training log records 907 updates on an M2 Max. A lower validation loss on these examples cannot establish behavior on a new project.',
      ],
      [
        'Evaluation by task',
        'The harness combines fixed probes with tasks built from held-out designs. The timing checker examines reported numbers, verdicts and suggested fixes. The code tasks exercise tools such as Icarus and Yosys. A passed explanation check offers weaker evidence than an executable proof.',
        'Timing       38/38    Path          1/1\nExplanation  13/13    Refusal       7/7\nSynthesis      6/6    Lint          6/6\nInstance       6/6    Constraints   6/7\nEdit           6/7    Fix           5/7\nWrite RTL      5/6    Assertions    4/7\nHow-to         1/2    Testbench     0/8',
      ],
      [
        'What the headline hides',
        'Removing timing leaves 66 passes in 83 cases, or 79.5%. Each of the eight testbench cases contributes as much to the total as one simple timing question. A team generating verification code should evaluate its own task mix. The older 4B baseline used different generated designs, so the historical scores cannot isolate the effect of model choice.',
      ],
      [
        'Operational limits',
        'One failed how-to case referenced an unknown command. Verify menu entries before acting. Keep an independent reference for generated code and run it against deliberate faults. The saved suite does not measure proprietary PDK coverage, large projects, adversarial inputs or fabrication readiness.',
      ]
    ),
    kind: 'Model card',
  },
  {
    ...paper(
      flipTrack,
      'testbench-audit',
      'Why eight generated testbenches failed',
      'A stage-by-stage audit of Flip’s testbench results separates missing code, compile failures and the behavior we never got to measure.',
      ['failures', 'evaluation', 'verilogeval'],
      'counter',
      'Would a testbench that passes on both a correct counter and a broken counter qualify?',
      'It cannot distinguish the chosen defect. Check that the mutation changes observable behavior, then strengthen the stimulus or oracle.',
      [
        'Scope',
        'We classified each saved round 2 testbench failure by the first stage the evaluator could not complete. The unit is one generation. Four cases had no extractable testbench block. Four supplied code that failed compilation. No case reached a successful behavioral check.',
      ],
      [
        'Format failures',
        'The fixed Johnson probe and the binary counter, comparator and ring counter examples lacked an extractable block. A missing block can reflect truncation or a format mismatch. The recorded label alone cannot distinguish those causes. Preserve the raw response and stop reason on a rerun.',
      ],
      [
        'Compile failures',
        'The PWM probe, accumulator, Johnson and multiplexer cases failed at compilation. Diagnostics include syntax errors and literal forms rejected by the selected language mode. Record the compiler version, dialect and exact command alongside the generated file. Switching modes after seeing an error changes the benchmark.',
      ],
      [
        'A useful acceptance test',
        'For a counter, drive reset across an active edge, enable counting and then hold enable low. Compare every sampled value with an independent reference. Repeat with a mutant that counts through the disabled interval. A correct test should reject the mutant and accept the original.',
      ],
      [
        'Next evaluation',
        'Freeze the eight inputs and add fresh designs. Compare a constrained response format with the original at the same token budget. Publish extraction, compilation, simulation and mutant detection separately. VerilogEval motivates functional evaluation, but these private probes have a different task definition and no shared leaderboard score.',
      ]
    ),
    kind: 'Failure analysis',
  },
  {
    ...paper(
      flipTrack,
      'context-cost',
      'What does a duplicate RTL file cost?',
      'A local Tapeout experiment measured prompt size and latency when the editor supplied a whole-file selection twice.',
      ['contextRun', 'chatApi', 'pwm', 'scripts'],
      'flip',
      'Should a partial selection suppress the file attachment?',
      'No. Definitions outside the selection may matter. A clipped selection can also omit relevant context.',
      [
        'Intervention',
        'For ordinary chat with both file and selection enabled, the original request appended a selected block and its file. The revised path omits the file only when the selection spans the entire document and fits the selection limit. It preserves the selection label and edit target. The file’s relative path can disappear, which matters for duplicate filenames.',
      ],
      [
        'Method',
        'We replayed the same module-name question using the Studio system prompt, three PWM template files and a local Tapeout digest recorded in the samples. Temperature was zero, context 4,096 tokens and generation capped at 24 tokens. Each file ran four pairs in alternating order on an M2 Max. We discarded its first pair.',
      ],
      [
        'Results',
        'Across nine retained calls per condition, the median prompt shrank from 646 to 516 tokens. Each compact answer contained the correct module name. Both variants added prose despite the request for a single identifier.',
        'File         Original   Compact   Saved\npwm.v             899       643     256\ncounter.v         646       516     130\ncomparator.v      563       475      88',
      ],
      [
        'Reading latency',
        'Median server duration moved from 179.1 to 58.3 ms. Repeated prefixes permit cache reuse and the shorter answers also require fewer decode steps. These timings combine those effects. Token counts give the clearest evidence for this edit. No training weights changed.',
      ],
      [
        'Deployment boundary',
        'For saved run summaries, /status reads Studio records directly. For timing facts, /slack uses the existing timing attachment. These requests avoid generation entirely. Use /timing for a model explanation. Always check for stale results after editing RTL.',
      ]
    ),
    kind: 'Inference experiment',
  },
  {
    ...paper(
      architecture,
      'rust-router',
      'Does a Rust helper speed up Flip?',
      'We compared three ways to run the learned report selector on Apple Silicon, including the cost of crossing the process boundary.',
      ['routerRun', 'scripts', 'zed', 'lapce'],
      'flip',
      'What does a faster batch of 800 questions predict about typing latency?',
      'Very little. One interactive question rarely creates a batch, and editor rendering runs outside the measured path.',
      [
        'Workload',
        'The driver uses the compiled extension and generates a Rust lookup table from its eight weight columns. Eight short questions exercise the learned branch. The larger batch repeats the same questions 100 times. The harness checks every output against Studio. This covers a narrow English sample.',
      ],
      [
        'Measurement',
        'Node 24.21.0 ran the Studio module and a preloaded Rust WebAssembly module. An optimized native Rust helper read a batch over standard input and exited. We included its launch and output transfer. Each row reports median microseconds per entire batch after three warmups and 21 samples. Compilation and WebAssembly initialization were excluded.',
        'Questions    Studio    Rust Wasm   Rust CLI\n        1      8.88         8.62    1785.96\n        8     27.33        25.50    1808.83\n      800    995.29       789.21    3627.87',
      ],
      [
        'Interpretation',
        'At one question the gap between the two resident implementations was about a quarter of a microsecond. The isolated process lost at every size. The native helper implements the learned branch only. Its launch penalty says little about a persistent native editor. The preloaded module saved about 0.21 ms on 800 questions.',
      ],
      [
        'Editor options',
        'Zed exposes a Rust and WebAssembly extension interface. Lapce uses Rust and GPU rendering. Studio depends on VS Code tree views, webviews, diagnostics and job commands. Each host would require an integration port. Neither editor was timed here.',
      ],
      [
        'Release decision',
        'Retain Electron for the current build. A release comparison needs the same workspace, extension features, EDA binaries and model, with paired cold starts, edit latency, peak memory, report rendering and full project runs. Require identical results before comparing performance.',
      ]
    ),
    kind: 'Performance study',
  },
  {
    ...paper(
      chip,
      'package-interfaces',
      'Where a metal stack ends and a package begins',
      'Trace an eight-lane interface across two dies and distinguish the evidence available from a layout extrusion and a package model.',
      ['packaging', 'extrusion'],
      'chiplets',
      'Can an apparent overlap in a top view establish electrical continuity?',
      'No. Check the layer pair and connecting feature, then verify extracted connectivity against the intended netlist.',
      [
        'Two scales',
        'In a chip layout, a via connects conductors on different routing layers. In a chiplet assembly, a signal also crosses die contacts and package wiring. TSMC describes interposer approaches that place logic and high-bandwidth memory on a shared carrier. Our teaching geometry abstracts those interfaces.',
      ],
      [
        'A counting experiment',
        'Lift the dies in the lab and trace each gold line between its endpoints. Eight independent point-to-point lanes require sixteen signal contacts. Remove one endpoint and seven complete lanes remain. A top view can still show eight unbroken traces.',
      ],
      [
        'A capacity bound',
        'Assume one bit per lane per transfer and two billion transfers per second. Eight lanes deliver at most 16 Gbit/s before overhead. Seven provide 14 Gbit/s if the protocol supports narrowing. A fixed-width link may fail initialization instead. These are arithmetic examples, independent of any commercial package specification.',
      ],
      [
        'What a viewer can verify',
        'KLayout’s 2.5D viewer extrudes selected layers using supplied heights. This helps inspect relative positions. It cannot reconstruct manufacturing topography from a polygon file. Our package model uses exaggerated heights and omits power, ground, thermals and internal memory vias.',
      ],
      [
        'From inspection to signoff',
        'Inspect the bump map for lane order, match package nets to die ports, then check continuity in extracted data. Timing and signal integrity require parasitic information. Thermal conclusions require material properties, power maps and boundary conditions. The teaching scene supplies none of those inputs.',
      ]
    ),
    kind: '3D design note',
  },

  paper(
    architecture,
    'idea',
    'Why put a chip flow in an editor?',
    'A design rationale reconstructed from the project and its source. Follow a student whose working simulation leads to a surprising layout.',
    ['overview', 'runs', 'flow'],
    'pwm',
    'A student changes only the clock period. Which result can still answer the old question?',
    'A saved simulation still describes the old stimulus. New timing claims need a run with the revised constraints.',
    [
      'The moment a waveform stops helping',
      'Suppose a lamp controller produces the requested pulse in simulation. You raise the target clock rate and the routed design misses timing. Both observations can be correct. The bench sampled logical behavior, while the timing engine evaluated whether data could arrive in time. A useful learning environment should make it easy to ask both questions about the same circuit.',
    ],
    [
      'Why the project is the unit of work',
      'A Verilog file alone leaves several choices open. Which module sits at the boundary? Which source files belong only to the testbench? Which clock and cell library define the implementation? Studio collects these decisions in silicon.json and its referenced files. The editor can now carry a question from a line of RTL to a waveform, a netlist and a routed path.',
    ],
    [
      'What the interface should reveal',
      'An integrated command can conceal which engine actually ran. For a classroom demonstration, open the log beside the summary. Point to the simulator verdict, then find the physical report and identify its clock. Ask a classmate to reproduce both from the same project. Record every setting they still had to guess.',
    ],
    [
      'How to evaluate the idea',
      'Give two groups the same failed report. One group receives a project snapshot and the other receives only the source file and a screenshot. Measure how often each group identifies the correct constraint, then exchange materials on another design. This is a proposed usability test. It makes no claim about the original authors’ private motivations or classroom outcomes.',
    ]
  ),
  paper(
    architecture,
    'execution',
    'What happens after Run?',
    'Trace the boundaries between the editor, a child process and a report that the interface can display.',
    ['flow', 'runs', 'physical'],
    'shells',
    'Can a process exit successfully while a design fails its specification?',
    'Yes. A simulator can finish normally after reporting a failed comparison. Inspect the test verdict and the process result.',
    [
      'Three responsibilities',
      'The editor gathers the current project and action. The extension resolves available tools, prepares inputs and starts the selected process. The engine applies its own algorithms. This division lets the same front end display an Icarus simulation and an OpenROAD placement while retaining different evidence for each.',
    ],
    [
      'A concrete dependency chain',
      'Consider the PWM template. A behavioral simulation needs the bench, while technology mapping needs the synthesizable top and target cells. The physical flow then works from a mapped implementation and constraints. A missing bench blocks that simulation. A missing physical library can leave the simulation perfectly usable.',
      'RTL + bench → simulator → trace and verdict\nRTL + cells → synthesis → mapped netlist\nnetlist + constraints + physical data → placement and routing',
    ],
    [
      'Why a run can stop halfway',
      'A process may be absent, exceed its time limit, exit with an error or complete without a required artifact. These need different fixes. Read the first failing command and check its inputs before changing RTL. If the final database exists but the GDS merge failed, the routing result is still useful evidence.',
    ],
    [
      'Audit a successful run',
      'Save the exact command, selected tool version, top name and one output path for simulation and synthesis. Explain which files change if you alter a test vector. Repeat with a new register in the design. The second change should lead you to revisit every downstream implementation claim.',
    ]
  ),
  paper(
    architecture,
    'snapshots',
    'Can you reproduce a result next week?',
    'Understand input snapshots, run identity and the difference between repeating a command and reproducing an experiment.',
    ['runs', 'flow'],
    'compare',
    'Two runs share a file digest. Does that guarantee equal timing?',
    'A file digest covers that file. Other inputs, engine versions, libraries, seeds and settings can still differ.',
    [
      'A misleading comparison',
      'One student saves a report at 10 ns. A partner edits the clock to 8 ns, then opens the old report. Its positive slack still describes a valid historical run. Treating it as a statement about the current design produces the error. Always associate a result with its saved input revision.',
    ],
    [
      'How Studio preserves context',
      'The run store copies inputs into a run directory and records file paths, sizes and digests. It can compare current inputs with a prior snapshot and use a finished run as an input source. An instructor can therefore inspect the submitted configuration even if the student has moved on to a new experiment.',
    ],
    [
      'What remains outside the snapshot',
      'A tool installed on the host can change independently of the project. A different library corner, thread count or placement seed may move the critical path. Record versions, execution environment and scenario in the lab notebook. Distinguish an equivalent result within a stated tolerance from byte-identical output.',
    ],
    [
      'Try a controlled replay',
      'Change a comment in a source file. The file content changes even when the circuit behavior stays the same. Next change the reset polarity and keep the old bench. Compare the recorded inputs, the simulation and the mapped result. Explain which observation establishes a behavioral difference.',
    ]
  ),
  paper(
    architecture,
    'flip-evidence',
    'How Flip chooses a report',
    'Inspect the small classifier that selects evidence before a language model explains it.',
    ['flip', 'time'],
    'flip-review',
    'What does a selection score of 0.8 tell you about the correctness of an answer?',
    'It describes the report selector’s relative preference. It provides no measured probability that the generated explanation is correct.',
    [
      'Two decisions behind one answer',
      'Ask how much timing margin remains. The first problem is locating relevant evidence. The second is explaining the numbers in that evidence. A fluent explanation can still be wrong if the attached report belongs to an earlier run. Inspect the selection and the numerical claim separately.',
    ],
    [
      'Read the routing function',
      'The report selector checks explicit report requests first. For eligible short questions it adds feature weights for each candidate label and normalizes the scores. A winning label other than none must reach 0.55. Long text over 600 characters and fenced code bypass this learned selection path.',
    ],
    [
      'Build a small evaluation set',
      'Write five questions each about simulation, synthesis and timing. Add five general questions that need no report. Label them before testing. Rephrase each without changing its intent. Track missing attachments separately from wrong attachments. Count unnecessary attachments on the general questions.',
    ],
    [
      'Audit the answer',
      'For one timing question, copy the endpoint, units, run ID and worst slack directly from the report. Compare those fields with Flip’s reply. A correct report and a wrong unit indicate an explanation failure. A stale run requires correcting context first. Keep both cases in the evaluation set.',
    ]
  ),
  paper(
    architecture,
    'portability',
    'One project across two operating systems',
    'Study why the same source tree can behave differently on Apple Silicon and Windows x64.',
    ['wsl', 'setup', 'flow'],
    'windows-setup',
    'Why did wrapping a path in braces once fail for a list argument?',
    'Tcl first reads the command arguments. The tool then interprets the masters argument as a list. The path needs to remain a single element through both steps.',
    [
      'Two execution environments',
      'On Mac the extension can start local engines directly. The Windows preview launches the bundled Linux tools through a dedicated WSL 2 distribution. The Windows editor still owns the project. Each file path handed to a Linux process must identify the same file from the Linux side.',
    ],
    [
      'A concrete translation',
      'A local drive maps into the Linux filesystem under the default WSL mount. A command argument may also contain a path embedded in a variable assignment. Converting the working directory alone will leave the deck or output pointing to an inaccessible location.',
      'D:/Course work/pwm → /mnt/d/Course work/pwm\nin_gds=D:/Course work/top.gds → in_gds=/mnt/d/Course work/top.gds',
    ],
    [
      'A failure that survived routing',
      'The Sky130 verification path uses OpenROAD to write a reference netlist for LVS. Its masters option takes a list. A space in the application name once split a library filename into separate elements. The flow now passes a one-element list. A routed GDS could exist even though this later comparison failed.',
    ],
    [
      'Plan a portability matrix',
      'Test a short path and one containing spaces on each target. Record tool detection, simulation, mapping, stream export and independent checks. Separate a real Windows installation test from an emulated Linux payload test. Emulation cannot verify Windows elevation, sign-in recovery or the Start menu.',
    ]
  ),
  paper(
    learning,
    'active-learning',
    'From watching a demo to testing a prediction',
    'Use active learning research to design a 45-minute investigation of priority and fairness.',
    ['active', 'physics', 'rtl'],
    'arbiter',
    'Why collect predictions before students run the design?',
    'The prediction exposes the rule a student currently believes. A correct waveform alone cannot distinguish a good mental model from a lucky guess.',
    [
      'What the evidence supports',
      'Freeman and colleagues synthesized 225 undergraduate STEM studies comparing active learning with conventional lectures. Their aggregate findings favored active participation on assessment and failure outcomes. A separate physics study by Deslauriers and colleagues compared instructional approaches in a particular course. Neither study evaluated Silicon Studio. The transferable idea is to give learners a decision to make, evidence to inspect and time to revise their reasoning.',
    ],
    [
      'Minutes 0–10 · Commit to a rule',
      'Give everyone the four-lane arbiter with its output hidden. Ask for the next grant under requests 0010, 1010 and 1001. Collect a one-sentence rule before discussion. A learner who thinks the highest numbered lane wins will explain the second case differently from a learner who expects round robin.',
    ],
    [
      'Minutes 10–30 · Find a counterexample',
      'In pairs, keep 1001 asserted across four clocks. One partner operates the bench and the other records the grant after each edge. Swap roles and run 1010. Compare the two traces with the original rule. Ask which input would distinguish fixed priority from a rotating policy in the fewest cycles.',
    ],
    [
      'Minutes 30–45 · Assess transfer',
      'Give the class an unfamiliar five-lane request and a history of earlier grants. Award separate credit for the chosen bit, the sampling edge and the explanation of why history matters or does not. Repeat a different example the following week. The delayed task tests a stronger claim than completing the original exercise.',
    ]
  ),
  paper(
    learning,
    'retrieval',
    'Can students redraw the waveform tomorrow?',
    'Build a delayed retrieval exercise around a four-bit Johnson counter.',
    ['recall', 'memory'],
    'counter',
    'Starting at 1111, what follows if the inverted high bit enters the low end?',
    '1110. The old high bit was one, so zero enters the low end while the remaining bits shift left.',
    [
      'Why delay the second run',
      'Karpicke and Blunt studied retrieval practice with science texts. Their results motivate asking students to reconstruct an explanation from memory. Applying that idea to timing diagrams is a teaching hypothesis. To evaluate it, compare predictions made without the tool before showing the waveform again.',
    ],
    [
      'Build the first trace',
      'Reset the four-bit Johnson counter and write the old most significant bit above each edge. Invert that bit, shift left and insert the result. Mark the edge that first produces 1111. Ask a partner to point out where the feedback value came from.',
      '0000 → 0001 → 0011 → 0111 → 1111\n1111 → 1110 → 1100 → 1000 → 0000',
    ],
    [
      'Remove the visual cue',
      'The next day, give students the state 0111 and ask for four subsequent states on paper. Then remove the inversion in the RTL and ask whether the reset state can ever change. Students who memorized the original trace may still draw a moving pattern. The altered circuit tests whether they can derive a new trace.',
    ],
    [
      'Score the explanation',
      'Give credit for the feedback source, inversion, direction and edge alignment separately. Reveal the simulator result only after collecting the answer. If several students shift correctly but sample one edge early, revisit register update semantics before introducing a wider circuit.',
    ]
  ),
  paper(
    learning,
    'assessment',
    'How to measure whether Studio helps',
    'A proposed classroom study separates faster setup, conceptual understanding and confidence.',
    ['active', 'recall'],
    'debug',
    'A group finishes ten minutes earlier. What can you conclude?',
    'It completed this task faster under these conditions. A separate assessment is needed to establish greater understanding or retention.',
    [
      'Choose one primary outcome',
      'Use the ability to diagnose an unseen timing violation one week later. Define a scoring rubric before teaching. A student must identify the failing endpoint, interpret the sign of slack, explain one plausible cause and propose a test. Record setup time and confidence separately.',
    ],
    [
      'Control prior experience',
      'Give a short baseline exercise on clocks and registers. Within similar preparation levels, assign groups to Studio or the course’s existing workflow. Hold the RTL, clock, test vectors, instructor contact time and permitted hints fixed. If tool access differs across machines, record that limitation.',
    ],
    [
      'Use a different transfer task',
      'Teach with PWM and assess with a serial transmitter. Remove tool branding from submitted explanations before grading. Have two graders independently mark a small common sample and discuss disagreements. Log installation failures and missing submissions instead of quietly excluding them.',
      'Rubric · 0 or 1 per item\nEndpoint identified   Slack interpreted\nCause justified       Experiment specified',
    ],
    [
      'Report uncertainty',
      'Publish group sizes, missing work, score distributions and the size of the observed difference. Distinguish a small pilot from a general claim. Keep student work private, follow the institution’s review and consent process, and offer equivalent access to materials. No student outcome data have been collected for this proposal.',
    ]
  ),
  paper(
    learning,
    'guided-ai',
    'Using Flip without giving away the answer',
    'Structure a lab in which the assistant supplies a competing hypothesis and the student owns the verdict.',
    ['flip', 'recall', 'rtl'],
    'flip-review',
    'What evidence would overturn the claim that a full FIFO always accepts a simultaneous push?',
    'Present a distinct incoming word on the full boundary, drain the queue and show that the new word never appears.',
    [
      'Start with a written contract',
      'Before opening Flip, write down when a FIFO accepts a push. State whether full is evaluated before or after a simultaneous pop. Sketch the expected output sequence. This gives the learner an independent claim against which to evaluate any generated suggestion.',
    ],
    [
      'Ask for discriminating evidence',
      'Request two short input sequences that distinguish competing policies. Avoid pasting an entire answer key. Check that each proposed sequence can reach the state it claims to test. A test beginning with an empty queue cannot immediately demonstrate a full-boundary error.',
      'Suggest a trace that distinguishes two FIFO admission rules.\nList the pre-edge state and inputs. Leave the outputs blank.',
    ],
    [
      'Audit the generated test',
      'Introduce a deliberate boundary error in a disposable copy. A useful bench must detect it and pass again after restoration. Record the first differing sample. If the assistant changes the specification to match the observed output, keep the original contract visible and explain the discrepancy.',
    ],
    [
      'Grade the reasoning',
      'Require the original prediction, assistant prompt, trace and final explanation. Give credit for rejecting an attractive but invalid test. An independent oral variation, such as simultaneous controls while empty, helps reveal whether the student can apply the reasoning unaided.',
    ]
  ),
  paper(
    access,
    'free-lab',
    'Which paid lab exercises can move to Studio?',
    'Map learning objectives to artifacts before replacing a licensed workstation.',
    ['amd', 'micro', 'setup', 'overview'],
    'install',
    'Can an ASIC GDS file satisfy an assignment that asks you to configure an FPGA board?',
    'No. An FPGA exercise needs the supported device flow, programming file and board. The same RTL can still be explored in Studio before that step.',
    [
      'Start with the deliverable',
      'A course may ask students to implement a truth table, explain an RTL trace, map a circuit, close a timing constraint or program a physical board. The first four can often be taught using the example libraries and open engines. The fifth depends on a particular device and its programming tools.',
    ],
    [
      'Translate one assignment',
      'For a counter exercise, retain the module interface, reset convention, test vectors and expected sequence. Replace a vendor waveform screenshot with a VCD and an annotated edge. For an implementation exercise, request mapped cells and timing under a named ASIC library. Avoid comparing FPGA lookup-table counts with ASIC standard-cell counts.',
      'Original requirement → portable evidence\nCorrect behavior → self-checking bench + trace\nTiming reasoning → clock constraint + critical path\nPhysical implementation → DEF + streamed layout',
    ],
    [
      'Know when to keep the paid seat',
      'Keep access for a vendor-specific memory primitive, proprietary IP, a required FPGA bitstream or a foundry-mandated signoff deck. A useful hybrid schedule reserves lab machines for those tasks and leaves portable simulation and troubleshooting available between sessions.',
    ],
    [
      'Run a migration pilot',
      'Ask two students to repeat one assignment using both environments. Compare the logical outputs cycle by cycle. Document unsupported language features, setup friction and any differences in rubric interpretation. Adopt the replacement only where it demonstrates the same learning objective.',
    ]
  ),
  paper(
    access,
    'budget',
    'What does a free lab actually cost?',
    'Work through a hypothetical twenty-seat budget, including renewals, free tiers and support time.',
    ['amd', 'micro', 'setup'],
    'windows-setup',
    'If every required FPGA device is supported by a free tier, what paid license savings can you claim?',
    'Zero on that baseline. Other differences such as home access or the ability to inspect source need their own evidence.',
    [
      'Separate price from avoided expense',
      'Silicon Studio charges no software subscription or per-seat fee. A public list price represents an alternative a department might buy. It becomes an avoided cost only if the department would otherwise purchase that license and Studio meets the assignment’s requirements. Check academic access and existing agreements first.',
    ],
    [
      'Do the arithmetic',
      'Microchip’s published brochure lists a node-locked Libero SoC Platinum license at $2,995 for the first year and $2,495 to renew. Twenty independently purchased seats would total $59,900 initially and $49,900 for one renewal at those prices. This is a list-price scenario for an FPGA suite. It is neither a university quote nor an estimate of ASIC signoff fees.',
      '20 × $2,995 = $59,900\n20 × $2,495 = $49,900\nStudio software fee for 20 seats = $0',
    ],
    [
      'Compare the right alternatives',
      'AMD lists annual and perpetual Vivado options and a free Basic tier. Microchip offers Silver. Count the specific paid seats genuinely needed after considering those options. A floating pool may serve several sections. Check which devices and features are covered before multiplying a price by enrollment.',
    ],
    [
      'Include labor and equipment',
      'If initial setup requires 30 minutes on each of twenty machines, budget ten staff-hours. Include storage, downloads, accessibility, loan machines and maintenance. Keep fabrication, boards and third-party IP separate. A transparent budget makes the case for open access stronger even when the incumbent license is donated.',
    ]
  ),
  paper(
    access,
    'course-plan',
    'A six-week route from gates to layout',
    'Organize a project portfolio that students can reproduce outside the campus lab.',
    ['setup', 'flow', 'rtl'],
    'project',
    'What should survive a move to a different lab computer?',
    'The source, bench, constraints, configuration, expected results and tool records. Absolute paths into a student’s home folder should be unnecessary.',
    [
      'Weeks 1 and 2 · Establish behavior',
      'Use the counter to teach state transitions. Require a predicted trace and a deliberate failure. Move to the ALU and ask students to explain why the same four-bit output can represent different signed values. Keep a one-page record of the original bug and the evidence that exposed it.',
    ],
    [
      'Weeks 3 and 4 · Introduce interfaces',
      'Pair an arbiter with a FIFO on paper. Define when a grant results in an accepted enqueue. A request can win while storage is full. Write an assertion or scoreboard for accepted transactions and demonstrate a case where counting grants alone overstates throughput.',
    ],
    [
      'Weeks 5 and 6 · Measure the cost',
      'Choose a PWM resolution from a written requirement. Synthesize two matching configurations, constrain both and route them on the same platform. Compare cell area, setup and hold. Ask students to present a case where the smaller circuit would fail the original application requirement.',
    ],
    [
      'A portfolio that can be checked',
      'Exchange project folders with a partner using a different path. Reproduce one simulation and one physical report. If the second machine lacks the engines, use the supplied result files for interpretation and separately schedule implementation access. Mark each artifact as generated locally, supplied or derived by hand.',
    ]
  ),
  paper(
    electrical,
    'noise-margin',
    'When is a voltage a one?',
    'Translate the logic symbols in an RTL waveform into voltage guarantees at a receiver.',
    ['levels', 'memory'],
    'signals',
    'A driver guarantees 2.7 V high and the receiver needs 2.0 V. What happens after a 0.8 V drop?',
    'The input falls to 1.9 V. The receiver no longer guarantees a high. That alone does not establish a low.',
    [
      'The interface is a contract',
      'A waveform viewer draws a clean step from zero to one. On a wire the voltage passes through intermediate values and can pick up disturbances. The receiving gate specifies regions where it guarantees a low or a high. Between those regions, predicting a binary output from the static specification alone is unjustified.',
    ],
    [
      'Budget the noise',
      'Suppose an illustrative driver guarantees a low no higher than 0.3 V and a high no lower than 2.7 V. Its receiver accepts a low through 0.8 V and a high starting at 2.0 V. The allowable upward disturbance on a low is 0.5 V. A high has 0.7 V of downward margin. These are classroom values, independent of the bundled cell libraries.',
      'Low margin  = VIL(max) − VOL(max) = 0.8 − 0.3 = 0.5 V\nHigh margin = VOH(min) − VIH(min) = 2.7 − 2.0 = 0.7 V',
    ],
    [
      'Connect this to a simulator',
      'In a disposable bench drive a control input to X for one cycle. Compare a logical AND with one input fixed low against an AND with that input high. The unknown can be masked or propagated. X represents uncertainty in the digital model. It does not specify a voltage, duration or probability.',
    ],
    [
      'Choose the right evidence',
      'Use a digital trace to explain which logical paths depend on the uncertain control. Use electrical specifications or an appropriate transistor model to establish actual voltage compatibility. A useful lab report states which of those questions it answered.',
    ]
  ),
  paper(
    electrical,
    'rc-delay',
    'How long does a wire take to charge?',
    'Derive a first-order delay and trace the same physical idea into extracted parasitics.',
    ['rc', 'rcx', 'sta'],
    'timing-json',
    'At a fixed threshold fraction, what happens if both resistance and capacitance double?',
    'The RC product grows by four, so this model predicts four times the crossing delay.',
    [
      'Start from current',
      'Approximate a driver and wire by a resistance R charging a grounded load C from zero. The resistor current is the difference between supply and output voltage divided by R. Capacitor current is C times the rate of change of voltage. Equating them explains why the output rises rapidly at first and slows as it approaches the supply.',
      'C dV/dt = (VDD − V)/R\nV(t) = VDD × (1 − exp(−t/RC))',
    ],
    [
      'Calculate the crossing',
      'With 2 kΩ and 20 fF the time constant is 40 ps. A half-supply crossing takes RC times ln 2, around 27.7 ps. Adding a second identical load in parallel gives 40 fF and about 55.5 ps. The calculation assumes an ideal voltage step, constant resistance and one lumped capacitor.',
    ],
    [
      'Why placement matters',
      'Physical routing splits the wire into segments with resistance and capacitance. Neighboring conductors introduce coupling. Loads can sit at different points along a tree. OpenRCX extracts a network from routed geometry. A single RC estimate is a useful direction check but cannot recover that topology.',
    ],
    [
      'A falsifiable comparison',
      'Pick the same driver and receiver in two routed runs. Record the load, input slew, wire delay and cell delay separately. Check whether a wider placement increased net delay. If the driver was resized or a buffer inserted, explain why the one-resistor prediction lost its original assumptions.',
    ]
  ),
  paper(
    electrical,
    'switching',
    'Where does switching energy go?',
    'Use a charging experiment to distinguish energy per transition, average power and operating frequency.',
    ['power', 'rc'],
    'pwm',
    'If frequency doubles while voltage, activity per cycle and capacitance remain fixed, what happens to switching energy per cycle?',
    'It stays constant. Twice as many cycles per second double the modeled dynamic power.',
    [
      'Follow one charge cycle',
      'Charging a capacitor from zero to V draws charge CV. At constant supply voltage, the supply delivers CV² of energy. Half ends up stored in the capacitor and half dissipates in the ideal resistive path. Discharging dissipates the stored half. A complete charge and discharge therefore costs CV² in this model.',
    ],
    [
      'Define activity before multiplying',
      'Here α counts average zero-to-one transitions per clock cycle. Take α = 0.25, C = 20 fF, V = 1 V and f = 100 MHz. This node contributes 0.5 µW of modeled switching power. Counting both edge directions without adjusting the formula would double the estimate.',
      'P = α C V² f\n0.25 × 20 × 10⁻¹⁵ × 1² × 100 × 10⁶ = 0.5 µW',
    ],
    [
      'The duty-cycle trap',
      'In steady PWM a nonzero threshold below the period typically gives one rising edge per period. Changing from one-quarter to three-quarter duty changes high time while the rising-edge count can remain identical. A counter inside the same circuit switches on a different schedule. Do not infer whole-chip activity from the output alone.',
    ],
    [
      'Test the model',
      'Count rising edges in equal trace windows after reset. Compare threshold zero with two nonzero settings. Record which signals you counted. A power estimate also depends on internal nodes, clock distribution, leakage, short-circuit current and the chosen cell models. The equation here isolates one mechanism.',
    ]
  ),
  paper(
    electrical,
    'setup-hold',
    'Why a slower clock can still fail',
    'Work through maximum and minimum delay using one pair of registers and a delayed capture clock.',
    ['memory', 'sta'],
    'cts',
    'A hold path misses by 30 ps. Does adding 1 ns to the clock period fix it?',
    'For the same-edge check shown here, the period drops out of the inequality. Examine the minimum data delay and relative clock arrivals.',
    [
      'Draw both sampling edges',
      'Take the launch clock arrival as time zero. Define positive skew as capture arriving later. For setup, data launched now must arrive before the next capture edge minus setup time. For hold, replacement data must stay away until the current capture edge plus hold time. The launch-to-output delay belongs in the data path in both calculations.',
    ],
    [
      'Compute setup',
      'Let the period be 2 ns and skew be +0.10 ns. The slow launch delay is 0.16 ns, the maximum logic and wire delay is 1.70 ns and setup time is 0.12 ns. Ignoring uncertainty, data arrives at 1.86 ns against a 1.98 ns requirement. The design has 0.12 ns of setup margin.',
      'setup slack = T + skew − setup − tCQ(max) − data(max)\n            = 2 + 0.10 − 0.12 − 0.16 − 1.70',
    ],
    [
      'Compute hold',
      'Use a fast launch delay of 0.06 ns, minimum data delay of 0.05 ns and hold requirement of 0.04 ns. New data arrives at 0.11 ns but must wait until 0.14 ns. The same positive skew that helped setup leaves a 0.03 ns hold violation.',
      'hold slack = tCQ(min) + data(min) − skew − hold\n           = 0.06 + 0.05 − 0.10 − 0.04',
    ],
    [
      'Investigate a repair',
      'An additional 0.05 ns of minimum path delay would leave +0.02 ns hold margin if everything else stayed fixed. A real buffer can change both maximum delay and load. Recheck both reports at the relevant corners. These simple equations omit clock uncertainty and path-specific exceptions.',
    ]
  ),
  paper(
    electrical,
    'synchronization',
    'Why a clean waveform can hide metastability',
    'Explore an asynchronous input, the limits of digital simulation and a protocol for short pulses.',
    ['sync', 'memory'],
    'reset',
    'Can a two-register level synchronizer guarantee capture of a 2 ns pulse with a 10 ns destination period?',
    'No. The pulse can start and finish between sampling edges. Capture requires a suitable pulse-width guarantee or transfer protocol.',
    [
      'The sampling aperture',
      'A button, external interrupt or second clock domain can change near a destination edge. A register may then take longer than expected to settle. The simulator chooses a discrete event order and models digital values. An ordinary clean trace cannot determine the analog resolution time or failure probability of a physical register.',
    ],
    [
      'What a second stage buys',
      'For a single slowly changing level, the first destination register samples the input and a second samples the first on a later edge. The interval gives the first register time to resolve. Additional resolution time reduces risk but cannot guarantee a finite worst-case settling time. Use the final stage as the synchronized signal.',
    ],
    [
      'Run a phase experiment',
      'Imagine rising edges at 0, 10 and 20 ns. A pulse from 3 to 5 ns is invisible at those edges. Slide it to 9 through 11 ns and the ideal sampler sees it. This demonstrates missed events through sampling alone. It is possible even in a model without metastability.',
    ],
    [
      'Transfer meaning as well as bits',
      'Synchronizing each bit of a changing bus independently can combine pieces of different words. For a low-rate event, explore holding a request until an acknowledgment returns. For a stream, study a properly designed dual-clock FIFO. Studio’s generated synchronous FIFO uses one clock and cannot serve as that crossing unchanged.',
    ]
  ),
  paper(
    chip,
    'carry',
    'What makes a wide adder slow?',
    'Compare a ripple path with a precomputed carry choice and test whether synthesis keeps your structure.',
    ['trade', 'rtl', 'sta'],
    'alu',
    'Why might doubling an adder’s width produce less than twice the measured delay?',
    'The mapped implementation may restructure carry logic. Fixed launch and setup costs, cell sizing and routing also contribute.',
    [
      'Locate the dependency',
      'At bit i the outgoing carry is true if the bit pair generates a carry, or if the pair propagates an incoming one. The sum uses that same incoming carry. A ripple implementation makes each high-order bit wait for the lower-order carry chain.',
      'gᵢ = aᵢ AND bᵢ\npᵢ = aᵢ XOR bᵢ\ncᵢ₊₁ = gᵢ OR (pᵢ AND cᵢ)',
    ],
    [
      'Choose a revealing vector',
      'Add one to 01111111. The low bit generates a carry and each following one propagates it into the high bit. RTL simulation can verify the result 10000000. A zero-delay addition in the source tells you little about how many physical gates the signal crosses.',
    ],
    [
      'Buy time with duplicated work',
      'Split an eight-bit addition into halves. Compute the upper result twice, once for each possible incoming carry. The lower carry chooses the candidate using multiplexers. Parallel work can shorten the serial dependency at a cost in cells and switching. A late select or long route can erase that advantage.',
    ],
    [
      'Inspect the mapped result',
      'Register both variants at identical boundaries and use the same clock and library. Check equivalence for the full result including carry. Compare cell count, worst path endpoints and stage increments. If the mapper produces nearly identical netlists, report that convergence before interpreting the RTL labels.',
    ]
  ),
  paper(
    chip,
    'pipeline',
    'Is the faster circuit the one that finishes first?',
    'Separate latency, initiation interval and clock frequency with a worked pipeline comparison.',
    ['trade', 'sta'],
    'timing',
    'A three-stage pipeline accepts one input every 2 ns. How long does a batch of ten take from first launch to last result?',
    'Under the stated model it takes (3 + 10 − 1) × 2 ns = 24 ns, assuming no stalls.',
    [
      'Define the service contract',
      'A single-stage circuit with period 8 ns accepts one independent input each cycle and returns it after one cycle. A three-stage alternative with period 3 ns also accepts one input per cycle. Its first result takes 9 ns. If the task consists of exactly one input, the original wins.',
    ],
    [
      'Count completed transactions',
      'For 100 independent inputs the original takes 800 ns. The pipeline fills in three cycles and then completes the remaining 99 results in 99 cycles. Its final result arrives at 306 ns. This is a calculation under ideal conditions. No routed frequency measurement is implied.',
      'batch time = [latency cycles + (N − 1) × initiation interval] × period',
    ],
    [
      'Carry control through the stages',
      'Delay valid bits and operation selectors alongside the associated data. If a downstream unit stalls, specify which registers hold and how upstream acceptance stops. Otherwise a correct arithmetic value can be paired with the wrong transaction.',
    ],
    [
      'Test ordering independently of cycle count',
      'Assign each accepted transaction an ID in the bench. Queue its expected result, compare at each valid output and assert the queue drains. Reset during a partial batch and define which outstanding transactions should survive. A fixed three-cycle comparison is valid only if the pipeline always advances.',
    ]
  ),
  paper(
    chip,
    'density',
    'When a smaller floorplan creates longer routes',
    'Estimate a core area, then identify the measurements that can disprove a compactness argument.',
    ['physical', 'rcx', 'data'],
    'scenarios',
    'If the target utilization doubles at fixed cell area, what happens to the ideal square side length?',
    'The ideal area halves and the side scales by 1/√2, about 0.707. Row snapping and margins change the realized dimensions.',
    [
      'Make the first estimate',
      'Start with the measured six-bit PWM mapped area of 90.440 µm². Ignoring later cells and rounding, a 30% utilization target suggests 301.47 µm² of core. A 55% target suggests 164.44 µm². Square sides would be about 17.36 and 12.82 µm. These are planning estimates derived from the measured input.',
      'Acore ≈ Acells / utilization\nside ≈ √Acore',
    ],
    [
      'Explain a possible reversal',
      'Closer cells can reduce straight-line distances. But pins compete for tracks, power rails occupy space and routing rules limit legal crossings. A busy channel can force detours. Buffers inserted to repair timing require legal placement sites and add connections. Total routed length can therefore move in either direction.',
    ],
    [
      'Design the comparison',
      'Start from a single synthesis run. Change utilization alone and keep aspect ratio, pin policy, target clock, platform and thread count fixed. Save congestion maps before detailed routing. Compare wire length, via count, maximum and minimum slack and rule markers afterward.',
    ],
    [
      'Read a failed scenario',
      'If the compact case never routes, report the stage and its first blocking condition. A missing final length is missing data. Assigning it zero would make the broken case look artificially efficient. If both succeed, inspect whether the same paths remain critical.',
    ]
  ),
  paper(
    chip,
    'signoff',
    'What does a clean layout prove?',
    'Follow the evidence from a logical comparison to geometric checks and extracted connectivity.',
    ['flow', 'physical', 'setup'],
    'handoff',
    'Why can a layout pass a spacing check and fail connectivity?',
    'A legal gap can separate two shapes that should touch. Each shape can satisfy spacing rules while the intended net remains open.',
    [
      'Separate the questions',
      'Simulation checks selected input histories. Equivalence compares implementations under modeled assumptions. Static timing checks constrained paths. Design rule checking tests geometry against a deck. Layout versus schematic compares extracted connectivity with a reference. Each conclusion depends on a different input and can fail independently.',
    ],
    [
      'Follow one missing connection',
      'Imagine two metal layers crossing with a required via absent. The RTL and mapped netlist can still agree. A geometry deck might accept the crossing because the shapes on separate layers are legal. Extraction may split the intended net and produce an LVS mismatch. Locate both fragments before adjusting geometry.',
    ],
    [
      'Distinguish an error from a mismatch',
      'If the reference netlist could not be written, the comparison never had two valid inputs. Check the write-cdl log and platform cell definitions. A tool error gives no verdict about connectivity. Fix the missing input and rerun before interpreting any comparison count.',
    ],
    [
      'Read the actual scope',
      'Studio’s example Nangate45 bundle offers a KLayout DRC deck. The Sky130 HD setup also offers an LVS comparison. Report an unavailable deck as unavailable. A clean classroom example establishes the result for that configuration. A fabrication decision requires the target process, corners and acceptance checks.',
    ]
  ),
  paper(
    experiments,
    'alu-enumeration',
    'Why carry and borrow both occurred 120 times',
    'A four-bit ALU sweep over all 1,024 binary operand and operation combinations.',
    ['lab', 'rtl'],
    'alu',
    'At five bits, how many ordered unsigned operand pairs produce borrow?',
    'There are 32 × 31 unequal ordered pairs. Half have a smaller first operand, giving 496 borrows.',
    [
      'Hypothesis',
      'For uniformly enumerated four-bit operands, addition carry and subtraction borrow should occur equally often. The two events have different definitions. Carry means the mathematical sum exceeds 15. Borrow means the first unsigned operand is smaller than the second.',
    ],
    [
      'Procedure',
      'Generate the registered ALU at width four. In alu_lab.sv loop over four opcodes and the sixteen values of each operand. Compute a reference with integer arithmetic and compare its low four bits with the registered result at the next falling edge. Independently check whether the reference lies outside 0 through 15.',
    ],
    [
      'Observed result',
      'Icarus Verilog 13.0 completed every comparison. Additions and subtractions each raised the flag on 120 of 256 pairs. XOR and unsigned less-than each raised it zero times. For a fixed first operand a, exactly a choices of the second operand cause carry. Summing a from zero through fifteen gives 120.',
      'Addition       120 / 256\nSubtraction    120 / 256\nXOR              0 / 256\nLess than        0 / 256',
    ],
    [
      'Interpretation',
      'Borrow occurs on one orientation of each unequal pair. Remove the sixteen equal pairs from 256 and divide by two. The shared count is a combinatorial symmetry. A single pair can still distinguish the flags. Try 15 and 1. The experiment covers binary inputs after reset and excludes unknown states, signed overflow and physical delays.',
    ]
  ),
  paper(
    experiments,
    'grant-distribution',
    'Why lane zero won eight times',
    'Enumerate every four-lane request and compare the distribution of grants with the contract.',
    ['lab', 'rtl'],
    'arbiter',
    'How many patterns grant lane two in a five-lane version?',
    'Lanes zero and one must be low and lane two high. The two higher lanes are unconstrained, so four patterns grant lane two.',
    [
      'Question',
      'If each lane appears in eight of the sixteen binary request vectors, should all four lanes win equally often? Equal demand can coexist with unequal service. The design chooses the lowest active bit and stores that one-hot result for the following observation.',
    ],
    [
      'Independent reference',
      'The template isolates a bit arithmetically. The companion arbiter_lab.sv scans from high to low and overwrites a candidate whenever it sees a request. This leaves the lowest active index. The bench checks the registered grant on each falling edge, including the idle vector, before counting a win.',
    ],
    [
      'Observed distribution',
      'Icarus Verilog 13.0 reported eight, four, two and one wins in ascending lane order. One vector was idle. Lane zero wins whenever asserted, regardless of the other three bits. Lane three wins only on 1000. The count totals fifteen because the all-zero case has no winner.',
      'lane 0    ████████  8\nlane 1    ████      4\nlane 2    ██        2\nlane 3    █         1',
    ],
    [
      'Limits and follow-up',
      'The sweep assigns equal weight to patterns. A workload with correlated requests can give a completely different distribution. To test bounded waiting, hold a high-priority request and a lower-priority request together. Record consecutive losses. Correct fixed priority contains no guarantee of eventual service for the losing lane.',
    ]
  ),
  paper(
    experiments,
    'fifo-matrix',
    'A queue with twenty boundary cases',
    'Exercise five occupancies and every push/pop combination, then drain the queue to check order.',
    ['lab', 'rtl'],
    'fifo',
    'If the queue begins full and receives both controls, which item should appear last when drained?',
    'The last original item, word four in this bench. The attempted incoming nine was rejected.',
    [
      'Why flags alone are insufficient',
      'A full FIFO can drop the oldest word, overwrite the newest word or reject a push. All three behaviors could leave full asserted. Checking occupancy alone cannot distinguish them. We chose distinct initial words and a sentinel input so that the drained data also tests the admission policy.',
    ],
    [
      'Procedure',
      'The four-entry FIFO starts from reset for each case. Fill it with ascending words from one to its target occupancy, apply one combination of push and pop with incoming word nine, then drain. The bench checks full, empty, the expected sequence and the end of the drain. Run fifo_lab.sv with the paired module.',
    ],
    [
      'Observed matrix',
      'All twenty cases passed under Icarus Verilog 13.0. The table shows the occupancy after the control edge. Inside the queue’s capacity, simultaneous transfers keep occupancy constant. At either boundary one operation is refused because the pre-edge flags determine permission.',
      'Before    Idle    Pop    Push    Both\n0            0      0       1       1\n1            1      0       2       1\n2            2      1       3       2\n3            3      2       4       3\n4            4      3       4       3',
    ],
    [
      'What remains untested',
      'Each case starts with the same pointer alignment. The experiment leaves many longer histories unexplored. Repeat after several alternating transfers to offset the head and tail. A second design could accept a push when a full queue also pops, but the reference model and the promised interface must change together.',
    ]
  ),
  paper(
    experiments,
    'serial-capture',
    'Can a second load corrupt a word?',
    'Transmit every four-bit word while presenting its complement during busy cycles.',
    ['lab', 'rtl'],
    'serializer',
    'Why would counting ones alone miss a reversed bit order?',
    'Reversal preserves the number of ones. Compare each bit at its expected sample time.',
    [
      'A hostile input pattern',
      'A transmitter should finish the accepted word even when the producer changes the input bus. We keep load high after acceptance and replace the data with its bitwise complement. Every replacement bit differs, making accidental reloads easier to expose.',
    ],
    [
      'Sampling protocol',
      'The bench starts with synchronous reset. For every word from zero through fifteen it checks busy and the outgoing bit at four consecutive falling edges. Sample zero corresponds to the load edge. Each expected bit is read from the original integer. A fifth sample verifies that the transmitter reached idle despite load remaining asserted through the last busy edge.',
    ],
    [
      'Observed result',
      'All 64 bit comparisons passed on Icarus Verilog 13.0. Thirty-two samples were high. That total follows from each of four positions being one in eight words. The per-bit comparisons establish ordering for this stimulus. The total provides a separate arithmetic sanity check.',
      'Input 1101\nSample        0  1  2  3  4\nExpected bit  1  0  1  1  –\nBusy          1  1  1  1  0',
    ],
    [
      'Next experiment',
      'Repeat at width five and assert reset after the second bit. Decide whether the interrupted transaction should be discarded or retried before writing the oracle. The four-bit enumeration does not cover reset during transfer, a different width or the behavior of an external receiver.',
    ]
  ),
  ...studies.map((s, i) => ({
    ...s,
    track: experiments,
    kind: 'Measurement',
    references: i
      ? [citations.time, citations.rust, citations.bench]
      : [citations.pwm, citations.data, citations.flow],
    practice: i ? 'timing-json' : 'pwm',
    question: i
      ? 'Would a faster histogram reduce routing time?'
      : 'Does a six-bit PWM preserve the eight-bit pulse frequency at the same clock?',
    answer: i
      ? 'The histogram consumes report data after the engine runs. Its benchmark measures chart computation only.'
      : 'The period shrinks from 256 to 64 clocks, so repetition frequency rises by a factor of four.',
  })),
];
export const tracks = [flipTrack, architecture, learning, access, electrical, chip, experiments];
export const library: Guide = {
  slug: 'research',
  title: 'Research library',
  group: 'Research',
  summary:
    'Explore how Studio works, connect electrical theory to real circuits and repeat the experiments behind the results.',
  topics: tracks.map((track) => ({
    title: track,
    body: papers
      .filter((p) => p.track === track)
      .map((p) => p.title)
      .join(' · '),
  })),
};
