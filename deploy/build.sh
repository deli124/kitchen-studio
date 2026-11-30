#!/usr/bin/env bash
# Builds what runs on the server: no native modules, so the same files work on Intel and ARM Linux.
set -euo pipefail
# The real folder, not the way it was reached: through a symlink (kitchen-studio -> kitchen-studio.nosync)
# a copy of "$REPO" is a copy of the link, and work meant for the copy would be done here.
cd -P "$(dirname "$0")/.."
# One build at a time: two would empty and fill deploy/out under each other, and a deploy could
# upload one's package under the other's name. The lock is a directory (made or refused in one step)
# holding the builder's process id; one left by a build that died is taken over.
LOCK="$PWD/deploy/.build-lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  HOLDER="$(cat "$LOCK/pid" 2>/dev/null || true)"
  if [ -n "$HOLDER" ] && kill -0 "$HOLDER" 2>/dev/null; then
    echo "另一次打包正在进行（进程 $HOLDER），这次不打。等它结束再来。 (Another build, process $HOLDER, is running.)" >&2
    exit 75
  fi
  rm -rf "$LOCK"
  mkdir "$LOCK" || { echo "Could not take the build lock $LOCK" >&2; exit 75; }
fi
echo $$ > "$LOCK/pid"
WORK=""
trap 'rm -rf "$LOCK" ${WORK:+"$WORK"}' EXIT
export PATH="$PWD/.tools/node_modules/.bin:$PWD/node_modules/.bin:$PATH" CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
[ -x .tools/node_modules/.bin/bun ] || npm install --prefix .tools --no-audit --no-fund bun@1.4.4 node@24.22.1
[ -d node_modules ] || bun install
# What goes into the package is the last commit, whatever is being changed in this folder at the
# time, so a deploy never ships half-done work. Only the checks before a commit build what is here
# now, uncommitted changes and all: KS_BUILD_WORKTREE=1 (scripts/verify.sh sets it).
WORKTREE="${KS_BUILD_WORKTREE:-0}"
DIRTY="$([ -z "$(git status --porcelain 2>/dev/null)" ] || echo yes)"
# Which code this is, to tell a deployed copy from the one on this computer: the commit, a mark if
# uncommitted changes are in it, and the minute. The app reports it at /api/health.
BUILD="$(git rev-parse --short HEAD 2>/dev/null || echo none)$([ "$WORKTREE" = 1 ] && [ -n "$DIRTY" ] && echo +)-$(date -u +%Y%m%d%H%M)"
export NEXT_PUBLIC_KS_BUILD="$BUILD"
# A build that fails must not leave the last good package behind to be taken for this one. The new
# package is put together beside it and moved in whole at the end, so deploy/out is only ever one
# build's package and its name.
OUT="$PWD/deploy/out"
NEXT="$PWD/deploy/out.next"
rm -rf "$NEXT" "$OUT.old"
rm -f "$OUT"/kitchen-app.tar.gz "$OUT"/kitchen-tools.tar.gz "$OUT"/BUILD
# A folder name with Chinese letters or spaces trips a build tool, so the build happens in a copy.
WORK="$(mktemp -d /tmp/kitchen-build.XXXXXX)"
echo "==> Copy"
cp -Rc . "$WORK/src" 2>/dev/null || cp -R . "$WORK/src"
cd "$WORK/src"
if [ "$WORKTREE" != 1 ]; then
  # In the copy only, never in the folder being worked in: tracked files back to the last commit,
  # files git does not know and does not ignore taken away. Ignored ones (node_modules, .tools) stay.
  [ "$PWD" = "$WORK/src" ] || { echo "Not in the build copy; stopping." >&2; exit 1; }
  git reset -q --hard HEAD
  git clean -fdq
  [ -n "$DIRTY" ] && echo "==> 有未提交的改动，没有包含在内（Uncommitted changes are not in this package）"
fi
rm -rf data apps/editor/.next packages/cli/build
echo "==> Build"
turbo run build --ui=stream --filter='./packages/*' > "$WORK/packages.log" 2>&1 || { tail -30 "$WORK/packages.log"; exit 1; }
(cd apps/editor && PASCAL_PORTABLE_BUILD=1 node ../../node_modules/next/dist/bin/next build > "$WORK/app.log" 2>&1) || { tail -30 "$WORK/app.log"; exit 1; }
(cd packages/cli && bun scripts/stage-runtime.ts > "$WORK/stage.log" 2>&1) || { tail -30 "$WORK/stage.log"; exit 1; }
mkdir -p "$WORK/tools"
bun build scripts/accounts.ts --target=node --outfile "$WORK/tools/accounts.mjs" > /dev/null
cp scripts/backup.mjs "$WORK/tools/"
echo "==> Compress"
# Caddy hands these files out itself: smaller than Node would send them, and without waking it.
node - packages/cli/build/runtime <<'JS'
const { readdirSync, readFileSync, writeFileSync, mkdirSync, symlinkSync, statSync } = require('node:fs')
const { join } = require('node:path')
const { brotliCompressSync, constants } = require('node:zlib')
const root = process.argv[2]
const app = join(root, 'apps/editor')
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]))
let before = 0
let after = 0
for (const file of [...walk(join(app, '.next/static')), ...walk(join(app, 'public'))]) {
  if (!/\.(js|css|json|svg|wasm|tza|glb|txt)$/.test(file) || statSync(file).size < 1000) continue
  const data = readFileSync(file)
  const small = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } })
  if (small.length > data.length * 0.8) continue
  writeFileSync(`${file}.br`, small)
  before += data.length
  after += small.length
}
mkdirSync(join(root, 'static/_next'), { recursive: true })
symlinkSync('../../apps/editor/.next/static', join(root, 'static/_next/static'))
for (const name of ['decoders', 'fonts', 'icons', 'items', 'material', 'oidn']) symlinkSync(`../apps/editor/public/${name}`, join(root, 'static', name))
console.log(`${(before / 1e6).toFixed(1)} MB -> ${(after / 1e6).toFixed(1)} MB`)
JS
rm -f packages/cli/build/runtime/apps/editor/.env*
# Written beside and moved into place whole: deploy/out is either the new package or not there.
mkdir -p "$NEXT"
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$NEXT/kitchen-app.tar.gz" -C packages/cli/build/runtime .
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$NEXT/kitchen-tools.tar.gz" -C "$WORK/tools" .
echo "$BUILD" > "$NEXT/BUILD"
[ -d "$OUT" ] && mv "$OUT" "$OUT.old"
mv "$NEXT" "$OUT"
rm -rf "$OUT.old"
echo "==> Built $BUILD"
ls -la "$OUT"
