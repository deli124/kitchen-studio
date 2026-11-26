import type { AssetInput } from '@pascal-app/core'
import { dress } from './dress'
import { furnishRooms, roomNeeds, type StandingRoom } from './home'
import type { DoorPlan, HomePlan, RoomKind, WindowPlan } from './home-plans'
import { createMemoryScene } from './memory-scene'
import { largestInside, openStretches, outlineArea } from './rectilinear'
import type { SceneGraphLike, SceneNode } from './types'

// A design for a plan somebody drew or traced: every room is given a use, then furnished with the
// same furnisher that furnishes the app's own plans. Nothing that is already there is moved.

type Point = [number, number]
export type DrawnRoom = {
  /** The room's zone in the scene. */
  id: string
  name: string
  /** Between the walls, in square metres. */
  area: number
  /** What the room looks like it is for; the person may say otherwise. */
  kind: RoomKind
  /**
   * `ready`: can be furnished. `furnished`: something already stands in it. `shape`: its sides do
   * not run along the plan's two directions, or no rectangle worth furnishing fits inside it.
   */
  state: 'ready' | 'furnished' | 'shape'
}
export type AutoDesign = {
  graph: SceneGraphLike
  /** The rooms that were furnished. */
  done: string[]
  /** The rooms that were not, and why: too small for what they are for, or nothing could be arranged. */
  skipped: { id: string; reason: 'small' | 'layout' }[]
}

const WORDS: [RoomKind, RegExp][] = [
  ['kitchenLiving', /кухня-гостин|ас үй-қонақ|厨房.*客厅|客餐厨|kitchen.?living|studio/i],
  ['kitchen', /кухн|ас үй|асхана|厨|kitchen/i],
  ['living', /гостин|зал|қонақ|客厅|起居|living|lounge/i],
  ['kids', /детск|балалар|儿童|kids|child|nursery/i],
  ['bedroom', /спальн|жатын|卧|bedroom/i],
  ['office', /кабинет|кеңсе|书房|办公|office|study/i],
  ['wc', /туалет|санузел|дәретхана|әжетхана|卫生间|厕|wc|toilet/i],
  ['bath', /ванн|душ|жуын|浴|bath|shower/i],
  ['wardrobe', /гардероб|киім|衣帽|wardrobe|closet/i],
  ['hall', /прихож|коридор|холл|дәліз|玄关|走廊|过道|门厅|hall|corridor|entry/i],
]

type Found = {
  zone: SceneNode
  /**
   * What is furnished: the room itself when it is a rectangle, the largest rectangle inside it
   * when it is an L or the like. Sides on the middle lines of the walls.
   */
  box: { x0: number; z0: number; x1: number; z1: number }
  clear: { x0: number; z0: number; x1: number; z1: number }
  /** Whether there is such a rectangle. */
  rect: boolean
  /** Floor between the walls, the whole room. */
  area: number
  /** Where a side of `box` is not a wall but open to the rest of the room. */
  open: DoorPlan[]
  furnished: boolean
  windows: number
  doors: number
}

