# Silicon Studio 1.141.7 for Mac and 1.141.6 for Windows

The GitHub release uses stable filenames. Local builds include the version after Silicon-Studio. Both local installers live in `dist/` with a SHA-256 file beside each one. They bundle the editor, both platform libraries, six project choices, WebAssembly Yosys, and, when present at build time, the Tapeout model. End users do not need Node, npm or a source checkout.

## Windows x64

1. Use Windows 11 x64, AVX2 and hardware virtualization. Run `Silicon-Studio-Setup-x64.exe`. This unsigned preview uses VSCodium 1.143.17232 with a separate Silicon Studio profile. The executable remains named `VSCodium.exe`.
2. Setup checks the bundled archive and imports a dedicated [WSL 2 distribution](https://learn.microsoft.com/en-us/windows/wsl/use-custom-distro) named `SiliconStudio-EDA-1`. If WSL is missing, Windows may request administrator approval and internet access. Restart if requested. The installer schedules one continuation at the next sign-in. Existing Linux distributions are retained.
3. Setup runs the PWM project through lint, simulation, synthesis, equivalence, floorplan, power grid, placement, clock tree, routing, timing, GDSII and OASIS export, layout inspection and KLayout DRC. It enables Studio’s WSL tool detection after the checks pass. The logs are in `%USERPROFILE%\.silicon-studio\tools\setup-Flow.log`. Retry with **Set Up Tools → RTL to GDSII**.
4. Flip is selected by default. Setup uses an existing Ollama installation or downloads and verifies the 2.1 GB installer, starts the local service and registers Tapeout. You can deselect Flip or retry via **Set Up Tools → Flip runtime**. The EDA tools work independently of Ollama.
5. Open Silicon Studio from Start and choose **Show Engine Status**. Use a local drive for the workspace and the built-in or automatic physical engine. WSL supplies Icarus, VVP, Verilator, Yosys, ABC, OpenROAD, OpenSTA, OpenRCX, Python and KLayout. The bundled Sky130 HD deck checks DRC and LVS. Nangate45 has a DRC deck only. ORFS, Magic and Netgen are optional alternative engines outside the Windows bundle.

Close Studio before upgrading or uninstalling. Windows Settings → Apps removes the editor. Projects, user preferences, the WSL distribution and Ollama models are retained. A successful example run does not certify a design for fabrication.

### Validation scope

The x64 Linux payload ran under emulation on an Apple Silicon host. Both PWM runs produced GDSII, OASIS, SPEF and DEF with zero router DRC violations. Nangate45 had +7.744 ns setup slack and passed KLayout DRC. Sky130 HD had +6.750 ns and passed KLayout DRC and LVS. These are circuit timing results. Native Windows installation, WSL startup, reboot recovery, upgrade and uninstall still need testing on Windows hardware.

## Apple Silicon

Open `Silicon-Studio-arm64.dmg` and drag Silicon Studio to Applications. Use macOS 14 or newer for tool setup. The local build has an ad-hoc signature and lacks Apple notarization. macOS may require approval in Privacy & Security.

Open **Set Up Tools** and select **Install Missing Engines**. Homebrew and Apple Command Line Tools are required for source builds. OpenROAD is bundled. The installer checks the simulation tools and the KLayout Python import. Review the terminal output and Engine Status after setup. Install and start Ollama for Flip, then choose **Choose Flip’s Model**. Install bundled Tapeout Bolt or download Tapeout Core. See [model setup](../silicon-studio/extensions/silicon-studio/flip-model/CORE.md).

## Try a design

On Home, select **Priority Arbiter**. Choose four lanes, a 10 ns period and Nangate45. Run **Simulate**, then view the waveform. When request is binary 0011, the next registered grant should be 0001. Run **Synthesize** to see how much logic this uses.

| Example | Experiment |
| --- | --- |
| Synchronous FIFO | Assert push and pop together at full capacity. Check whether the incoming word was accepted. |
| Registered ALU | Add one to the largest unsigned value. Compare the carry flag with a subtraction that borrows. |
| Priority arbiter | Keep lane zero asserted and see whether other lanes ever win. |
| Serial transmitter | Attempt another load while busy. Inspect the bit order on the waveform. |

These examples accept 2–32 bits or request lanes, an integer clock period of 1–1000 ns and either bundled platform. Each includes editable RTL, a self-checking SystemVerilog bench, an SDC and a project file. The original Johnson and PWM projects remain available.

Use `/review arbiter` or `/testplan arbiter` in Flip. Unchanged generated designs have built-in reference answers. Edits or follow-up instructions use the configured model. Verify suggestions with the simulator. Ordinary questions about placement, congestion and routing can now retrieve the latest physical run.

## Release checks

From the repository root on macOS, run `(cd dist && shasum -a 256 -c *.sha256)`. On Windows, compare `Get-FileHash .\\dist\\Silicon-Studio-1.141.6-Setup-x64.exe` with the accompanying checksum.

The Windows cross-build uses Docker with linux/amd64 support, gzip, Node 24, installed development dependencies, NSIS 3, 7-Zip, unzip, rsync, curl and shasum. The first build runs `scripts/build-eda-runtime.sh` to prepare the compressed distribution in `.tools/eda`. The packaging script verifies the pinned host ZIP and installs the locked production dependencies. The Mac build uses the existing Electron build and dmgbuild. Configure SIGN_IDENTITY and NOTARY_PROFILE for a distribution-signed Mac build.

For a desktop smoke test, install the RTL tools, then run the following with Node 24 from the source tree. The test launches the packaged app in an isolated profile, activates Studio, opens Home and checks simulation and synthesis records for a temporary arbiter.

```sh
node silicon-studio/scripts/test-studio-package.mjs "/Applications/Silicon Studio.app/Contents/MacOS/Silicon Studio"
```

```powershell
node silicon-studio/scripts/test-studio-package.mjs "$env:LOCALAPPDATA\\Programs\\Silicon Studio\\app\\VSCodium.exe"
```

## Rust timing acceleration

Since v1.141.5, Studio bundles a Rust WebAssembly module for the Timing tab on both platforms. It loads locally on the first default histogram with 1,024–262,144 endpoint values. The TypeScript fallback handles other report sizes and custom bin targets. No Rust toolchain or separate WebAssembly runtime is required. The installer build checks the packaged module against the source payload and tests a 5,000-endpoint chart. See the [measurement protocol](../research/README.md).
