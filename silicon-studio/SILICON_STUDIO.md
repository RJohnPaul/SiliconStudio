# Silicon Studio

Silicon Studio is a fork of VS Code 1.141.1 customized into a digital chip design environment. You write
Verilog/SystemVerilog, lint and simulate it, and **synthesize it with Yosys + ABC**. **OpenROAD** then takes the netlist
through floorplanning, power planning, placement, clock-tree synthesis, routing and signoff-style timing/power to a
**GDSII layout**. Synopsys-style shells (DC, ICC2, PrimeTime) sit on top of the open tools. Every result is reproducible
and can be exported as a handoff bundle.

It runs as a desktop app (Electron) and in the browser (`web` mode, served by this machine).

**Flip**, the on-device assistant, sits in the right-hand side bar. It runs on a local [Ollama](https://ollama.com) model,
so your RTL never leaves the Mac (see [Flip](#flip-the-on-device-assistant)).

Everything is driven from the **cockpit**, a GUI with tabs for simulation and formal verification, synthesis, timing,
the DC/ICC2/PrimeTime shells, place and route, signoff and export (**Silicon Studio: Open Cockpit**). How every step works, with the Johnson counter example:
**[../process.md](../process.md)**. Setting up another Mac from scratch: **[../process-setup.md](../process-setup.md)**
(`./scripts/setup-eda-tools.sh` installs the whole tool chain).

## Run it

Step-by-step setup on a Mac (prerequisites, toolchain, first project, troubleshooting): **[STARTUP.md](STARTUP.md)**.


```bash
./scripts/silicon-studio.sh setup      # once: npm install + compile (needs Node 24 and python3)
./scripts/silicon-studio.sh desktop    # desktop app
./scripts/silicon-studio.sh web        # browser build at http://localhost:9888
./scripts/silicon-studio.sh test       # extension self-checks (real tools)
./scripts/silicon-studio.sh dmg        # macOS app + ../dist/Silicon-Studio-<version>-<arch>.dmg (ad-hoc signed, bundles OpenROAD)
```

### Engines

| Tool | Used for | How to get it |
| --- | --- | --- |
| Yosys + ABC | elaboration, synthesis, equivalence, DC Shell | `brew install yosys`. Without it, the bundled WebAssembly build ([YoWASP](https://yowasp.org)) runs synthesis and equivalence |
| Verilator / Icarus Verilog | lint, simulation | `brew install verilator icarus-verilog` |
| OpenROAD | floorplan → PDN → place → CTS → route → RCX/STA/power, ICC2 and PrimeTime shells | bundled in the DMG, or `siliconStudio.tools.openroadPath`. Built from the official sources with Bazel (see below) |
| KLayout DB (Python) | merging the routed DEF with cell GDS into GDSII and OASIS | **Silicon Studio: Set Up GDSII Export (KLayout)** installs `pip install klayout` into `~/.silicon-studio/tools/pyenv` |
| KLayout batch binary | the platforms' DRC/LVS decks (Physical Verification) | `./scripts/setup-eda-tools.sh klayout` (built from source without Qt; the app's cask is disabled) |
| Magic + Netgen, sky130A PDK | alternative DRC, extraction and LVS for sky130 | `./scripts/setup-eda-tools.sh magic netgen pdk` |
| OpenROAD-flow-scripts + GNU make | `physical.engine: "orfs"` (or its Docker image) | `./scripts/setup-eda-tools.sh orfs` and `brew install make` |

**Silicon Studio: Show Engine Status** lists what each job will use.

**Building OpenROAD.** Clone `The-OpenROAD-Project/OpenROAD` and run `bazelisk build --//:platform=gui //:openroad`. The
repo's default `.bazelrc` uses the project's anonymous build cache, so a CI-built commit downloads instead of compiling
(about 4 minutes on Apple Silicon). The result is one statically linked `openroad` binary that includes the Qt GUI.

## The flow

The **Silicon Studio** activity bar has three views:

- **Flow** is the stage navigator (PRD §6.2). It covers ten stages:
  1. RTL & verification
  2. Synthesis
  3. Floorplanning
  4. Power planning
  5. Placement
  6. Clock-tree synthesis
  7. Routing
  8. Extraction & timing
  9. Physical verification
  10. Final export

  Each physical stage shows its status and one headline number, and has **Run through this stage** and **Open layout**.
- **Design Hierarchy** shows the elaborated module tree.
- **Run History** lists every run with its inputs, outputs, logs and manifest. Runs can be reproduced, compared and opened.

| Step | Engine | What you get |
| --- | --- | --- |
| Lint | Verilator `--lint-only -Wall` (else Icarus), then a Yosys elaboration | Problems with file/line/column; severity overrides; lint on save |
| Simulate | `iverilog -g2012` + `vvp` | PASS / FAIL / inconclusive verdict; VCD waveform viewer |
| Formal | Yosys `sat -tempinduct` (k-induction) or a bounded `sat -seq` on the `assert`/`assume` properties inside `` `ifdef FORMAL `` | *proven*, *failed* (counterexample VCD in the waveform viewer, Problems at the failing `assert`), *bounded*, *inconclusive* |
| Synthesize | Yosys + ABC mapped to the platform cells (ORFS-style: adder/latch maps, `dfflibmap`, `abc -D <clock>`, tie cells, buffers), then OpenSTA with ideal clocks | `netlist.v`, generic vs. mapped area, schematics, report, post-synthesis timing |
| Equivalence | Yosys `equiv_*` induction + a bounded miter `sat -seq 20` from reset | *proven*, *not equivalent* (counterexample), *bounded only*, *inconclusive* |
| Floorplan | `initialize_floorplan` (utilization/aspect ratio or fixed die/core), tracks, IO placement (side constraints), blockages, tap cells | `2_floorplan.odb`, die/core/utilization metrics, image |
| Power planning | platform PDN (`pdngen`), `check_power_grid` | `3_pdn.odb`, grid check |
| Placement | `global_placement` (timing/routability driven), `repair_design`, `detailed_placement` | `4_place.odb`, HPWL, slack, density and congestion images |
| CTS | `clock_tree_synthesis`, propagated clocks, `repair_timing -setup -hold` | `5_cts.odb`, skew, buffers, clock-tree image |
| Routing | `global_route`, antenna repair, `detailed_route` (TritonRoute), fillers | `6_route.odb`, wirelength, vias, overflow, **DRC count** |
| Signoff | OpenRCX extraction → SPEF, STA on extracted parasitics, power, fmax | `6_final.{odb,def,v,sdc,spef}`, timing/power/area reports, HTML timing report |
| GDSII | KLayout DB merges the DEF with the cell GDS | `6_final.gds` |
| Export | built-in | zip with sources, netlist, `physical/` (GDS, DEF, SPEF, reports, images), run manifests and SHA-256 `manifest.json` |

- **Run Place & Route** runs every stage. **Run Through Stage…** stops early. **Re-run From Stage…** starts from a previous
  run's checkpoint, so only the changed stages run again.
- **Explore Floorplan Scenarios** runs several floorplans and compares them in one table:
  - die area
  - utilization
  - HPWL
  - skew
  - wirelength
  - DRC count
  - slack
  - power

  Floorplan and placement images appear side by side, with the best value in each row highlighted.
- **Timing** (a cockpit tab, or **Open Timing Explorer**) shows post-synthesis and signoff STA side by side:
  - WNS, TNS, fmax and failing-endpoint cards
  - a slack histogram of every endpoint (click a bar to filter the paths)
  - the worst setup and hold paths, sortable
  - a stage-by-stage view of a path with **Reveal in Netlist** and **Ask Flip**

  STA writes `timing_paths.json` next to its reports (`outputs/sta/` after synthesis, `reports/` after signoff).
- **Formal** (`"formal": { "depth": 16 }` in `silicon.json`, or **Run Formal Verification**) proves the design's
  properties. The Johnson counter template ships with proven ones. Without properties, **Write Properties with Flip**
  drafts them. **Run Full Flow** includes formal when it is configured and stops on a failure.
- **Layout Viewer** is the in-app layout window. It offers layers, zoom and pan, selection, net highlighting and search,
  and jumps from a selection to the netlist. **Open in OpenROAD GUI** opens the full Qt layout browser.

Each run snapshots its inputs into `.silicon/runs/<id>/inputs/` before the tools start, and records tool versions, command
lines and digests. When sources or physical settings change, results are marked **stale**. Any run can be reproduced from
its snapshot.

### Measured on this Mac (Apple M2 Max)

| Design / platform | Result | Wall time |
| --- | --- | --- |
| PWM template, nangate45 | 24 × 24 µm, 34.5 % utilization, 0 DRC, +7.74 ns slack (fmax 443 MHz), 0.018 mW, equivalence proven | ~10 s |
| PWM template, sky130hd | 0 DRC, +6.35 ns slack (fmax 274 MHz), 0.079 mW | ~12 s |
| ORFS `gcd`, nangate45 | 36.6 × 36.6 µm, 842 instances, 2,839 µm wire, 0 DRC, −0.58 ns at ORFS's 0.25 ns clock | ~20 s P&R |

## Flip, the on-device assistant

Flip is the little chip in the right-hand side bar. It talks to [Ollama](https://ollama.com) on this Mac. Install Ollama
and pull a chat model (`ollama pull qwen3:4b-instruct` is quick on Apple Silicon); Flip uses the first installed chat
model until you pick one with **Choose Flip's Model…**.

- **Ask Flip** (`Cmd+L`) opens the chat. Flip sees the active file or selection, `silicon.json`, the Problems and the
  latest runs.
- **Edit with Flip…** (`Cmd+I`) rewrites the selected lines from an instruction and shows a diff to accept or reject.
  **Explain with Flip** is in the editor context menu.
- Slash commands: `/explain`, `/fix`, `/tb [module]` (self-checking testbench), `/assert [module]` (formal properties
  Yosys can prove), `/sdc`, `/timing`, `/lint`, `/synth` (run the step, then explain it) and `/help`.
- Other views hand Flip a question: **Ask Flip** above every module and on a timing path, **Write Properties with Flip**
  in the formal box.
- Settings: `siliconStudio.ai.enabled`, `.endpoint` (default `http://127.0.0.1:11434`), `.model`, `.temperature`,
  `.contextWindow`.

Flip's moods show what it is doing: thinking, talking, happy when a step passes, worried after a failure, asleep when
Ollama is not running. The mascot is `extensions/silicon-studio/media/flip.js` (SVG + CSS animations); the status bar and
code lenses use the `$(silicon-flip)` glyph from `media/flip-icons.woff` (`tools/build-flip-icons.py`).

## Verilog language support

For `.v`, `.vh`, `.sv` and `.svh` files, in the project and in any open file:

- outline, breadcrumbs and workspace symbols (modules, ports, parameters, signals, instances, functions, macros)
- go to definition for modules, ports (`.port(`), parameters (`#(.P(`), signals, macros and `` `include `` files;
  references and highlights
- rename across files, including `.port(` connections and `.port` shorthands
- hovers with the module signature, the declaration of a signal or port, and about 60 system tasks
- completion: signals in scope, a module name gives an instantiation with every port, `.` lists the ports not yet
  connected, `$` system tasks, `` ` `` macros
- signature help in port lists and → / ← / ↔ hints for port directions at instance connections
- code lenses above each module: **Simulate**, **Synthesize** and **Schematic** on the top, **Set as Top** on other RTL
  modules, **Ask Flip** on every module (`siliconStudio.language.codeLens`)

The index (`src/verilogIndex.ts`) is a small parser of its own: a 5,000-line file re-parses in a few milliseconds.
`` `ifdef `` branches are not evaluated and macros are not expanded.

## Synopsys-style shells

Open them from the terminal **+** menu (**DC Shell / ICC2 Shell / PrimeTime Shell (Silicon Studio)**), from the Flow view
menu, or with **Run Tcl Script in Shell…** on a `.tcl` file. Tcl/SDC files get syntax highlighting.

- **DC Shell** (`dc_shell>`, on Yosys) accepts:
  - `set_app_var`
  - `analyze` / `elaborate`
  - SDC (`create_clock`, `set_input_delay`…)
  - `compile` / `compile_ultra`
  - `report_area` / `report_qor` / `report_cell` / `report_reference`
  - `report_timing` / `report_power` (through OpenSTA)
  - `write -format verilog`, `write_sdc`
- **ICC2 Shell** (`icc2_shell>`, on OpenROAD) accepts:
  - `create_lib` / `open_lib`, `read_verilog`, `link_block`
  - `initialize_floorplan -core_utilization -side_ratio -core_offset`
  - `compile_pg`
  - `place_opt` / `clock_opt` / `route_auto` / `route_opt`
  - `check_routes`, `create_stdcell_fillers`
  - `report_qor` / `report_timing`
  - `write_def` / `write_gds` / `save_block`, `gui_start`
- **PrimeTime Shell** (`pt_shell>`, on OpenSTA) accepts:
  - `read_parasitics`, `update_timing`
  - `report_timing -delay_type`, `report_global_timing`
  - `report_constraint -all_violators`
  - `report_clock` / `report_power`

These are command-compatible front ends that print reports in the same spirit. They are not Synopsys tools, and results
come from the open engines.

## Project file (`silicon.json`)

"New Project…" starts from your own design: **From My Verilog Files…** parses the selected files, finds the top module
(the one no other module instantiates, or your pick) and writes a `silicon.json`, an SDC (clock port and I/O delays from
the real ports, a virtual clock for combinational designs) and, unless you pick your own, a testbench that clocks,
resets and drives every input with random values and dumps a waveform. **Empty Project** does the same around a starter
module. The Johnson counter and PWM generator remain as examples (`src/newProject.ts`).

In the waveform viewer, double-click a waveform (or a value, or press `E`) to change that signal from a time on: 0/1/x/z,
a bus value, *Release* (back to the testbench) or a clock period. *Apply & Re-simulate* stores the changes as
`testbench.forces` / `testbench.clocks` and simulates again; an extra top module applies them with `force`/`release`, so
the testbench files stay untouched. In the schematic, clicking a cell or wire opens its source line; moving the cursor
in the RTL highlights the cells built from that line.

The PWM example is a PWM generator with a self-checking testbench and SDC, set up for nangate45 with three
floorplan scenarios:

```json
{
	"name": "pwm", "top": "pwm", "sources": ["rtl"], "parameters": { "WIDTH": 8 },
	"testbench": { "sources": ["tb/pwm_tb.v"], "top": "pwm_tb" },
	"constraints": ["constraints/pwm.sdc"],
	"physical": {
		"platform": "nangate45",
		"utilization": 30, "aspectRatio": 1, "coreMargin": 2,
		"scenarios": [
			{ "name": "util30-square", "utilization": 30, "aspectRatio": 1 },
			{ "name": "util55-square", "utilization": 55, "aspectRatio": 1 },
			{ "name": "util40-wide", "utilization": 40, "aspectRatio": 0.5,
			  "pinConstraints": [{ "side": "left", "pins": ["clk", "rst", "en"] }, { "side": "right", "pins": ["out"] }] }
		]
	}
}
```

A fixed die is another scenario, e.g. `{ "name": "fixed-die", "dieArea": [0, 0, 60, 60], "coreArea": [5, 5, 55, 55] }`
(microns). Other physical knobs:

- `placeDensity`
- `blockages`
- `activeScenario`
- `minRoutingLayer` / `maxRoutingLayer`
- `ctsBuffer`

Without `physical`, synthesis maps to `synthesis.liberty` (or generic gates) and stops at the netlist.

### Platforms (`extensions/silicon-studio/platforms`)

| Platform | Process | Cells | Notes |
| --- | --- | --- | --- |
| `nangate45` | FreePDK45 (45 nm, predictive) | Nangate Open Cell Library | fast, small; good for learning and exploration |
| `sky130hd` | SkyWater SKY130 (130 nm, real open PDK) | `sky130_fd_sc_hd` | KLayout DRC/LVS decks included (need the KLayout app) |

Both platforms are vendored from OpenROAD-flow-scripts (commit 9c43140). Each platform's README lists its local patches;
licenses are in each directory.

## What changed relative to VS Code

- Packaged as a dedicated product: own icon (`resources/silicon-studio/icon.svg` → `resources/darwin/code.icns`) and
  letterpress, only the built-in extensions in `build/lib/extensions.ts` `siliconStudioExtensions`, no marketplace
  built-ins (`product.json` `builtInExtensions: []`).
- Its own look, from `extensions/silicon-studio-theme` (declarative, so it also applies in Restricted Mode):
  - **Silicon Dark** (default) and **Silicon Light**, generated from two palettes by `build/gen-themes.js`; every text
    and syntax colour passes WCAG AA (`node build/contrast.js`)
  - the activity bar on top of the side bar, smooth caret and scrolling, tips and the welcome page off
  - VS Code's Copilot chat hidden (`chat.disableAIFeatures`); the Copilot extension still ships for those who want it
- Startup: **Home** (recent projects, templates, Flip, toolchain status) in an empty window, the cockpit in a project,
  and Flip in the secondary side bar the first time a project opens. The core default of `workbench.startupEditor` is
  `none` (`gettingStarted.contribution.ts`), because extension defaults are not registered yet on a first launch.
- `scripts/package-mac.sh`: inside-out signing (Developer ID + hardened runtime + notarization with `SIGN_IDENTITY` /
  `NOTARY_PROFILE`, else ad-hoc) and the DMG with a "Read Me First.txt".

- `extensions/silicon-studio/` is the new built-in extension:
  - `src/`: flows, views, webviews, export; `src/ai/` is Flip (Ollama client, context, prompts, Edit with Flip);
    `verilogIndex.ts` + `verilogLang.ts` the Verilog language features; `timing.ts` and `formal.ts`.
  - `flow/`: OpenROAD stage scripts, adapted from ORFS (BSD-3), plus the GDS merge, the layout export and the
    post-synthesis STA.
  - `shells/`: the DC, ICC2 and PrimeTime front ends.
  - `platforms/`: the two PDK platforms.
  - `media/`: the waveform, schematic and layout viewers, the cockpit, Home, Flip's chat and the Flip mascot.
  - `test/`: the self-checks.
- `build/gulpfile.extensions.ts`, `build/npm/dirs.ts`: register the extension.
- `build/lib/copilot.ts`: packaging skips a Copilot SDK step that does not apply to the pinned package version.
- `product.json`: rebranded; webview CDN template removed. `src/vs/platform/product/common/product.ts`: dev-build name.
- `src/vs/server/node/webClientServer.ts`: webview content is served from this server (`{{uuid}}.localhost`) instead of
  `vscode-cdn.net`.

## Security model

- Silicon Studio runs only in **trusted** workspaces.
- Tools run without a shell, against snapshot copies, with timeouts.
- Paths that resolve outside the project are rejected, symlinks included.
- Generated Tcl and Yosys scripts reject braces, backslashes, newlines and `#` in user values.
- `synthesis.extraCommands` accepts only an allowlist of Yosys optimization and reporting passes.
- Webviews use a nonce-based CSP, and SVG, VCD and layout content is sanitized or escaped.
- Flip talks only to the configured Ollama endpoint (loopback by default). Answers are rendered as escaped Markdown,
  links open only for http(s), answer buttons run only allowlisted commands, and an edit is applied only after its diff
  is accepted and only if the text has not changed since.

## Limitations

- **Not signoff.** DRC/LVS use the open-source platform decks (KLayout; Magic + Netgen for sky130); nangate45 has no LVS
  deck. Timing uses one liberty corner. A generated GDSII is not manufacturing-ready.
- No macros/SRAMs, multi-corner analysis or DFT yet. Cloud job queues and multi-user projects are later PRD phases.
- Flip runs a small local model: read its answers and diffs before you use them. Its formal properties are only trusted
  once **Run Formal Verification** proves them.
- Simulation needs a native Icarus Verilog install. FST waveforms are not supported (dump VCD instead).
- The DMG is ad-hoc signed and runs on this Mac. Sharing it needs an Apple Developer ID and notarization.
