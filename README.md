<div align="center">

<img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/icon.png" width="104" alt="Silicon Studio" />

# Silicon Studio

### RTL design on macOS and Windows

**A chip-design IDE built on VS Code and the open EDA stack.**<br />
Write Verilog, simulate it, prove it, synthesize it, place and route it, and walk away with a GDSII layout,<br />
with **Flip**, a small AI assistant that runs on your machine and reads your reports.

<sub>Built by <a href="https://github.com/RJohnPaul">RJohnPaul</a></sub>

<br />

[![Release](https://img.shields.io/github/v/release/RJohnPaul/SiliconStudio?label=release&color=2dd4bf&style=for-the-badge)](https://github.com/RJohnPaul/SiliconStudio/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/RJohnPaul/SiliconStudio/total?color=38bdf8&style=for-the-badge)](https://github.com/RJohnPaul/SiliconStudio/releases)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-111?style=for-the-badge&logo=apple)
![VS Code](https://img.shields.io/badge/built%20on-VS%20Code%201.141-007acc?style=for-the-badge&logo=visualstudiocode)
![Licence](https://img.shields.io/badge/licence-MIT-a78bfa?style=for-the-badge)

<br />

[**Download**](#download) &nbsp;·&nbsp; [**Quick start**](#quick-start) &nbsp;·&nbsp; [**The flow**](#the-flow) &nbsp;·&nbsp; [**Flip**](#flip-the-on-device-assistant) &nbsp;·&nbsp; [**Gamify Studio**](#gamify-studio) &nbsp;·&nbsp; [**Build**](#build-from-source) &nbsp;·&nbsp; [**FAQ**](#faq)

<br />

<img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/editor.png" width="920" alt="Silicon Studio: a Verilog file, the Flow view and Flip in the side bar" />

<sub>A Johnson counter with formal properties, the 13-step flow in the side bar and Flip on the right.</sub>

</div>

<br />

## Why Silicon Studio

Chip-design tools are usually expensive, Linux-only and spread across a dozen terminals. Silicon Studio puts the whole
open-source flow (**Yosys, OpenROAD, OpenSTA, KLayout, Icarus Verilog, Verilator, Magic, Netgen**) behind one editor
and one project file, and snapshots every run so you can reproduce it.

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>One file, thirteen steps</h3>
      One <code>silicon.json</code> drives lint → simulate → formal → synthesize → equivalence → floorplan → power grid →
      place → clock tree → route → signoff STA → GDSII → export.
    </td>
    <td width="50%" valign="top">
      <h3>Reproducible by default</h3>
      Every run snapshots its inputs and records tool versions, command lines and SHA-256 digests.
      Stale results are flagged as soon as a source changes.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Local AI, no cloud</h3>
      Flip chats, explains timing paths, writes testbenches and edits code through
      <a href="https://ollama.com">Ollama</a> on <code>127.0.0.1</code>. Your RTL never leaves the machine.
    </td>
    <td valign="top">
      <h3>Shells you already know</h3>
      DC-, ICC2- and PrimeTime-style Tcl shells on top of the open engines, so familiar scripts and muscle memory carry over.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h3>Real viewers</h3>
      A layout viewer, waveforms with force-and-resimulate, RTL/logic/gate schematics linked to source lines,
      and a timing explorer.
    </td>
    <td valign="top">
      <h3>Learn it as a game</h3>
      <a href="#gamify-studio">Gamify Studio</a> turns the same flow into a 12-lesson campaign with XP, quests,
      streaks and achievements.
    </td>
  </tr>
</table>

<br />

## Download

For the 1.141.5 builds, see the [installer and example guide](docs/desktop-setup.md). The Windows x64 preview bundles an RTL-to-GDSII toolchain for WSL 2 and verifies a PWM design during setup. Apple Silicon is the native performance reference. Both installers include a Rust timing kernel compiled to WebAssembly. [Read the benchmark](https://silicon-studio-hazel.vercel.app/docs/rust-study) or [browse the guides](https://silicon-studio-hazel.vercel.app/docs).


| | App | What it is | Get it |
| :-: | --- | --- | --- |
| <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/icon.png" width="36" /> | **Silicon Studio** | The full IDE: Verilog to GDSII on open EDA tools, with Flip | [**Download .dmg (Apple Silicon)**](https://github.com/RJohnPaul/SiliconStudio/releases/download/v1.141.5/Silicon-Studio-1.141.5-arm64.dmg) · [**Windows x64 EXE**](https://github.com/RJohnPaul/SiliconStudio/releases/download/v1.141.5/Silicon-Studio-1.141.5-Setup-x64.exe) |
| <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/gamify-icon.png" width="36" /> | **Gamify Studio** | The same flow as a game for learning digital design | [**Download .dmg (Apple Silicon)**](https://github.com/RJohnPaul/SiliconStudio/releases/download/v1.141.1/Gamify-Studio-1.141.1-arm64.dmg) |

Windows requires x64, AVX2 and WSL 2 with hardware virtualization. For Mac use Apple Silicon (M1 or later), macOS 14+, and [Homebrew](https://brew.sh) for the EDA tools.
Both apps install side by side and share the tools in `~/.silicon-studio/tools`.

> [!IMPORTANT]
> The builds are ad-hoc signed, not notarized, so macOS blocks the first launch. Allow it once:
>
> ```bash
> xattr -dr com.apple.quarantine "/Applications/Silicon Studio.app"
> xattr -dr com.apple.quarantine "/Applications/Gamify Studio.app"
> ```

<br />

## Quick start

For Windows, follow the [Windows installer instructions](docs/desktop-setup.md#windows-x64). The following steps cover the Mac release.

1. **Install:** open the DMG and drag the app onto **Applications**, then run the `xattr` line above.
2. **Set up tools:** launch the app and click **Set Up Tools…**. It installs Yosys, Icarus Verilog, Verilator, KLayout,
   Magic, Netgen and the sky130 PDK through Homebrew. OpenROAD and a WebAssembly Yosys already ship inside the app.
3. **Start a project:** open the **Silicon Studio** view, pick a template (the PWM one is a good first run) and
   choose `nangate45` or `sky130hd`.
4. **Run the flow:** click **Run Full Flow**. On an M2 Max the PWM template reaches a DRC-clean GDSII in about 10 seconds.
5. **Ask Flip (optional):** `ollama pull qwen3:4b-instruct`, then press **`Cmd+L`** and ask *"why is this the critical path?"*.

<br />

## The flow

```mermaid
flowchart LR
    subgraph FE["1. Front end"]
        A([RTL]) --> B[Lint<br/><sub>Verilator</sub>]
        B --> C[Simulate<br/><sub>Icarus</sub>]
        C --> D[Formal<br/><sub>Yosys k-induction</sub>]
        D --> E[Synthesize<br/><sub>Yosys + ABC</sub>]
        E --> F[Equivalence<br/><sub>Yosys equiv</sub>]
    end
    subgraph BE["2. Back end · OpenROAD"]
        G[Floorplan] --> H[Power grid] --> I[Place] --> J[Clock tree] --> K[Route<br/><sub>TritonRoute</sub>]
    end
    subgraph SO["3. Signoff"]
        L[RCX + STA<br/><sub>OpenSTA</sub>] --> M[GDSII<br/><sub>KLayout</sub>] --> N[DRC / LVS] --> O([Export bundle])
    end
    F --> G
    K --> L
```

Everything is driven from the **cockpit**, a GUI with tabs for simulation and formal, synthesis, timing, the shells,
place and route, signoff and export.

<table>
  <tr>
    <td width="50%"><img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/cockpit-overview.png" alt="Cockpit overview" /><p align="center"><sub><b>Cockpit</b>: every stage, its status and headline number</sub></p></td>
    <td width="50%"><img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/layout-route.png" alt="Routed layout" /><p align="center"><sub><b>Layout viewer</b>: layers, nets, selection, jump to netlist</sub></p></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/waveform.png" alt="Waveform viewer" /><p align="center"><sub><b>Waveforms</b>: force a signal and re-simulate in place</sub></p></td>
    <td><img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/schematic-gate-level.png" alt="Gate-level schematic" /><p align="center"><sub><b>Schematics</b>: RTL, logic and gate level, linked to source lines</sub></p></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/timing.png" alt="Timing explorer" /><p align="center"><sub><b>Timing explorer</b>: post-synthesis and signoff STA side by side</sub></p></td>
    <td><img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/formal.png" alt="Formal verification" /><p align="center"><sub><b>Formal</b>: proofs, or a counterexample in the waveform viewer</sub></p></td>
  </tr>
</table>

<details>
<summary><b>More screenshots: every cockpit tab</b></summary>
<br />

| Simulation | Synthesis |
| --- | --- |
| <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/cockpit-simulation.png" alt="Simulation tab" /> | <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/cockpit-synthesis.png" alt="Synthesis tab" /> |
| **Implementation** | **Signoff** |
| <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/cockpit-implementation.png" alt="Implementation tab" /> | <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/cockpit-signoff.png" alt="Signoff tab" /> |
| **DC-style shell** | **Logic schematic** |
| <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/cockpit-dc-shell.png" alt="DC-style shell" /> | <img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/docs/images/schematic-logic.png" alt="Logic schematic" /> |

</details>

### Measured on an Apple M2 Max

| Design · platform | Result | Wall time |
| --- | --- | :-: |
| PWM template · `nangate45` | 24 × 24 µm, **0 DRC**, **+7.74 ns slack (fmax 443 MHz)**, equivalence proven | **~10 s** |
| PWM template · `sky130hd` | **0 DRC**, +6.35 ns slack (fmax 274 MHz), 0.079 mW | ~12 s |
| ORFS `gcd` · `nangate45` | 842 instances, 2,839 µm of wire, **0 DRC** | ~20 s P&R |

### Under the hood

| Stage | Engine |
| --- | --- |
| Lint | Verilator `--lint-only -Wall`, then a Yosys elaboration |
| Simulation | Icarus Verilog (`iverilog -g2012`, `vvp`), VCD waveforms |
| Formal and equivalence | Yosys `sat -tempinduct`, `equiv_*` and a bounded miter from reset |
| Synthesis | Yosys + ABC mapped to the platform cells, OpenSTA with ideal clocks |
| Floorplan → route | OpenROAD (bundled): `pdngen`, global and detailed placement, CTS, `repair_timing`, TritonRoute |
| Signoff | OpenRCX → SPEF → OpenSTA timing and power, HTML timing report |
| GDSII, DRC, LVS | KLayout; Magic + Netgen for sky130 |
| Export | A zip with sources, netlist, GDS, DEF, SPEF, reports and a SHA-256 manifest |
| Platforms | `nangate45` (FreePDK45) and `sky130hd` (SkyWater 130 nm), vendored from OpenROAD-flow-scripts |

<br />

## Customize the editor

Choose **Silicon Copper** under **Preferences → Color Theme** for a charcoal editor with copper
keywords and turquoise signals. **Silicon Traces** is the default file icon theme for chip projects.
Change it under **Preferences → File Icon Theme**.

Open a Verilog or SystemVerilog file and press **⌘⌥G** on Mac or **Ctrl+Alt+G** elsewhere to open
**Signal Map**. Filter by module, direction, bus width or name. Arrow keys preview declarations,
Enter jumps to a signal, and **Copy instance** copies a named-port instantiation. Click the port
count above a module to narrow the list to that module.

## Flip, the on-device assistant

<img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/silicon-studio/extensions/silicon-studio/resources/flip-mascot.svg" width="110" align="right" alt="Flip" />

Flip is the little chip in the right-hand side bar, named after the flip-flop. It talks to Ollama on `127.0.0.1`, so
inference runs locally by default, and it can see the active file, `silicon.json`, the Problems list and your latest runs.

| Shortcut / command | What it does |
| --- | --- |
| <kbd>Cmd</kbd> + <kbd>L</kbd> | Open the chat with the current file as context |
| <kbd>Cmd</kbd> + <kbd>I</kbd> | Rewrite the selection from an instruction and show a diff to accept |
| `/explain` `/fix` `/lint` | Explain code, fix a problem, explain lint output |
| `/tb` `/assert` | Write a testbench or formal properties for the module |
| `/sdc` `/timing` `/synth` | Write constraints, read a timing path, read a synthesis report |
| **Ask Flip** lenses | Above every module and on every timing path |

Ask “How many cells did synthesis map?” or “Which assertion failed?” and Flip can attach the
latest relevant run automatically. The local classifier can also select lint, simulation, timing
and physical verification reports. Asking a question leaves the runs unchanged.

Flip has moods that follow the flow: thinking, happy when a step passes, worried after a failure, asleep when Ollama is off.

> [!NOTE]
> Flip works with any chat model today (`ollama pull qwen3:4b-instruct` is a good start). Its own model,
> **Tapeout** (`tapeout`), a LoRA fine-tune on the Qwen3-1.7B architecture on **613 proven designs** and **7,982 training examples**,
> is trained and passes **86 %** of held-out checks against 63 % for qwen3:4b-instruct ([`flip-model/`](https://github.com/RJohnPaul/SiliconStudio/blob/main/silicon-studio/extensions/silicon-studio/flip-model/README.md)).

<br />

## Gamify Studio

<img src="https://raw.githubusercontent.com/RJohnPaul/SiliconStudio/main/site/public/images/silicon/gamify-icon.png" width="110" align="right" alt="Gamify Studio" />

A companion app with the whole Silicon Studio flow and a game on top, for **learning digital design**. The real tools
grade every lesson: your simulation has to match the golden output, or synthesis, equivalence and DRC have to pass.

| Chapter | Lessons |
| --- | --- |
| **01 · Combinational Logic** | gates, half adder, full adder, 4:1 mux |
| **02 · Sequential Logic** | D flip-flop, counter, Johnson counter, a `101` sequence-detector FSM |
| **03 · Synthesis & Proof** | map to cells, prove equivalence |
| **04 · Physical Design** | place and route to GDSII, clean DRC |

- **XP and levels:** lint 10, simulation 20, synthesis 25, place and route 60; ten titles from *Novice Tinkerer* to *Tape-out Legend*
- **Daily quests**, **streaks** and **28 achievements** (*It's Alive!*, *Timing Closed*, *Clean Silicon*, *Sky Walker*…)
- A **Quest Hub** with a campaign map, a **Quest Log** in the activity bar and an XP bar in the status bar

More: [`gamify-studio/README.md`](https://github.com/RJohnPaul/SiliconStudio/blob/main/gamify-studio/README.md)

<br />

## Build from source

You need an Apple Silicon Mac, **Node 24**, **Python 3** and [Homebrew](https://brew.sh).

```bash
git clone https://github.com/RJohnPaul/SiliconStudio.git
cd SiliconStudio/silicon-studio

./scripts/silicon-studio.sh setup      # once: npm install + compile
./scripts/setup-eda-tools.sh           # the open EDA tool chain
./scripts/silicon-studio.sh desktop    # run the desktop app
./scripts/silicon-studio.sh web        # or the browser build at http://localhost:9888
./scripts/silicon-studio.sh dmg        # build ../dist/Silicon-Studio-<version>-arm64.dmg
./scripts/package-windows.sh          # build Windows x64 on macOS with Docker, NSIS 3 and 7-Zip
```

<details>
<summary><b>Gamify Studio, DMG packaging, signing and the landing page</b></summary>
<br />

- **Gamify Studio** builds the same way from `gamify-studio/source`, into `gamify-studio/dist/`.
- **DMG window:** the background and the drag-to-Applications layout come from [dmgbuild](https://github.com/dmgbuild/dmgbuild)
  and `build/darwin/dmg-settings.py`; `scripts/package-mac.sh` installs dmgbuild on first use.
- **Notarized builds:** set `SIGN_IDENTITY` and `NOTARY_PROFILE` before `dmg` (see `scripts/package-mac.sh`).
- **Landing page:** a Next.js app.

  ```bash
  cd site && npm install && npm run dev
  ```

</details>

<br />

## Repo map

```text
.
├── silicon-studio/       the IDE: a VS Code 1.141 fork + extensions/silicon-studio (flows, cockpit, Flip, viewers)
├── gamify-studio/        Gamify Studio: source/ is a rebranded copy with extensions/gamify on top
├── site/                 the landing page (Next.js, Tailwind, GSAP, React Bits)
├── workspace/            an example project
├── johnson-counter/      the Johnson counter example used in process.md
├── demo-gds/             a finished GDSII run
├── docs/images/          screenshots of the cockpit, viewers and layout
├── process.md            how every step of the flow works, end to end
└── process-setup.md      setting up a fresh Mac
```

**Deeper docs:** [`SILICON_STUDIO.md`](https://github.com/RJohnPaul/SiliconStudio/blob/main/silicon-studio/SILICON_STUDIO.md) (features, project file, platforms, security model) ·
[`process.md`](https://github.com/RJohnPaul/SiliconStudio/blob/main/process.md) (the flow, step by step) ·
[`process-setup.md`](https://github.com/RJohnPaul/SiliconStudio/blob/main/process-setup.md) (tool setup)

<br />

## FAQ

<details>
<summary><b>Is the GDSII ready to send to a fab?</b></summary>
<br />
No. DRC and LVS use the open platform decks, and timing uses a single liberty corner. It is a real, DRC-clean layout
for learning, prototyping and research, not a signed-off tape-out.
</details>

<details>
<summary><b>Does my code leave my machine?</b></summary>
<br />
No. The tools run locally, and Flip talks only to the configured Ollama endpoint (loopback by default). An edit lands
only after you accept its diff.
</details>

<details>
<summary><b>Do I need Synopsys or Cadence licences?</b></summary>
<br />
No. The DC-, ICC2- and PrimeTime-style shells are command-compatible front ends on open engines (Yosys, OpenROAD,
OpenSTA). No proprietary tool is involved.
</details>

<details>
<summary><b>Intel Macs, Linux or Windows?</b></summary>
<br />
The DMGs target Apple Silicon. Windows x64 has a [preview installer](docs/desktop-setup.md#windows-x64) built with VSCodium. Linux and Intel Mac installers are unavailable.
</details>

<details>
<summary><b>macOS says the app is damaged or can't be opened.</b></summary>
<br />
That is Gatekeeper blocking an un-notarized build. Run the <code>xattr</code> command from <a href="#download">Download</a>
once and open the app again.
</details>

<br />

## Security

Silicon Studio runs only in **trusted workspaces**. Tools run without a shell, against snapshot copies, with timeouts;
paths outside the project are rejected; webviews use a nonce-based CSP. Flip talks only to the configured Ollama
endpoint, and its edits are applied only after you accept the diff.

## Limitations and what's next

- [ ] **Not signoff:** open DRC/LVS decks, one timing corner
- [ ] Macros and SRAMs
- [ ] Multi-corner, multi-mode analysis
- [ ] DFT (scan insertion)
- [ ] Ship **Tapeout**, Flip's own fine-tuned model

Flip runs a small local model: read its answers and diffs before you use them.

## Credits

| | |
| --- | --- |
| **[RJohnPaul](https://github.com/RJohnPaul)** | Author: designed and built Silicon Studio, Gamify Studio and Tapeout |
| Nithish Saravanan | Early ideation |

## Licence

**MIT**, like the VS Code sources it is built on. The PDK platforms and OpenROAD-flow-scripts files keep their own
licences, listed in each directory. The Synopsys-style shells are command-compatible front ends on open engines, not
Synopsys tools.

<br />

<div align="center">

**If Silicon Studio helped you see your RTL become silicon, consider starring the repo.**

<sub>Built on VS Code, Yosys, OpenROAD, OpenSTA, KLayout, Icarus Verilog, Verilator, Magic and Netgen.</sub>

</div>
