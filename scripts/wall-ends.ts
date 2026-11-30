/**
 * How clean the walls traced from a plan come out, counted the way the editor marks them in red
 * once they are up: wall ends that are not joined, that overlap another wall, that run alongside
 * one (a double-line wall read as two walls), or that stop short; and the rooms found.
 *
 *   cd packages/quote && bun ../../scripts/wall-ends.ts bench <folder of grey pictures> [ids]
 *   cd packages/quote && bun ../../scripts/wall-ends.ts picture <grey .bin> <metres a pixel>
 *   cd packages/quote && bun ../../scripts/wall-ends.ts cad <drawing.dxf>
 *
 * Grey pictures as for scripts/rooms-after-walls.ts: at the size the app traces them, two
 * little-endian 16-bit numbers (width, height), then one byte a pixel. `bench` reads each plan as
 * the app does (its print when there is enough, else the catalogue's area for the scale) and adds a
 * column: of the rooms printed on the plans, how many the editor found on their own at their size
 * (low, since a scale read off the print a little wrong puts every room's area out);
 * `picture` takes the scale as given, so only the tracing is measured.
 * The last column of `bench` says which plans the dialog tells "could not be read well" (and builds
 * nothing from): `few` walls, or walls `tangled` through each other.
 *
 * WALL_ENDS_DUMP=<file> writes the traced walls of a `picture`; WALL_ENDS_DUMP_ENDS=<file> the
 * walls, rooms and marked ends after raising; WALL_ENDS_DUMP_DIR=<folder> does that for every plan of
 * `bench`, with its scale; WALL_ENDS_LABELS=1 says where each printed room
 * landed; WALL_ENDS_JOIN=1 joins every marked end the way the editor's own button does, to see what
 * that would give; WALL_ENDS_JOIN=safe presses the hint's "Join all" instead. Nothing here is copied into Git but this script: lay-overs of the developers'
 * plans go to a temporary folder only.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  clearSceneHistory,
  DoorNode,
  findOpenWallEnds,
  initSpaceDetectionSync,
  LevelNode,
  planJoinOpenWallEnd,
  runAsSingleSceneHistoryStep,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { pictureWalls, planNodes, printedWalls } from '../apps/editor/lib/plan-image'
import {
  collapseMutualOpenWallEnds,
  joinAllOpenWallEnds,
  visibleOpenWallEnds,
} from '../packages/editor/src/lib/floorplan/open-wall-ends'
import { cadPlan } from '../packages/quote/src/dxf-plan'
import { areaScale, type PrintedLabel } from '../packages/quote/src/plan-labels'
import {
  drawnExtent,
  onLight,
  readingTrouble,
  readPlan,
  withoutWords,
} from '../packages/quote/src/plan-read'
import type { TracedWall } from '../packages/quote/src/plan-trace'

const g = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown }
g.requestAnimationFrame ??= (callback: (time: number) => void) => {
  callback(0)
  return 0
}
g.cancelAnimationFrame ??= () => {}

/**
 * The person's own lighter-darker correction, as the dialog's slider gives it: nought unless they
 * move it (WALL_ENDS_SHADE). Up to round 47 this script passed the picture's dark threshold here,
 * which read every picture as if the slider were pushed all the way to "lighter".
 */
const SHADE = Number(process.env.WALL_ENDS_SHADE ?? 0)

const LEVEL = 'level_wall_ends' as AnyNodeId
const BUILDING = 'building_wall_ends' as AnyNodeId
type Space = { levelId: string; wallIds: string[] }
const editor = {
  spaces: {} as Record<string, Space>,
  setSpaces: (next: Record<string, Space>) => (editor.spaces = next),
}

function freshScene() {
  useScene.setState({
    nodes: {
      [BUILDING]: BuildingNode.parse({ id: BUILDING, children: [LEVEL] }),
      [LEVEL]: LevelNode.parse({
        id: LEVEL,
        parentId: BUILDING,
        children: [],
        level: 0,
        height: 2.7,
      }),
    } as Record<AnyNodeId, AnyNode>,
    rootNodeIds: [BUILDING],
    dirtyNodes: new Set<AnyNodeId>(),
    collections: {},
    materials: {},
    installedPlugins: [],
    readOnly: false,
  } as never)
  clearSceneHistory()
}

