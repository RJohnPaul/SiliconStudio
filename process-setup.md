# Setting up Silicon Studio on another Mac

This guide takes a brand-new Mac to a working Silicon Studio: the app, every EDA tool it drives, the sky130 PDK, and
OpenROAD-flow-scripts, ending with the Johnson counter going from Verilog to a verified GDSII. How the pieces work is
explained in [process.md](process.md).

Tested on macOS 15.7 (Apple M2 Max). Any Apple Silicon Mac with macOS 14 or newer should work the same way.

| What you get | Tool | Needed for |
| --- | --- | --- |
| Editor + GUI cockpit | Silicon Studio (VS Code fork) | everything |
| Lint, simulation, synthesis | Verilator, Icarus Verilog, Yosys + ABC (Homebrew) | front end |
| Place & route, STA, extraction, IR drop | OpenROAD (OpenSTA, OpenRCX, PDNSim inside) | back end |
| GDSII / OASIS | KLayout Python module | layout export |
| DRC / LVS decks | KLayout batch binary (built from source) | physical verification |
| Alternative DRC / LVS for sky130 | Magic, Netgen (built from source) + sky130A PDK (volare) | physical verification |
| Reference implementation flow | OpenROAD-flow-scripts + GNU make | `physical.engine: "orfs"` |

Disk: about 2 GB for the tools and PDK, plus about 10 GB if you build the app from source. Time: about 15 minutes
of building on an M-series Mac, plus downloads.

---

## Quickest path: just the DMG

