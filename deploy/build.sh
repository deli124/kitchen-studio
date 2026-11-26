#!/usr/bin/env bash
# Builds what runs on the server: no native modules, so the same files work on Intel and ARM Linux.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PWD/.tools/node_modules/.bin:$PWD/node_modules/.bin:$PATH" CI=1 NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
[ -x .tools/node_modules/.bin/bun ] || npm install --prefix .tools --no-audit --no-fund bun@1.4.4 node@24.22.1
[ -d node_modules ] || bun install
# Which code this is, to tell a deployed copy from the one on this computer: the commit, a mark if
# files were changed since, and the minute. The app reports it at /api/health.
BUILD="$(git rev-parse --short HEAD 2>/dev/null || echo none)$([ -z "$(git status --porcelain 2>/dev/null)" ] || echo +)-$(date -u +%Y%m%d%H%M)"
export NEXT_PUBLIC_KS_BUILD="$BUILD"
# A build that fails must not leave the last good package behind to be taken for this one.
OUT="$PWD/deploy/out"
rm -f "$OUT"/kitchen-app.tar.gz "$OUT"/kitchen-tools.tar.gz "$OUT"/BUILD
# A folder name with Chinese letters or spaces trips a build tool, so the build happens in a copy.
WORK="$(mktemp -d /tmp/kitchen-build.XXXXXX)"
trap 'rm -rf "$WORK"' EXIT
echo "==> Copy"
cp -Rc . "$WORK/src" 2>/dev/null || cp -R . "$WORK/src"
cd "$WORK/src"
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
mkdir -p "$OUT"
rm -f packages/cli/build/runtime/apps/editor/.env*
# Written beside and moved into place whole: a package is either the new one or not there.
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$WORK/app.tar.gz" -C packages/cli/build/runtime .
COPYFILE_DISABLE=1 tar --no-xattrs -czf "$WORK/tools.tar.gz" -C "$WORK/tools" .
mv "$WORK/app.tar.gz" "$OUT/kitchen-app.tar.gz"
mv "$WORK/tools.tar.gz" "$OUT/kitchen-tools.tar.gz"
echo "$BUILD" > "$OUT/BUILD"
echo "==> Built $BUILD"
ls -la "$OUT"
