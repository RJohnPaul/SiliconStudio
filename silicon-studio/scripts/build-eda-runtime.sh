#!/usr/bin/env bash
# Copyright (c) Microsoft Corporation. Licensed under the MIT License.
# Build the private x64 WSL distribution on a Docker build host.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="$PWD/.tools/eda"
mkdir -p "$out"
image=${STUDIO_EDA_IMAGE:-silicon-eda:deps}
if [[ -z ${STUDIO_EDA_IMAGE:-} ]]; then
	docker build --platform linux/amd64 -t "$image" - <<'DOCKER'
FROM openroad/orfs@sha256:6e34ceb151064024731d445882e83019d439cb4487e53ca9b8e7e6493f86878b
RUN mv /etc/apt/sources.list.d/docker.list /tmp && apt-get -o Acquire::Retries=3 update && DEBIAN_FRONTEND=noninteractive apt-get -y --no-install-recommends install iverilog verilator klayout
DOCKER
fi
docker run --rm -i --platform linux/amd64 "$image" /bin/bash -se > "$out/rootfs.tar" <<'BUILD'
cd /
useradd --create-home --shell /bin/bash studio
printf '[user]\ndefault=studio\n[interop]\nappendWindowsPath=false\n' >/etc/wsl.conf
printf 'SiliconStudio-EDA-1\n' >/etc/silicon-studio
base=/OpenROAD-flow-scripts/tools/install
ln -s "$base/OpenROAD/bin/openroad" /usr/local/bin/openroad
ln -s "$base/yosys/bin/yosys" /usr/local/bin/yosys
ln -s "$base/yosys/bin/yosys-abc" /usr/local/bin/yosys-abc
printf '%s\n' '#!/bin/sh' 'exec /opt/orfs-python/bin/python3 "$@"' >/usr/local/bin/python3
chmod 755 /usr/local/bin/python3
dpkg-query -W >/etc/silicon-studio-packages
# Retain notices, installed binaries and platform-independent runtime files. The editor supplies both PDK libraries.
tar --numeric-owner --one-file-system --exclude=./etc/hosts --exclude=./etc/hostname --exclude=./etc/resolv.conf \
 --exclude=./var/cache/apt --exclude=./var/lib/apt/lists --exclude=./var/log --exclude=./root/.* \
 --exclude=./OpenROAD-flow-scripts/flow --exclude=./OpenROAD-flow-scripts/tools/install/kepler-formal \
 --exclude=./OpenROAD-flow-scripts/.git --exclude=./opt/orfs-python/lib/python3.14/site-packages/pandas \
 --exclude=./opt/orfs-python/lib/python3.14/site-packages/numpy --exclude=./opt/orfs-python/lib/python3.14/site-packages/numpy.libs \
 --exclude='*/__pycache__' --exclude='./tmp/*' --exclude='./run/*' --exclude='./dev/*' --exclude='./proc/*' --exclude='./sys/*' \
 -cf - .
BUILD
tar -tf "$out/rootfs.tar" | grep -E 'etc/silicon-studio$|bin/openroad$|bin/iverilog$|bin/klayout$'
gzip -6 -c "$out/rootfs.tar" > "$out/runtime.tar.gz.tmp"
mv "$out/runtime.tar.gz.tmp" "$out/runtime.tar.gz"
(cd "$out" && shasum -a 256 runtime.tar.gz >runtime.tar.gz.sha256)