1. Copy `dist/Silicon-Studio-<version>-arm64.dmg` to the new Mac, open it, drag **Silicon Studio** to **Applications**.
2. Allow the first launch once (the build is not notarized, see [4A](#4a-install-the-app-from-the-dmg)):

   ```bash
   xattr -dr com.apple.quarantine "/Applications/Silicon Studio.app"
   ```

3. Install Homebrew (<https://brew.sh>), start Silicon Studio and click **Set Up Tools…** on the cockpit's start page.
   That runs the installer below inside the app (≈10–15 minutes). OpenROAD and a WebAssembly Yosys are already in the app,
   so synthesis and place and route work even before the setup finishes.

## Quick path from source

If you want to build it yourself, these are all the commands; the sections below explain each one.

```bash
xcode-select --install
```

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

```bash
git clone https://github.com/RJohnPaul/thething.git ~/Desktop/nithishprojj
```

```bash
cd ~/Desktop/nithishprojj/silicon-studio && ./scripts/setup-eda-tools.sh
```

Then either install the app from a DMG ([step 4A](#4a-install-the-app-from-the-dmg)) or build it
([step 4B](#4b-build-and-run-from-source)), open the `johnson-counter` folder in it, and click **Run Full Flow**.

---

## 1. Xcode Command Line Tools and Homebrew

```bash
xcode-select --install
```

Install Homebrew from <https://brew.sh>, then make sure `brew` is on your `PATH` (the installer prints the two lines to
add to `~/.zprofile`):

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

---

## 2. Get the project

The whole workspace (app source, examples, docs) is one folder. Clone your repository or copy the folder from the
first Mac; any location works, and the examples below use `~/Desktop/nithishprojj`.

```bash
git clone https://github.com/RJohnPaul/thething.git ~/Desktop/nithishprojj
```

What is *not* in the repository and is created on the new Mac: `silicon-studio/node_modules` and build outputs
(step 4B), `.tools/` (Node and the OpenROAD build), `~/.silicon-studio/` (tools and PDK, step 3), the DMG.

---

## 3. Install the EDA tools

### 3.1 Automatic

```bash
cd ~/Desktop/nithishprojj/silicon-studio && ./scripts/setup-eda-tools.sh
```

The same installer ships inside the app: **Set Up Tools…** (cockpit start page, the Engines panel, or
**Silicon Studio: Set Up Tools** in the Command Palette) runs it in a terminal and refreshes the engine list when it
closes. From a source checkout, `scripts/setup-eda-tools.sh` forwards to
`extensions/silicon-studio/scripts/setup-eda-tools.sh`.

The script runs these steps in order, skips any whose result already exists, and stops at the first error with the
tail of the build log. Run a single step again by naming it, e.g. `./scripts/setup-eda-tools.sh magic netgen`.

| Step | What it does | Result |
| --- | --- | --- |
| `brew` | `brew install yosys icarus-verilog verilator python@3.12 ruby qtbase tcl-tk@8 libx11 cairo make git bazelisk` | front-end tools and build dependencies |
| `pyklayout` | Python 3.12 venv with `pip install klayout` | `~/.silicon-studio/tools/pyenv` |
| `openroad` | nothing when the app bundles it; else builds it with Bazel | `~/.silicon-studio/tools/bin/openroad` |
| `klayout` | builds KLayout 0.30.12 without Qt (with Ruby and Python) and writes the `klayout` wrapper | `~/.silicon-studio/tools/bin/klayout` |
| `magic` | builds Magic with Tcl/Tk 8 | `~/.silicon-studio/tools/bin/magic` |
| `netgen` | builds Netgen with Tcl/Tk 8 | `~/.silicon-studio/tools/bin/netgen` |
| `pdk` | volare: sky130A with only `sky130_fd_sc_hd` (≈134 MB download) | `~/.silicon-studio/pdks/sky130A` |
| `orfs` | sparse clone of OpenROAD-flow-scripts (flow scripts + nangate45 + sky130hd) | `~/.silicon-studio/tools/OpenROAD-flow-scripts` |
| `check` | lists what was found | — |

These are the default places Silicon Studio looks, so nothing needs configuring afterwards. (To install elsewhere, set
`SILICON_TOOLS`, `SILICON_PDKS` and `SILICON_SRC` for the script, then point the `siliconStudio.tools.*Path`,
`siliconStudio.pdk.root` and `siliconStudio.orfs.flowDir` settings at the results.)

### 3.2 By hand (what the script does)

Use these if you want to understand or adapt a step. `T` is the tool prefix, `SRC` a folder for source checkouts.

```bash
export T=$HOME/.silicon-studio/tools SRC=$HOME/.silicon-studio/src && mkdir -p $T/bin $SRC
```

**Homebrew packages.** `qtbase` is only needed because KLayout's build script calls `qmake` even without Qt.
`tcl-tk@8`, not `tcl-tk` (which is Tcl 9): Magic and Netgen expect Tcl 8.6.

```bash
brew install yosys icarus-verilog verilator python@3.12 ruby qtbase tcl-tk@8 libx11 cairo make git bazelisk
```

**KLayout Python module** — merges the routed DEF with the cell layouts into GDSII and OASIS:

```bash
$(brew --prefix python@3.12)/bin/python3.12 -m venv $T/pyenv && $T/pyenv/bin/python3 -m pip install --upgrade pip klayout
```

**OpenROAD.** The project publishes no macOS binaries, but its Bazel build downloads CI-built artifacts from the public
cache, so it takes minutes, not hours. The result is one self-contained binary with the Qt GUI. If Silicon Studio is
already installed from a DMG, it contains this binary: copy it from
`/Applications/Silicon Studio.app/Contents/Resources/app/extensions/silicon-studio/tools/bin/openroad` instead.

```bash
git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/The-OpenROAD-Project/OpenROAD.git $SRC/OpenROAD
```

```bash
cd $SRC/OpenROAD && bazelisk build --//:platform=gui //:openroad && cp -L bazel-bin/openroad $T/bin/openroad && $T/bin/openroad -version
```

**KLayout batch binary** — runs the platforms' DRC/LVS decks. The KLayout app's Homebrew cask is disabled (it fails the
Gatekeeper check), so KLayout is built from source without Qt. That build makes `strmrun` instead of `klayout`, and the
script writes `$T/bin/klayout`, a wrapper that turns `klayout -b -r deck -rd name=value` into
`strmrun deck -v name=value`. Build time ≈ 4 minutes.

```bash
git clone --depth 1 --branch v0.30.12 https://github.com/KLayout/klayout.git $SRC/klayout
```

```bash
cd $SRC/klayout && PYFW=$(brew --prefix python@3.12)/Frameworks/Python.framework/Versions/3.12 && ./build.sh -without-qt -nolibgit2 -libexpat -libcurl -release -qmake $(brew --prefix qtbase)/bin/qmake -ruby $(brew --prefix ruby)/bin/ruby -python $(brew --prefix python@3.12)/bin/python3.12 -pylib $PYFW/lib/libpython3.12.dylib -pyinc $PYFW/include/python3.12 -build $SRC/klayout-build -prefix $T/klayout -option -j$(sysctl -n hw.ncpu)
```

Then write the wrapper (copy `step_klayout` from `extensions/silicon-studio/scripts/setup-eda-tools.sh`, or run
`./scripts/setup-eda-tools.sh klayout`, which reuses the build) and check it:

```bash
~/.silicon-studio/tools/bin/klayout -v
```

**Magic** (≈1 minute). `PYTHON3=` avoids a broken `python3` earlier on `PATH`:

```bash
git clone --depth 1 https://github.com/RTimothyEdwards/magic.git $SRC/magic
```

```bash
cd $SRC/magic && ./configure --prefix=$T/magic --with-tcl=$(brew --prefix tcl-tk@8)/lib --with-tk=$(brew --prefix tcl-tk@8)/lib --x-includes=/opt/homebrew/include --x-libraries=/opt/homebrew/lib --with-cairo=$(brew --prefix cairo)/include LDFLAGS=-L$(brew --prefix cairo)/lib PYTHON3=$(brew --prefix python@3.12)/bin/python3.12 && make -j8 && make install && ln -sf $T/magic/bin/magic $T/bin/magic
```

**Netgen** (≈30 seconds):

```bash
git clone --depth 1 https://github.com/RTimothyEdwards/netgen.git $SRC/netgen
```

```bash
cd $SRC/netgen && ./configure --prefix=$T/netgen --with-tcl=$(brew --prefix tcl-tk@8)/lib --with-tk=$(brew --prefix tcl-tk@8)/lib --x-includes=/opt/homebrew/include --x-libraries=/opt/homebrew/lib && make -j8 && make install && ln -sf $T/netgen/bin/netgen $T/bin/netgen
```

**sky130A PDK** for Magic and Netgen (only the `sky130_fd_sc_hd` library; volare unpacks sky130A and sky130B,
≈760 MB on disk):

```bash
$(brew --prefix python@3.12)/bin/python3.12 -m venv $T/volare-venv && $T/volare-venv/bin/pip install --upgrade pip volare
```

```bash
$T/volare-venv/bin/volare enable --pdk sky130 --pdk-root $HOME/.silicon-studio/pdks -l sky130_fd_sc_hd c6d73a35f524070e85faff4a6a9eef49553ebc2b
```

Silicon Studio sets `PDK_ROOT` for Magic itself (from the setting `siliconStudio.pdk.root`, then `$PDK_ROOT`, then
`~/.silicon-studio/pdks`, then `~/.volare`).

**OpenROAD-flow-scripts** — only needed for `physical.engine: "orfs"`. A sparse clone keeps it small:

```bash
git clone --depth 1 --filter=blob:none --sparse https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts.git $T/OpenROAD-flow-scripts
```

```bash
git -C $T/OpenROAD-flow-scripts sparse-checkout set --no-cone '/*' '!/*/' '/flow/*' '!/flow/*/' '/flow/scripts/' '/flow/util/' '/flow/platforms/common/' '/flow/platforms/nangate45/' '/flow/platforms/sky130hd/' '/flow/platforms/sky130hs/rcx_patterns.rules' '/flow/designs/nangate45/gcd/' '/flow/designs/src/gcd/'
```

ORFS needs GNU make 4 (`gmake`, from `brew install make`); macOS's `/usr/bin/make` 3.81 cannot read its Makefile.
To run ORFS in Docker instead, install Docker Desktop and set `siliconStudio.orfs.mode` to `docker`
(image `openroad/orfs:latest`, setting `siliconStudio.orfs.dockerImage`).

---

## 4A. Install the app from the DMG

Copy `dist/Silicon-Studio-<version>-arm64.dmg` from the first Mac (or build it there with
`./scripts/silicon-studio.sh dmg`), open it and drag **Silicon Studio** to **Applications**. The DMG also contains
**Read Me First.txt** with these steps. Requirements: Apple silicon (M1 or later), macOS 12 or newer — including
macOS 15 Sequoia and macOS 26 Tahoe (Electron 43).

**Why another Mac says "Silicon Studio can't be opened".** macOS only opens downloaded apps without asking when they
are signed with an Apple **Developer ID** and **notarized** by Apple. A build without a Developer ID is ad-hoc signed:
it is intact and runs, but Gatekeeper blocks its first launch on any other Mac (on Sequoia and Tahoe the old
right-click → Open trick no longer works). Allow it once, either way:

- Terminal (all macOS versions):

  ```bash
  xattr -dr com.apple.quarantine "/Applications/Silicon Studio.app"
  ```

- Or open it once, then System Settings → **Privacy & Security** → "Silicon Studio was blocked…" → **Open Anyway**.

**To make the DMG open everywhere without that step**, build it with an Apple Developer ID (Apple Developer Program)
on the first Mac. `scripts/package-mac.sh` then signs every binary with the hardened runtime and Electron's
entitlements, notarizes the app and the DMG, and staples the tickets:

```bash
xcrun notarytool store-credentials silicon-notary --apple-id you@example.com --team-id TEAMID
```

```bash
cd ~/Desktop/nithishprojj/silicon-studio && SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)" NOTARY_PROFILE=silicon-notary ./scripts/silicon-studio.sh dmg
```

The app contains OpenROAD and a WebAssembly Yosys. Everything else (Icarus, Verilator, native Yosys, KLayout, Magic,
Netgen, the PDK, ORFS) comes from **Set Up Tools…** inside the app, or from step 3.

---

## 4B. Build and run from source

**Node 24** (exactly the major version in `silicon-studio/.nvmrc`). Either `brew install node@24` and put
`/opt/homebrew/opt/node@24/bin` first on `PATH`, or unpack the official build into `.tools` (leaves your system Node alone):

```bash
mkdir -p ~/Desktop/nithishprojj/.tools && cd ~/Desktop/nithishprojj/.tools && curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt | grep darwin-arm64.tar.gz
```

Download the file that line names (e.g. `node-v24.21.0-darwin-arm64.tar.gz`) and link it as `node24`:

```bash
cd ~/Desktop/nithishprojj/.tools && curl -fsSLO https://nodejs.org/dist/latest-v24.x/node-v24.21.0-darwin-arm64.tar.gz && tar xzf node-v24.21.0-darwin-arm64.tar.gz && ln -sfn node-v24.21.0-darwin-arm64 node24
```

**A working Python for native modules.** Create `~/Desktop/nithishprojj/.tools/env.sh` (the launcher sources it):

```bash
# Build environment for Silicon Studio: Node 24 and a working python3.
T=$HOME/Desktop/nithishprojj/.tools
mkdir -p "$T/bin" && ln -sfn /opt/homebrew/bin/python3 "$T/bin/python3" && ln -sfn /opt/homebrew/bin/python3 "$T/bin/python"
export PATH="$T/bin:$T/node24/bin:$PATH"
export PYTHON="$T/bin/python3"
```

**Install, compile, launch** (`setup` takes 5–10 minutes the first time; a message about optional built-in extensions
failing to download is harmless):

```bash
cd ~/Desktop/nithishprojj/silicon-studio && ./scripts/silicon-studio.sh setup
```

```bash
cd ~/Desktop/nithishprojj/silicon-studio && ./scripts/silicon-studio.sh desktop ../johnson-counter
```

Other entry points: `./scripts/silicon-studio.sh web` (browser build at <http://localhost:9888>, use Chrome or Safari),
`./scripts/silicon-studio.sh test` (self-checks), `./scripts/silicon-studio.sh dmg` (packages the app and the DMG). After
editing extension code: `npm run gulp compile-extension:silicon-studio`, then **Developer: Reload Window**.

---

## 5. First run: the Johnson counter

1. **File → Open Folder…** → `nithishprojj/johnson-counter` → **Trust** (Silicon Studio stays off in Restricted Mode,
   because it runs tools on your files).
2. The cockpit opens. On the **Overview** tab the Engines panel should show every tool as native:

   | Engine | Expected |
   | --- | --- |
   | yosys, iverilog, vvp, verilator | native (Homebrew) |
   | openroad | native |
   | klayout (Python module) | KLayout DB 0.30.12 |
   | klayoutApp | KLayout 0.30.12 |
   | magic, netgen | 8.3.x, Netgen 1.5.x |
   | make | GNU Make 4.x |

   The same list: **Silicon Studio: Show Engine Status**.
3. Click **Run Full Flow**. Expected results (nangate45):

   | Step | Result |
   | --- | --- |
   | Lint | passed — 0 errors, 0 warnings |
   | Simulation | passed — output matches `tb/johnson_counter.expected` (10 lines) |
   | Synthesis | passed — 5 cells (4 × DFFR_X1, 1 × INV_X1), area 21.81 µm² |
   | Equivalence | passed — proven by induction |
   | Place & route | passed — GDSII written, 0 DRC, setup slack ≈ +7.8 ns, fmax ≈ 460 MHz |
   | Physical verification | inconclusive — DRC clean (129 rules); nangate45 has no LVS deck |

4. **Synthesis tab → Gate-Level Schematic**: four flip-flops in a row with Q̄ of the last fed back to D of the first.
   **Implementation tab**: layout snapshots; **Layout Viewer** for the interactive layout. **Signoff tab**: timing, power,
   IR drop. **Shells tab → DC Shell**: click **Load Project RTL**, **compile_ultra**, **report_area**, **report_timing**.
5. For full DRC **and** LVS, set the platform to **sky130hd** (Implementation tab, or `"platform": "sky130hd"` in
   `silicon.json`) and run the flow again: KLayout DRC/LVS and Magic/Netgen DRC/LVS all report clean.
6. To use OpenROAD-flow-scripts, choose the **OpenROAD-flow-scripts** engine on the Implementation tab (or
   `"engine": "orfs"` under `physical`).

To check the whole installation from the command line:

```bash
cd ~/Desktop/nithishprojj/silicon-studio && PATH=../.tools/node24/bin:$PATH npm run gulp compile-extension:silicon-studio && cd extensions/silicon-studio && node test/johnson.test.js
```

It prints `johnson.test.js: all checks passed` and lists any step it skipped because a tool is missing.

---

## 6. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| A configure script fails with `import: command not found`, or `gyp ERR! find Python` | A broken `python3` earlier on `PATH` (e.g. an empty `~/.local/bin/python3` from uv). Use Homebrew's: `env.sh` (step 4B) or `PYTHON3=$(brew --prefix python@3.12)/bin/python3.12`. |
| Engines list `klayoutApp` unavailable after a `brew upgrade` | The KLayout build links Homebrew Ruby (`libruby.4.0.dylib`). Pin it (`brew pin ruby`) or rebuild: `rm -rf ~/.silicon-studio/tools/klayout ~/.silicon-studio/tools/bin/klayout && ./scripts/setup-eda-tools.sh klayout`. |
| Magic: `RLIMIT_NOFILE is above 1024 and Tcl_Version<9` | Harmless warning. |
| Magic DRC / LVS "needs the sky130A PDK" | Run `./scripts/setup-eda-tools.sh pdk`, or set `siliconStudio.pdk.root` to the folder that contains `sky130A`. |
| Place & route with ORFS: "GNU make is not installed" | `brew install make` (provides `gmake`), or set `siliconStudio.tools.makePath`. |
| ORFS: "Insufficient width … to add straps" | ORFS's own nangate45 power grid does not fit tiny cores; Silicon Studio passes the platform's grid (`PDN_TCL`) — make sure the platform files are intact. |
| Physical verification is *inconclusive* on nangate45 | Expected: FreePDK45 has no LVS deck. Use sky130hd for LVS. |
| Commands do nothing / "no data provider" in the Silicon Studio views | The folder is in Restricted Mode: click it in the status bar → **Trust**. |
| "GDSII not written" in a place-and-route summary | The KLayout Python module is missing: `./scripts/setup-eda-tools.sh pyklayout` or **Silicon Studio: Set Up GDSII Export (KLayout)**. |
| "Could not be opened" / "is damaged" when starting the DMG app | Right-click → **Open**, or `xattr -dr com.apple.quarantine "/Applications/Silicon Studio.app"`. |
| `*** Please use Node.js v24.x` during `setup` | Node on `PATH` is not 24: source `.tools/env.sh` (step 4B). |
| Webviews blank in the browser build | Use Chrome or Safari on `localhost`/`127.0.0.1`. |

The **Silicon Studio** output panel shows every tool command line and its log; each run's inputs, outputs and logs are in
`.silicon/runs/<run-id>/` inside the project.
