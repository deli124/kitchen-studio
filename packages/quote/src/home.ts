import {
  type AnyNode,
  type AnyNodeId,
  type AssetInput,
  BuildingNode,
  CeilingNode,
  DoorNode,
  ItemNode,
  LevelNode,
  SiteNode,
  SlabNode,
  WallNode,
  WindowNode,
  ZoneNode,
} from '@pascal-app/core'
import { z } from 'zod'
import { dress } from './dress'
import {
  fitPlan,
  HOME_IDS,
  HOME_PLANS,
  type HomePlan,
  ROOM_IDS,
  type RoomKind,
  type RoomPlan,
  singleRoom,
} from './home-plans'
import {
  addDrawers,
  addKitchen,
  addVanity,
  addWardrobe,
  DEFAULT_BRIEF,
  type KitchenBrief,
  LayoutError,
  type MemoryScene,
} from './layout'
import { createMemoryScene } from './memory-scene'
import type { SceneGraphLike } from './types'

const OUTER = 0.2
const INNER = 0.1

export const HomeBriefSchema = z.object({
  plan: z.union([z.enum(HOME_IDS), z.enum(ROOM_IDS)]),
  /** Whole size in mm: outer walls for a home, clear size for one room. */
  width: z.number().int().min(1400).max(20000),
  depth: z.number().int().min(1400).max(16000),
  ceiling: z.number().int().min(2200).max(4000),
  mirror: z.boolean(),
  furniture: z.boolean(),
  frontStyle: z.enum(['slab', 'shaker', 'raised-arch']),
  handle: z.enum(['bar', 'knob', 'cutout', 'none']),
  wardrobeDoors: z.enum(['hinged', 'sliding', 'mirror']),
})
export type HomeBrief = z.infer<typeof HomeBriefSchema>

const isHome = (id: HomeBrief['plan']): id is (typeof HOME_IDS)[number] =>
  (HOME_IDS as readonly string[]).includes(id)

export function homePlan(brief: HomeBrief): HomePlan {
  const w = brief.width / 1000
  const d = brief.depth / 1000
  if (!isHome(brief.plan))
    return fitPlan(singleRoom(brief.plan, w, d), w + OUTER, d + OUTER, brief.mirror)
  return fitPlan(HOME_PLANS[brief.plan], w, d, brief.mirror)
}

/** Metres a room needs inside, so a plan squeezed too far says so instead of making a useless room. */
const MIN_SIDE: Record<RoomKind, number> = {
  living: 2.6,
  kitchenLiving: 2.8,
  kitchen: 2.2,
  bedroom: 2.6,
  kids: 2.3,
  office: 2,
  bath: 1.6,
  wc: 0.85,
  hall: 1,
  wardrobe: 1.1,
}

// ── Walls ──

type Segment = { from: [number, number]; to: [number, number]; outer: boolean; id: string }
const EPS = 1e-6
const round = (n: number) => Math.round(n * 1e4) / 1e4

/** Every wall once, cut where other walls meet it, so corners join and rooms close. */
export function wallSegments(plan: HomePlan): Omit<Segment, 'id'>[] {
  const out: Omit<Segment, 'id'>[] = []
  for (const axis of ['x', 'z'] as const) {
    const lines = new Map<number, [number, number][]>()
    const add = (at: number, a: number, b: number) =>
      lines.set(round(at), [...(lines.get(round(at)) ?? []), [round(a), round(b)]])
    for (const room of plan.rooms) {
      if (axis === 'x') {
        add(room.z, room.x, room.x + room.w)
        add(room.z + room.d, room.x, room.x + room.w)
      } else {
        add(room.x, room.z, room.z + room.d)
        add(room.x + room.w, room.z, room.z + room.d)
      }
    }
    for (const [at, spans] of lines) {
      const cuts = new Set(spans.flat())
      for (const room of plan.rooms) {
        const [near, far, a, b] =
          axis === 'x'
            ? [room.z, room.z + room.d, room.x, room.x + room.w]
            : [room.x, room.x + room.w, room.z, room.z + room.d]
        if (at >= near - EPS && at <= far + EPS) for (const c of [a, b]) cuts.add(round(c))
      }
      const points = [...cuts].sort((a, b) => a - b)
      for (let i = 0; i + 1 < points.length; i++) {
        const [a, b] = [points[i]!, points[i + 1]!]
        if (b - a < 0.01 || !spans.some(([s, e]) => s <= a + EPS && e >= b - EPS)) continue
        const edge = axis === 'x' ? plan.d : plan.w
        out.push({
          from: axis === 'x' ? [a, at] : [at, a],
          to: axis === 'x' ? [b, at] : [at, b],
          outer: at < EPS || at > edge - EPS,
        })
      }
    }
  }
  return out
}

// ── Furnishing ──

type Side = 'N' | 'S' | 'W' | 'E'
type Box = { x0: number; z0: number; x1: number; z1: number }
type Span = { from: number; to: number }
/** The clear space of one room and what is already taken in it. */
class Room {
  readonly box: Box
  readonly taken: Box[] = []
  /** Fixed furniture: nothing hangs over it or lies under it. */
  readonly fixed: Box[] = []
  readonly doors: Record<Side, Span[]> = { N: [], S: [], W: [], E: [] }
  readonly windows: Record<Side, Span[]> = { N: [], S: [], W: [], E: [] }

  /** `clear`: the space between the walls as measured, for a room that was drawn and not planned. */
  constructor(
    readonly plan: RoomPlan,
    home: HomePlan,
    clear?: Box,
  ) {
    const inset = (at: number, edge: number) =>
      at < EPS || at > edge - EPS ? OUTER / 2 : INNER / 2
    this.box = clear ?? {
      x0: round(plan.x + inset(plan.x, home.w)),
      x1: round(plan.x + plan.w - inset(plan.x + plan.w, home.w)),
      z0: round(plan.z + inset(plan.z, home.d)),
      z1: round(plan.z + plan.d - inset(plan.z + plan.d, home.d)),
    }
    for (const o of home.doors)
      this.opening(o.x, o.z, o.width, this.doors, o.kind === 'open' ? 0.5 : 0.85)
    for (const o of home.windows) this.opening(o.x, o.z, o.width, this.windows, 0)
  }

