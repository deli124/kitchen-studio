/**
 * The rooms printed on the benchmark's plans, from the words read off them, paired by the same
 * function the app uses (packages/quote/src/print-words.ts).
 *
 *   bun scripts/benchmark-labels.ts                          benchmark/out/text -> benchmark/labels.json
 *   bun scripts/benchmark-labels.ts <words dir> <out> --all  another reader's words, every plan kept
 *
 * benchmark/labels.json keeps a plan only when the rooms read come to the flat's catalogued area
 * (then no room is missing and no number was misread); it is what the room-by-room test holds the
 * readings to. With --all every plan's labels are written, unfiltered: what a reader gives the app,
 * for BENCH_LABELS_IN.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { type PrintWord, printCoversFlat, printWords } from '../packages/quote/src/print-words'

const root = resolve(import.meta.dir, '..', 'benchmark')
const [words = join(root, 'out', 'text'), out = join(root, 'labels.json')] = process.argv
  .slice(2)
  .filter((arg) => !arg.startsWith('--'))
const all = process.argv.includes('--all')
const plans = JSON.parse(readFileSync(join(root, 'plans.json'), 'utf8')) as {
  id: number
  area: number
}[]
const read = new Set(readdirSync(words))
// In the order of plans.json: an object would put keys that look like numbers in numeric order.
const labels: [string, ReturnType<typeof printWords>][] = []
for (const plan of plans) {
  const file = `${plan.id}.json`
  const found = read.has(file)
    ? printWords(JSON.parse(readFileSync(join(words, file), 'utf8')) as PrintWord[])
    : []
  if (all || printCoversFlat(found, plan.area)) labels.push([String(plan.id), found])
}
// Written as the file always was (Python's json.dumps with indent=1), so that reading the same
// words again leaves it unchanged: an area of 4 is written 4.0.
const value = (v: unknown, pad: string): string => {
  if (typeof v === 'number') return Number.isInteger(v) ? `${v}.0` : String(v)
  if (Array.isArray(v))
    return v.length === 0
      ? '[]'
      : `[\n${v.map((x) => `${pad} ${value(x, `${pad} `)}`).join(',\n')}\n${pad}]`
  if (v && typeof v === 'object')
    return `{\n${Object.entries(v)
      .map(([k, x]) => `${pad} ${JSON.stringify(k)}: ${value(x, `${pad} `)}`)
      .join(',\n')}\n${pad}}`
  return JSON.stringify(v)
}
writeFileSync(
  out,
  `{\n${labels.map(([id, found]) => ` ${JSON.stringify(id)}: ${value(found, ' ')}`).join(',\n')}\n}\n`,
)
const rooms = labels
  .flatMap(([, found]) => found)
  .filter((label) => label.kind !== 'outside').length
const kept = labels.length
console.log(
  all
    ? `${kept} plans written, ${rooms} rooms`
    : `${kept} of ${plans.length} plans have every room printed and read: ${rooms} rooms`,
)
