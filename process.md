# How Silicon Studio works

Silicon Studio is a fork of VS Code 1.141 that turns the editor into a digital chip design environment. You write Verilog,
and the app takes it through lint, simulation, synthesis, equivalence checking, place and route, signoff analysis,
physical verification and export, ending with a GDSII/OASIS layout. Every step runs real open-source EDA tools on your Mac,
and the whole flow is driven from a GUI (the **cockpit**) instead of terminal commands.

This document explains what happens at every step, which tool does the work, which files come out, and how the pieces
fit together. The 4-bit **Johnson counter** in [`johnson-counter/`](johnson-counter) is used as the running example; every number below
comes from a real run of it on this Mac (Apple M2 Max). How to install everything on another Mac is in
[process-setup.md](process-setup.md).

---

## Contents

1. [The big picture](#1-the-big-picture)
2. [The tool stack](#2-the-tool-stack)
3. [Folders and files](#3-folders-and-files)
4. [The project file, silicon.json](#4-the-project-file-siliconjson)
5. [Runs: snapshots, provenance, staleness](#5-runs-snapshots-provenance-staleness)
6. [The cockpit (GUI)](#6-the-cockpit-gui)
7. [The flow, step by step, on the Johnson counter](#7-the-flow-step-by-step-on-the-johnson-counter)
8. [The GUI shells: DC Shell, ICC2 Shell, PrimeTime](#8-the-gui-shells-dc-shell-icc2-shell-primetime)
9. [Schematics](#9-schematics)
10. [OpenROAD-flow-scripts as the implementation engine](#10-openroad-flow-scripts-as-the-implementation-engine)
11. [Physical verification: KLayout, Magic and Netgen](#11-physical-verification-klayout-magic-and-netgen)
12. [Tests](#12-tests)
13. [What it does not do](#13-what-it-does-not-do)

---

## 1. The big picture

```
                    ┌──────────────────────────── Silicon Studio (VS Code fork, Electron) ─────────────────────────────┐
                    │                                                                                                    │
   you ──clicks──▶  │  Cockpit webview (media/cockpit.js)      Flow / Run History / Hierarchy trees (src/views.ts)       │
                    │        │ postMessage (src/cockpitProtocol.ts)              │                                       │
                    │        ▼                                                    ▼                                       │
                    │  src/cockpit.ts ──▶ VS Code commands (src/extension.ts) ──▶ job queue (one job at a time)          │
                    │        │                                                    │                                       │
                    │        │ persistent shell sessions                          ▼                                       │
                    │        │ (src/shellSession.ts)              src/flows.ts: lint · sim · synth · equiv · pnr · verify │
                    │        ▼                                                    │                                       │
                    │  dc_shell / icc2_shell / pt_shell (shells/*.tcl)            │  src/engine.ts: tool discovery,       │
                    │                                                             │  process execution, run store          │
                    └─────────────────────────────────────────────────────────────┼───────────────────────────────────────┘
                                                                                  ▼
            Yosys+ABC · Icarus Verilog · Verilator · OpenROAD (OpenSTA, OpenRCX, PDNSim) · OpenROAD-flow-scripts ·
            KLayout (Python module + batch binary) · Magic · Netgen        ─── each run in .silicon/runs/<run-id>/ ───
```

- **The extension** (`silicon-studio/extensions/silicon-studio`) contains all the chip-design logic. It is a normal VS Code
  extension, built into the app. Everything else in `silicon-studio/` is VS Code itself, with branding and a few build
  changes.
- **A job** is one run of one step (for example "synthesis"). Jobs go through a queue and run one at a time, in the
  background, so the UI never freezes. Every job writes a self-contained run folder.
- **Tools run without a shell.** Arguments are passed directly to the executable, so file names can never be interpreted
  as commands. Each tool runs in a snapshot copy of your files, with a timeout, and can be cancelled.
- **The cockpit** is one webview window with tabs. Its buttons call the same commands the menus and the Command Palette
  use, and its forms edit `silicon.json`. The DC/ICC2/PrimeTime shells run as hidden processes that the cockpit talks to.

### The product

Silicon Studio is packaged as its own app, not as VS Code with an extension: its own name, bundle id
(`dev.siliconstudio.app`), icon and empty-editor watermark; it opens into the cockpit and the Silicon Studio side bar;
only the built-ins a chip designer needs are packaged (`build/lib/extensions.ts` `siliconStudioExtensions`: Git, JSON,
Markdown, YAML/XML/INI, Makefile, shell, Python and C++ editing, diff, search, terminal, image preview, themes); the AI chat view
stays (a local model provider is planned to plug into it); the welcome page, tips and extension recommendations are off by
default (the extension's `configurationDefaults`). The editor, terminal, Git, search and settings are VS Code's, unchanged.

---

## 2. The tool stack

| Job | Tool | How Silicon Studio uses it |
| --- | --- | --- |
| Lint | **Verilator** `--lint-only -Wall` (else Icarus), then a **Yosys** elaboration | Problems panel with file/line/column; elaborated hierarchy for the Design Hierarchy view |
| Simulation | **Icarus Verilog** (`iverilog -g2012` + `vvp`) | Console output, PASS/FAIL against a golden output file, VCD waveform viewer |
| Synthesis | **Yosys + ABC** | ORFS-style script: generic synthesis, adder/latch/flip-flop mapping (`dfflibmap`), ABC technology mapping with the clock period as delay target, tie cells, buffers |
| Logic optimization & technology mapping | **ABC** (inside Yosys) | Optimizes the Boolean network and maps it onto the platform's standard cells; the *ABC goal* option picks timing (delay target = SDC clock) or area |
| Equivalence | **Yosys** `equiv_*` induction + bounded `sat` miter | Proves the gate-level netlist equals the RTL |
| Implementation | **OpenROAD** (built-in stage scripts adapted from ORFS) **or OpenROAD-flow-scripts** itself | Floorplan → power grid → placement → clock tree → routing → finish |
| Static timing | **OpenSTA** (inside OpenROAD) | Setup/hold slack, TNS, fmax, clock skew, at every stage and at signoff on extracted parasitics |
| Parasitic extraction | **OpenRCX** (inside OpenROAD) | SPEF from the routed design; signoff timing and power use it |
| Power | **OpenSTA** power | Vectorless power, and power with the switching activity of your simulation (VCD) |
| IR drop / electromigration | **PDNSim** (`analyze_power_grid`, inside OpenROAD) | Worst/average IR drop on VDD and ground bounce on VSS, EM current summary, IR-drop map |
| Layout inspection | **Layout Viewer** (in-app), **OpenROAD GUI** | Layers, zoom, nets, selection → netlist; the full Qt layout browser |
| GDSII / OASIS | **KLayout** Python module (`flow/def2gds.py`) | Merges the routed DEF with the cell GDS into `6_final.gds` and `6_final.oas` |
| DRC | **KLayout** platform decks (`.lydrc`), **Magic** (sky130) | Violations per rule, marker databases |
| LVS | **KLayout** LVS deck (sky130hd), **Magic extraction + Netgen** (sky130) | Layout vs. the routed netlist |
| Antenna | **OpenROAD** `check_antennas` | After routing |
| Repeatable flows | run store, Tcl/Python scripts, **ORFS**, **Docker** | Snapshots, manifests, reproduction, handoff bundle; ORFS locally or in the `openroad/orfs` image |

Which engine each job will use is shown by **Silicon Studio: Show Engine Status** and on the cockpit's Overview tab.
Tools are found on `PATH`, in `~/.silicon-studio/tools/bin`, in the app bundle, or at the path in the matching
`siliconStudio.tools.*Path` setting. If native Yosys is missing, a bundled WebAssembly Yosys runs synthesis.

---

## 3. Folders and files

```
nithishprojj/
├── silicon-studio/                    the VS Code fork (source; ships as a dedicated app, see "The product" below)
│   ├── extensions/silicon-studio/     ← all Silicon Studio logic
│   │   ├── src/                       TypeScript (compiled to out/)
│   │   │   ├── extension.ts           activation, commands, job queue, Problems panel
│   │   │   ├── flows.ts               lint, simulate, synthesize, equivalence, place & route, verify
│   │   │   ├── engine.ts              tool discovery, process execution, run store (snapshots, manifests)
│   │   │   ├── project.ts             silicon.json model and validation
│   │   │   ├── physicalSynth.ts       platform loading and the Yosys mapping script
│   │   │   ├── orfs.ts                OpenROAD-flow-scripts config.mk, make command, result import
│   │   │   ├── cockpit.ts             the cockpit controller (state, actions, shell sessions)
│   │   │   ├── cockpitProtocol.ts     messages between the cockpit page and the extension
│   │   │   ├── shellSession.ts        persistent dc/icc2/pt shell processes
│   │   │   ├── schematic.ts, liberty.ts   schematic rendering and standard-cell classification
│   │   │   ├── panels.ts              waveform, schematic, layout and report panels
│   │   │   ├── views.ts               Flow, Run History and Design Hierarchy trees
│   │   │   ├── diagnostics.ts         tool log parsers
│   │   │   └── bundle.ts              handoff bundle export
│   │   ├── media/                     webview pages: cockpit, waveform, schematic, layout (+ codicons)
│   │   ├── flow/                      OpenROAD stage scripts: floorplan.tcl pdn.tcl place.tcl cts.tcl route.tcl finish.tcl,
│   │   │                              common.tcl, export_layout.tcl, def2gds.py
│   │   ├── shells/                    dc_shell.tcl icc2_shell.tcl pt_shell.tcl common.tcl
│   │   ├── platforms/nangate45, sky130hd   PDK platforms (LEF, Liberty, GDS, PDN, RC, DRC/LVS decks)
│   │   ├── templates/johnson, pwm     "New Project…" templates
│   │   ├── schemas/silicon.schema.json    completion and validation for silicon.json
│   │   └── test/                      self-checks against the real tools
│   └── scripts/silicon-studio.sh, setup-eda-tools.sh
├── johnson-counter/                   the example project (your Verilog)
├── .tools/                            this Mac's toolchain: node24, openroad, source checkouts
├── VSCode-darwin-arm64/Silicon Studio.app   the packaged app
└── dist/Silicon-Studio-<version>-arm64.dmg
```

Per-user tools live in `~/.silicon-studio/tools/` (`bin/klayout`, `bin/magic`, `bin/netgen`, `pyenv/`,
`OpenROAD-flow-scripts/`) and the sky130 PDK in `~/.silicon-studio/pdks/sky130A`.

---

## 4. The project file, silicon.json

A folder is a Silicon Studio project when it contains `silicon.json`. The Johnson counter's:

```json
{
	"name": "johnson_counter",
	"top": "johnson_counter",
	"sources": ["rtl"],
	"testbench": {
		"sources": ["tb/johnson_counter_tb.v"],
		"top": "johnson_counter_tb",
		"timeoutSeconds": 60,
		"expectedOutput": "tb/johnson_counter.expected"
	},
	"lint": { "engine": "auto" },
	"synthesis": { "flatten": true, "abc": true, "abcGoal": "timing" },
	"constraints": ["constraints/johnson_counter.sdc"],
	"physical": {
		"platform": "nangate45",
		"utilization": 30, "aspectRatio": 1, "coreMargin": 2,
		"scenarios": [
			{ "name": "util30-square", "utilization": 30, "aspectRatio": 1 },
			{ "name": "util50-wide", "utilization": 50, "aspectRatio": 0.5,
			  "pinConstraints": [{ "side": "left", "pins": ["clk", "rst"] }, { "side": "right", "pins": ["q[0]", "q[1]", "q[2]", "q[3]"] }] }
		]
	},
	"verification": { "drc": true, "lvs": true, "engine": "auto" }
}
```

| Section | Meaning |
| --- | --- |
| `top`, `sources`, `includeDirs`, `defines`, `parameters` | The design: top module, RTL files or folders, include path, `` `define``s, parameter overrides |
| `testbench` | Testbench files and top; `timeoutSeconds`; `plusargs`; **`expectedOutput`**: a golden file of the lines the testbench must print |
| `lint` | `engine` (auto/verilator/iverilog/yosys) and per-code severity overrides |
| `synthesis` | `flatten`, `abc`, **`abcGoal`** (`timing`/`area`), `liberty` (only without a platform), `extraCommands` (allow-listed Yosys passes) |
| `constraints` | SDC files (clock, I/O delays); the first `create_clock -period` is also ABC's delay target |
| `physical` | `platform` (nangate45 / sky130hd), floorplan (`utilization`, `aspectRatio`, `coreMargin` or fixed `dieArea`/`coreArea`), `placeDensity`, `pinConstraints`, `blockages`, `minRoutingLayer`/`maxRoutingLayer`, `ctsBuffer`, `scenarios` + `activeScenario`, **`engine`** (`builtin`/`orfs`), **`vcdPower`**, **`vcdScope`**, **`irDrop`** |
| `verification` | `drc`, `lvs`, `engine` (`auto`/`klayout`/`magic`) |

You rarely edit it by hand: the cockpit's forms write it, and the editor offers completion and validation from
`schemas/silicon.schema.json`. Before a job starts, `validateProject` checks the configuration and stops with a clear
message (missing file, bad scenario, unsafe file name…). When the cockpit saves a form, it refuses changes that would
introduce a new error.

---

## 5. Runs: snapshots, provenance, staleness

Every job creates `.silicon/runs/<timestamp>-<kind>-<random>/` in the project:

```
.silicon/runs/20261020T155806-pnr-fb51/
├── run.json        status, one-line summary, metrics, tool versions, command lines, durations, input/output SHA-256s
├── inputs/         an immutable copy of every file the job reads (RTL, testbench, SDC, silicon.json, platform files,
│                   the netlist it starts from, the simulation VCD for activity-based power, …)
├── outputs/        everything the tools wrote
└── logs/           one log per tool invocation (+ diagnostics.json)
```

- **Snapshot first.** Inputs are copied and hashed *before* any tool starts, and tools only see the copy. Editing a file
  while a job runs cannot corrupt it.
- **Status is the engineering result, not the exit code.** A run is `passed`, `failed`, `inconclusive`, `error` or
  `cancelled`, with a one-line summary (e.g. *"GDSII written · 0 DRC · setup slack 7.824 ns · fmax 460 MHz"*).
- **Stale results.** When a source, a constraint, or a relevant setting changes after a run, the run is marked
  **stale** (Flow view, Run History, cockpit cards). Place and route is stale when its netlist was re-synthesized or
  the floorplan settings changed; verification is stale when a newer layout exists.
- **Reproduce.** *Reproduce Run* re-executes a run from its own snapshot and compares every output byte for byte
  (dates and runtimes excluded).
- **Compare Runs** shows two runs side by side (cells, area, timing, input changes).
- **Export Handoff Bundle** zips sources, netlist, GDSII/OASIS, DEF, SPEF, reports and manifests with a SHA-256
  `manifest.json` into `exports/`.

---

## 6. The cockpit (GUI)

Open it with the **dashboard** button at the top of the Silicon Studio Flow view, **Silicon Studio: Open Cockpit**, the
Silicon Studio item in the status bar, or the dashboard button in the title bar of any Verilog file. It also opens by
itself when a project folder is opened (setting `siliconStudio.cockpit.openOnStartup`).

![The cockpit's Overview tab after Run Full Flow on the Johnson counter](docs/images/cockpit-overview.png)

The header shows the project, the top module and platform, the running job (with **Cancel**) and **Run Full Flow**.
The tabs:

| Tab | What you do there |
| --- | --- |
| **Overview** | The whole flow as cards (Lint, Simulation, Synthesis, Equivalence, Floorplan, Power grid, Placement, Clock tree, Routing, Signoff, Physical verification, Export), each with status, headline, age, stale badge and a Run button. Engine status. A live log of the running job. |
| **Simulation** | Testbench top, timeout, plusargs and golden-file settings; **Run Lint**, **Run Simulation**, **Open Waveform**; the testbench's console output with the verdict and the golden comparison (first differing line highlighted); **Use Current Output as Expected**. |
| **Synthesis** | Top module, platform (or a generic Liberty file), flatten, ABC mapping on/off, ABC goal (timing/area), clock period (edits the SDC), parameters, defines, extra Yosys passes; **Synthesize**, **Check Equivalence**; cells/area cards, the cell-type table; buttons for the gate-level, logic and RTL schematics, the netlist and the full report. |
| **Shells** | DC Shell, ICC2 Shell and PrimeTime as GUI sessions — command buttons with option fields and a live preview of the exact Tcl command, a transcript of results, a command line for anything else, **Save as Script**. See [section 8](#8-the-gui-shells-dc-shell-icc2-shell-primetime). |
| **Implementation** | Engine (built-in scripts or ORFS), platform, floorplan by utilization or fixed die/core, place density, routing layers, CTS buffer, pin constraints, floorplan scenarios; **Run Place & Route**, **Run Through** a stage, **Re-run From** a stage, **Explore Scenarios**; the stage table with headline numbers; layout snapshots; Layout Viewer, OpenROAD GUI, GDSII. |
| **Signoff** | Setup/hold slack, fmax, power (vectorless and from simulation activity), IR drop, area and utilization, routing DRC and antenna; physical verification results per checker and per rule; links to every report. |
| **Export** | Handoff bundle, GDSII and OASIS files, project configuration, run history and comparison. |

![Synthesis tab: options on the left, results and schematic buttons on the right](docs/images/cockpit-synthesis.png)

How it works inside: `media/cockpit.js` renders the page from a **state** object that `src/cockpit.ts` builds from the
run store (latest run of each kind, metrics, report paths, tool status) and sends whenever something changes. Buttons send
messages (`run`, `pnr`, `saveConfig`, `open`, `shell.exec`, …, defined in `src/cockpitProtocol.ts`). `saveConfig`
deep-merges a patch into `silicon.json` (objects merge, `null` deletes), validates it, writes it, and reloads the
project. Running a step calls the same command as the menus, so behaviour is identical everywhere.

---

## 7. The flow, step by step, on the Johnson counter

The design: four D flip-flops in a ring; each clock shifts `q` left and feeds the *inverse* of the last bit back into
the first, so the counter walks through 8 states.

```verilog
always @(posedge clk or posedge rst) begin
    if (rst) q <= 4'b0000;
    else     q <= {q[2:0], ~q[3]};
end
```

**Run Full Flow** runs everything below in order and stops at the first real failure. Total wall time on the M2 Max:
about 6 s for the built-in engine, 18 s with ORFS.

### 7.1 Lint — Verilator + Yosys

`verilator --lint-only -Wall --top-module johnson_counter rtl/johnson_counter.v` checks syntax, widths, unused and
undriven signals; then Yosys elaborates (`hierarchy -check; proc; check`) to catch latches and multiple drivers and to
build the Design Hierarchy view. Messages go to the Problems panel at the right file/line/column.
Result: **passed — 0 errors, 0 warnings (verilator + yosys)**. Lint also runs on every save of a Verilog file.

### 7.2 Simulation — Icarus Verilog, golden output

```
iverilog -g2012 -Wall -o ../outputs/sim.vvp -s johnson_counter_tb -Irtl -Itb rtl/johnson_counter.v tb/johnson_counter_tb.v
vvp -n ../outputs/sim.vvp
```

The testbench prints one line per clock. Silicon Studio strips simulator chatter (`VCD info: …`, `$finish called at …`)
and keeps what the testbench printed in `outputs/console.txt`:

```
Time=16000 | Reset=0 | Q=0001
Time=26000 | Reset=0 | Q=0011
Time=36000 | Reset=0 | Q=0111
Time=46000 | Reset=0 | Q=1111
Time=56000 | Reset=0 | Q=1110
Time=66000 | Reset=0 | Q=1100
Time=76000 | Reset=0 | Q=1000
Time=86000 | Reset=0 | Q=0000
Time=96000 | Reset=0 | Q=0001
Time=106000 | Reset=0 | Q=0011
```

The testbench has no PASS/FAIL message of its own, so on its own the verdict would be *inconclusive*. The project sets
`testbench.expectedOutput` to `tb/johnson_counter.expected` (exactly those ten lines), and the output is compared line by
line: **passed — Output matches tb/johnson_counter.expected (10 lines)**. Any difference fails the run and names the line
(*"Output differs from tb/johnson_counter.expected at line 4: expected "…Q=1011", got "…Q=1111""*). The cockpit's
**Use Current Output as Expected** writes the golden file from the last run. Verdict order: timeout → error; a
`FAIL`/`MISMATCH` line, runtime error or non-zero exit → failed; golden mismatch → failed; golden match or a `PASS` line
→ passed; otherwise inconclusive.

![Simulation tab: PASS against the golden file, with the testbench's console output](docs/images/cockpit-simulation.png)

The VCD (`$dumpfile("johnson_counter.vcd")`) opens in the built-in waveform viewer (q counts 0, 1, 3, 7, f, e, c, 8, 0, 1)
and is reused later for power.

![Waveform viewer](docs/images/waveform.png)

### 7.3 Synthesis — Yosys + ABC onto nangate45

The generated `outputs/synth.ys` (shortened):

```
read_liberty -lib inputs/.silicon-platform/nangate45/lib/NangateOpenCellLibrary_typical.lib
read_verilog -sv -Iinputs/rtl inputs/rtl/johnson_counter.v
hierarchy -check -top johnson_counter ; proc ; opt_clean
write_json outputs/rtl.json                         # RTL schematic
synth -top johnson_counter -flatten -noabc -nofsm   # generic synthesis
opt -purge
write_json outputs/generic.json                     # logic schematic (one gate / flip-flop per bit)
extract_fa ; techmap -map cells_adders.v ; techmap  # adders
techmap -map cells_latch.v                          # latches
dfflibmap -liberty NangateOpenCellLibrary_typical.lib     # flip-flops → DFFR_X1
abc -liberty NangateOpenCellLibrary_typical.lib -constr abc.constr -D 10000   # ABC, 10 ns target from the SDC
hilomap … ; insbuf -buf BUF_X1 A Z ; check -assert -mapped
write_verilog -noattr outputs/netlist.v ; write_json outputs/netlist.json
```

- **ABC** optimizes the combinational logic between flip-flops and maps it onto Liberty cells, using the driving cell and
  load from the platform (`abc.constr`). With `abcGoal: "timing"` the SDC clock period (here 10 ns = 10000 ps) is its
  delay target; `"area"` drops the target and maps for the smallest area.
- `dfflibmap` maps each flip-flop onto a library flip-flop. For this design it maps the four async-reset flops onto
  **DFFR_X1** (active-low reset `RN`, so Yosys adds one `INV_X1` on `rst`), and connects the inverted feedback `~q[3]`
  straight to the **QN** output of the last flop — so no inverter is needed in the ring.

Result: **passed — 5 cells, area 21.81 µm²** (4 × DFFR_X1 = 21.28, 1 × INV_X1 = 0.532; 97.6 % sequential). The netlist:

```verilog
INV_X1  _5_ (.A(rst), .ZN(_1_));
DFFR_X1 _6_ (.CK(clk), .D(_0_),  .Q(q[0]), .QN(_2_), .RN(_1_));   // D = Q̄ of the last flop
DFFR_X1 _7_ (.CK(clk), .D(q[0]), .Q(q[1]), .QN(_3_), .RN(_1_));
DFFR_X1 _8_ (.CK(clk), .D(q[1]), .Q(q[2]), .QN(_4_), .RN(_1_));
DFFR_X1 _9_ (.CK(clk), .D(q[2]), .Q(q[3]), .QN(_0_), .RN(_1_));
```

That is exactly the textbook Johnson counter drawing: four D flip-flops in a row, Q1→D2, Q2→D3, Q3→D4, Q̄4→D1 and one
common clock. The gate-level schematic draws it that way (see [section 9](#9-schematics)):

![Gate-level schematic of the Johnson counter in Silicon Studio](docs/images/schematic-gate-level-app.png)

### 7.4 Equivalence — Yosys

The RTL (gold) and the netlist (gate) are flattened and compared two ways: an unbounded proof by induction over matched
registers (`equiv_make; equiv_simple -seq 5; equiv_induct -seq 5`) and a bounded search for a counterexample for 20 cycles
from reset (`miter -equiv; sat -seq 20 -prove trigger 0`). Clock wiring is compared structurally as well (the SAT models
use one global clock). Result: **passed — Proven equivalent: all 4 equivalence points proven by induction (depth 5)**.

### 7.5 Place and route — OpenROAD

Each stage is one `openroad -no_init -no_splash -exit flow/<stage>.tcl` process. The stages read their settings from a
generated `outputs/pnr/config.tcl` (`::cfg(...)`) and the platform from `platforms/<name>/platform.tcl` (`::plat(...)`).
Each stage writes a checkpoint (`.odb`), a report, a `<stage>.metrics.json` and layout images. Johnson counter, nangate45:

| Stage | What OpenROAD does | Result |
| --- | --- | --- |
| Floorplan | `initialize_floorplan` from utilization/aspect ratio (or fixed die/core), tracks, `place_pins` (honouring pin constraints), tap cells, blockages | die 12.5 × 12.5 µm, 41.8 % utilization, 5 rows, 10 tap cells |
| Power grid | the platform PDN (`pdngen`), `check_power_grid` | 38 PDN shapes, grid connected |
| Placement | `global_placement` (timing- and routability-driven), `repair_design`, `detailed_placement` | HPWL 59 µm, setup slack 7.878 ns |
| Clock tree | `clock_tree_synthesis`, propagated clocks, `repair_timing -setup -hold` | 3 clock buffers, 4 sinks, skew ≈ 0 ns |
| Routing | `global_route`, antenna repair, `detailed_route` (TritonRoute), filler cells | 72 µm wire, 70 vias, **0 DRC**, 0 antenna violations |
| Finish (signoff) | OpenRCX extraction → SPEF; STA on the extracted parasitics; power; IR drop; `6_final.{odb,def,v,sdc,spef}` | setup slack **+7.824 ns**, hold +0.059 ns, **fmax 460 MHz**, 0.0077 mW |

Then `flow/def2gds.py` (KLayout Python module) merges `6_final.def` with the Nangate cell GDS into **`6_final.gds`** and
**`6_final.oas`**. Summary: **passed — GDSII written · util 41.8 % · 0 DRC · setup slack 7.824 ns · fmax 460 MHz · 0.008 mW**.

![Implementation tab: physical settings, stage table and layout snapshots](docs/images/cockpit-implementation.png)

The routed layout (`images/route.png`; open any stage interactively with **Layout**):

![Routed Johnson counter, nangate45](docs/images/layout-route.png)

Signoff details computed in the finish stage:

- **Timing** (OpenSTA, extracted parasitics): WS/WNS/TNS for setup and hold, violation counts, `report_checks` paths,
  clock skew, fmax (`find_clk_min_period`), slew/cap/fanout checks; an interactive `6_final_timing.html`.
- **Power, vectorless:** 7.68 µW (internal 6.07, switching 1.06, leakage 0.56 µW).
- **Power from simulation activity:** the simulation's VCD is copied into the run's inputs and read with
  `read_vcd -scope johnson_counter_tb/uut` (the instance path is found in the testbench automatically, or set
  `physical.vcdScope`). With the real switching activity: **7.36 µW**. Only signals that keep their names after synthesis
  (here the 6 ports) are annotated; OpenSTA propagates activity to the rest. Report: `finish_power_vcd.rpt`.
- **IR drop (PDNSim):** `analyze_power_grid -net VDD -enable_em` and `-net VSS` at 1.1 V from the Liberty operating
  conditions: VDD worst **0.024 mV** (0.0022 %), average 0.021 mV; VSS worst 0.050 mV; EM maximum current 6.7 µA.
  Reports: `finish_ir_drop.rpt` and a 32 × 32 IR-drop map `finish_ir_drop_map.csv`.

![Signoff tab: timing, power with and without simulation activity, IR drop, area and routing](docs/images/cockpit-signoff.png)

Other physical features: **Run Through Stage** stops early; **Re-run From Stage** reuses the checkpoints of a run made
from the same netlist and floorplan settings; **Explore Floorplan Scenarios** runs several floorplans and compares die
area, utilization, HPWL, skew, wirelength, DRC, slack and power side by side; the **Layout Viewer** shows any stage's
checkpoint interactively (layers, nets, selection → netlist line); **Open in OpenROAD GUI** opens the Qt layout browser.

### 7.6 Physical verification — KLayout (and Magic + Netgen on sky130)

**Run Physical Verification (DRC + LVS)** (also the last step of Run Full Flow) checks the routed GDSII of the latest
finished place-and-route run. On nangate45:

- **DRC — KLayout, `FreePDK45.lydrc`:** `klayout -b -r FreePDK45.lydrc -rd in_gds=6_final.gds -rd report_file=drc.lyrdb`.
  Result: **clean, 0 violations, 129 rules checked**. The `.lyrdb` marker database lists any violation per rule.
- **LVS:** the FreePDK45 platform ships no LVS deck, so this check is *unavailable* and the verification run is
  *inconclusive* (it says why). Switch the platform to **sky130hd** for full DRC + LVS.

On sky130hd the same Johnson counter gets four independent checks, all **passed**:

| Check | Engine | Result |
| --- | --- | --- |
| DRC | KLayout `sky130hd.lydrc` | clean, 145 rules |
| LVS | KLayout `sky130hd.lylvs` (GDS vs. a CDL that OpenROAD writes from `6_final.odb` with the platform CDL) | netlists match |
| DRC | Magic + sky130A tech, `drc(full)` | 0 violations |
| LVS | Magic extraction (`ext2spice lvs`) + Netgen against the sky130_fd_sc_hd SPICE and the design CDL | circuits match uniquely |

The checkers were also tested on a deliberately broken layout (a deleted flip-flop and a 50 nm metal strip): all four
report failure (KLayout `m1.1`/`li.6`, LVS mismatch, Magic 6 violations, Netgen "netlists do not match").
See [section 11](#11-physical-verification-klayout-magic-and-netgen).

### 7.7 Export

**Export Handoff Bundle** writes `exports/<project>-<time>.zip` with the RTL, testbench, constraints, netlist,
`physical/` (GDSII, OASIS, DEF, SPEF, timing/power/IR reports, images), every run manifest and a SHA-256 `manifest.json`.

---

## 8. The GUI shells: DC Shell, ICC2 Shell, PrimeTime

Silicon Studio has three Synopsys-style command shells built on the open tools:

| Shell | Engine | Typical commands |
| --- | --- | --- |
| DC Shell (`shells/dc_shell.tcl`) | Yosys (+ OpenSTA for timing/power) | `analyze`, `elaborate`, `create_clock`, `set_input_delay`, `compile_ultra`, `report_area`, `report_qor`, `report_timing`, `report_power`, `write -format verilog`, `write_sdc` |
| ICC2 Shell (`shells/icc2_shell.tcl`) | OpenROAD | `create_lib`, `read_verilog`, `link_block`, `initialize_floorplan`, `compile_pg`, `place_opt`, `clock_opt`, `route_auto`, `route_opt`, `check_routes`, `report_qor`, `write_gds` |
| PrimeTime (`shells/pt_shell.tcl`) | OpenSTA (in OpenROAD) | `read_verilog`, `link_design`, `read_sdc`, `read_parasitics`, `report_global_timing`, `report_timing`, `report_constraint -all_violators`, `report_power` |

**In the cockpit (GUI).** The Shells tab runs each shell as a hidden, persistent process (`src/shellSession.ts`). You
click a command button (with fields for its options — e.g. *create_clock: name, period, port*; *report_timing: delay
type, max paths*), the cockpit shows the exact Tcl it will send, and the result appears as a card in the transcript with
its duration and an OK/error badge. Composite buttons do several steps: **Load Project RTL** (`analyze` + `elaborate`),
**Load Synthesized Netlist** (`create_lib` + `read_verilog` + `link_block`), **Load Signoff Design**
(`read_verilog` + `link_design` + `read_sdc` + `read_parasitics` of the routed design). The state carries over between
commands, exactly like a terminal session. **Save as Script** writes the commands that worked to
`scripts/<shell>_session.tcl`.

![DC Shell as a GUI: command buttons on the left, the transcript on the right](docs/images/cockpit-dc-shell.png)

How the session works: the shell is started with `SILICON_INTERACTIVE=1`; its REPL (`shells/common.tcl`) prints the
prompt (`dc_shell> `) after every command. The session writes one command to the process's stdin and collects stdout
until the prompt comes back; that text is the command's output, and a line starting with `Error:` marks it failed.
Commands with unbalanced braces/brackets/quotes are refused before they are sent (they would leave the REPL waiting).
Errors never end the session. On the Johnson counter the DC session gives *"compile_ultra finished: 5 cells, total cell
area 21.812"* and a `report_timing` with **9.869 ns slack (MET)** on the `_9_/Q → _6_/D` path (the QN feedback).

**In a terminal**, if you prefer: **Silicon Studio: Open Shell in Terminal…**, or the terminal panel's **+ ▾** menu
(*DC Shell / ICC2 Shell / PrimeTime Shell (Silicon Studio)*). **Run Tcl Script in Shell…** on a `.tcl` file runs it in the
GUI session (`source {file}`) or a terminal.

These are command-compatible front ends; they are not Synopsys tools, and the results come from Yosys, OpenROAD and
OpenSTA.

---

## 9. Schematics

**Open Schematic** (or the cockpit's schematic buttons) shows three views of a synthesis run:

| View | Netlist | Shows |
| --- | --- | --- |
| Gate-level | `outputs/netlist.json` | the real standard cells after mapping |
| Logic | `outputs/generic.json` | technology-independent gates and one flip-flop per bit, before mapping |
| RTL | `outputs/rtl.json` | word-level cells right after elaboration |

How it is drawn (`src/schematic.ts`, `src/liberty.ts`, `media/schematic-skin.svg`):

1. **Classify every cell.** Standard cells are classified from the run's own Liberty file: a cell with an `ff` group
   is a flip-flop — `next_state` names its D pin, `clocked_on` its clock and edge, `clear`/`preset` its reset/set and
   polarity, and the outputs whose `function` is the flop's IQ/IQN variable are Q and Q̄. Combinational cells are
   classified by evaluating their output `function` into a truth table and matching NOT, BUF, AND, NAND, OR, NOR, XOR,
   XNOR and MUX2. Yosys' own cells (`$_DFF_PP0_`, `$_NOT_`, `$adff`, …) are recognised by name. Anything else is a box.
2. **Draw textbook symbols.** Flip-flops get D, a clock triangle, Q and Q̄ (with an overbar) and a reset bubble when
   the reset is active-low; gates get their usual shapes. Flip-flops are labelled with the net on their Q (`q[0]`) and
   the cell type (`DFFR_X1`). Narrow buses become one terminal per bit.
3. **Lay out** with ELK (via netlistsvg), with register chains kept in one row, so the Johnson counter reads like the
   textbook drawing: four flip-flops left to right, Q→D straight across, Q̄ of the last one back to D of the first, and
   one clock net.

| Gate-level (nangate45 cells) | Logic (technology-independent) |
| --- | --- |
| ![Gate-level](docs/images/schematic-gate-level.png) | ![Logic](docs/images/schematic-logic.png) |

The viewer pans and zooms, highlights a net or cell on click, jumps to the source line on double-click, and exports SVG
or PNG. Colours follow the VS Code theme.

---

## 10. OpenROAD-flow-scripts as the implementation engine

`physical.engine` selects how place and route runs:

- **`builtin`** (default): the stage scripts in `flow/*.tcl`, adapted from ORFS, driven stage by stage by Silicon Studio.
  Adds signoff IR drop and VCD power, and supports Re-run From Stage.
- **`orfs`**: OpenROAD-flow-scripts itself, the reference implementation flow, from a checkout
  (`siliconStudio.orfs.flowDir`, default `~/.silicon-studio/tools/OpenROAD-flow-scripts/flow`) with GNU make
  (`siliconStudio.orfs.mode: "local"`), or the official `openroad/orfs` Docker image (`"docker"`).

With `orfs`, `src/orfs.ts`:

1. writes a `config.mk` (`DESIGN_NAME`, `PLATFORM`, `SDC_FILE`, `CORE_UTILIZATION`/`CORE_ASPECT_RATIO`/`CORE_MARGIN` or
   `DIE_AREA`/`CORE_AREA`, `PLACE_DENSITY`, routing layers, `IO_CONSTRAINTS` from the pin constraints) with
   **`SYNTH_NETLIST_FILES`** pointing at Silicon Studio's own, equivalence-checked netlist, so ORFS does not re-synthesize;
   every value is checked so it cannot inject make syntax;
2. runs `gmake -C <flow> DESIGN_CONFIG=… WORK_HOME=… <target>` per stage (`2_1_floorplan`, `floorplan`, `place`, `cts`,
   `route`, `do-finish`) in a temporary work folder (ORFS cannot work in paths with spaces);
3. imports ORFS's checkpoints under Silicon Studio's names (`2_1_floorplan.odb` → `2_floorplan.odb`, …,
   `5_route.odb` → `6_route.odb`, `6_final.*`), maps the ORFS metrics (`detailedroute__route__drc_errors`,
   `finish__timing__setup__ws`, `finish__power__total`, …) to the same metric keys as the built-in flow, and copies ORFS's
   logs and reports (`reports/orfs_*`);
4. renders layout snapshots and merges the GDSII/OASIS as usual, so the cockpit, Layout Viewer, verification and export
   work the same.

Johnson counter with ORFS (commit bf3f9b3), project folder containing a space: **passed — GDSII written · util 37.3 % ·
0 DRC · setup slack 7.817 ns · fmax 458 MHz · 0.006 mW**, about 18 s.

---

## 11. Physical verification: KLayout, Magic and Netgen

`flows.ts` `verify()` picks checkers per platform and `verification.engine`:

| Platform | KLayout | Magic + Netgen |
| --- | --- | --- |
| nangate45 | DRC: `platforms/nangate45/drc/FreePDK45.lydrc`; no LVS deck | not available (no Magic tech for FreePDK45) |
| sky130hd | DRC: `sky130hd.lydrc`; LVS: `sky130hd.lylvs` with `-rd cdl_file target_netlist top_cell` | DRC `drc(full)` and extraction with the sky130A tech; Netgen LVS with `sky130A_setup.tcl` |

- **KLayout batch binary.** The KLayout desktop app's Homebrew cask is currently disabled (it fails Gatekeeper), so the
  setup builds KLayout from source without Qt. That build has no `klayout` executable but `strmrun`, which runs Ruby and
  Python scripts and `.lydrc`/`.lylvs` DSL decks; `~/.silicon-studio/tools/bin/klayout` is a small wrapper that turns
  `klayout -b -r deck -rd k=v` into `strmrun deck -v k=v`.
- **LVS reference netlist.** OpenROAD writes the routed design as CDL (`write_cdl -masters <platform CDL>
  -include_fillers`); the platform CDL with the cell subcircuits is prepended for KLayout. Netgen reads the cell SPICE
  from the PDK plus the design CDL.
- **Parsing.** DRC counts come from the `.lyrdb` XML (`<item>`/`<category>`/`<multiplicity>`) or Magic's
  `drc listall why`. KLayout's LVS deck exits with 0 either way, so its result is read from the log
  (*"Netlists match"* / *"Netlists don't match"*); Netgen's from *"Circuits match uniquely"*.
- **Status.** Any failed check → failed; a check that could not run → error; all possible checks clean but one not
  available for the platform → inconclusive; everything clean → passed.

---

## 12. Tests

Self-checks run the real tools (`cd silicon-studio/extensions/silicon-studio`, after `npm run gulp compile-extension:silicon-studio`):

| Test | Covers |
| --- | --- |
| `node test/johnson.test.js` | the Johnson template end to end: lint, golden-output pass and a forced mismatch, the 4-flip-flop QN-feedback netlist, equivalence, P&R to GDSII/OASIS with IR drop and VCD power, KLayout DRC, sky130hd DRC+LVS with KLayout, Magic and Netgen, and the ORFS engine — in a folder with a space |
| `node test/cockpit.test.js` | silicon.json patching, SDC clock edits, Tcl completeness, `.lyrdb` parsing, golden comparison, a live DC Shell session |
| `node test/flows.test.js` | run lifecycle, reproduction, staleness, export (PWM template) |
| `node test/pnr.test.js` (`PLATFORM=sky130hd` too) | netlist → GDSII with OpenROAD and KLayout |
| `node test/signoff.test.js` | VCD power, IR drop, OASIS |
| `node test/orfs.test.js` | ORFS config/command generation, and a real ORFS run |
| `node test/shells.test.js`, `node test/cockpit-shells.test.js` | the three shells, and every command the cockpit's shell buttons generate |
| `node test/schematic.test.js`, `physicalSynth`, `layoutExport`, `vcd`, `grammar`, `diagnostics` | renderers and parsers |

`./scripts/silicon-studio.sh test` compiles and runs them.

---

## 13. What it does not do

- **Not a foundry signoff.** The DRC/LVS decks are the open-source ones shipped with the platforms; nangate45 is a
  predictive 45 nm library with no LVS deck; timing uses one Liberty corner. A generated GDSII is not tape-out ready.
- **Activity from RTL simulation** annotates only signals whose names survive synthesis; gate-level simulation is not
  part of the flow.
- **EM** is PDNSim's current summary; the platforms have no EM limits to check against.
- No macros/SRAMs, multi-corner/multi-mode analysis or DFT.
- Without an Apple Developer ID the DMG is ad-hoc signed: other Macs must allow its first launch once
  (`xattr -dr com.apple.quarantine …` or Privacy & Security → Open Anyway). With `SIGN_IDENTITY`/`NOTARY_PROFILE` the
  build is signed and notarized and opens anywhere. Apple silicon only.
- The ORFS Docker mode is implemented but was not exercised here (Docker Desktop was not running).
