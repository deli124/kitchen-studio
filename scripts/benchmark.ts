/**
 * Runs the whole of the automatic design over the benchmark's floor plans and says how far each
 * one got: walls read off the picture, rooms found between them, the flat's size, rooms furnished.
 *
 *   bash scripts/benchmark.sh
 *
 * What a plan should come to is what its developer's catalogue says of the flat (rooms to live in,
 * area). Nothing here is tuned to pass: the numbers are where the app stands on plans it has never
 * seen, and each stage of the roadmap is held against them.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AssetInput } from '@pascal-app/core'
import { autoDesign, drawnRooms } from '../packages/quote/src/auto-design'
import type { RoomKind } from '../packages/quote/src/home-plans'
import { darkThreshold, tracePlan } from '../packages/quote/src/plan-trace'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from '../packages/quote/src/price-book'
import { buildQuote } from '../packages/quote/src/quote'
import { bridgeGaps, findRooms, planScene } from '../packages/quote/src/room-finder'

const root = resolve(import.meta.dir, '..', 'benchmark')
const out = join(root, 'out')
mkdirSync(out, { recursive: true })
type Plan = { id: number; city: string; complex: string; rooms: number; area: number }
const plans = JSON.parse(readFileSync(join(root, 'plans.json'), 'utf8')) as Plan[]
const assets = Object.fromEntries(
  (
    JSON.parse(
      readFileSync(
        resolve(import.meta.dir, '../packages/editor/src/components/ui/item-catalog/ks-items.json'),
        'utf8',
      ),
    ) as AssetInput[]
  ).map((asset) => [asset.id, asset]),
)
const kinds: RoomKind[] = [
  'living',
  'kitchenLiving',
  'kitchen',
  'bedroom',
  'kids',
  'office',
  'bath',
  'wc',
  'hall',
  'wardrobe',
]
const names = Object.fromEntries(kinds.map((kind) => [kind, kind])) as Record<RoomKind, string>

type Row = Plan & {
  walls: number
  found: number
  foundArea: number
  rect: number
  furnished: number
  total: number
  ok: { walls: boolean; rooms: boolean; area: boolean; furnished: boolean; all: boolean }
  note: string
}
const rows: Row[] = []
for (const plan of plans) {
  // The picture as grey levels, written by scripts/benchmark.sh: width and height, then the bytes.
  const raw = readFileSync(join(out, 'gray', `${plan.id}.bin`))
  const width = raw.readUInt16LE(0)
  const height = raw.readUInt16LE(2)
  const gray = new Uint8Array(raw.buffer, raw.byteOffset + 4, width * height)
  // The scale nobody gave: the drawing's own extent is taken for the flat, and the flat's area is known.
  let [x0, x1, y0, y1] = [width, 0, height, 0]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (gray[y * width + x]! < 200) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  const metersPerPixel = Math.sqrt(plan.area / Math.max(1, (x1 - x0) * (y1 - y0) * 0.85))
  const row: Row = {
    ...plan,
    walls: 0,
    found: 0,
    foundArea: 0,
    rect: 0,
    furnished: 0,
    total: 0,
    ok: { walls: false, rooms: false, area: false, furnished: false, all: false },
    note: '',
  }
  try {
    // A first reading at the rough scale; then the scale again from how far the walls themselves
    // reach, which leaves out the titles, logos and watermarks round a drawing; then walls on one
    // line joined across the windows and doors a picture shows as thin lines.
    const rough = tracePlan(gray, width, height, metersPerPixel, darkThreshold(gray))
    let scale = metersPerPixel
    if (rough.length >= 4) {
      const xs = rough.flatMap((wall) => [wall.start[0], wall.end[0]])
      const ys = rough.flatMap((wall) => [wall.start[1], wall.end[1]])
      const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
      if (box > 1) scale = metersPerPixel * Math.sqrt(plan.area / (box * 0.85))
    }
    const walls = bridgeGaps(tracePlan(gray, width, height, scale, darkThreshold(gray)))
    row.walls = walls.length
    // For looking at what went wrong: the walls as they were read, to lay over the picture.
    if (process.env.BENCH_DUMP)
      writeFileSync(
        join(out, 'gray', `${plan.id}.walls.json`),
        JSON.stringify({
          metersPerPixel: scale,
          width,
          height,
          threshold: darkThreshold(gray),
          walls,
        }),
      )
    const rooms = findRooms(walls)
    row.found = rooms.length
    row.foundArea = Math.round(rooms.reduce((sum, room) => sum + room.area, 0) * 10) / 10
    row.rect = rooms.filter((room) => room.fill >= 0.9).length
    if (walls.length > 0) {
      const scene = planScene(walls)
      const drawn = drawnRooms(scene)
      const design = autoDesign(
        scene,
        Object.fromEntries(drawn.map((room) => [room.id, room.kind])),
        assets,
        names,
      )
      row.furnished = design.done.length
      if (design.done.length > 0) {
        const quote = buildQuote(design.graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
        row.total = quote.hasErrors ? 0 : quote.total
      }
    }
  } catch (problem) {
    row.note = String(problem).split('\n')[0]!.slice(0, 80)
  }
  // A flat has its rooms to live in, and at least a kitchen or a bathroom and a hall besides.
  const least = plan.rooms + 2
  row.ok.walls = row.walls >= 4
  row.ok.rooms = row.found >= least && row.found <= plan.rooms + 7
  row.ok.area = Math.abs(row.foundArea - plan.area * 0.9) <= plan.area * 0.25
  row.ok.furnished = row.furnished >= least && row.total > 0
  row.ok.all = row.ok.walls && row.ok.rooms && row.ok.area && row.ok.furnished
  rows.push(row)
}

const share = (pick: (row: Row) => boolean, of = rows) =>
  `${of.filter(pick).length} / ${of.length} (${Math.round((of.filter(pick).length / of.length) * 100)}%)`
const mark = (ok: boolean) => (ok ? '✓' : '·')
const lines = [
  `# Benchmark: ${rows.length} floor plans from developers' catalogues`,
  '',
  `Run on ${new Date().toISOString().slice(0, 10)}. A plan is a picture; what it should come to is what the catalogue says of the flat.`,
  '',
  '| stage | passed |',
  '|---|---|',
  `| walls read off the picture (4 or more) | ${share((row) => row.ok.walls)} |`,
  `| rooms found between them (as many as such a flat has) | ${share((row) => row.ok.rooms)} |`,
  `| the flat comes out at its size (within a quarter) | ${share((row) => row.ok.area)} |`,
  `| rooms furnished and priced | ${share((row) => row.ok.furnished)} |`,
  `| **all of it, nothing done by hand** | **${share((row) => row.ok.all)}** |`,
  '',
  ...[1, 2, 3, 4].map(
    (n) =>
      `- ${n} room${n > 1 ? 's' : ''}: all of it ${share(
        (row) => row.ok.all,
        rows.filter((row) => row.rooms === n),
      )}`,
  ),
  '',
  '| plan | city | rooms | area | walls | found | area found | rectangles | furnished | walls | rooms | area | furnished | note |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map(
    (row) =>
      `| ${row.id} | ${row.city} | ${row.rooms} | ${row.area} | ${row.walls} | ${row.found} | ${row.foundArea} | ${row.rect} | ${row.furnished} | ${mark(row.ok.walls)} | ${mark(row.ok.rooms)} | ${mark(row.ok.area)} | ${mark(row.ok.furnished)} | ${row.note} |`,
  ),
  '',
]
writeFileSync(join(out, 'result.md'), lines.join('\n'))
writeFileSync(join(out, 'result.json'), JSON.stringify(rows, null, 1))
console.log(lines.slice(4, 16).join('\n'))
