#!/usr/bin/env bash
# Silicon Studio: installs the EDA tool chain on a Mac (Apple Silicon, macOS 14+) — see process-setup.md.
#   ./scripts/setup-eda-tools.sh              every step below, skipping what is already installed
#   ./scripts/setup-eda-tools.sh klayout pdk  only the named steps
# Steps: brew  pyklayout  openroad  klayout  magic  netgen  pdk  orfs  check
# Where things go (override with environment variables):
#   SILICON_TOOLS  ~/.silicon-studio/tools   executables in $SILICON_TOOLS/bin (Silicon Studio looks there)
#   SILICON_PDKS   ~/.silicon-studio/pdks    sky130A (volare) for Magic and Netgen
#   SILICON_SRC    ~/.silicon-studio/src      source checkouts and build logs
# Every step is idempotent: re-running it does nothing when its result exists (delete the result to rebuild).
# A failing step does not stop the others; the summary at the end lists what failed (and the exit status is 1).
set -euo pipefail

# The extension folder (in the app bundle, or extensions/silicon-studio in a source checkout).
EXT=$(cd "$(dirname "$0")/.." && pwd)
T=${SILICON_TOOLS:-$HOME/.silicon-studio/tools}
PDKS=${SILICON_PDKS:-$HOME/.silicon-studio/pdks}
SRC=${SILICON_SRC:-$HOME/.silicon-studio/src}
JOBS=$(sysctl -n hw.ncpu)
KLAYOUT_VERSION=v0.30.12
# The sky130 build volare listed first on 2025-08-09 (known good with Magic 8.3 and Netgen 1.5).
SKY130_VERSION=c6d73a35f524070e85faff4a6a9eef49553ebc2b
export HOMEBREW_NO_AUTO_UPDATE=1
# A stale or empty python3 earlier on PATH (e.g. ~/.local/bin/python3) breaks configure scripts: use Homebrew's.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
mkdir -p "$T/bin" "$SRC" "$PDKS"

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
have() { [[ -x "$T/bin/$1" ]] && "$T/bin/$1" "${@:2}" >/dev/null 2>&1; }
brewp() { brew --prefix "$1"; }

