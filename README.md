<div align="center">

<img src="site/public/images/silicon/icon.png" width="96" alt="Silicon Studio icon" />

# Silicon Studio

### RTL to GDSII, *on your Mac.*

A chip-design IDE built on VS Code and open EDA tools. Write Verilog, simulate it, prove it, synthesize it, place and
route it, and walk away with a GDSII layout, with **Flip**, a small assistant that runs on your machine and reads your
reports.

[![Download](https://img.shields.io/github/v/release/RJohnPaul/SiliconStudio?label=download&color=2dd4bf&style=for-the-badge)](https://github.com/RJohnPaul/SiliconStudio/releases/latest)
![macOS](https://img.shields.io/badge/macOS-Apple%20Silicon-111?style=for-the-badge&logo=apple)
![Built on](https://img.shields.io/badge/built%20on-VS%20Code%201.141-007acc?style=for-the-badge&logo=visualstudiocode)
![Licence](https://img.shields.io/badge/licence-MIT-a78bfa?style=for-the-badge)

**[Download](#-download)** · **[The flow](#-the-flow)** · **[Flip](#-flip-the-on-device-assistant)** ·
**[Gamify Studio](#-gamify-studio)** · **[Build from source](#-build-from-source)** · **[Repo map](#-repo-map)**

<br />

<img src="site/public/images/silicon/editor.png" width="900" alt="Silicon Studio: a Verilog file, the Flow view and Flip in the side bar" />

</div>

---

## ✦ Why

Chip-design tools are usually expensive, Linux-only and scattered across a dozen terminals. Silicon Studio puts the
whole open-source flow (Yosys, OpenROAD, KLayout, Icarus, Verilator, Magic, Netgen) behind one editor and one project
file, on a Mac, with every run snapshotted so you can reproduce it.

|  |  |
| --- | --- |
| **⚡ One `silicon.json`, thirteen steps** | Lint → simulate → formal → synthesize → equivalence → floorplan → PDN → place → CTS → route → signoff STA → GDSII → export bundle |
| **🔁 Reproducible by default** | Every run snapshots its inputs and records tool versions, command lines and SHA-256 digests. Stale results are flagged when sources change |
| **🧠 Flip, local AI** | Chat, slash commands and inline edits from a model running in [Ollama](https://ollama.com). Your RTL never leaves the machine |
| **🖥️ Familiar shells** | DC-, ICC2- and PrimeTime-style Tcl shells on top of the open engines |
| **🎮 A game for learning it** | [Gamify Studio](#-gamify-studio) turns the same flow into a 12-lesson campaign with XP, quests and achievements |

## ⬇ Download

| App | What it is | Get it |
| --- | --- | --- |
| <img src="site/public/images/silicon/icon.png" width="28" align="center" /> **Silicon Studio** | The full IDE: Verilog to GDSII on open EDA tools, with Flip | [`Silicon-Studio-1.141.1-arm64.dmg`](https://github.com/RJohnPaul/SiliconStudio/releases/latest/download/Silicon-Studio-1.141.1-arm64.dmg) |
| <img src="site/public/images/silicon/gamify-icon.png" width="28" align="center" /> **Gamify Studio** | The same flow as a game for learning digital design | [`Gamify-Studio-1.141.1-arm64.dmg`](https://github.com/RJohnPaul/SiliconStudio/releases/latest/download/Gamify-Studio-1.141.1-arm64.dmg) |

Open the DMG and drag the app onto **Applications**. Both apps install side by side and share the EDA tools in
`~/.silicon-studio/tools`.

> [!NOTE]
> The builds are ad-hoc signed, not notarized, so macOS blocks the first launch. Allow it once:
>
> ```bash
> xattr -dr com.apple.quarantine "/Applications/Silicon Studio.app"
> ```
>
> Then click **Set Up Tools…** in the app to install Yosys, Icarus Verilog, Verilator, KLayout, Magic, Netgen and the
> sky130 PDK through Homebrew. OpenROAD and a WebAssembly Yosys already ship inside the app.

Requires a Mac with Apple Silicon (M1 or later) and macOS 12 or newer.

## ⛓ The flow

```mermaid
flowchart LR
    subgraph FE["Front end"]
        A[RTL] --> B[Lint<br/><sub>Verilator</sub>]
        B --> C[Simulate<br/><sub>Icarus</sub>]
        C --> D[Formal<br/><sub>Yosys k-induction</sub>]
        D --> E[Synthesize<br/><sub>Yosys + ABC</sub>]
        E --> F[Equivalence<br/><sub>Yosys equiv</sub>]
    end
    subgraph BE["Back end · OpenROAD"]
        G[Floorplan] --> H[Power grid] --> I[Place] --> J[CTS] --> K[Route]
    end
    subgraph SO["Signoff"]
        L[RCX + STA<br/><sub>OpenSTA</sub>] --> M[GDSII<br/><sub>KLayout</sub>] --> N[DRC / LVS] --> O[Export bundle]
    end
    F --> G
    K --> L
```

Everything is driven from the **cockpit**, a GUI with tabs for simulation and formal, synthesis, timing, the shells,
place and route, signoff and export.

<table>
  <tr>
    <td width="50%"><img src="docs/images/cockpit-overview.png" alt="Cockpit overview" /><br /><sub><b>Cockpit</b>: every stage, its status and headline number</sub></td>
    <td width="50%"><img src="docs/images/layout-route.png" alt="Routed layout" /><br /><sub><b>Layout viewer</b>: layers, nets, selection, jump to netlist</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/waveform.png" alt="Waveform viewer" /><br /><sub><b>Waveforms</b>: force a signal and re-simulate in place</sub></td>
    <td><img src="docs/images/schematic-gate-level.png" alt="Gate-level schematic" /><br /><sub><b>Schematics</b>: RTL, logic and gate level, linked to source lines</sub></td>
  </tr>
  <tr>
    <td><img src="site/public/images/silicon/timing.png" alt="Timing explorer" /><br /><sub><b>Timing explorer</b>: post-synthesis and signoff STA side by side</sub></td>
    <td><img src="site/public/images/silicon/formal.png" alt="Formal verification" /><br /><sub><b>Formal</b>: proofs, or a counterexample in the waveform viewer</sub></td>
  </tr>
</table>

### Measured on an Apple M2 Max

| Design / platform | Result | Wall time |
| --- | --- | --- |
| PWM template, nangate45 | 24 × 24 µm, 0 DRC, **+7.74 ns slack (fmax 443 MHz)**, equivalence proven | **~10 s** |
| PWM template, sky130hd | 0 DRC, +6.35 ns slack (fmax 274 MHz), 0.079 mW | ~12 s |
| ORFS `gcd`, nangate45 | 842 instances, 2,839 µm of wire, 0 DRC | ~20 s P&R |

### Under the hood

| Stage | Engine |
| --- | --- |
| Lint | Verilator `--lint-only -Wall`, then a Yosys elaboration |
| Simulation | Icarus Verilog (`iverilog -g2012`, `vvp`), VCD waveforms |
| Formal and equivalence | Yosys `sat -tempinduct`, `equiv_*` and a bounded miter |
| Synthesis | Yosys + ABC mapped to the platform cells, OpenSTA with ideal clocks |
| Floorplan → route | OpenROAD (bundled): `pdngen`, global and detailed placement, CTS, TritonRoute |
| Signoff | OpenRCX → SPEF → OpenSTA timing and power |
| GDSII, DRC, LVS | KLayout; Magic + Netgen for sky130 |
| Platforms | `nangate45` (FreePDK45) and `sky130hd` (SkyWater 130 nm), vendored from OpenROAD-flow-scripts |

## ✦ Flip, the on-device assistant

<img src="silicon-studio/extensions/silicon-studio/resources/flip-mascot.svg" width="88" align="right" alt="Flip" />

Flip is the little chip in the right-hand side bar, named after the flip-flop. It talks to Ollama on `127.0.0.1`, so
nothing leaves your Mac, and it sees the active file, `silicon.json`, the Problems list and your latest runs.

- **`Cmd+L`** opens the chat; **`Cmd+I`** rewrites the selection from an instruction and shows a diff to accept
- Slash commands: `/explain` `/fix` `/tb` `/assert` `/sdc` `/timing` `/lint` `/synth` `/help`
- **Ask Flip** code lenses above every module and on every timing path
- Moods that follow the flow: thinking, happy when a step passes, worried after a failure, asleep when Ollama is off

Flip works with any chat model today (`ollama pull qwen3:4b-instruct` is a good start). Its own model,
**silicon-flip**, a LoRA fine-tune of Qwen3-1.7B on 239 proven designs and 2,777 training examples, is still in
training ([`flip-model/`](silicon-studio/extensions/silicon-studio/flip-model/README.md)).

## 🎮 Gamify Studio

<img src="site/public/images/silicon/gamify-icon.png" width="88" align="right" alt="Gamify Studio" />

A companion app with the whole Silicon Studio flow and a game on top, for **learning digital design**. The real tools
grade every lesson: your simulation has to match the golden output, or synthesis, equivalence and DRC have to pass.

| Chapter | Lessons |
| --- | --- |
| 01 · Combinational Logic | gates, half adder, full adder, 4:1 mux |
| 02 · Sequential Logic | D flip-flop, counter, Johnson counter, a `101` sequence-detector FSM |
| 03 · Synthesis & Proof | map to cells, prove equivalence |
| 04 · Physical Design | place and route to GDSII, clean DRC |

- **XP and levels**: lint 10, simulation 20, synthesis 25, place and route 60; ten titles from *Novice Tinkerer* to *Tape-out Legend*
- **Daily quests**, **streaks** and **28 achievements** (*It's Alive!*, *Timing Closed*, *Clean Silicon*, *Sky Walker*…)
- A **Quest Hub** with a campaign map, a **Quest Log** in the activity bar and an XP bar in the status bar

Details: [`gamify-studio/README.md`](gamify-studio/README.md).

## 🛠 Build from source

You need an Apple Silicon Mac, Node 24, Python 3 and [Homebrew](https://brew.sh).

```bash
cd silicon-studio
./scripts/silicon-studio.sh setup      # once: npm install + compile
./scripts/setup-eda-tools.sh           # the open EDA tool chain
./scripts/silicon-studio.sh desktop    # run the desktop app
./scripts/silicon-studio.sh web        # or the browser build at http://localhost:9888
./scripts/silicon-studio.sh dmg        # build ../dist/Silicon-Studio-<version>-arm64.dmg
```

Gamify Studio builds the same way from `gamify-studio/source`, into `gamify-studio/dist/`. The DMG window (background,
drag to Applications) is laid out by [dmgbuild](https://github.com/dmgbuild/dmgbuild) from
`build/darwin/dmg-settings.py`. For a notarized build set `SIGN_IDENTITY` and `NOTARY_PROFILE`
(see `scripts/package-mac.sh`).

The landing page is a Next.js app:

```bash
cd site && npm install && npm run dev
```

## 🗺 Repo map

```
.
├── silicon-studio/       the IDE: a VS Code 1.141 fork plus extensions/silicon-studio (flows, cockpit, Flip, viewers)
├── gamify-studio/        Gamify Studio: source/ is a rebranded copy with extensions/gamify on top
├── site/                 the landing page (Next.js, Tailwind, GSAP, React Bits)
├── workspace/            an example project
├── johnson-counter/      the Johnson counter example used in process.md
├── demo-gds/             a finished GDSII run
├── docs/images/          screenshots of the cockpit, viewers and layout
├── process.md            how every step of the flow works, end to end
└── process-setup.md      setting up a fresh Mac
```

Deeper docs: [`silicon-studio/SILICON_STUDIO.md`](silicon-studio/SILICON_STUDIO.md) (features, project file,
platforms, security model) · [`process.md`](process.md) (the flow, step by step) ·
[`process-setup.md`](process-setup.md) (tool setup).

## 🔒 Security

Silicon Studio runs only in trusted workspaces. Tools run without a shell, against snapshot copies, with timeouts;
paths outside the project are rejected; webviews use a nonce-based CSP. Flip talks only to the configured Ollama
endpoint (loopback by default), and an edit lands only after you accept its diff.

## ⚠ Limitations

- **Not signoff.** DRC/LVS use the open platform decks and timing uses one liberty corner; a generated GDSII is not
  manufacturing-ready.
- No macros/SRAMs, multi-corner analysis or DFT yet.
- Flip runs a small local model: read its answers and diffs before you use them.

## Licence

MIT, like the VS Code sources it is built on. The PDK platforms and OpenROAD-flow-scripts files keep their own
licences, listed in each directory. Synopsys-style shells are command-compatible front ends on open engines, not
Synopsys tools.

<div align="center">
<br />
<sub>Built on VS Code and open EDA tools · Made for people who want to see their RTL become silicon.</sub>
</div>