function read(graph: SceneGraphLike) {
  const nodes = Object.values(graph.nodes).filter((node) => node.visible !== false)
  const walls = nodes
    .filter((node) => node.type === 'wall')
    .map((node) => ({
      id: node.id,
      a: node.start as Point,
      b: node.end as Point,
      half: Number(node.thickness ?? 0.1) / 2,
    }))
  const hosted = (type: string) =>
    nodes.flatMap((node) => {
      if (node.type !== type) return []
      const wall = walls.find((w) => w.id === node.wallId)
      if (!wall) return []
      const length = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]) || 1
      const along = Number((node.position as number[] | undefined)?.[0] ?? 0) / length
      return [
        {
          x: wall.a[0] + (wall.b[0] - wall.a[0]) * along,
          z: wall.a[1] + (wall.b[1] - wall.a[1]) * along,
          width: Number(node.width ?? 0.9),
          open: node.openingKind === 'opening',
        },
      ]
    })
  const doors: DoorPlan[] = hosted('door').map(({ open, ...door }) => ({
    ...door,
    kind: open ? 'open' : 'door',
  }))
  const windows: WindowPlan[] = hosted('window').map(({ open: _open, ...window }) => window)
  /** Half the wall whose middle runs along this side of a room, or 0 where the side is open. */
  const wallOn = (axis: 0 | 1, at: number, from: number, to: number) => {
    const other = axis === 0 ? 1 : 0
    return (
      walls.find(
        (w) =>
          Math.abs(w.a[axis] - at) < 0.012 &&
          Math.abs(w.b[axis] - at) < 0.012 &&
          Math.min(w.a[other], w.b[other]) < to - 0.01 &&
          Math.max(w.a[other], w.b[other]) > from + 0.01,
      )?.half ?? 0
    )
  }
  const standing = nodes.filter(
    (node) => (node.type === 'item' || node.type === 'cabinet') && Array.isArray(node.position),
  )
  const rooms: Found[] = nodes
    .filter((node) => node.type === 'zone' && Array.isArray(node.polygon))
    .map((zone) => {
      const polygon = zone.polygon as Point[]
      const xs = polygon.map((p) => p[0])
      const zs = polygon.map((p) => p[1])
      const around = {
        x0: Math.min(...xs),
        z0: Math.min(...zs),
        x1: Math.max(...xs),
        z1: Math.max(...zs),
      }
      // A rectangle may have more than four corners written down: where another wall ends on one
      // of its sides the outline has a point in the middle of that side. So: every point on the
      // edge of the box round it, and the outline as large as the box.
      const onSide = (p: Point) =>
        Math.abs(p[0] - around.x0) < 0.02 ||
        Math.abs(p[0] - around.x1) < 0.02 ||
        Math.abs(p[1] - around.z0) < 0.02 ||
        Math.abs(p[1] - around.z1) < 0.02
      const outline = outlineArea(polygon)
      const whole = (around.x1 - around.x0) * (around.z1 - around.z0)
      const plain = polygon.length >= 4 && polygon.every(onSide) && outline > whole * 0.985
      // An L, a T, a room with a corner taken out: furnished in the largest rectangle it holds,
      // when that is a fair part of it. The rest of the room is left clear.
      const inner = plain ? null : largestInside(polygon)
      const core =
        inner && (inner.x1 - inner.x0) * (inner.z1 - inner.z0) >= outline * CORE ? inner : null
      const box = core ?? around
      const clear = {
        x0: box.x0 + wallOn(0, box.x0, box.z0, box.z1),
        x1: box.x1 - wallOn(0, box.x1, box.z0, box.z1),
        z0: box.z0 + wallOn(1, box.z0, box.x0, box.x1),
        z1: box.z1 - wallOn(1, box.z1, box.x0, box.x1),
      }
      const sides = polygon.map((p, i): [Point, Point] => [p, polygon[(i + 1) % polygon.length]!])
      // A door or a window belongs to the room when it stands on any side of its outline.
      const onEdge = (o: { x: number; z: number }) =>
        sides.some(
          ([p, q]) =>
            (Math.abs(p[1] - q[1]) < 0.02 &&
              Math.abs(o.z - p[1]) < 0.02 &&
              o.x > Math.min(p[0], q[0]) &&
              o.x < Math.max(p[0], q[0])) ||
            (Math.abs(p[0] - q[0]) < 0.02 &&
              Math.abs(o.x - p[0]) < 0.02 &&
              o.z > Math.min(p[1], q[1]) &&
              o.z < Math.max(p[1], q[1])),
        )
      const gap = (x: number, z: number, width: number): DoorPlan => ({
        x,
        z,
        width,
        kind: 'open',
      })
      const open: DoorPlan[] = core
        ? [
            ...[core.z0, core.z1].flatMap((z) =>
              openStretches(polygon, 0, z, core.x0, core.x1).map(([a, b]) =>
                gap((a + b) / 2, z, b - a),
              ),
            ),
            ...[core.x0, core.x1].flatMap((x) =>
              openStretches(polygon, 1, x, core.z0, core.z1).map(([a, b]) =>
                gap(x, (a + b) / 2, b - a),
              ),
            ),
          ]
        : []
      // The whole room's floor: its outline less half of each wall along it.
      const walled = sides.reduce((sum, [p, q]) => {
        const axis = Math.abs(p[0] - q[0]) < 0.02 ? 0 : 1
        const other = axis === 0 ? 1 : 0
        const [from, to] = [Math.min(p[other], q[other]), Math.max(p[other], q[other])]
        return sum + (to - from) * wallOn(axis, p[axis], from, to)
      }, 0)
      return {
        zone,
        box,
        clear,
        rect: plain || core !== null,
        area: plain
          ? Math.round((clear.x1 - clear.x0) * (clear.z1 - clear.z0) * 100) / 100
          : Math.round((outline - walled) * 100) / 100,
        open,
        furnished: standing.some((node) => {
          const [x, , z] = node.position as number[]
          return (
            x! > around.x0 &&
            x! < around.x1 &&
            z! > around.z0 &&
            z! < around.z1 &&
            within(polygon, x!, z!)
          )
        }),
        windows: windows.filter(onEdge).length,
        doors: doors.filter(onEdge).length,
      }
    })
  return { rooms, doors, windows, level: nodes.find((node) => node.type === 'level') }
}