step_brew() {
	say 'Homebrew packages'
	command -v brew >/dev/null || { echo 'Install Homebrew first: https://brew.sh' >&2; exit 1; }
	# yosys/icarus/verilator: front end. python@3.12, ruby, qtbase (qmake only), tcl-tk@8, libx11, cairo: KLayout, Magic, Netgen builds.
	# make: GNU make 4 for OpenROAD-flow-scripts. bazelisk: OpenROAD build.
	# One package at a time: a package that fails (conflict, network) does not stop the others.
	local failed=()
	for p in yosys icarus-verilog verilator python@3.12 ruby qtbase tcl-tk@8 libx11 cairo make git bazelisk; do
		brew list --versions "$p" >/dev/null 2>&1 && { echo "present: $p"; continue; }
		brew install "$p" || failed+=("$p")
	done
	[[ ${#failed[@]} -eq 0 ]] || { echo "Homebrew could not install: ${failed[*]} (run 'brew doctor', then this step again)" >&2; return 1; }
}

# Source builds need Apple's compilers (Xcode or the Command Line Tools).
need_cc() {
	xcode-select -p >/dev/null 2>&1 && command -v clang >/dev/null || {
		echo "The Xcode Command Line Tools are missing: run 'xcode-select --install', then run this step again." >&2
		return 1
	}
}

step_pyklayout() {
	say 'KLayout Python module (GDSII merge of the routed design)'
	if "$T/pyenv/bin/python3" -c 'import klayout.db' 2>/dev/null; then echo "present: $T/pyenv"; return; fi
	brew list --versions python@3.12 >/dev/null 2>&1 || brew install python@3.12
	"$(brewp python@3.12)/bin/python3.12" -m venv "$T/pyenv"
	"$T/pyenv/bin/python3" -m pip install --upgrade 'klayout==0.30.14'
	"$T/pyenv/bin/python3" -c 'import klayout.db as db; print(db.__version__)'
}

step_openroad() {
	say 'OpenROAD (place and route, OpenSTA, OpenRCX, PDNSim)'
	if have openroad -version || command -v openroad >/dev/null; then echo 'present'; return; fi
	# The app bundles OpenROAD: nothing to do when the script runs from it.
	for app in "$EXT/tools/bin/openroad" '/Applications/Silicon Studio.app/Contents/Resources/app/extensions/silicon-studio/tools/bin/openroad'; do
		if [[ -x "$app" ]]; then
			echo "bundled with Silicon Studio: $app"
			return
		fi
	done
	# The Bazel build downloads CI-built artifacts from the project's public cache (minutes, not hours).
	[[ -d "$SRC/OpenROAD" ]] || git clone --depth 1 --recurse-submodules --shallow-submodules https://github.com/The-OpenROAD-Project/OpenROAD.git "$SRC/OpenROAD"
	(cd "$SRC/OpenROAD" && bazelisk build --//:platform=gui //:openroad)
	cp -L "$SRC/OpenROAD/bazel-bin/openroad" "$T/bin/openroad"
}

step_klayout() {
	say "KLayout $KLAYOUT_VERSION batch binary with Ruby (runs the platforms' DRC/LVS decks)"
	if have klayout -v; then echo "present: $T/bin/klayout"; return; fi
	need_cc
	[[ -d "$SRC/klayout" ]] || git clone --depth 1 --branch "$KLAYOUT_VERSION" https://github.com/KLayout/klayout.git "$SRC/klayout"
	local pyfw; pyfw="$(brewp python@3.12)/Frameworks/Python.framework/Versions/3.12"
	# -without-qt builds no 'klayout' executable but 'strmrun', which runs Ruby/Python scripts and .lydrc/.lylvs decks.
	(cd "$SRC/klayout" && ./build.sh -without-qt -nolibgit2 -libexpat -libcurl -release \
		-qmake "$(brewp qtbase)/bin/qmake" -ruby "$(brewp ruby)/bin/ruby" \
		-python "$(brewp python@3.12)/bin/python3.12" -pylib "$pyfw/lib/libpython3.12.dylib" -pyinc "$pyfw/include/python3.12" \
		-build "$SRC/klayout-build" -prefix "$T/klayout" -option "-j$JOBS") > "$SRC/klayout-build.log" 2>&1 \
		|| { tail -30 "$SRC/klayout-build.log"; exit 1; }
	# 'klayout -b -r deck -rd name=value' (what Silicon Studio runs) -> 'strmrun deck -v name=value'.
	cat > "$T/bin/klayout" <<EOF
#!/bin/sh
KL="$T/klayout"
export DYLD_LIBRARY_PATH="\$KL:\$KL/db_plugins\${DYLD_LIBRARY_PATH:+:\$DYLD_LIBRARY_PATH}"
script=""
set -- "\$@" --end--
while [ "\$1" != "--end--" ]; do
  case "\$1" in
    -v|--version) echo "KLayout ${KLAYOUT_VERSION#v}"; exit 0 ;;
    -h|--help) echo "usage: klayout -b -r <script.(lydrc|lylvs|drc|lvs|rb|py)> [-rd name=value ...]"; exit 0 ;;
    -b|-z|-zz|-nc|-rx|-ni|-n) ;;
    -r) shift; script="\$1" ;;
    -rd) shift; set -- "\$@" -v "\$1" ;;
    -*) echo "klayout (batch wrapper): unsupported option \$1" >&2; exit 2 ;;
    *) echo "klayout (batch wrapper): ignoring layout file \$1 (use -rd variables)" >&2 ;;
  esac
  shift
done
shift
[ -n "\$script" ] || { echo "klayout (batch wrapper): -r <script> required" >&2; exit 2; }
exec "\$KL/strmrun" "\$script" "\$@"
EOF
	chmod +x "$T/bin/klayout"
	"$T/bin/klayout" -v
}

step_magic() {
	say 'Magic (DRC and extraction for sky130)'
	if have magic -dnull -noconsole --version; then echo "present: $T/bin/magic"; return; fi
	need_cc
	[[ -d "$SRC/magic" ]] || git clone --depth 1 https://github.com/RTimothyEdwards/magic.git "$SRC/magic"
	(cd "$SRC/magic" && ./configure --prefix="$T/magic" --with-tcl="$(brewp tcl-tk@8)/lib" --with-tk="$(brewp tcl-tk@8)/lib" \
		--x-includes=/opt/homebrew/include --x-libraries=/opt/homebrew/lib \
		--with-cairo="$(brewp cairo)/include" LDFLAGS="-L$(brewp cairo)/lib" PYTHON3="$(brewp python@3.12)/bin/python3.12" \
		&& make -j"$JOBS" && make install) > "$SRC/magic-build.log" 2>&1 || { tail -30 "$SRC/magic-build.log"; exit 1; }
	ln -sf "$T/magic/bin/magic" "$T/bin/magic"
	"$T/bin/magic" -dnull -noconsole --version
}

step_netgen() {
	say 'Netgen (LVS)'
	if [[ -x "$T/bin/netgen" ]]; then echo "present: $T/bin/netgen"; return; fi
	need_cc
	[[ -d "$SRC/netgen" ]] || git clone --depth 1 https://github.com/RTimothyEdwards/netgen.git "$SRC/netgen"
	(cd "$SRC/netgen" && ./configure --prefix="$T/netgen" --with-tcl="$(brewp tcl-tk@8)/lib" --with-tk="$(brewp tcl-tk@8)/lib" \
		--x-includes=/opt/homebrew/include --x-libraries=/opt/homebrew/lib \
		&& make -j"$JOBS" && make install) > "$SRC/netgen-build.log" 2>&1 || { tail -30 "$SRC/netgen-build.log"; exit 1; }
	ln -sf "$T/netgen/bin/netgen" "$T/bin/netgen"
	"$T/bin/netgen" -batch < /dev/null | head -1
}

