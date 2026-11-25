#!/bin/bash
# Shops and people. See scripts/accounts.ts for the commands.
set -e
cd "$(dirname "$0")"
export PATH="$PWD/.tools/node_modules/.bin:$PATH"
export PASCAL_DATA_DIR="${PASCAL_DATA_DIR:-$PWD/data}"
exec bun scripts/accounts.ts "$@"