const areaOf = (room: Found) => room.area

/** The least of a room that the rectangle furnished in it has to be. */
const CORE = 0.4

function within(polygon: Point[], x: number, z: number) {
  let odd = false
  for (let i = 0; i < polygon.length; i++) {
    const [ax, az] = polygon[i]!
    const [bx, bz] = polygon[(i + 1) % polygon.length]!
    if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd
  }
  return odd
}

/** What a room can be when it is too small for what it looked like. */
const SMALLER: Partial<Record<RoomKind, RoomKind>> = {
  kitchenLiving: 'living',
  living: 'bedroom',
  bedroom: 'kids',
  kids: 'office',
  kitchen: 'office',
  office: 'hall',
  bath: 'wc',
  wardrobe: 'hall',
}

/**
 * What each room is most likely for. A name that says so is believed. For the rest, the plan is
 * read the way flats are built: a room without a window and with several doors is a hall; of the
 * other windowless rooms the largest is the bathroom, the smallest of three or more (or a very
 * small one) the toilet, and any left over a wardrobe. Of the rooms with windows the largest is
 * the living room and the smallest the kitchen; with only two, a second room big enough to sleep
 * in is a bedroom and the kitchen goes into the living room. The others are bedrooms. Nothing
 * here can know where the pipes are, so the person is shown the answer and may change it.
 */
function guess(rooms: Found[]): RoomKind[] {
  const kinds: (RoomKind | null)[] = rooms.map((room) => {
    const name = String(room.zone.name ?? '')
    return WORDS.find(([, words]) => words.test(name))?.[0] ?? null
  })
  const open = () => rooms.map((_, i) => i).filter((i) => kinds[i] === null)
  const has = (kind: RoomKind) => kinds.includes(kind)
  const largestFirst = (list: number[]) =>
    [...list].sort((a, b) => areaOf(rooms[b]!) - areaOf(rooms[a]!))

  for (const i of open()) if (rooms[i]!.windows === 0 && rooms[i]!.doors >= 2) kinds[i] = 'hall'
  const closets = largestFirst(open().filter((i) => rooms[i]!.windows === 0))
  if (closets.length > 0 && !has('bath')) kinds[closets.shift()!] = 'bath'
  const least = closets.at(-1)
  if (least !== undefined && !has('wc') && (closets.length >= 2 || areaOf(rooms[least]!) < 2.6))
    kinds[closets.pop()!] = 'wc'
  for (const i of closets) kinds[i] = has('hall') ? 'wardrobe' : 'hall'

  const lit = largestFirst(open())
  const cooks = has('kitchen') || has('kitchenLiving')
  const lives = has('living') || has('kitchenLiving')
  if (!lives && lit.length > 0) {
    const second = lit[1] === undefined ? 0 : areaOf(rooms[lit[1]]!)
    const shared = !cooks && (lit.length === 1 || (lit.length === 2 && second >= 11.5))
    kinds[lit.shift()!] = shared ? 'kitchenLiving' : 'living'
  }
  if (!has('kitchen') && !has('kitchenLiving') && lit.length > 0) kinds[lit.pop()!] = 'kitchen'
  let bedrooms = kinds.filter((kind) => kind === 'bedroom').length
  for (const i of lit)
    kinds[i] = bedrooms++ === 0 ? 'bedroom' : areaOf(rooms[i]!) < 9 ? 'office' : 'kids'

  // A room too small for what it looked like is the next thing down that fits.
  return rooms.map((room, i) => {
    const side = Math.min(room.clear.x1 - room.clear.x0, room.clear.z1 - room.clear.z0)
    let kind = kinds[i] as RoomKind
    while (side < roomNeeds(kind) - 1e-6 && SMALLER[kind]) kind = SMALLER[kind]!
    return kind
  })
}

