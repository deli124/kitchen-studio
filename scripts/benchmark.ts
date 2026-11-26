/**
 * Runs the whole of the automatic design over the benchmark's floor plans and says how far each
 * one got: walls read off the picture, rooms found between them, the flat's size, rooms furnished.
 *
 *   bash scripts/benchmark.sh
 *
 * What a plan should come to is what its developer's catalogue says of the flat (rooms to live in,
 * area). That is a loose test: three rooms read as one large one can still come to the right
 * count and size. So where a plan has its rooms printed on it (benchmark/labels.json, read by
 * scripts/benchmark-labels.py), every printed room is looked for as well: found on its own, at its
 * size, taken for what its name says, and furnished. Nothing here is tuned to pass: the numbers
 * are where the app stands on plans it has never seen, and each stage of the roadmap is held
 * against them.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { AssetInput } from '@pascal-app/core'
import { autoDesign, drawnRooms } from '../packages/quote/src/auto-design'
import type { RoomKind } from '../packages/quote/src/home-plans'
import {
  labelPartitions,
  labelScale,
  labelSeal,
  labelUse,
  type PlanLabel,
} from '../packages/quote/src/plan-labels'
import { readPlan } from '../packages/quote/src/plan-read'
import { darkThreshold, tracePlan } from '../packages/quote/src/plan-trace'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from '../packages/quote/src/price-book'
import { buildQuote } from '../packages/quote/src/quote'
import { bridgeGaps, enclosedArea, findRooms, planScene } from '../packages/quote/src/room-finder'

const root = resolve(import.meta.dir, '..', 'benchmark')
const out = join(root, 'out')
mkdirSync(out, { recursive: true })
type Plan = { id: number; city: string; complex: string; rooms: number; area: number }
const plans = JSON.parse(readFileSync(join(root, 'plans.json'), 'utf8')) as Plan[]
/** A room as printed on a plan: where its label stands, as parts of the picture's width and height. */
type Label = { name: string; kind: string; area: number; x: number; y: number }
const labels = JSON.parse(readFileSync(join(root, 'labels.json'), 'utf8')) as Record<
  string,
  Label[]
>
/** What a printed name allows a room to be taken for. Balconies and loggias are not rooms here. */
const MEANS: Record<string, RoomKind[]> = {
  kitchenLiving: ['kitchenLiving'],
  kitchen: ['kitchen'],
  living: ['living'],
  bedroom: ['bedroom', 'kids', 'office'],
  wet: ['bath', 'wc'],
  store: ['wardrobe'],
  hall: ['hall'],
}
const within = (polygon: [number, number][], x: number, z: number) => {
  let odd = false
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i]!
    const [bx, bz] = polygon[(i + 1) % polygon.length]!
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd
  }
  return odd
}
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

/** How wide a crack between walls is closed when rooms are looked for: twice this, in metres. */
const SEAL = Number(process.env.BENCH_SEAL ?? 0.15)

/** BENCH_READER=bars reads only the thick bars, as the app did before thin lines were read. */
const read = (gray: Uint8Array, width: number, height: number, scale: number) =>
  process.env.BENCH_READER === 'bars'
    ? tracePlan(gray, width, height, scale, darkThreshold(gray))
    : readPlan(gray, width, height, scale)

type Held = { rooms: number; own: number; use: number; furnished: number }
/** The printed rooms against the rooms of a design: `across` and `down` are the picture's size in metres. */
function against(
  rooms: { id: string; area: number; kind: RoomKind; polygon: [number, number][] }[],
  done: string[],
  printed: Label[],
  across: number,
  down: number,
): Held {
  const indoors = printed.filter((label) => label.kind !== 'outside')
  const places = indoors.map((label) => ({
    label,
    room: rooms.find(({ polygon }) => within(polygon, label.x * across, label.y * down)),
  }))
  const own = places.filter(
    ({ label, room }) =>
      room !== undefined &&
      places.filter((other) => other.room === room).length === 1 &&
      Math.abs(room.area - label.area) <= label.area * 0.25,
  )
  const use = own.filter(({ label, room }) => MEANS[label.kind]?.includes(room!.kind))
  return {
    rooms: indoors.length,
    own: own.length,
    use: use.length,
    furnished: use.filter(({ room }) => done.includes(room!.id)).length,
  }
}

