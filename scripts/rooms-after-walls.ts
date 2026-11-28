/**
 * Walls traced off the benchmark's plans, raised in the editor's own scene store the way the
 * "户型" panel raises them, and the rooms the editor then finds: once fresh, again after the
 * walls are traced anew over the old ones, and after undo and redo. Looks for a plan that comes
 * out with walls and no rooms, and says whether the walls themselves close any room.
 *
 *   cd packages/quote && bun ../../scripts/rooms-after-walls.ts <folder of grey pictures> [ids]
 *
 * The grey pictures are the benchmark's plans at the size the app traces them (long side at most
 * 1600 px, never enlarged), one `<id>.bin` each: two little-endian 16-bit numbers, width and
 * height, then one byte a pixel (0.299 R + 0.587 G + 0.114 B), as scripts/benchmark.sh writes its
 * own at twice the size. A plan with a few hundred walls takes minutes: the editor's room
 * detection is run five times over it.
 *
 * Columns: walls raised; rooms the server-side finder sees; rooms the editor's detection sees in
 * the walls alone; then in the store (what `raise` saw / after the step) fresh, traced again over
 * the old walls, after undo, after redo, and fresh at 97 % and 103 % of the scale.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  clearSceneHistory,
  DoorNode,
  extractRooms,
  initSpaceDetectionSync,
  LevelNode,
  runAsSingleSceneHistoryStep,
  useScene,
  WallNode,
  WindowNode,
} from '@pascal-app/core'
import { pictureWalls, planNodes, printedWalls } from '../apps/editor/lib/plan-image'
import { areaScale, type PrintedLabel } from '../packages/quote/src/plan-labels'
import { drawnExtent, readPlan } from '../packages/quote/src/plan-read'
import { darkThreshold } from '../packages/quote/src/plan-trace'
import { findRooms } from '../packages/quote/src/room-finder'

;(globalThis as { requestAnimationFrame?: unknown }).requestAnimationFrame ??= (
  callback: (time: number) => void,
) => {
  callback(0)
  return 0
}
;(globalThis as { cancelAnimationFrame?: unknown }).cancelAnimationFrame ??= () => {}

const folder = process.argv[2]
if (!folder) throw new Error('Give the folder of grey pictures')
const root = resolve(import.meta.dir, '..', 'benchmark')
type Plan = { id: number; area: number }
const plans = JSON.parse(readFileSync(join(root, 'plans.json'), 'utf8')) as Plan[]
const labels = JSON.parse(readFileSync(join(root, 'labels.json'), 'utf8')) as Record<
  string,
  PrintedLabel[]
>
const have = new Set(readdirSync(folder))

const LEVEL = 'level_rooms_after_walls' as AnyNodeId
const BUILDING = 'building_rooms_after_walls' as AnyNodeId
const editor = { spaces: {} as unknown, setSpaces: (next: unknown) => (editor.spaces = next) }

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

const rooms = () =>
  Object.values(useScene.getState().nodes).filter(
    (node) => node.type === 'zone' && node.parentId === LEVEL && node.spaceRole === 'room',
  ).length

type Nodes = ReturnType<typeof planNodes>
/** As `raise` in the house panel: walls, then their doors and windows, in one step. */
function raise({ walls, openings }: Nodes, replace = false) {
  let during = 0
  runAsSingleSceneHistoryStep(useScene, () => {
    const scene = useScene.getState()
    if (replace) {
      const old = Object.values(scene.nodes)
        .filter((n) => n.type === 'wall' && n.parentId === LEVEL)
        .map((n) => n.id as AnyNodeId)
      if (old.length > 0) scene.deleteNodes(old)
    }
    scene.createNodes(
      walls.map((wall) => ({ node: WallNode.parse(wall) as AnyNode, parentId: LEVEL })),
    )
    scene.createNodes(
      openings.map(({ kind, ...opening }) => ({
        node: (kind === 'door' ? DoorNode : WindowNode).parse(opening) as AnyNode,
        parentId: opening.wallId as AnyNodeId,
      })),
    )
    // What `raise` itself sees, to name the rooms.
    during = rooms()
  })
  return { during, after: rooms() }
}

/** The same walls again under new ids, as a second reading of the same picture would give. */
const again = (nodes: Nodes, scale = 1): Nodes => {
  const ids = new Map<string, string>()
  const walls = nodes.walls.map((wall) => {
    const id = `wall_${Math.random().toString(36).slice(2, 14)}`
    ids.set(wall.id, id)
    const at = ([x, z]: [number, number]): [number, number] => [x * scale, z * scale]
    return { ...wall, id, start: at(wall.start), end: at(wall.end) }
  })
  return {
    walls,
    openings: nodes.openings.map((o) => ({ ...o, wallId: ids.get(o.wallId)! })),
  }
}

const stop = initSpaceDetectionSync(useScene, { getState: () => editor })
const lines: string[] = []
let zero = 0
const only = process.argv[3]?.split(',')
console.log(
  'plan\tread\twalls\tfinder\tdirect\tfirst(during/after)\tretraced\tundone\tredone\tscale±3%\tseconds',
)
for (const plan of plans) {
  if (!have.has(`${plan.id}.bin`) || (only && !only.includes(String(plan.id)))) continue
  const started = performance.now()
  const raw = readFileSync(join(folder, `${plan.id}.bin`))
  const width = raw.readUInt16LE(0)
  const height = raw.readUInt16LE(2)
  const gray = new Uint8Array(raw.buffer, raw.byteOffset + 4, width * height)
  const picture = { gray, width, height }
  const shade = darkThreshold(gray)
  // The app reads the print first; a plan without enough print is sized by hand. Here the
  // catalogue's area stands in for the person measuring.
  const read = printedWalls(picture, labels[String(plan.id)] ?? [], shade, null)
  const metersPerPixel =
    read?.metersPerPixel ??
    areaScale(
      (by: number) => readPlan(gray, width, height, by, shade),
      plan.area,
      drawnExtent(gray, width, height),
    ).metersPerPixel
  const traced = [...pictureWalls(picture, metersPerPixel, shade), ...(read?.added ?? [])]
  const onFloor = ([x, y]: [number, number]): [number, number] => [
    Math.round((x - (width * metersPerPixel) / 2) * 1000) / 1000,
    Math.round((y - (height * metersPerPixel) / 2) * 1000) / 1000,
  ]
  const nodes = planNodes(traced, onFloor, 2.7)
  const direct = extractRooms(nodes.walls.map((w) => WallNode.parse(w))).length
  const finder = findRooms(traced, 0.05, 0.15).length

  freshScene()
  const first = raise(nodes)
  const retraced = raise(again(nodes), true)
  useScene.temporal.getState().undo()
  const undone = rooms()
  useScene.temporal.getState().redo()
  const redone = rooms()
  // A second reading at a slightly different scale, as two clicks of a hand would give.
  const nudged = [0.97, 1.03].map((by) => {
    freshScene()
    return raise(again(nodes, by)).after
  })
  const row = [
    plan.id,
    read ? 'print' : 'area',
    nodes.walls.length,
    finder,
    direct,
    `${first.during}/${first.after}`,
    `${retraced.during}/${retraced.after}`,
    undone,
    redone,
    nudged.join('/'),
    Math.round((performance.now() - started) / 100) / 10,
  ]
  if (nodes.walls.length > 0 && [first.after, retraced.after, redone, ...nudged].includes(0)) zero++
  lines.push(row.join('\t'))
  console.log(row.join('\t'))
}
stop()
console.log(`\n${zero} of ${lines.length} plans came to walls and no rooms somewhere.`)