/** The rooms of a drawn plan, each with what it seems to be for and whether it can be furnished. */
export function drawnRooms(graph: SceneGraphLike): DrawnRoom[] {
  const { rooms } = read(graph)
  const kinds = guess(rooms)
  return rooms.map((room, i) => ({
    id: room.zone.id,
    name: String(room.zone.name ?? ''),
    area: areaOf(room),
    kind: kinds[i]!,
    state: room.furnished ? 'furnished' : room.rect ? 'ready' : 'shape',
  }))
}

const WET: RoomKind[] = ['bath', 'wc']
/** The names rooms are given when they are found between walls, in the app's languages. */
const NUMBERED = /^\s*(room|комната|бөлме|房间)\s*\d+\s*$/i

/**
 * Furnishes the empty rooms of a drawn plan, each as the kind it is given (`null` leaves a room
 * out). The scene handed in is not changed: the answer is a new one with the furniture in it, the
 * rooms named after their use where they had no name, and a floor laid where there was none.
 */
export function autoDesign(
  graph: SceneGraphLike,
  kinds: Record<string, RoomKind | null>,
  assets: Record<string, AssetInput>,
  names: Record<RoomKind, string>,
): AutoDesign {
  const copy = structuredClone(graph)
  const { rooms, doors, windows, level } = read(copy)
  const out: AutoDesign = { graph: copy, done: [], skipped: [] }
  if (!level) return out
  const scene = createMemoryScene()
  Object.assign(scene.nodes, copy.nodes)
  scene.rootNodeIds.push(...((copy.rootNodeIds ?? []) as typeof scene.rootNodeIds))
  const wanted: (StandingRoom & { id: string })[] = []
  for (const room of rooms) {
    const kind = kinds[room.zone.id]
    if (!kind || !room.rect || room.furnished) continue
    const side = Math.min(room.clear.x1 - room.clear.x0, room.clear.z1 - room.clear.z0)
    if (side < roomNeeds(kind) - 1e-6) {
      out.skipped.push({ id: room.zone.id, reason: 'small' })
      continue
    }
    wanted.push({
      id: room.zone.id,
      clear: room.clear,
      plan: {
        kind,
        x: room.box.x0,
        z: room.box.z0,
        w: room.box.x1 - room.box.x0,
        d: room.box.z1 - room.box.z0,
      },
    })
  }
  const height = Number(level.height ?? 2.7)
  const home: HomePlan = {
    w: 0,
    d: 0,
    rooms: wanted.map((room) => room.plan),
    doors: [...doors, ...rooms.flatMap((room) => room.open)],
    windows,
  }
  const bare = !Object.values(copy.nodes).some((node) => node.type === 'item')
  const failed = furnishRooms(scene, level.id, wanted, home, { ceiling: height * 1000 }, assets)
  for (const room of wanted) {
    if (failed.includes(room.plan)) {
      out.skipped.push({ id: room.id, reason: 'layout' })
      continue
    }
    out.done.push(room.id)
    const zone = scene.nodes[room.id as keyof typeof scene.nodes] as unknown as SceneNode
    const floor = (zone.floor as { finish?: unknown } | undefined) ?? {}
    const patch: Record<string, unknown> = {}
    // A room with no name, or only a number for one, is named after what it has become.
    if (!String(zone.name ?? '').trim() || NUMBERED.test(String(zone.name)))
      patch.name = names[room.plan.kind]
    if (!floor.finish)
      patch.floor = {
        ...floor,
        finish: WET.includes(room.plan.kind)
          ? 'library:flooring-ceramic53'
          : 'library:wood-woodparquet14',
      }
    Object.assign(zone, patch)
  }
  // The small things go in only where nothing stood before, so a second run does not double them.
  if (bare && out.done.length > 0) dress(scene, level.id, assets, height)
  out.graph = {
    ...copy,
    nodes: scene.nodes as unknown as SceneGraphLike['nodes'],
    rootNodeIds: scene.rootNodeIds,
  }
  return out
}
