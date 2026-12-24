#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
rustc --edition 2021 --crate-type cdylib --target wasm32-unknown-unknown -C opt-level=3 -C panic=abort -C strip=symbols rust/timing.rs -o resources/timing.wasm
