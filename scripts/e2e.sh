#!/usr/bin/env bash
# Starts the package that deploy/build.sh made and runs the browser scenarios against it.
#
#   bash scripts/e2e.sh                 the quick scenarios (about 3 minutes)
#   bash scripts/e2e.sh --slow          and the traced pictures
#   bash scripts/e2e.sh works bim       only these
#
# It tests the package, not the working files: build first. It refuses to run against a package
# that is not the one deploy/out/BUILD names, so a stale server cannot pass for the new code.
set -euo pipefail
# The real folder, not the way it was reached: through a symlink (kitchen-studio -> kitchen-studio.nosync)
# a copy of "$REPO" is a copy of the link, and work meant for the copy would be done here.
cd -P "$(dirname "$0")/.."
REPO="$(pwd -P)"
export PATH="$REPO/.tools/node_modules/.bin:$REPO/node_modules/.bin:$PATH"
[ -f deploy/out/kitchen-app.tar.gz ] && [ -f deploy/out/BUILD ] || { echo "No package. Run: bash deploy/build.sh"; exit 1; }
BUILD="$(cat deploy/out/BUILD)"
WORK="$(mktemp -d /tmp/kitchen-e2e.XXXXXX)"
PORT="${PORT:-3197}"
APORT="$((PORT + 1))"
SERVER=""
ASERVER=""
cleanup() {
  [ -z "$SERVER" ] || kill "$SERVER" 2>/dev/null || true
  [ -z "$ASERVER" ] || kill "$ASERVER" 2>/dev/null || true
  rm -rf "$WORK"
}
trap cleanup EXIT
mkdir -p "$WORK/run" "$WORK/data" "$WORK/accounts"
tar -xzf deploy/out/kitchen-app.tar.gz -C "$WORK/run"
# ANTHROPIC_API_KEY is emptied: no scenario may pay for a reading, whatever key the shell holds.
(cd "$WORK/run" && NODE_ENV=production HOSTNAME=127.0.0.1 PORT="$PORT" PASCAL_DATA_DIR="$WORK/data" ANTHROPIC_API_KEY= exec node apps/editor/server.js) > "$WORK/server.log" 2>&1 &
SERVER=$!
# The same package with accounts on, for what only people with accounts do: the public page and
# asking for a trial, a supplier's, a crew's and a designer's way through. Its own data, its own port.
(cd "$WORK/run" && NODE_ENV=production HOSTNAME=127.0.0.1 PORT="$APORT" PASCAL_DATA_DIR="$WORK/accounts" KS_ACCOUNTS=1 KS_WHATSAPP= ANTHROPIC_API_KEY= exec node apps/editor/server.js) > "$WORK/accounts.log" 2>&1 &
ASERVER=$!
LIVE=""
for _ in $(seq 1 60); do
  LIVE="$(curl -fsS -m 2 "http://127.0.0.1:$PORT/api/health" 2>/dev/null | sed -n 's/.*"build":"\([^"]*\)".*/\1/p' || true)"
  [ -n "$LIVE" ] && break
  sleep 1
done
if [ "$LIVE" != "$BUILD" ]; then
  echo "The server answers with build '${LIVE:-nothing}', the package says '$BUILD'."
  tail -20 "$WORK/server.log"
  exit 1
fi
for _ in $(seq 1 60); do
  curl -fsS -m 2 "http://127.0.0.1:$APORT/api/health" > /dev/null 2>&1 && break
  sleep 1
done
# The first administrator, as on a new server: a one-time link the scenarios open to set a password.
E2E_ADMIN_LINK="$(KS_ACCOUNTS=1 PASCAL_DATA_DIR="$WORK/accounts" PASCAL_PUBLIC_URL="http://localhost:$APORT" bun scripts/accounts.ts admin e2e-admin@kitchen.test | tail -1)"
export E2E_ACCOUNTS="http://localhost:$APORT" E2E_ADMIN_LINK
echo "==> Testing build $BUILD on port $PORT (with accounts on $APORT)"
# E2E_RUN: another script to drive the same server with, as scripts/demo.sh does.
E2E_OUT="${E2E_OUT:-$REPO/e2e/out}" node "${E2E_RUN:-e2e/run.mjs}" "http://localhost:$PORT" "$@"