  private opening(x: number, z: number, width: number, into: Record<Side, Span[]>, clear: number) {
    const { plan, box } = this
    const inX = x > plan.x + 0.05 && x < plan.x + plan.w - 0.05
    const inZ = z > plan.z + 0.05 && z < plan.z + plan.d - 0.05
    const half = width / 2 + 0.06
    const put = (side: Side, at: number, area: Box) => {
      into[side].push({ from: at - half, to: at + half })
      if (clear > 0) this.taken.push(area)
    }
    if (inX && Math.abs(z - plan.z) < 0.02)
      put('N', x, { x0: x - half, x1: x + half, z0: box.z0, z1: box.z0 + clear })
    if (inX && Math.abs(z - plan.z - plan.d) < 0.02)
      put('S', x, { x0: x - half, x1: x + half, z0: box.z1 - clear, z1: box.z1 })
    if (inZ && Math.abs(x - plan.x) < 0.02)
      put('W', z, { x0: box.x0, x1: box.x0 + clear, z0: z - half, z1: z + half })
    if (inZ && Math.abs(x - plan.x - plan.w) < 0.02)
      put('E', z, { x0: box.x1 - clear, x1: box.x1, z0: z - half, z1: z + half })
  }

  get w() {
    return round(this.box.x1 - this.box.x0)
  }
  get d() {
    return round(this.box.z1 - this.box.z0)
  }
  length(side: Side) {
    return side === 'N' || side === 'S' ? this.w : this.d
  }
  depth(side: Side) {
    return side === 'N' || side === 'S' ? this.d : this.w
  }
  private start(side: Side) {
    return side === 'N' || side === 'S' ? this.box.x0 : this.box.z0
  }

  /** A rectangle against a wall, its middle `at` metres from the wall's beginning. */
  against(side: Side, at: number, w: number, d: number, gap = 0): Box {
    const c = this.start(side) + at
    const { x0, x1, z0, z1 } = this.box
    const g = gap
    if (side === 'N') return { x0: c - w / 2, x1: c + w / 2, z0: z0 + g, z1: z0 + g + d }
    if (side === 'S') return { x0: c - w / 2, x1: c + w / 2, z0: z1 - g - d, z1: z1 - g }
    if (side === 'W') return { x0: x0 + g, x1: x0 + g + d, z0: c - w / 2, z1: c + w / 2 }
    return { x0: x1 - g - d, x1: x1 - g, z0: c - w / 2, z1: c + w / 2 }
  }

  inside(b: Box) {
    const { x0, x1, z0, z1 } = this.box
    return b.x0 >= x0 - 1e-4 && b.x1 <= x1 + 1e-4 && b.z0 >= z0 - 1e-4 && b.z1 <= z1 + 1e-4
  }
  free(b: Box) {
    const t = 0.005
    return (
      this.inside(b) &&
      !this.taken.some(
        (o) => b.x0 < o.x1 - t && b.x1 > o.x0 + t && b.z0 < o.z1 - t && b.z1 > o.z0 + t,
      )
    )
  }
  take(b: Box) {
    this.taken.push(b)
  }
  clearOfFixed(b: Box) {
    return (
      this.inside(b) &&
      !this.fixed.some((o) => b.x0 < o.x1 && b.x1 > o.x0 && b.z0 < o.z1 && b.z1 > o.z0)
    )
  }
  private spans(side: Side, list: Record<Side, Span[]>) {
    return list[side].map((s) => ({ from: s.from - this.start(side), to: s.to - this.start(side) }))
  }
  hasWindow(side: Side) {
    return this.windows[side].length > 0
  }
  hasDoor(side: Side) {
    return this.doors[side].length > 0
  }
  clearOf(side: Side, from: number, to: number, what: 'doors' | 'windows') {
    return !this.spans(side, this[what]).some((s) => s.from < to - 0.01 && s.to > from + 0.01)
  }
  doorMiddles(side: Side) {
    return this.spans(side, this.doors).map((s) => (s.from + s.to) / 2)
  }
  windowMiddles(side: Side) {
    return this.spans(side, this.windows).map((s) => ({
      at: (s.from + s.to) / 2,
      width: s.to - s.from - 0.12,
    }))
  }

  /** Where a piece can stand along a wall, nearest to `prefer` (0 the beginning, 0.5 the middle, 1 the end). */
  find(
    side: Side,
    w: number,
    d: number,
    options: { prefer?: number; windows?: boolean; gap?: number; apron?: number } = {},
  ): number | null {
    const L = this.length(side)
    if (w > L + 1e-4 || d > this.depth(side) + 1e-4) return null
    const want = w / 2 + (L - w) * (options.prefer ?? 0.5)
    const steps = Math.max(1, Math.round((L - w) / 0.05))
    const candidates = Array.from(
      { length: steps + 1 },
      (_, i) => w / 2 + ((L - w) * i) / steps,
    ).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))
    for (const at of candidates) {
      if (!options.windows && !this.clearOf(side, at - w / 2, at + w / 2, 'windows')) continue
      if (!this.clearOf(side, at - w / 2, at + w / 2, 'doors')) continue
      if (this.free(this.against(side, at, w, d + (options.apron ?? 0), options.gap))) return at
    }
    return null
  }
}

const TURN: Record<Side, number> = { N: 0, S: Math.PI, W: Math.PI / 2, E: -Math.PI / 2 }
const OPPOSITE: Record<Side, Side> = { N: 'S', S: 'N', W: 'E', E: 'W' }
const SIDES: Side[] = ['N', 'W', 'E', 'S']
/** Which way along a wall a piece's own right hand (+x) points, standing against that wall. */
const RIGHT: Record<Side, 1 | -1> = { N: 1, E: 1, S: -1, W: -1 }
/** How deep the seats of a sofa are, however far a corner sofa's chaise reaches. */
const SOFA_BODY = 0.95
/** How wide the chaise of a corner sofa is, on its right. */
const CHAISE = 0.9

class Furnisher {
  constructor(
    readonly scene: MemoryScene,
    readonly level: string,
    readonly room: Room,
    readonly brief: HomeBrief,
    readonly assets: Record<string, AssetInput>,
  ) {}

  private style() {
    return {
      ceiling: this.brief.ceiling,
      frontStyle: this.brief.frontStyle,
      handle: this.brief.handle,
      wardrobeDoors: this.brief.wardrobeDoors,
    }
  }

  /**
   * The first of these the catalog has: the modern line, and the older piece where a catalog
   * without it is given.
   */
  private pick(...ids: string[]) {
    return ids.find((id) => this.assets[id]) ?? ids[ids.length - 1]!
  }

  private size(id: string) {
    return (this.assets[id]?.dimensions ?? [0, 0, 0]) as [number, number, number]
  }

  /** A real plant in its pot where the app has the model, the drawn one where it has not. */
  private plant() {
    return this.assets['cc0-potted-plant-02'] ? 'cc0-potted-plant-02' : 'ks-floor-plant'
  }

