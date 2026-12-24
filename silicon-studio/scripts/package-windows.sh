#!/usr/bin/env bash
# Copyright (c) Microsoft Corporation. Licensed under the MIT License.
# Cross-package from macOS with Node 24, NSIS 3, unzip, rsync and 7-Zip.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
cache="$root/../.tools/windows"
dist="$root/../dist"
mkdir -p "$cache" "$dist"
work=$(mktemp -d "$cache/package.XXXXXX")
trap 'rm -rf "$work"' EXIT
runtime="$root/../.tools/eda"
if [[ ! -f "$runtime/runtime.tar.gz" ]]; then ./scripts/build-eda-runtime.sh; fi
(cd "$runtime" && shasum -a 256 -c runtime.tar.gz.sha256)
host="$work/host"
version=$(node -p 'require("./package.json").version')
output="Silicon-Studio-$version-Setup-x64.exe"
url=https://github.com/VSCodium/vscodium/releases/download/1.143.17232/VSCodium-win32-x64-1.143.17232.zip
hash=a1090868af8ac0ac04c22d79fdd02246fa115a78daf38a741d8db06df1753c1d
check() { echo "$hash  $1" | shasum -a 256 -c -; }
if ! check "$cache/host.zip"; then
	curl --fail --location --retry 3 "$url" -o "$work/host.zip"
	check "$work/host.zip"
	mv "$work/host.zip" "$cache/host.zip"
fi
unzip -q "$cache/host.zip" -d "$host"
node_modules/.bin/tsc -p extensions/silicon-studio
app="$host/resources/app"
ext="$app/extensions/silicon-studio"
mkdir -p "$ext"
rsync -a --exclude='*.map' --exclude='.DS_Store' extensions/silicon-studio/{out,media,flow,resources,schemas,scripts,shells,snippets,syntaxes,templates,platforms,walkthroughs,language-configuration.json,package.json,package-lock.json} "$ext/"
if [[ -f extensions/silicon-studio/models/flip/tapeout.gguf ]]; then
	cp -R extensions/silicon-studio/models "$ext/"
fi
cp -R extensions/silicon-studio-theme "$app/extensions/"
(cd "$ext" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund && rm -rf node_modules/.bin)
if find "$ext" -name '*.node' | grep .; then echo 'Unexpected native module in cross-build' >&2; exit 1; fi
node scripts/check-studio-package.mjs "$ext"
# Keep the editor executable and its license intact. Isolate profiles, mutex and updates.
node --input-type=module - "$app/product.json" <<'JS'
import fs from 'node:fs';
const file = process.argv[2];
const product = JSON.parse(fs.readFileSync(file));
const studio = JSON.parse(fs.readFileSync('product.json'));
for (const key of ['nameShort','nameLong','dataFolderName','sharedDataFolderName','win32MutexName','win32AppUserModelId','urlProtocol']) {
	product[key] = studio[key];
}
delete product.updateUrl;
delete product.downloadUrl;
fs.writeFileSync(file, JSON.stringify(product, null, 2));
JS
"${MAKENSIS:-makensis}" -V2 "-DRUNTIME=$runtime" "-DHOST=$host" "-DOUTPUT=$work/$output" "-DVERSION=$version" scripts/studio.nsi
7z t "$work/$output"
7z x -so "$work/$output" incoming/runtime.tar.gz | cmp - "$runtime/runtime.tar.gz"
mv -f "$work/$output" "$dist/$output"
(cd "$dist" && shasum -a 256 "$output" > "$output.sha256")