step_pdk() {
	say 'sky130A PDK (sky130_fd_sc_hd only) for Magic and Netgen'
	if [[ -f "$PDKS/sky130A/libs.tech/magic/sky130A.magicrc" ]]; then echo "present: $PDKS/sky130A"; return; fi
	[[ -x "$T/volare-venv/bin/volare" ]] || { "$(brewp python@3.12)/bin/python3.12" -m venv "$T/volare-venv" && "$T/volare-venv/bin/pip" install --upgrade pip volare; }
	"$T/volare-venv/bin/volare" enable --pdk sky130 --pdk-root "$PDKS" -l sky130_fd_sc_hd "$SKY130_VERSION"
}

step_orfs() {
	say 'OpenROAD-flow-scripts (physical.engine "orfs")'
	local dir="$T/OpenROAD-flow-scripts"
	if [[ -f "$dir/flow/Makefile" ]]; then echo "present: $dir"; return; fi
	# Only the flow scripts and the two platforms Silicon Studio uses (the full repository is several GB).
	git clone --depth 1 --filter=blob:none --sparse https://github.com/The-OpenROAD-Project/OpenROAD-flow-scripts.git "$dir"
	git -C "$dir" sparse-checkout set --no-cone '/*' '!/*/' '/flow/*' '!/flow/*/' '/flow/scripts/' '/flow/util/' \
		'/flow/platforms/common/' '/flow/platforms/nangate45/' '/flow/platforms/sky130hd/' '/flow/platforms/sky130hs/rcx_patterns.rules' \
		'/flow/designs/nangate45/gcd/' '/flow/designs/src/gcd/'
}

step_check() {
	say 'Installed engines'
	for t in yosys iverilog vvp verilator gmake; do printf '%-10s %s\n' "$t" "$(command -v "$t" || echo MISSING)"; done
	for t in openroad klayout magic netgen; do printf '%-10s %s\n' "$t" "$( [[ -x "$T/bin/$t" ]] && echo "$T/bin/$t" || { [[ -x "$EXT/tools/bin/$t" ]] && echo "$EXT/tools/bin/$t (bundled)"; } || command -v "$t" || echo MISSING)"; done
	printf '%-10s %s\n' pyklayout "$("$T/pyenv/bin/python3" -c 'import klayout.db as d; print("KLayout DB", d.__version__)' 2>/dev/null || echo MISSING)"
	printf '%-10s %s\n' sky130A "$( [[ -d "$PDKS/sky130A" ]] && echo "$PDKS/sky130A" || echo MISSING)"
	printf '%-10s %s\n' orfs "$( [[ -f "$T/OpenROAD-flow-scripts/flow/Makefile" ]] && echo "$T/OpenROAD-flow-scripts/flow" || echo MISSING)"
	if [[ "$T" != "$HOME/.silicon-studio/tools" ]]; then
		echo "note: SILICON_TOOLS is not the default; set siliconStudio.tools.*Path, siliconStudio.pdk.root and siliconStudio.orfs.flowDir in the settings."
	fi
}

steps=("$@")
all=(brew pyklayout openroad klayout magic netgen pdk orfs)
[[ ${#steps[@]} -gt 0 ]] || steps=("${all[@]}")
for s in "${steps[@]}"; do
	declare -F "step_$s" >/dev/null || { echo "unknown step '$s' (${all[*]} check)" >&2; exit 1; }
done
failed=()
for s in "${steps[@]}"; do
	[[ $s == check ]] && continue
	# A subshell per step: its 'exit 1' or a failing command ends that step only. (Not on the left of ||, where bash ignores set -e.)
	set +e
	( set -euo pipefail; "step_$s" )
	rc=$?
	set -e
	[[ $rc -eq 0 ]] || { failed+=("$s"); printf '\033[31m!! step %s failed\033[0m\n' "$s" >&2; }
done
step_check
# Silicon Studio watches this file and re-detects the engines when it changes.
date > "$T/.setup-stamp"
for s in "${steps[@]}"; do
	if [[ $s == brew ]]; then
		for tool in yosys iverilog vvp; do
			"$tool" -V >/dev/null 2>&1 || failed+=("$tool")
		done
		verilator --version >/dev/null || failed+=(verilator)
	fi
done
if [[ ${#failed[@]} -gt 0 ]]; then
	printf '\n\033[31mFailed steps: %s\033[0m\nBuild logs: %s/*-build.log. Fix the cause and run them again: %s %s\n' "${failed[*]}" "$SRC" "$0" "${failed[*]}" >&2
	exit 1
fi
printf '\n\033[32mAll requested steps finished.\033[0m\n'