  /** A clock over the door, where there is wall enough above it. */
  private clock() {
    if (this.brief.ceiling < 2550) return
    for (const side of SIDES) {
      const [door] = this.room.doorMiddles(side)
      if (!door) continue
      this.put('cc0-wall-clock', side, door, { decor: true, gap: 0.005, y: 2.3 })
      return
    }
  }

  item(id: string, x: number, z: number, turn: number, y = 0, across = 1) {
    const asset = this.assets[id]
    if (!asset || !this.brief.furniture) return
    const node = ItemNode.parse({
      name: asset.name,
      position: [round(x), y, round(z)],
      rotation: [0, turn, 0],
      ...(across !== 1 ? { scale: [round(across), 1, 1] } : {}),
      asset,
    })
    this.scene.createNode(node as unknown as AnyNode, this.level as AnyNodeId)
  }

  /** Puts a catalog piece against a wall; `decor` hangs or lies there without taking up floor. */
  put(
    id: string,
    side: Side,
    at: number,
    options: { gap?: number; decor?: boolean; y?: number } = {},
  ) {
    const asset = this.assets[id]
    if (!asset) return
    const [w, , d] = asset.dimensions as [number, number, number]
    const box = this.room.against(side, at, w, d, options.gap)
    this.item(id, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, TURN[side], options.y)
    if (!options.decor) this.room.take(box)
  }

  /** Finds a wall for a piece, trying the given sides in order. */
  place(
    id: string,
    sides: Side[],
    options: { prefer?: number; windows?: boolean; gap?: number; apron?: number } = {},
  ): { side: Side; at: number } | null {
    const asset = this.assets[id]
    if (!asset) return null
    const [w, , d] = asset.dimensions as [number, number, number]
    for (const side of sides) {
      const at = this.room.find(side, w, d, options)
      if (at === null) continue
      this.put(id, side, at, { gap: options.gap })
      return { side, at }
    }
    return null
  }

  /**
   * Draws cabinets in their own frame (wall at z = 0, from x = 0) and moves them to a wall of this
   * room. In a scene of their own: corner cabinets make themselves fit whatever walls they see, and
   * at the origin they would see another room's. A kitchen that does not fit leaves nothing behind.
   */
  cabinets(
    side: Side,
    from: number,
    length: number,
    draw: (scene: MemoryScene, level: string) => void,
  ) {
    const { scene, room } = this
    const own = createMemoryScene()
    const level = LevelNode.parse({ level: 0, height: this.brief.ceiling / 1000 })
    own.createNode(level as unknown as AnyNode)
    draw(own, level.id)
    const { x0, x1, z0, z1 } = room.box
    // Seen from inside, facing the wall, x runs to the right.
    const origin: Record<Side, [number, number]> = {
      N: [x0 + from, z0],
      S: [x0 + from + length, z1],
      W: [x0, z0 + from + length],
      E: [x1, z0 + from],
    }
    const turn = TURN[side]
    const cos = Math.cos(turn)
    const sin = Math.sin(turn)
    for (const [id, node] of Object.entries(own.nodes)) {
      if (id === level.id) continue
      if (node.type !== 'cabinet' || node.parentId !== level.id) {
        scene.nodes[id as AnyNodeId] = node
        continue
      }
      const [x, y, z] = node.position
      scene.createNode(
        {
          ...node,
          position: [
            round6(origin[side][0] + x * cos + z * sin),
            y,
            round6(origin[side][1] - x * sin + z * cos),
          ],
          rotation: (node.rotation ?? 0) + turn,
        } as AnyNode,
        this.level as AnyNodeId,
      )
    }
  }

  wardrobe(sides: Side[], want: number, depth = 0.6, min = 0.8): boolean {
    for (const side of sides)
      for (
        let length = Math.min(want, this.room.length(side));
        length >= min - 1e-6;
        length = round(length - 0.1)
      ) {
        const at =
          this.room.find(side, length, depth, { prefer: 0, apron: 0.55 }) ??
          this.room.find(side, length, depth, { prefer: 1, apron: 0.55 })
        if (at === null) continue
        this.cabinets(side, at - length / 2, length, (scene, level) =>
          addWardrobe(scene, level, length, this.style(), depth),
        )
        this.room.take(this.room.against(side, at, length, depth))
        this.room.fixed.push(this.room.against(side, at, length, depth))
        return true
      }
    return false
  }

  drawers(
    side: Side,
    at: number,
    width: number,
    rows: number,
    height: number,
    depth: number,
    name: string,
  ) {
    this.cabinets(side, at - width / 2, width, (scene, level) =>
      addDrawers(scene, level, width, {
        depth,
        height,
        plinth: 0.06,
        rows,
        name,
        frontStyle: this.brief.frontStyle,
        handle: this.brief.handle,
      }),
    )
    this.room.take(this.room.against(side, at, width, depth))
    this.room.fixed.push(this.room.against(side, at, width, depth))
  }

  /**
   * A radiator under each window where nothing stands in front of it (a sofa or a cabinet pushed to
   * the window would go through it, and the editor would refuse to put the sofa back where it was),
   * and curtains over each window. Called after the furniture of the room.
   */
  windows() {
    for (const side of SIDES)
      for (const { at, width } of this.room.windowMiddles(side)) {
        const [w = 0, , d = 0] = (this.assets['ks-radiator-100']?.dimensions ?? []) as number[]
        if (this.room.free(this.room.against(side, at, w, d, 0.03)))
          this.put('ks-radiator-100', side, at, { decor: true, gap: 0.03 })
        this.curtains(side, at, width)
      }
  }

  /**
   * Curtains over a window, reaching past it on both sides as far as the wall is clear: a tall
   * unit, a wall unit or a wardrobe beside the window stops them at its side, so they never hang
   * through it. Where not even the window itself is clear, there are none.
   */
  curtains(side: Side, at: number, window: number) {
    const id = window > 1.7 ? 'ks-curtains-260' : 'ks-curtains-200'
    const [cw = 0, , cd = 0] = (this.assets[id]?.dimensions ?? []) as number[]
    if (!cw) return
    const gap = 0.12
    const L = this.room.length(side)
    let from = Math.max(0, at - cw / 2)
    let to = Math.min(L, at + cw / 2)
    // What stands against this wall, in metres along it.
    const band = this.room.against(side, L / 2, L, gap + cd + 0.05)
    const flat = side === 'N' || side === 'S'
    const start = flat ? this.room.box.x0 : this.room.box.z0
    for (const f of this.room.fixed) {
      if (!(f.x0 < band.x1 && f.x1 > band.x0 && f.z0 < band.z1 && f.z1 > band.z0)) continue
      const [a, b] = flat ? [f.x0 - start, f.x1 - start] : [f.z0 - start, f.z1 - start]
      if (b <= at) from = Math.max(from, b)
      else if (a >= at) to = Math.min(to, a)
      else return
    }
    if (to - from < window - 1e-6) return
    const middle = (from + to) / 2
    const box = this.room.against(side, middle, to - from, cd, gap)
    this.item(id, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, TURN[side], 0, (to - from) / cw)
  }

