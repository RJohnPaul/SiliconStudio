#!/usr/bin/env bash
# Installs the EDA tool chain; the script ships with the app, see extensions/silicon-studio/scripts/setup-eda-tools.sh.
exec "$(cd "$(dirname "$0")/.." && pwd)/extensions/silicon-studio/scripts/setup-eda-tools.sh" "$@"
