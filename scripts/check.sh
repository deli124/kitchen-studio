#!/usr/bin/env bash
# One command before a commit or a deploy: the code's rules, its types and its unit tests.
#
#   bash scripts/check.sh           everything
#   bash scripts/check.sh quick     without the slower tests of the upstream packages
#
# Runs in a copy under /tmp: a folder name with Chinese letters or spaces makes some tools and
# tests fail for reasons that have nothing to do with the code, and a copy is not disturbed by
# files being edited meanwhile. Ends with a table, and with an error if anything in it failed.
set -uo pipefail
# The real folder, not the way it was reached: through a symlink (kitchen-studio -> kitchen-studio.nosync)
# a copy of "$REPO" is a copy of the link, and work meant for the copy would be done here.
cd -P "$(dirname "$0")/.."
REPO="$(pwd -P)"
export PATH="$REPO/.tools/node_modules/.bin:$REPO/node_modules/.bin:$PATH" CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
WORK="$(mktemp -d /tmp/kitchen-check.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
cp -Rc "$REPO" "$WORK/src" 2>/dev/null || cp -R "$REPO" "$WORK/src"
cd "$WORK/src" || exit 1
# Never in the folder being worked in: its data and its package are not the copy's to throw away.
[ "$(pwd -P)" = "$(cd "$WORK/src" && pwd -P)" ] && [ ! -L "$WORK/src" ] || { echo "Not in the check copy; stopping." >&2; exit 1; }
rm -rf data deploy/out apps/editor/.next/dev

RESULTS=()
FAILED=0
step() {
  local name="$1"; shift
  local log="$WORK/$(echo "$name" | tr -c 'A-Za-z0-9' '_').log"
  local started=$SECONDS
  if "$@" > "$log" 2>&1; then
    RESULTS+=("ok    $name ($((SECONDS - started)) s)")
  else
    RESULTS+=("FAIL  $name ($((SECONDS - started)) s)")
    FAILED=1
    echo "---- $name ----"
    grep -vE '^\s+at |Failed to load material texture|^$' "$log" | tail -40
  fi
}

own=(apps/editor/app apps/editor/components apps/editor/lib apps/editor/proxy.ts packages/quote/src scripts/accounts-e2e.ts scripts/benchmark.ts)
step "Rules (biome)" biome check "${own[@]}"
# The browser scenarios are plain scripts outside the rule checker's reach: at least they must parse.
step "Scenario scripts parse" bash -c 'for f in e2e/*.mjs; do node --check "$f" || exit 1; done'
# Next writes the types of its own pages; without them two pages name a type nobody declared.
step "Page types" bash -c 'cd apps/editor && node ../../node_modules/next/dist/bin/next typegen'
step "Types" bash -c 'cd apps/editor && tsc --noEmit'
# The furnishing and layout tests build every plan and every option; on a busy machine the default
# five seconds for one test is not a failure of the code.
step "Unit tests: quote engine" bash -c 'cd packages/quote && bun test --timeout 30000'
step "Unit tests: app" bash -c 'cd apps/editor && bun test lib proxy.test.ts'
# Upstream editor code changed here runs its own tests: the autosave guard (an undo back to the empty
# plan is saved), direct dragging (the one selected piece of furniture drags without a modifier) and
# the open wall ends' notes, now in the shops' languages.
step "Unit tests: editor (what we changed)" bash -c 'cd packages/editor && bun test src/hooks/use-auto-save.test.ts src/lib/direct-manipulation.test.ts src/lib/floorplan/open-wall-ends.test.ts'
# The plan's furniture move asks our placement advisor (snap to a wall, refuse a spot, report it).
step "Unit tests: nodes (what we changed)" bash -c 'cd packages/nodes && bun test src/item/floorplan-move-advisor.test.ts'
if [ "${1:-}" != "quick" ]; then
  step "Unit tests: viewer" bash -c 'cd packages/viewer && bun test'
fi

echo
printf '%s\n' "${RESULTS[@]}"
[ "$FAILED" = 0 ] && echo "All checks passed." || echo "Some checks failed."
exit "$FAILED"