  airConditioner(sides: Side[]) {
    for (const side of sides) {
      const at = this.room.length(side) / 2
      if (this.room.hasWindow(side) || !this.room.clearOf(side, at - 0.45, at + 0.45, 'doors'))
        continue
      if (!this.room.clearOfFixed(this.room.against(side, at, 0.86, 0.2, 0.01))) continue
      return this.put('ks-air-conditioner', side, at, { decor: true, gap: 0.01 })
    }
  }

  bedroom(bedId: string) {
    const { room } = this
    const bedSize = this.assets[bedId]?.dimensions as [number, number, number]
    const walls = [...SIDES].sort(
      (a, b) =>
        Number(room.hasWindow(a)) - Number(room.hasWindow(b)) ||
        Number(room.hasDoor(a)) - Number(room.hasDoor(b)) ||
        room.length(b) - room.length(a),
    )
    const single = bedSize[0] < 1.2
    const nightstand = this.pick('ks-nightstand-m', 'ks-nightstand')
    const [nw, nh, nd] = this.size(nightstand)
    const withTables = bedSize[0] + (single ? 0 : 2 * (nw + 0.04))
    let spot: { side: Side; at: number } | null = null
    for (const side of walls) {
      const at =
        room.find(side, withTables, bedSize[2], { prefer: single ? 0 : 0.5, apron: 0.35 }) ??
        room.find(side, bedSize[0], bedSize[2], { prefer: single ? 0 : 0.5, apron: 0.35 })
      if (at === null) continue
      spot = { side, at }
      break
    }
    if (spot) {
      const { side, at } = spot
      if (!single) {
        const [w] = (this.assets['ks-rug-300']?.dimensions ?? [3, 0, 2]) as [number, number, number]
        const rug = room.against(side, at, w, 2, 0.7)
        if (room.clearOfFixed(rug))
          this.item('ks-rug-300', (rug.x0 + rug.x1) / 2, (rug.z0 + rug.z1) / 2, TURN[side])
      }
      this.put(bedId, side, at)
      if (room.clearOf(side, at - 0.45, at + 0.45, 'windows'))
        this.put('ks-art-80', side, at, { decor: true, gap: 0.005 })
      for (const sign of single ? [1] : [-1, 1]) {
        const beside = at + sign * (bedSize[0] / 2 + 0.03 + nw / 2)
        if (
          beside - nw / 2 < 0 ||
          beside + nw / 2 > room.length(side) ||
          !room.free(room.against(side, beside, nw, nd))
        )
          continue
        this.put(nightstand, side, beside)
        this.put('ks-table-lamp', side, beside, { decor: true, gap: 0.06, y: nh })
      }
    }
    const rest = spot
      ? SIDES.filter((s) => s !== spot.side).sort(
          (a, b) => Number(room.hasWindow(a)) - Number(room.hasWindow(b)),
        )
      : walls
    this.wardrobe(rest, Math.min(2.4, Math.max(room.w, room.d) - 0.6))
    if (single) {
      const desk = this.place(
        this.pick('ks-desk-m-120', 'ks-desk-120'),
        [...SIDES].sort((a, b) => Number(room.hasWindow(b)) - Number(room.hasWindow(a))),
        { windows: true, apron: 0.7, prefer: 1 },
      )
      if (desk) this.chairAt(desk, this.pick('ks-office-chair-m', 'ks-office-chair'), 0.6)
    } else if (spot) {
      const facing = OPPOSITE[spot.side]
      const at = room.find(facing, 1.2, 0.42, { apron: 0.6 })
      if (at !== null && !room.hasWindow(facing)) {
        this.drawers(facing, at, 1.2, 3, 0.7, 0.42, 'Chest of drawers')
      }
    }
    if (room.w * room.d > 12)
      this.place(this.plant(), SIDES, { prefer: 1, windows: true, gap: 0.05 })
    this.windows()
    if (spot) this.airConditioner([OPPOSITE[spot.side], ...SIDES])
  }

  /** A chair pulled up to a desk that stands against a wall. */
  chairAt(desk: { side: Side; at: number }, id: string, depth: number) {
    const [w, , d] = this.assets[id]!.dimensions as [number, number, number]
    const box = this.room.against(desk.side, desk.at, w, d, depth - 0.12)
    this.item(id, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, TURN[OPPOSITE[desk.side]])
    this.room.take(box)
  }

