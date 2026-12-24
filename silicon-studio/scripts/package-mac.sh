#!/usr/bin/env bash
# Signs the packaged Silicon Studio.app and writes the DMG (called by ./scripts/silicon-studio.sh dmg).
#   package-mac.sh <path/to/Silicon Studio.app> <out.dmg>
# Signing:
#   SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)"  sign for distribution (hardened runtime, timestamp)
#   NOTARY_PROFILE=<profile>   also notarize and staple; create the profile once with
#                              xcrun notarytool store-credentials <profile> --apple-id <id> --team-id <TEAMID>
#   neither                    ad-hoc signature: the app runs, but other Macs must allow it once (see "Read Me First.txt")
set -euo pipefail

app=$1
dmg=$2
ROOT=$(cd "$(dirname "$0")/.." && pwd)
ENT="$ROOT/build/azure-pipelines/darwin"
identity=${SIGN_IDENTITY:--}
node "$ROOT/scripts/check-studio-package.mjs" "$app/Contents/Resources/app/extensions/silicon-studio"
final=$dmg
work=$(mktemp -d "$(dirname "$final")/.package.XXXXXX")
trap 'rm -rf "$work"' EXIT
dmg="$work/$(basename "$final")"

# Extended attributes (Finder info, quarantine, provenance) break code signatures.
xattr -cr "$app"

sign() { # sign <entitlements|-> <path>
	local flags=(--force --sign "$identity")
	if [[ "$identity" != "-" ]]; then
		flags+=(--options runtime --timestamp)
	fi
	if [[ "$1" != "-" ]]; then
		flags+=(--entitlements "$1")
	fi
	codesign "${flags[@]}" "$2"
}

# Inside out: loose Mach-O files (native modules, dylibs, bundled tools such as openroad), frameworks, helper apps, the app.
while IFS= read -r -d '' f; do
	if file -b "$f" | grep -q 'Mach-O'; then
		sign "$ENT/helper-plugin-entitlements.plist" "$f"
	fi
done < <(find "$app/Contents/Resources" "$app/Contents/Frameworks" -type f \( -perm -u+x -o -name '*.dylib' -o -name '*.node' -o -name '*.so' \) -not -path '*.framework/*' -not -path '*Helper*.app/*' -print0)
for fw in "$app"/Contents/Frameworks/*.framework; do
	sign - "$fw"
done
for helper in "$app"/Contents/Frameworks/*Helper*.app; do
	case "$helper" in
		*"(GPU)"*) e=helper-gpu ;;
		*"(Plugin)"*) e=helper-plugin ;;
		*"(Renderer)"*) e=helper-renderer ;;
		*) e=helper ;;
	esac
	sign "$ENT/$e-entitlements.plist" "$helper"
done
sign "$ENT/app-entitlements.plist" "$app"
codesign --verify --deep --strict "$app"

notarize() { # notarize <file>
	xcrun notarytool submit "$1" --keychain-profile "$NOTARY_PROFILE" --wait
}
if [[ -n "${NOTARY_PROFILE:-}" ]]; then
	zip=$(mktemp -d)/app.zip
	ditto -c -k --keepParent "$app" "$zip"
	notarize "$zip"
	xcrun stapler staple "$app"
fi

stage="$work/stage"
mkdir "$stage"
readme=
if [[ "$identity" == "-" ]]; then
	readme="$stage/Read Me First.txt"
	cat > "$readme" <<'EOF'
Silicon Studio — first launch on this Mac
=========================================

1. Drag "Silicon Studio" onto "Applications".

2. This build is not notarized by Apple, so macOS blocks the first launch
   ("Silicon Studio can't be opened" / "Apple could not verify..."). Allow it once,
   either way:

   a) Terminal (works on every macOS version, including macOS 26 Tahoe):

        xattr -dr com.apple.quarantine "/Applications/Silicon Studio.app"

      then open Silicon Studio normally.

   b) Or: open Silicon Studio once (it is blocked), then System Settings ›
      Privacy & Security › scroll to "Silicon Studio was blocked…" › Open Anyway,
      and confirm with your password.

3. In Silicon Studio click "Set Up Tools…" (cockpit start page or the Silicon Studio
   side bar) to install Yosys, Icarus Verilog, Verilator, KLayout, Magic, Netgen, the
   sky130 PDK and OpenROAD-flow-scripts. It needs Homebrew (https://brew.sh).
   OpenROAD and a WebAssembly Yosys are already inside the app.

Requires a Mac with Apple silicon (M1 or later) and macOS 14 or newer.
EOF
fi

# Styled window (background, icon layout, drag to Applications) via dmgbuild, the tool VS Code's own DMG build uses.
DMGBUILD="$ROOT/../.tools/dmgbuild/bin/dmgbuild"
if [[ ! -x "$DMGBUILD" ]]; then
	python3 -m venv "$ROOT/../.tools/dmgbuild"
	"$ROOT/../.tools/dmgbuild/bin/pip" install -q 'dmgbuild==2.0.0'
fi
extra=()
if [[ -n "$readme" ]]; then
	extra=(-D readme="$readme")
fi
"$DMGBUILD" -s "$ROOT/build/darwin/dmg-settings.py" -D app="$app" -D background="$ROOT/build/darwin/dmg-background.png" \
	"${extra[@]}" "Silicon Studio" "$dmg"
rm -rf "$stage"
sign - "$dmg"
if [[ -n "${NOTARY_PROFILE:-}" ]]; then
	notarize "$dmg"
	xcrun stapler staple "$dmg"
fi
hdiutil verify "$dmg"
mv -f "$dmg" "$final"
dmg=$final
(cd "$(dirname "$final")" && shasum -a 256 "$(basename "$final")" > "$(basename "$final").sha256")
echo "wrote $dmg (signature: $([[ "$identity" == "-" ]] && echo ad-hoc || echo "$identity")${NOTARY_PROFILE:+, notarized})"
