#!/usr/bin/env bash
# Everything that has to hold before a release, in the order that fails fastest:
#
#   1. scripts/check.sh           rules, types, unit tests                     about 1.5 min
#   2. deploy/build.sh            the package that would go to the server      about 3 min
#   3. scripts/accounts-e2e.ts    who may read and change what                 about 1.5 min
#   4. scripts/e2e.sh             the app in a browser, as a shop uses it      about 4 min
#
#   bash scripts/verify.sh            all of it
#   bash scripts/verify.sh --slow     and the traced pictures and the walk-through (about 15 min more)
#
# Stops at the first step that fails. What passes here is the package in deploy/out, by its build
# name, which is what deploy/push.sh uploads.
set -euo pipefail
# The real folder, not the way it was reached: through a symlink (kitchen-studio -> kitchen-studio.nosync)
# a copy of "$REPO" is a copy of the link, and work meant for the copy would be done here.
cd -P "$(dirname "$0")/.."
REPO="$(pwd -P)"
export PATH="$REPO/.tools/node_modules/.bin:$REPO/node_modules/.bin:$PATH"
STARTED=$SECONDS
say() { echo; echo "=== $1 ($((SECONDS - STARTED)) s in) ==="; }

say "1/4 Rules, types, unit tests"
bash scripts/check.sh
say "2/4 Build"
# What is being checked is what is here now, uncommitted changes included (a deploy builds only commits).
KS_BUILD_WORKTREE=1 bash deploy/build.sh
say "3/4 Who may read and change what"
WORK="$(mktemp -d /tmp/kitchen-verify.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
tar -xzf deploy/out/kitchen-app.tar.gz -C "$WORK"
bun scripts/accounts-e2e.ts "$WORK" "$REPO/.tools/node_modules/.bin/node" > "$WORK/accounts.log" 2>&1 || {
  grep -E '^FAIL|checks, ' "$WORK/accounts.log" | head -30
  exit 1
}
grep -E 'checks, ' "$WORK/accounts.log"
say "4/4 The app in a browser"
bash scripts/e2e.sh "$@"
echo
echo "Verified build $(cat deploy/out/BUILD) in $((SECONDS - STARTED)) s."