  living(maxDepth = 5) {
    const { room } = this
    const tvWalls = [...SIDES].sort(
      (a, b) =>
        Number(room.hasWindow(a)) - Number(room.hasWindow(b)) ||
        Number(room.hasDoor(a)) - Number(room.hasDoor(b)) ||
        room.length(b) - room.length(a),
    )
    const sofas = [
      this.pick('ks-sofa-m-corner', 'ks-sofa-corner'),
      this.pick('ks-sofa-m-3', 'ks-sofa-3'),
      this.pick('ks-sofa-m-2', 'ks-sofa-2'),
    ]
    const coffee = this.pick('ks-coffee-table-m', 'ks-coffee-table')
    const [cw, , cd] = this.size(coffee)
    for (const tvWall of tvWalls) {
      const unit = [1.8, 1.5]
        .map((width) => ({ width, at: room.find(tvWall, width, 0.42, { apron: 0.5 }) }))
        .find((found) => found.at !== null)
      if (!unit || unit.at === null) continue
      const tvAt = unit.at
      const seat = OPPOSITE[tvWall]
      const across = room.depth(tvWall)
      for (const id of sofas) {
        const [w, , d] = this.size(id)
        const corner = id.includes('corner')
        const body = Math.min(d, SOFA_BODY)
        // Against the far wall if that is near enough to watch from, else out in the room.
        const gap = across > maxDepth ? round(across - 3.4) : 0.02
        // At least a metre between the television and the knees.
        if (across - gap - d < 1.5) continue
        // Both walls are measured from the same end, so facing each other is the same distance along.
        const at = room.find(seat, w, d, {
          prefer: (tvAt - w / 2) / Math.max(0.01, room.length(seat) - w),
          windows: true,
          gap,
        })
        if (at === null || Math.abs(at - tvAt) > 1.2) continue
        this.drawers(tvWall, tvAt, unit.width, 1, 0.4, 0.42, 'TV unit')
        this.put('ks-tv-65', tvWall, tvAt, { decor: true, gap: 0.02 })
        this.put(id, seat, at, { gap })
        if (corner) {
          // What it takes is an L, not its whole box: the coffee table stands in the corner of it.
          room.taken.pop()
          room.take(room.against(seat, at, w, body, gap))
          room.take(room.against(seat, at + (RIGHT[seat] * (w - CHAISE)) / 2, CHAISE, d, gap))
        }
        const middle = room.against(
          tvWall,
          (at + tvAt) / 2,
          3,
          2,
          0.42 + Math.max(0.2, (across - gap - 0.95 - 0.42 - 2) / 2),
        )
        if (room.clearOfFixed(middle))
          this.item(
            'ks-rug-300',
            (middle.x0 + middle.x1) / 2,
            (middle.z0 + middle.z1) / 2,
            TURN[tvWall],
          )
        // Clear of the chaise, with room for the knees in front of the seats.
        const table = room.against(
          tvWall,
          at - (corner ? (RIGHT[seat] * CHAISE) / 2 : 0),
          cw,
          cd,
          across - gap - body - 0.35 - cd,
        )
        if (room.free(table)) {
          this.item(coffee, (table.x0 + table.x1) / 2, (table.z0 + table.z1) / 2, TURN[tvWall])
          room.take(table)
        }
        this.sideTable(seat, at, w, corner ? [-RIGHT[seat]] : [RIGHT[seat], -RIGHT[seat]], gap)
        this.place('ks-floor-lamp', [seat], { windows: true, prefer: 0, gap: 0.08 })
        this.place(
          this.pick('ks-armchair-m', 'ks-armchair'),
          SIDES.filter((s) => s !== tvWall && s !== seat),
          { windows: true, apron: 0.3, gap: 0.05 },
        )
        this.place(this.plant(), [tvWall, ...SIDES], { windows: true, prefer: 1, gap: 0.05 })
        this.airConditioner([seat, ...SIDES])
        return
      }
    }
    const sofa = this.place(this.pick('ks-sofa-m-2', 'ks-sofa-2'), SIDES, {
      windows: true,
      apron: 0.4,
    })
    // A picture hangs over the sofa only where there is wall behind it, not a window.
    if (sofa && this.room.clearOf(sofa.side, sofa.at - 0.45, sofa.at + 0.45, 'windows'))
      this.put('ks-art-80', sofa.side, sofa.at, { decor: true, gap: 0.005 })
  }

  /** A small table at one end of a sofa, the first end given (along the wall) that is free. */
  sideTable(side: Side, at: number, sofa: number, ends: number[], gap: number) {
    const id = 'ks-side-table-m'
    if (!this.assets[id]) return
    const [w, , d] = this.size(id)
    for (const end of ends) {
      const along = at + end * (sofa / 2 + 0.04 + w / 2)
      if (along - w / 2 < 0 || along + w / 2 > this.room.length(side)) continue
      if (!this.room.clearOf(side, along - w / 2, along + w / 2, 'doors')) continue
      if (!this.room.free(this.room.against(side, along, w, d, gap + 0.1))) continue
      this.put(id, side, along, { gap: gap + 0.1 })
      return
    }
  }

  /**
   * A tall piece against a wall, never in front of a window; curtains stop at its side, as at a
   * wardrobe's.
   */
  tall(id: string, sides: Side[], options: { prefer?: number; apron?: number } = {}) {
    const spot = this.place(id, sides, options)
    if (!spot) return null
    const [w, , d] = this.size(id)
    this.room.fixed.push(this.room.against(spot.side, spot.at, w, d))
    return spot
  }

  /** The best wall for a kitchen: an L where two walls meet free, else the longest row that fits. */
  kitchen() {
    const { room, brief } = this
    const base: KitchenBrief = {
      ...DEFAULT_BRIEF,
      ceiling: brief.ceiling,
      frontStyle: brief.frontStyle,
      handle: brief.handle,
    }
    const options: {
      score: number
      side: Side
      from: number
      length: number
      brief: KitchenBrief
      leg: number
    }[] = []
    for (const side of SIDES) {
      const L = room.length(side)
      const right: Side = ({ N: 'E', S: 'W', W: 'N', E: 'S' } as const)[side]
      // How far the neighbouring wall is free, from the shared corner.
      const R = room.length(right)
      const fromCorner = (reach: number): Span =>
        side === 'N' || side === 'W' ? { from: 0, to: reach } : { from: R - reach, to: R }
      const legFree = (reach: number) => {
        const span = fromCorner(reach)
        return (
          room.clearOf(right, span.from, span.to, 'doors') &&
          room.clearOf(right, span.from, span.to, 'windows') &&
          // Nor in the way of a door in the wall it ends at.
          room.free(room.against(right, (span.from + span.to) / 2, reach, 0.6))
        )
      }
      let leg = 0
      for (let reach = Math.min(R, 2.4); reach >= 1.4; reach = round(reach - 0.1))
        if (legFree(reach)) {
          leg = reach
          break
        }
      const uppers = room.clearOf(side, 0, L, 'windows')
      const wallFree = room.clearOf(side, 0, L, 'doors')
      const rowDepth = room.depth(side)
      if (rowDepth < 1.5) continue
      // A door close to the corner in the next wall opens onto the end of the row.
      const rowFree = room.free(room.against(side, L / 2, L, 0.6))
      if (wallFree && rowFree && uppers && leg > 0 && L >= 2.7 && L <= 5.2 && rowDepth >= 2)
        for (const [bonus, flags] of [
          [3, {}],
          [2, { dishwasher: false }],
          [1, { fridge: false, dishwasher: false }],
        ] as const)
          options.push({
            score: 20 + bonus + (room.hasDoor(right) ? 0 : 1),
            side,
            from: 0,
            length: L,
            leg,
            brief: {
              ...base,
              ...flags,
              shape: 'L',
              roomWidth: Math.round(L * 1000),
              legLength: Math.round(leg * 1000),
              roomDepth: 8000,
            },
          })
      // A straight row in the longest stretch without doors.
      for (const want of [4.2, 3.9, 3.6, 3.3, 3, 2.7, 2.4, 2.1, 1.8, 1.5]) {
        const at =
          room.find(side, want, 0.6, { prefer: 0, windows: true, apron: 0.6 }) ??
          room.find(side, want, 0.6, { prefer: 1, windows: true, apron: 0.6 })
        if (at === null) continue
        const clear = room.clearOf(side, at - want / 2, at + want / 2, 'windows')
        for (const [bonus, flags] of [
          [3, {}],
          [2, { dishwasher: false }],
          [1, { fridge: false, dishwasher: false }],
        ] as const)
          options.push({
            score: want * 3 + bonus + (clear ? 3 : 0),
            side,
            from: round(at - want / 2),
            length: want,
            leg: 0,
            brief: {
              ...base,
              ...flags,
              shape: 'I',
              uppers: clear,
              hood: clear,
              roomWidth: Math.round(want * 1000),
              roomDepth: 8000,
            },
          })
        break
      }
    }
    for (const option of options.sort((a, b) => b.score - a.score)) {
      try {
        this.cabinets(option.side, option.from, option.length, (scene, level) =>
          addKitchen(scene, level, option.brief),
        )
      } catch (error) {
        if (error instanceof LayoutError) continue
        throw error
      }
      // With room to stand and to open the dishwasher.
      const stand = Math.min(1.5, room.depth(option.side) - 1.2)
      room.take(
        room.against(
          option.side,
          option.from + option.length / 2,
          option.length,
          Math.max(0.7, stand),
        ),
      )
      room.fixed.push(
        room.against(option.side, option.from + option.length / 2, option.length, 0.65),
      )
      if (option.leg > 0) {
        const right: Side = ({ N: 'E', S: 'W', W: 'N', E: 'S' } as const)[option.side]
        const R = room.length(right)
        const legAt =
          option.side === 'N' || option.side === 'W' ? option.leg / 2 : R - option.leg / 2
        room.take(
          room.against(
            right,
            legAt,
            option.leg,
            Math.max(0.7, Math.min(1.5, room.depth(right) - 1.2)),
          ),
        )
        room.fixed.push(room.against(right, legAt, option.leg, 0.65))
      }
      return true
    }
    return false
  }