type Counts = {
  walls: number
  rooms: number
  /** Ends the editor marks and offers to join; the number in "N wall ends aren't joined". */
  joinable: number
  gap: number
  crosses: number
  parallel: number
  rejected: number
}
/** Where `measure` writes what it marked, for the plan in hand (WALL_ENDS_DUMP_DIR in `bench`). */
let dumpTo: string | null = null
/** Raises the walls as the "户型" panel does and counts what the editor then marks. */
let lastZones: { polygon: [number, number][] }[] = []
function measure(nodes: ReturnType<typeof planNodes>): Counts {
  freshScene()
  editor.spaces = {}
  runAsSingleSceneHistoryStep(useScene, () => {
    const scene = useScene.getState()
    scene.createNodes(
      nodes.walls.map((wall) => ({ node: WallNode.parse(wall) as AnyNode, parentId: LEVEL })),
    )
    scene.createNodes(
      nodes.openings.map(({ kind, ...opening }) => ({
        node: (kind === 'door' ? DoorNode : WindowNode).parse(opening) as AnyNode,
        parentId: opening.wallId as AnyNodeId,
      })),
    )
  })
  const marked = () => {
    const all = useScene.getState().nodes as Record<string, AnyNode>
    const roomWallIds = new Set(Object.values(editor.spaces).flatMap((space) => space.wallIds))
    return collapseMutualOpenWallEnds(
      visibleOpenWallEnds(findOpenWallEnds(all, LEVEL), roomWallIds, false),
      (wallId) => {
        const wall = all[wallId]
        return wall?.type === 'wall'
          ? [wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]]
          : null
      },
    )
  }
  // WALL_ENDS_JOIN=safe: the hint's "Join all", which joins only what closes a room.
  if (process.env.WALL_ENDS_JOIN === 'safe') joinAllOpenWallEnds(LEVEL)
  // WALL_ENDS_JOIN=1: join what the editor marks, as a person clicking each mark would.
  else if (process.env.WALL_ENDS_JOIN)
    for (let pass = 0; pass < 6; pass++) {
      let joined = 0
      for (const end of marked().filter((e) => e.candidate)) {
        const result = planJoinOpenWallEnd(useScene.getState().nodes, end)
        if (!result.ok) continue
        runAsSingleSceneHistoryStep(useScene, () =>
          useScene.getState().applyNodeChanges(result.plan.changes),
        )
        joined++
      }
      if (joined === 0) break
    }
  const all = useScene.getState().nodes as Record<string, AnyNode>
  lastZones = Object.values(all).flatMap((n) =>
    n.type === 'zone' && n.parentId === LEVEL ? [{ polygon: n.polygon as [number, number][] }] : [],
  )
  const ends = marked()
  if (process.env.WALL_ENDS_DUMP_ENDS || dumpTo)
    writeFileSync(
      dumpTo ?? process.env.WALL_ENDS_DUMP_ENDS!,
      JSON.stringify({
        walls: Object.values(all).filter((n) => n.type === 'wall'),
        zones: Object.values(all)
          .filter((n) => n.type === 'zone')
          .map((n) => n.polygon),
        ends: ends.map(({ point, reason, candidate }) => ({ point, reason, to: candidate?.point })),
      }),
    )
  const count = (reason: string) => ends.filter((end) => end.reason === reason).length
  return {
    walls: nodes.walls.length,
    rooms: Object.values(all).filter((n) => n.type === 'zone' && n.parentId === LEVEL).length,
    joinable: ends.filter((end) => end.candidate).length,
    gap: count('gap'),
    crosses: count('crosses'),
    parallel: count('parallel'),
    rejected: count('rejected'),
  }
}

const centred =
  (width: number, height: number) =>
  ([x, y]: [number, number]): [number, number] => [
    Math.round((x - width / 2) * 1000) / 1000,
    Math.round((y - height / 2) * 1000) / 1000,
  ]

function grey(file: string) {
  const raw = readFileSync(file)
  const width = raw.readUInt16LE(0)
  const height = raw.readUInt16LE(2)
  return { gray: new Uint8Array(raw.buffer, raw.byteOffset + 4, width * height), width, height }
}

function tracedPicture(file: string, metersPerPixel: number) {
  const picture = grey(file)
  const traced = pictureWalls(picture, metersPerPixel, SHADE)
  // WALL_ENDS_DUMP=<file>: the traced walls in the picture's metres, to lay over it.
  if (process.env.WALL_ENDS_DUMP)
    writeFileSync(process.env.WALL_ENDS_DUMP, JSON.stringify({ metersPerPixel, walls: traced }))
  return planNodes(
    traced,
    centred(picture.width * metersPerPixel, picture.height * metersPerPixel),
    2.7,
  )
}

function inside(polygon: [number, number][], [x, z]: [number, number]) {
  let odd = false
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i]!
    const [bx, bz] = polygon[(i + 1) % polygon.length]!
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd
  }
  return odd
}
function area(polygon: [number, number][]) {
  let sum = 0
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i]!
    const [bx, bz] = polygon[(i + 1) % polygon.length]!
    sum += ax * bz - bx * az
  }
  return Math.abs(sum) / 2
}

const HEAD =
  'name\twalls\trooms\tjoinable\tgap\tcrosses\tparallel\trejected\tseconds\tprinted rooms found\ttold'
const row = (name: string, c: Counts, started: number) =>
  [
    name,
    c.walls,
    c.rooms,
    c.joinable,
    c.gap,
    c.crosses,
    c.parallel,
    c.rejected,
    Math.round((performance.now() - started) / 100) / 10,
  ].join('\t')

