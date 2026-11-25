#!/bin/bash
# Kitchen Studio: local start. Usage: bash start.sh [dev|prod]
set -e
[ -f ./start.sh ] || cd "$(dirname "$0")"
export PATH="$PWD/.tools/node_modules/.bin:$PWD/node_modules/.bin:$PATH"
export TURBO_TELEMETRY_DISABLED=1 NEXT_TELEMETRY_DISABLED=1 CI=1
export PASCAL_DATA_DIR="${PASCAL_DATA_DIR:-$PWD/data}"
export PORT="${PORT:-3002}"
if [ ! -x .tools/node_modules/.bin/bun ]; then
  npm install --prefix .tools --no-audit --no-fund bun@1.4.4 node@24.22.1
fi
[ -d node_modules ] || bun install
if [ "${1:-prod}" = "dev" ]; then
  [ -f packages/nodes/dist/kitchen.js ] || turbo run build --filter='@pascal-app/*' --ui=stream
  cd apps/editor && exec node ../../node_modules/next/dist/bin/next dev -p "$PORT" -H 127.0.0.1
fi
# Build the first time, and again whenever the code is newer than the last build.
BUILT=apps/editor/.next/BUILD_ID
if [ ! -f "$BUILT" ] || [ -n "$(find apps/editor/app apps/editor/components apps/editor/lib apps/editor/next.config.ts packages/*/src -newer "$BUILT" -type f -print 2>/dev/null | head -1)" ]; then
  rm -f "$BUILT"
  turbo run build --ui=stream
fi
cd apps/editor && exec node ../../node_modules/next/dist/bin/next start -p "$PORT" -H 127.0.0.1