  dining() {
    const { room } = this
    const tables = [
      this.pick('ks-dining-table-m-180', 'ks-dining-table-180'),
      this.pick('ks-dining-table-m-140', 'ks-dining-table-140'),
      this.pick('ks-dining-table-m-90', 'ks-dining-table-90'),
    ]
    const chair = this.pick('ks-chair-m', 'ks-chair')
    // Tucked a little under the table.
    const pulled = this.size(chair)[2] / 2 - 0.08
    for (const id of tables)
      for (const turned of [false, true]) {
        const [w, , d] = this.size(id)
        const tw = turned ? d : w
        const td = turned ? w : d
        // Chairs on the two long sides, and room to pull them out.
        const needW = turned ? tw + 1.1 : tw + 0.1
        const needD = turned ? td + 0.1 : td + 1.1
        let best: { x: number; z: number; score: number } | null = null
        for (let x = room.box.x0 + needW / 2; x <= room.box.x1 - needW / 2 + 1e-6; x += 0.1)
          for (let z = room.box.z0 + needD / 2; z <= room.box.z1 - needD / 2 + 1e-6; z += 0.1) {
            if (
              !room.free({
                x0: x - needW / 2,
                x1: x + needW / 2,
                z0: z - needD / 2,
                z1: z + needD / 2,
              })
            )
              continue
            const toWall =
              Math.min(x - room.box.x0, room.box.x1 - x) +
              Math.min(z - room.box.z0, room.box.z1 - z)
            const score = -toWall
            if (!best || score > best.score) best = { x, z, score }
          }
        if (!best) continue
        this.item(id, best.x, best.z, turned ? Math.PI / 2 : 0)
        const perSide = w >= 1.8 ? 3 : w >= 1.3 ? 2 : 1
        for (let i = 0; i < perSide; i++)
          for (const sign of [-1, 1]) {
            const along = (i - (perSide - 1) / 2) * (w / perSide)
            const off = sign * (d / 2 + pulled)
            this.item(
              chair,
              best.x + (turned ? off : along),
              best.z + (turned ? along : off),
              turned ? (sign < 0 ? Math.PI / 2 : -Math.PI / 2) : sign < 0 ? 0 : Math.PI,
            )
          }
        room.take({
          x0: best.x - needW / 2,
          x1: best.x + needW / 2,
          z0: best.z - needD / 2,
          z1: best.z + needD / 2,
        })
        return true
      }
    return this.smallTable()
  }

  /** A small kitchen: the table stands against a wall, with two chairs on the side that is open. */
  smallTable() {
    const { room } = this
    const id = this.pick('ks-dining-table-m-90', 'ks-dining-table-90')
    const chair = this.pick('ks-chair-m', 'ks-chair')
    const [w, , d] = this.size(id)
    const seat = 0.6
    let best: { x: number; z: number; turned: boolean; sign: 1 | -1; toWall: number } | null = null
    for (const turned of [false, true])
      for (const sign of [-1, 1] as const) {
        // The table and the chairs beside it, as one block; the chairs are on the `sign` side.
        const bw = turned ? d + seat : w + 0.1
        const bd = turned ? w + 0.1 : d + seat
        for (let x = room.box.x0 + bw / 2; x <= room.box.x1 - bw / 2 + 1e-6; x += 0.05)
          for (let z = room.box.z0 + bd / 2; z <= room.box.z1 - bd / 2 + 1e-6; z += 0.05) {
            if (!room.free({ x0: x - bw / 2, x1: x + bw / 2, z0: z - bd / 2, z1: z + bd / 2 }))
              continue
            // The table's own back edge, which is what should touch a wall.
            const back = turned ? x - (sign * bw) / 2 : z - (sign * bd) / 2
            const toWall = turned
              ? Math.min(Math.abs(back - room.box.x0), Math.abs(room.box.x1 - back))
              : Math.min(Math.abs(back - room.box.z0), Math.abs(room.box.z1 - back))
            if (!best || toWall < best.toWall - 1e-6) best = { x, z, turned, sign, toWall }
          }
      }
    if (!best || best.toWall > 0.06) return false
    const { x, z, turned, sign } = best
    const shift = (sign * seat) / 2
    const tx = turned ? x - shift : x
    const tz = turned ? z : z - shift
    this.item(id, tx, tz, turned ? Math.PI / 2 : 0)
    for (const along of [-0.22, 0.22]) {
      const off = sign * (d / 2 + this.size(chair)[2] / 2 - 0.08)
      this.item(
        chair,
        tx + (turned ? off : along),
        tz + (turned ? along : off),
        turned ? (sign < 0 ? Math.PI / 2 : -Math.PI / 2) : sign < 0 ? 0 : Math.PI,
      )
    }
    const bw = turned ? d + seat : w + 0.1
    const bd = turned ? w + 0.1 : d + seat
    room.take({ x0: x - bw / 2, x1: x + bw / 2, z0: z - bd / 2, z1: z + bd / 2 })
    return true
  }

