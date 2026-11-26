#!/usr/bin/env bash
# Makes the demo from the package that deploy/build.sh built: a browser goes through the whole app,
# and what it saw becomes one page with a film of it, in demo/out. About a quarter of an hour, most
# of it tracing the pictures.
#
#   bash deploy/build.sh && bash scripts/demo.sh
#
# Needs Google Chrome and a real graphics card. Open demo/out/index.html when it is done.
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf demo/out
mkdir -p demo/out
E2E_RUN=e2e/demo.mjs E2E_OUT="$PWD/demo/out" bash scripts/e2e.sh