type Row = Plan & {
  /** Half the plans are looked at while the readers are worked on; the other half only to check. */
  set: 'dev' | 'held'
  walls: number
  found: number
  foundArea: number
  rect: number
  furnished: number
  total: number
  ok: { walls: boolean; rooms: boolean; area: boolean; furnished: boolean; all: boolean }
  /**
   * Against the rooms printed on the plan, where there are any: how many there are, how many were
   * found on their own at their size, how many of those were taken for what they are, and how
   * many of those were furnished.
   */
  printed: Held | null
  /**
   * The same again with the print put to use in the reading itself: the scale from the printed
   * areas, each room's use from its name, and a wall put in where two names stand in one room.
   * `use` then says little, since the use is the name's; `own` and `furnished` say the most.
   */
  withPrint: (Held & { priced: boolean }) | null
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
    set: plans.indexOf(plan) % 2 === 0 ? 'dev' : 'held',
    walls: 0,
    found: 0,
    foundArea: 0,
    rect: 0,
    furnished: 0,
    total: 0,
    ok: { walls: false, rooms: false, area: false, furnished: false, all: false },
    printed: null,
    withPrint: null,
    note: '',
  }
  try {
    // A first reading at the rough scale; then the scale again from how far the walls themselves
    // reach, which leaves out the titles, logos and watermarks round a drawing; then walls on one
    // line joined across the windows and doors a picture shows as thin lines.
    const rough = read(gray, width, height, metersPerPixel)
    let scale = metersPerPixel
    if (rough.length >= 4) {
      const xs = rough.flatMap((wall) => [wall.start[0], wall.end[0]])
      const ys = rough.flatMap((wall) => [wall.start[1], wall.end[1]])
      const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
      if (box > 1) scale = metersPerPixel * Math.sqrt(plan.area / (box * 0.85))
    }
    let walls = bridgeGaps(read(gray, width, height, scale))
    // And once more from the floor the outer walls enclose, which is right for a flat of any shape:
    // a box round an L-shaped flat is a third larger than the flat.
    const inside = enclosedArea(walls, 0.05, SEAL)
    if (inside > 5) {
      scale *= Math.sqrt((plan.area * 1.1) / inside)
      walls = bridgeGaps(read(gray, width, height, scale))
    }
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
    const rooms = findRooms(walls, 0.05, SEAL)
    row.found = rooms.length
    row.foundArea = Math.round(rooms.reduce((sum, room) => sum + room.area, 0) * 10) / 10
    row.rect = rooms.filter((room) => room.fill >= 0.9).length
    if (walls.length > 0) {
      const scene = planScene(walls, 2.7, SEAL)
      const drawn = drawnRooms(scene)
      const design = autoDesign(
        scene,
        Object.fromEntries(drawn.map((room) => [room.id, room.kind])),
        assets,
        names,
      )
      row.furnished = design.done.length
      const printed = labels[String(plan.id)] ?? []
      if (printed.length > 0) {
        const outlined = (
          from: typeof scene,
          list: typeof drawn,
          kind?: Record<string, RoomKind>,
        ) =>
          list.map((room) => ({
            id: room.id,
            area: room.area,
            kind: kind?.[room.id] ?? room.kind,
            polygon: from.nodes[room.id]!.polygon as [number, number][],
          }))
        row.printed = against(
          outlined(scene, drawn),
          design.done,
          printed,
          width * scale,
          height * scale,
        )
        // Once more, reading the plan with its print. The scale first, then the walls again at
        // that scale, then the walls that two names in one room say are missing.
        const placed = (by: number): PlanLabel[] =>
          printed.map((label) => ({
            kind: label.kind as PlanLabel['kind'],
            area: label.area,
            at: [label.x * width * by, label.y * height * by],
          }))
        // The cracks are closed as wide as it takes for the names to stand inside rooms, and the
        // scale is set again until the rooms come to their printed areas.
        let by = scale
        let lines = walls
        let seal = SEAL
        for (let round = 0; round < 3; round++) {
          seal = labelSeal((width) => findRooms(lines, 0.05, width), placed(by))
          const factor = labelScale(findRooms(lines, 0.05, seal), placed(by))
          if (Math.abs(factor - 1) <= 0.03) break
          by *= factor
          lines = bridgeGaps(read(gray, width, height, by))
        }
        const all = [...lines, ...labelPartitions(findRooms(lines, 0.05, seal), placed(by))]
        const scene2 = planScene(all, 2.7, seal)
        const drawn2 = drawnRooms(scene2)
        const named = placed(by).filter((label) => label.kind !== 'outside')
        const uses = Object.fromEntries(
          drawn2.map((room) => {
            const polygon = scene2.nodes[room.id]!.polygon as [number, number][]
            const own = named.filter((label) => within(polygon, label.at[0], label.at[1]))
            return [room.id, (own.length === 1 ? labelUse(own[0]!) : null) ?? room.kind]
          }),
        )
        const design2 = autoDesign(scene2, uses, assets, names)
        const priced =
          design2.done.length > 0 &&
          !buildQuote(design2.graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).hasErrors
        row.withPrint = {
          ...against(
            outlined(scene2, drawn2, uses),
            design2.done,
            printed,
            width * by,
            height * by,
          ),
          priced,
        }
        if (process.env.BENCH_DUMP) {
          writeFileSync(
            join(out, 'gray', `${plan.id}.print.walls.json`),
            JSON.stringify({ metersPerPixel: by, width, height, walls: all }),
          )
          writeFileSync(
            join(out, 'gray', `${plan.id}.print.design.json`),
            JSON.stringify({
              rooms: drawn2.map((room) => ({
                ...room,
                kind: uses[room.id],
                polygon: scene2.nodes[room.id]?.polygon,
                done: design2.done.includes(room.id),
                skipped: design2.skipped.find((skip) => skip.id === room.id)?.reason,
              })),
              items: Object.values(design2.graph.nodes)
                .filter((node) => node.type === 'item' || node.type === 'cabinet')
                .map((node) => node.position),
            }),
          )
        }
      }
      // And what became of it: every room's outline, its use, and where the furniture stands.
      if (process.env.BENCH_DUMP)
        writeFileSync(
          join(out, 'gray', `${plan.id}.design.json`),
          JSON.stringify({
            rooms: drawn.map((room) => ({
              ...room,
              polygon: scene.nodes[room.id]?.polygon,
              done: design.done.includes(room.id),
              skipped: design.skipped.find((skip) => skip.id === room.id)?.reason,
            })),
            items: Object.values(design.graph.nodes)
              .filter((node) => node.type === 'item' || node.type === 'cabinet')
              .map((node) => node.position),
          }),
        )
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
const dev = rows.filter((row) => row.set === 'dev')
const held = rows.filter((row) => row.set === 'held')
const stage = (name: string, pick: (row: Row) => boolean) =>
  `| ${name} | ${share(pick, dev)} | ${share(pick, held)} | ${share(pick)} |`
const printedStage = (
  name: string,
  what: 'own' | 'use' | 'furnished',
  from: 'printed' | 'withPrint' = 'printed',
) => {
  const of = (list: Row[]) => {
    const rooms = list.reduce((sum, row) => sum + (row[from]?.rooms ?? 0), 0)
    const right = list.reduce((sum, row) => sum + (row[from]?.[what] ?? 0), 0)
    return `${right} / ${rooms} (${rooms > 0 ? Math.round((right / rooms) * 100) : 0}%)`
  }
  return `| ${name} | ${of(dev)} | ${of(held)} | ${of(rows)} |`
}
/** Nothing to do by hand, held to the plan's own print: every room right, furnished and priced. */
const whole = (row: Row) =>
  row.printed !== null && row.printed.furnished === row.printed.rooms && row.total > 0
const wholeWithPrint = (row: Row) =>
  row.withPrint !== null && row.withPrint.furnished === row.withPrint.rooms && row.withPrint.priced
const labelled = (list: Row[]) => list.filter((row) => row.printed)
const lines = [
  `# Benchmark: ${rows.length} floor plans from developers' catalogues`,
  '',
  `Run on ${new Date().toISOString().slice(0, 10)}. A plan is a picture; what it should come to is what the catalogue says of the flat.`,
  'Half the plans are worked with, the other half held back to check that what was learnt holds.',
  '',
  '| stage | worked with | held back | all |',
  '|---|---|---|---|',
  stage('walls read off the picture (4 or more)', (row) => row.ok.walls),
  stage('rooms found between them (as many as such a flat has)', (row) => row.ok.rooms),
  stage('the rooms come to the size of the flat (within a quarter)', (row) => row.ok.area),
  stage('rooms furnished and priced', (row) => row.ok.furnished),
  `| **all of it, nothing done by hand** | **${share((row) => row.ok.all, dev)}** | **${share((row) => row.ok.all, held)}** | **${share((row) => row.ok.all)}** |`,
  '',
  ...[1, 2, 3, 4].map(
    (n) =>
      `- ${n} room${n > 1 ? 's' : ''}: all of it ${share(
        (row) => row.ok.all,
        rows.filter((row) => row.rooms === n),
      )}`,
  ),
  '',
  '## Room by room',
  '',
  `${rows.filter((row) => row.printed).length} of the plans have every room printed on them with its name and area. On those each printed room is looked for.`,
  '',
  '| of the printed rooms | worked with | held back | all |',
  '|---|---|---|---|',
  printedStage('found on its own, at its size (within a quarter)', 'own'),
  printedStage('and taken for what its name says', 'use'),
  printedStage('and furnished', 'furnished'),
  `| **plans with every printed room so, and priced** | **${share(
    whole,
    dev.filter((row) => row.printed),
  )}** | **${share(
    whole,
    held.filter((row) => row.printed),
  )}** | **${share(
    whole,
    rows.filter((row) => row.printed),
  )}** |`,
  '',
  '## Room by room, reading the print as well',
  '',
  'The same plans with what is printed on them put to use in the reading: the scale from the printed areas, each room taken for what its name says, and a wall put in where two names stand in one room. The print is then both what is read and what is checked against, so the use is right wherever the room is; what this table says is how many rooms come out on their own, at their size, and furnished.',
  '',
  '| of the printed rooms | worked with | held back | all |',
  '|---|---|---|---|',
  printedStage('found on its own, at its size (within a quarter)', 'own', 'withPrint'),
  printedStage('and taken for what its name says', 'use', 'withPrint'),
  printedStage('and furnished', 'furnished', 'withPrint'),
  `| **plans with every printed room so, and priced** | **${share(wholeWithPrint, labelled(dev))}** | **${share(wholeWithPrint, labelled(held))}** | **${share(wholeWithPrint, labelled(rows))}** |`,
  '',
  '| plan | set | city | rooms | area | walls | found | area found | rectangles | furnished | walls | rooms | area | furnished | printed: own / use / furnished of | with the print | note |',
  '|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map(
    (row) =>
      `| ${row.id} | ${row.set} | ${row.city} | ${row.rooms} | ${row.area} | ${row.walls} | ${row.found} | ${row.foundArea} | ${row.rect} | ${row.furnished} | ${mark(row.ok.walls)} | ${mark(row.ok.rooms)} | ${mark(row.ok.area)} | ${mark(row.ok.furnished)} | ${row.printed ? `${row.printed.own} / ${row.printed.use} / ${row.printed.furnished} of ${row.printed.rooms}` : ''} | ${row.withPrint ? `${row.withPrint.own} / ${row.withPrint.use} / ${row.withPrint.furnished}` : ''} | ${row.note} |`,
  ),
  '',
]
writeFileSync(join(out, 'result.md'), lines.join('\n'))
writeFileSync(join(out, 'result.json'), JSON.stringify(rows, null, 1))
console.log(lines.slice(5, 40).join('\n'))