  /** Tries a bath, then a shower, then neither, until the toilet and a washbasin fit as well. */
  bath(small: boolean) {
    const { room } = this
    const walls = [...SIDES].sort(
      (a, b) =>
        Number(room.hasDoor(a)) - Number(room.hasDoor(b)) || room.length(b) - room.length(a),
    )
    type Spot = { id: string; side: Side; at: number; w: number; d: number }
    const attempt = (
      wanted: { id: string; w: number; d: number; prefer: number; apron: number; must: boolean }[],
    ): Spot[] | null => {
      const kept = room.taken.length
      const spots: Spot[] = []
      for (const { id, w, d, prefer, apron, must } of wanted) {
        const found = walls
          .map((side) => ({ side, at: room.find(side, w, d, { prefer, apron, windows: true }) }))
          .find((x) => x.at !== null)
        if (found) {
          spots.push({ id, side: found.side, at: found.at!, w, d })
          room.take(room.against(found.side, found.at!, w, d))
        } else if (must) {
          room.taken.length = kept
          return null
        }
      }
      return spots
    }
    const size = (id: string) => {
      const [w, , d] = this.assets[id]!.dimensions as [number, number, number]
      return { w, d }
    }
    const toilet = { id: 'ks-toilet', ...size('ks-toilet'), prefer: 1, apron: 0.45, must: true }
    const basin = (w: number, must = true) => ({
      id: 'vanity',
      w,
      d: 0.5,
      prefer: 0.5,
      apron: 0.4,
      must,
    })
    const bathtub = {
      id: 'ks-bathtub-170',
      ...size('ks-bathtub-170'),
      prefer: 0,
      apron: 0.1,
      must: true,
    }
    const shower = { id: 'ks-shower-90', ...size('ks-shower-90'), prefer: 0, apron: 0, must: true }
    const washer = { id: 'ks-washer', ...size('ks-washer'), prefer: 0.5, apron: 0.35, must: false }
    const plans = small
      ? [
          [toilet, basin(0.5)],
          [toilet, basin(0.5, false)],
        ]
      : [
          [bathtub, toilet, basin(0.8), washer],
          [bathtub, toilet, basin(0.6), washer],
          [shower, toilet, basin(0.8), washer],
          [shower, toilet, basin(0.6), washer],
          [shower, toilet, basin(0.5, false)],
          [toilet],
        ]
    let spots: Spot[] | null = null
    for (const plan of plans) {
      spots = attempt(plan)
      if (spots) break
    }
    for (const spot of spots ?? []) {
      if (spot.id !== 'vanity') {
        const box = room.against(spot.side, spot.at, spot.w, spot.d)
        this.item(spot.id, (box.x0 + box.x1) / 2, (box.z0 + box.z1) / 2, TURN[spot.side])
        continue
      }
      this.cabinets(spot.side, spot.at - spot.w / 2, spot.w, (scene, level) =>
        addVanity(scene, level, spot.w, {
          frontStyle: this.brief.frontStyle,
          handle: this.brief.handle,
        }),
      )
      if (spot.at >= 0.4 && room.length(spot.side) - spot.at >= 0.4)
        this.put('ks-mirror-bath', spot.side, spot.at, { decor: true, gap: 0.005 })
    }
    if (small) return
    const rail = walls
      .map((side) => ({ side, at: room.find(side, 0.52, 0.06) }))
      .find((x) => x.at !== null)
    if (rail) this.put('ks-towel-rail', rail.side, rail.at!, { decor: true, gap: 0.03 })
  }

  hall() {
    const { room } = this
    const walls = [...SIDES].sort((a, b) => room.length(b) - room.length(a))
    const wardrobe = Math.min(room.w, room.d) >= 1.55 && this.wardrobe(walls, 2, 0.45, 0.8)
    // Without a wardrobe, the shoes still want somewhere: a slim cabinet takes little of a hall.
    if (!wardrobe) this.tall('ks-shoe-cabinet-m', walls, { apron: 0.5 })
    const bench = this.place(this.pick('ks-bench-m', 'ks-bench'), walls, { apron: 0.5 })
    if (bench) this.put('ks-coat-rack', bench.side, bench.at, { decor: true, gap: 0.005 })
    for (const side of walls) {
      const at = room.find(side, 0.6, 0.05)
      if (at === null) continue
      this.put('ks-mirror-full', side, at, { decor: true, gap: 0.01 })
      break
    }
  }

  wardrobeRoom() {
    const { room } = this
    const walls = [...SIDES].sort(
      (a, b) =>
        Number(room.hasDoor(a)) - Number(room.hasDoor(b)) || room.length(b) - room.length(a),
    )
    const first = walls[0]!
    this.wardrobe(walls, 3, 0.6, 0.6)
    if (room.depth(first) >= 1.95) this.wardrobe([OPPOSITE[first]], 3, 0.5, 0.6)
  }

  office() {
    const { room } = this
    const sides = [...SIDES].sort((a, b) => Number(room.hasWindow(b)) - Number(room.hasWindow(a)))
    const gap = 0.14
    for (const id of new Set([
      this.pick('ks-desk-m-140', 'ks-desk-120'),
      this.pick('ks-desk-m-120', 'ks-desk-120'),
    ])) {
      const desk = this.place(id, sides, { windows: true, apron: 0.75, gap })
      if (!desk) continue
      const [, h, d] = this.size(id)
      this.chairAt(desk, this.pick('ks-office-chair-m', 'ks-office-chair'), gap + d)
      this.put('ks-table-lamp', desk.side, desk.at - 0.4, { decor: true, gap: 0.3, y: h })
      break
    }
    this.wardrobe(sides.reverse(), 1.8, 0.45)
    this.tall('ks-bookshelf-m', SIDES, { apron: 0.5 })
    this.place(this.pick('ks-sofa-m-2', 'ks-sofa-2'), SIDES, { windows: true, apron: 0.3 })
    this.place(this.plant(), SIDES, { windows: true, prefer: 1, gap: 0.05 })
    this.windows()
    this.airConditioner(SIDES)
  }

  run() {
    switch (this.room.plan.kind) {
      case 'kitchen':
        this.kitchen()
        this.dining()
        this.windows()
        this.clock()
        break
      case 'kitchenLiving':
        this.kitchen()
        this.living(5)
        this.dining()
        this.windows()
        this.clock()
        break
      case 'living':
        this.living()
        this.windows()
        break
      case 'bedroom':
        this.bedroom(
          this.room.w * this.room.d > 16
            ? this.pick('ks-bed-m-180', 'ks-bed-160')
            : this.room.w * this.room.d > 10
              ? this.pick('ks-bed-m-160', 'ks-bed-160')
              : this.pick('ks-bed-m-140', 'ks-bed-140'),
        )
        break
      case 'kids':
        this.bedroom(this.pick('ks-bed-m-90', 'ks-bed-90'))
        break
      case 'office':
        this.office()
        break
      case 'bath':
        this.bath(false)
        break
      case 'wc':
        this.bath(true)
        break
      case 'hall':
        this.hall()
        break
      case 'wardrobe':
        this.wardrobeRoom()
        break
    }
  }
}