const stop = initSpaceDetectionSync(useScene, { getState: () => editor })
const [mode, ...rest] = process.argv.slice(2)
console.log(HEAD)
if (mode === 'picture') {
  const [file, mpp] = rest
  const started = performance.now()
  console.log(row(basename(file!), measure(tracedPicture(file!, Number(mpp))), started))
} else if (mode === 'cad') {
  const started = performance.now()
  const plan = cadPlan(readFileSync(rest[0]!, 'utf8'))
  if ('problem' in plan) throw new Error(plan.problem)
  const nodes = planNodes(plan.walls as TracedWall[], centred(plan.width, plan.height), 2.7)
  console.log(row(basename(rest[0]!), measure(nodes), started))
} else if (mode === 'bench') {
  const [folder, ids] = rest
  const root = resolve(import.meta.dir, '..', 'benchmark')
  const plans = JSON.parse(readFileSync(join(root, 'plans.json'), 'utf8')) as {
    id: number
    area: number
  }[]
  const labels = JSON.parse(readFileSync(join(root, 'labels.json'), 'utf8')) as Record<
    string,
    PrintedLabel[]
  >
  const have = new Set(readdirSync(folder!))
  const only = ids?.split(',')
  const total: Counts = {
    walls: 0,
    rooms: 0,
    joinable: 0,
    gap: 0,
    crosses: 0,
    parallel: 0,
    rejected: 0,
  }
  const labelled = { printed: 0, own: 0 }
  let told = 0
  for (const plan of plans) {
    if (!have.has(`${plan.id}.bin`) || (only && !only.includes(String(plan.id)))) continue
    const started = performance.now()
    // Light walls on a dark ground turned round first, as the app's planGray does.
    const loaded = grey(join(folder!, `${plan.id}.bin`))
    const raw = { ...loaded, gray: onLight(loaded.gray) }
    // The words the app's reader read off the plan (benchmark/out/ocr/words) taken out first, as
    // the app does; WALL_ENDS_WORDS=0 leaves them in.
    const wordsFile = join(root, 'out', 'ocr', 'words', `${plan.id}.json`)
    const picture =
      process.env.WALL_ENDS_WORDS !== '0' && existsSync(wordsFile)
        ? {
            ...raw,
            gray: withoutWords(
              raw.gray,
              raw.width,
              raw.height,
              JSON.parse(readFileSync(wordsFile, 'utf8')),
            ),
          }
        : raw
    const { gray, width, height } = picture
    const shade = SHADE
    const read = printedWalls(picture, labels[String(plan.id)] ?? [], shade, null)
    const metersPerPixel =
      read?.metersPerPixel ??
      areaScale(
        (by: number) => readPlan(gray, width, height, by, shade),
        plan.area,
        drawnExtent(gray, width, height),
      ).metersPerPixel
    if (process.env.WALL_ENDS_DUMP_ENDS) console.error(`metres a pixel ${metersPerPixel}`)
    const seen = pictureWalls(picture, metersPerPixel, shade)
    // What the dialog says of it: a plain reading, or "could not be read well" and nothing built.
    const trouble = readingTrouble(read?.walls ?? seen)
    if (trouble) told++
    const traced = [...seen, ...(read?.added ?? [])]
    if (process.env.WALL_ENDS_DUMP_DIR) {
      // WALL_ENDS_DUMP_DIR=<folder>: each plan's walls, rooms and marked ends, with its scale and
      // size, to lay over its picture (in a temporary folder: the plans are not ours).
      dumpTo = join(process.env.WALL_ENDS_DUMP_DIR, `${plan.id}.json`)
      writeFileSync(
        join(process.env.WALL_ENDS_DUMP_DIR, `${plan.id}.scale.json`),
        JSON.stringify({ metersPerPixel, width, height }),
      )
    }
    const counts = measure(
      planNodes(traced, centred(width * metersPerPixel, height * metersPerPixel), 2.7),
    )
    for (const key of Object.keys(total) as (keyof Counts)[]) total[key] += counts[key]
    // Each room printed on the plan: found on its own (its label alone in a room) at its size.
    const printed = (labels[String(plan.id)] ?? []).filter(
      (l) => l.kind !== 'outside' && l.area > 0,
    )
    const [w, h] = [width * metersPerPixel, height * metersPerPixel]
    const home = printed.map((l) => {
      const at: [number, number] = [l.x * w - w / 2, l.y * h - h / 2]
      return lastZones.findIndex((z) => inside(z.polygon, at))
    })
    const own = printed.filter((l, i) => {
      const zone = lastZones[home[i]!]
      return (
        zone &&
        home.filter((other) => other === home[i]).length === 1 &&
        Math.abs(area(zone.polygon) - l.area) <= l.area * 0.25
      )
    }).length
    if (process.env.WALL_ENDS_LABELS)
      for (const [i, l] of printed.entries())
        console.error(
          `${l.name} ${l.area} m²: room ${home[i]} of ${lastZones.length}`,
          home[i]! >= 0 ? `${area(lastZones[home[i]!]!.polygon).toFixed(1)} m²` : '',
        )
    labelled.printed += printed.length
    labelled.own += own
    console.log(
      `${row(String(plan.id), counts, started)}\t${own}/${printed.length}\t${trouble ?? ''}`,
    )
  }
  console.log(
    `${row('total', total, performance.now())}\t${labelled.own}/${labelled.printed}\t${told}`,
  )
} else throw new Error('bench, picture or cad')
stop()
