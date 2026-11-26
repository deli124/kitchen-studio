/**
 * Reads the print on the benchmark's plans with the app's own reader: the code the browser runs
 * (apps/editor/lib/plan-ocr.ts), the same model files and runtime (apps/editor/public/ocr), here
 * outside a browser. The words are paired by the app's function and written for BENCH_LABELS_IN.
 *
 *   BENCH_OCR=1 bash scripts/benchmark.sh      reads, then runs the benchmark on what was read
 *
 * The pictures come as RGBA bytes written by scripts/benchmark.sh (benchmark/out/rgba). Prints
 * how many of the reference labels (benchmark/labels.json, read by macOS) came back, how many
 * plans would be kept by benchmark-labels' rule, and the time a plan took.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createPlanOcr, type Ort, readPlanWords } from '../apps/editor/lib/plan-ocr'
import { printCoversFlat, printWords, type ReadLabel } from '../packages/quote/src/print-words'

const repo = resolve(import.meta.dir, '..')
const bench = join(repo, 'benchmark')
const models = join(repo, 'apps/editor/public/ocr')
const out = join(bench, 'out', 'ocr')
mkdirSync(join(out, 'words'), { recursive: true })

const ort = (await import(join(models, 'ort.wasm.min.mjs'))) as Ort & {
  env: { wasm: { wasmPaths: string; numThreads: number }; logLevel: string }
}
ort.env.wasm.wasmPaths = `${models}/`
// As in the browser, which is not cross-origin isolated.
ort.env.wasm.numThreads = 1
ort.env.logLevel = 'error'
const ocr = await createPlanOcr(
  ort,
  readFileSync(join(models, 'ppocrv5-mobile-det.onnx')),
  readFileSync(join(models, 'ppocrv5-mobile-cyrillic-rec.onnx')),
  readFileSync(join(models, 'ppocrv5-cyrillic-dict.txt'), 'utf8'),
  { executionProviders: ['wasm'], logSeverityLevel: 3 },
)

const plans = JSON.parse(readFileSync(join(bench, 'plans.json'), 'utf8')) as {
  id: number
  area: number
}[]
const reference = JSON.parse(readFileSync(join(bench, 'labels.json'), 'utf8')) as Record<
  string,
  ReadLabel[]
>
const labels: Record<string, ReadLabel[]> = {}
let took = 0
let slowest = 0
for (const plan of plans) {
  const raw = readFileSync(join(bench, 'out', 'rgba', `${plan.id}.bin`))
  const pixels = {
    width: raw.readUInt16LE(0),
    height: raw.readUInt16LE(2),
    data: new Uint8Array(raw.buffer, raw.byteOffset + 4, raw.length - 4),
  }
  const started = performance.now()
  const words = await readPlanWords(ocr, pixels)
  const time = performance.now() - started
  took += time
  slowest = Math.max(slowest, time)
  writeFileSync(join(out, 'words', `${plan.id}.json`), JSON.stringify(words))
  labels[String(plan.id)] = printWords(words)
}
writeFileSync(join(out, 'labels.json'), JSON.stringify(labels, null, 1))

// Read back: the same kind, the area within 0.06, the place within 6 % of the picture.
const near = (a: ReadLabel, b: ReadLabel) =>
  a.kind === b.kind &&
  Math.abs(a.area - b.area) < 0.06 &&
  Math.abs(a.x - b.x) < 0.06 &&
  Math.abs(a.y - b.y) < 0.06
const all = Object.entries(reference).flatMap(([id, found]) => found.map((label) => [id, label]))
const back = all.filter(([id, label]) =>
  (labels[id as string] ?? []).some((read) => near(read, label as ReadLabel)),
).length
const kept = plans.filter((plan) => printCoversFlat(labels[String(plan.id)] ?? [], plan.area))
console.log(
  `read in the app's way: ${back} / ${all.length} reference labels back, ${kept.length} / ${plans.length} plans complete, ` +
    `${(took / plans.length / 1000).toFixed(2)} s a plan (slowest ${(slowest / 1000).toFixed(2)} s, one thread, no browser)`,
)