/** A room as it stands in a scene: where its walls' middles are, and the clear space between them. */
export type StandingRoom = {
  plan: RoomPlan
  clear: { x0: number; z0: number; x1: number; z1: number }
}
/** The least a room of each kind needs inside, in metres. */
export const roomNeeds = (kind: RoomKind) => MIN_SIDE[kind]

/**
 * Furnishes rooms that are already in a scene, the way a planned home is furnished. `home` only
 * has to say where the doors and windows are. A room in which the furniture cannot be arranged is
 * left as it was and named in the answer.
 */
export function furnishRooms(
  scene: ReturnType<typeof createMemoryScene>,
  level: string,
  rooms: StandingRoom[],
  home: HomePlan,
  style: Partial<Pick<HomeBrief, 'frontStyle' | 'handle' | 'wardrobeDoors'>> & { ceiling: number },
  assets: Record<string, AssetInput>,
): RoomPlan[] {
  const brief = HomeBriefSchema.parse({
    plan: 'one',
    width: 6000,
    depth: 6000,
    mirror: false,
    furniture: true,
    frontStyle: 'slab',
    handle: 'bar',
    wardrobeDoors: 'sliding',
    ...style,
    ceiling: Math.min(4000, Math.max(2200, Math.round(style.ceiling))),
  })
  const failed: RoomPlan[] = []
  // Kitchens first: their finishing pass goes over every cabinet there is.
  const order = [...rooms].sort(
    (a, b) => Number(b.plan.kind.startsWith('kitchen')) - Number(a.plan.kind.startsWith('kitchen')),
  )
  for (const room of order)
    try {
      new Furnisher(scene, level, new Room(room.plan, home, room.clear), brief, assets).run()
    } catch (error) {
      if (!(error instanceof LayoutError)) throw error
      failed.push(room.plan)
    }
  return failed
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6
const WET: RoomKind[] = ['bath', 'wc']

/** A home, or one room of it, from a plan: walls, doors, windows, floors, cabinets and furniture. */
export function buildHome(
  input: HomeBrief,
  assets: Record<string, AssetInput>,
  names: Record<RoomKind, string>,
): SceneGraphLike {
  const brief = HomeBriefSchema.parse(input)
  const plan = homePlan(brief)
  const height = brief.ceiling / 1000
  for (const room of plan.rooms) {
    const need = MIN_SIDE[room.kind]
    const side = Math.min(room.w, room.d) - (OUTER + INNER) / 2
    if (side < need - 1e-6)
      throw new LayoutError(
        room.w < room.d ? 'tooNarrow' : 'tooShallow',
        Math.ceil((need - side + (room.w < room.d ? plan.w : plan.d)) * 1000),
      )
  }
  const scene = createMemoryScene()
  const add = <T extends { id: string }>(node: T, parent?: string): T => {
    scene.createNode(node as unknown as AnyNode, parent as AnyNodeId | undefined)
    return node
  }
  const margin = 1.5
  const site = add(
    SiteNode.parse({
      name: 'Site',
      polygon: {
        type: 'polygon',
        points: [
          [-margin, -margin],
          [plan.w + margin, -margin],
          [plan.w + margin, plan.d + margin],
          [-margin, plan.d + margin],
        ],
      },
    }),
  )
  const building = add(BuildingNode.parse({ name: 'Home' }), site.id)
  const level = add(LevelNode.parse({ level: 0, height }), building.id)
  const walls: Segment[] = wallSegments(plan).map((segment) => ({
    ...segment,
    id: add(
      WallNode.parse({
        start: segment.from,
        end: segment.to,
        thickness: segment.outer ? OUTER : INNER,
        height,
      }),
      level.id,
    ).id,
  }))
  const hostOf = (x: number, z: number, width: number) => {
    for (const wall of walls) {
      const dx = wall.to[0] - wall.from[0]
      const dz = wall.to[1] - wall.from[1]
      const length = Math.hypot(dx, dz)
      const along = ((x - wall.from[0]) * dx + (z - wall.from[1]) * dz) / length
      const off = Math.abs((x - wall.from[0]) * dz - (z - wall.from[1]) * dx) / length
      if (off < 0.02 && along - width / 2 >= 0.04 && along + width / 2 <= length - 0.04)
        return { wall, along }
    }
    return null
  }
  for (const o of plan.doors) {
    const host = hostOf(o.x, o.z, o.width)
    if (!host) continue
    const tall = o.kind === 'open' ? Math.min(2.3, height - 0.2) : 2.1
    add(
      DoorNode.parse({
        position: [round(host.along), tall / 2, 0],
        wallId: host.wall.id,
        width: o.width,
        height: tall,
        ...(o.kind === 'open' ? { openingKind: 'opening' } : {}),
      }),
      host.wall.id,
    )
  }
  for (const o of plan.windows) {
    const host = hostOf(o.x, o.z, o.width)
    if (host)
      add(
        WindowNode.parse({
          position: [round(host.along), 1.55, 0],
          wallId: host.wall.id,
          width: o.width,
          height: 1.4,
        }),
        host.wall.id,
      )
  }
  for (const room of plan.rooms) {
    const polygon: [number, number][] = [
      [room.x, room.z],
      [room.x + room.w, room.z],
      [room.x + room.w, room.z + room.d],
      [room.x, room.z + room.d],
    ]
    add(
      SlabNode.parse({
        polygon,
        slots: {
          surface: WET.includes(room.kind)
            ? 'library:flooring-ceramic53'
            : 'library:wood-woodparquet14',
        },
      }),
      level.id,
    )
    add(CeilingNode.parse({ polygon, height }), level.id)
    add(ZoneNode.parse({ name: names[room.kind], polygon }), level.id)
  }
  // Kitchens first: their finishing pass goes over every cabinet there is.
  const order = [...plan.rooms].sort(
    (a, b) => Number(b.kind.startsWith('kitchen')) - Number(a.kind.startsWith('kitchen')),
  )
  for (const room of order)
    new Furnisher(scene, level.id, new Room(room, plan), brief, assets).run()
  if (brief.furniture) dress(scene, level.id, assets, height)
  return {
    nodes: scene.nodes as unknown as SceneGraphLike['nodes'],
    rootNodeIds: scene.rootNodeIds,
  }
}
