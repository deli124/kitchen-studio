import { coveTag } from './ceiling-cove'
import { type Plan, plan } from './drawings'
import { itemKind } from './item-kinds'
import { inPolygon } from './rooms'
import type { TilingOptions } from './tiling'
import type { ApplianceKind, SceneGraphLike, Takeoff } from './types'

/**
 * What the builders need besides the furniture: the rooms with their sizes, the ceiling with its
 * lights, and where sockets and switches go. Everything is worked out from the design by the
 * heights and spacings that are usual; the electrician and the ceiling fitter check it on site.
 * Millimetres, seen from above as `plan` draws it.
 */
type Point = [number, number]

export type SiteOptions = {
  /** How far the finished ceiling hangs below the slab; 0 for a painted slab. */
  ceilingDrop: number
  /** A lowered band along the walls, 400 mm wide, with the middle left high. */
  border: boolean
  /** The distance between ceiling lights. */
  lightSpacing: number
  /** How tiled floors are set out; left out, as `DEFAULT_TILING`. */
  tile?: TilingOptions
}
export const DEFAULT_SITE: SiteOptions = { ceilingDrop: 100, border: false, lightSpacing: 1200 }
export const BORDER_WIDTH = 400

/**
 * One side of a room: where it runs and what the wall is finished with on the side that looks into
 * the room. `finish` is null where nobody has chosen one, or where no wall stands on that side.
 */
export type SiteWall = { axis: 0 | 1; at: number; from: number; to: number; finish: string | null }

export type SiteRoom = {
  name: string
  /** The floor between the finished walls. */
  min: Point
  max: Point
  /** Square metres. */
  area: number
  /** Floor to slab, and floor to the finished ceiling. */
  height: number
  finished: number
  /** What the floor is laid with, as the room's own choice names it; null when nothing is chosen. */
  floorFinish: string | null
  /** The four sides of the room, each with its own finish. */
  walls: SiteWall[]
  /**
   * A band `BORDER_WIDTH` wide round the room hangs at the finished height and holds the lights'
   * edge; the middle stays at the slab. False in a room too small for one.
   */
  border: boolean
  /**
   * The lowered band where there is one: how wide it is and the finished heights of the band and
   * of the middle. A stepped ceiling drawn in the room (its band hangs under the middle, with an LED
   * strip in its cove when `light`), or the project's border (the band at the finished height, the
   * middle up at the slab).
   */
  band?: { width: number; at: number; middle: number; light: boolean }
  /** What the ceiling is finished with, as the ceiling names it; null when nothing is chosen. */
  ceilingFinish: string | null
  lights: Point[]
  /** The zone's id, and one stable key per light (`lights[i]` is `lightKeys[i]`) for the editor. */
  id?: string
  lightKeys?: string[]
}

export type ElectricKind = 'socket' | 'socketDouble' | 'power' | 'switch'
/** What a point is for; printed beside it so nobody has to guess. */
export type ElectricUse =
  | 'general'
  | 'worktop'
  | 'door'
  | 'washer'
  | 'tv'
  | 'bed'
  | 'vanity'
  | ApplianceKind
export type ElectricPoint = {
  kind: ElectricKind
  use: ElectricUse
  at: Point
  /** Centre of the box above the finished floor. */
  height: number
  room: string
  /** Stable while the design keeps what the point serves; edits are recorded against it. */
  key?: string
}

/** What a water point serves; which of cold, hot and a drain it takes follows from that. */
export type WaterFixture =
  | 'sink'
  | 'basin'
  | 'dishwasher'
  | 'washer'
  | 'toilet'
  | 'bathtub'
  | 'shower'
export const WATER_NEEDS: Record<WaterFixture, { cold: boolean; hot: boolean; drain: boolean }> = {
  sink: { cold: true, hot: true, drain: true },
  basin: { cold: true, hot: true, drain: true },
  dishwasher: { cold: true, hot: false, drain: true },
  washer: { cold: true, hot: false, drain: true },
  toilet: { cold: true, hot: false, drain: true },
  bathtub: { cold: true, hot: true, drain: true },
  shower: { cold: true, hot: true, drain: true },
}
export type WaterPoint = {
  key: string
  fixture: WaterFixture
  at: Point
  /** Where the taps come out of the wall, above the finished floor. */
  height: number
  room: string
}

/**
 * The shop's own changes to the worked-out points, kept on the level node (`metadata.ksMep`) so
 * they are saved with the design and undone like any edit. Only the differences: a point nobody
 * touched still follows the design. Metres in the level's own plan, as the walls are.
 */
export type MepEdits = {
  panel?: [number, number]
  riser?: [number, number]
  moved?: Record<string, [number, number]>
  removed?: string[]
  added?: {
    key: string
    kind: ElectricKind | 'light'
    at: [number, number]
  }[]
}
export const MEP_KEY = 'ksMep'

/** The edits stored on the plan's level, or none. */
export function mepEdits(graph: SceneGraphLike): MepEdits {
  const level = Object.values(graph.nodes).find((n) => n.type === 'level')
  const stored = (level?.metadata as Record<string, unknown> | undefined)?.[MEP_KEY]
  return stored && typeof stored === 'object' ? (stored as MepEdits) : {}
}

export type SitePlan = {
  floor: Plan
  rooms: SiteRoom[]
  points: ElectricPoint[]
  counts: Record<ElectricKind, number>
  lights: number
  /** Where the shop put the panel, when it moved it. */
  panelAt?: Point
  /** Taps and drains, and the riser the pipes start from (null with no water points). */
  water: WaterPoint[]
  riser: { at: Point; room: string; moved: boolean } | null
}

const mm = (m: number) => Math.round(m * 10_000) / 10
const HEIGHT = {
  /** Above the skirting, where a plug is out of sight behind furniture. */
  low: 300,
  /** Behind a plinth, for what is built in. */
  plinth: 100,
  /** A hand's width above the worktop. */
  worktop: 1100,
  switch: 900,
  hood: 2100,
  washer: 800,
  bedside: 700,
} as const

type Wall = { id: string; a: Point; b: Point; half: number; slots: Record<string, unknown> }
type Zone = {
  id: string
  name: string
  polygon: Point[]
  min: Point
  max: Point
  floor: string | null
  /** What the room's walls are painted with as a whole, and the walls painted otherwise. */
  wallMaterial: string | null
  wallOverrides: { wallId: string; face: string; finish: string }[]
}

const span = (points: Point[], axis: 0 | 1): [number, number] => [
  Math.min(...points.map((p) => p[axis])),
  Math.max(...points.map((p) => p[axis])),
]

/** The lights of one room: rows and columns as near the wanted spacing as the room allows. */
export function lightGrid(min: Point, max: Point, spacing: number): Point[] {
  const w = max[0] - min[0]
  const d = max[1] - min[1]
  if (w <= 0 || d <= 0) return []
  const cols = Math.max(1, Math.round(w / spacing))
  const rows = Math.max(1, Math.round(d / spacing))
  const lights: Point[] = []
  for (let row = 0; row < rows; row++)
    for (let col = 0; col < cols; col++)
      lights.push([
        Math.round(min[0] + (w * (col + 0.5)) / cols),
        Math.round(min[1] + (d * (row + 0.5)) / rows),
      ])
  return lights
}

export function sitePlan(graph: SceneGraphLike, takeoff: Takeoff, options: SiteOptions): SitePlan {
  const floor = plan(graph, takeoff)
  const nodes = Object.values(graph.nodes).filter((n) => n.visible !== false)
  const walls: Wall[] = nodes
    .filter((n) => n.type === 'wall')
    .map((n) => ({
      id: n.id,
      a: [mm((n.start as Point)[0]), mm((n.start as Point)[1])],
      b: [mm((n.end as Point)[0]), mm((n.end as Point)[1])],
      half: mm(Number(n.thickness ?? 0.1)) / 2,
      slots: (n.slots as Record<string, unknown> | undefined) ?? {},
    }))
  const ceilings = nodes.filter((n) => n.type === 'ceiling')
  // A stepped ceiling a room has: its band's runs all say how it is made, the first one will do.
  const coves = new Map<string, NonNullable<ReturnType<typeof coveTag>>>()
  for (const n of nodes) {
    const tag = coveTag(n)
    if (tag?.part === 'band' && !coves.has(tag.zoneId)) coves.set(tag.zoneId, tag)
  }
  const level = nodes.find((n) => n.type === 'level')
  const zones: Zone[] = nodes
    .filter((n) => n.type === 'zone' && Array.isArray(n.polygon))
    .map((n) => {
      const polygon = (n.polygon as Point[]).map((p): Point => [mm(p[0]), mm(p[1])])
      const [x0, x1] = span(polygon, 0)
      const [y0, y1] = span(polygon, 1)
      // A room the editor has opened carries its own floor; before that the floor is the slab's.
      const middle: Point = [(x0 + x1) / 2000, (y0 + y1) / 2000]
      const under = nodes.find(
        (slab) =>
          slab.type === 'slab' &&
          typeof (slab.slots as { surface?: unknown } | undefined)?.surface === 'string' &&
          inPolygon(middle, (slab.polygon as Point[] | undefined) ?? []),
      )
      const finish =
        (n.floor as { finish?: unknown } | undefined)?.finish ||
        (under?.slots as { surface?: string } | undefined)?.surface
      return {
        id: n.id,
        name: String(n.name ?? ''),
        polygon,
        min: [x0, y0],
        max: [x1, y1],
        floor: typeof finish === 'string' && finish ? finish : null,
        wallMaterial: typeof n.wallMaterial === 'string' && n.wallMaterial ? n.wallMaterial : null,
        wallOverrides: Array.isArray(n.wallOverrides)
          ? (n.wallOverrides as Zone['wallOverrides'])
          : [],
      }
    })

  /** The wall that stands on this edge of a room, if the edge is a wall's middle line. */
  const wallAt = (axis: 0 | 1, at: number, from: number, to: number) => {
    const other = axis === 0 ? 1 : 0
    return walls.find(
      (w) =>
        Math.abs(w.a[axis] - at) < 12 &&
        Math.abs(w.b[axis] - at) < 12 &&
        Math.min(w.a[other], w.b[other]) < to - 10 &&
        Math.max(w.a[other], w.b[other]) > from + 10,
    )
  }
  /** Half the wall that stands on this edge of a room, or 0 when the edge is the wall's face. */
  const wallOn = (axis: 0 | 1, at: number, from: number, to: number) =>
    wallAt(axis, at, from, to)?.half ?? 0
  /**
   * What a wall is finished with on the side that looks into a room. A wall has two faces: `a` on
   * the left of the way it was drawn, `b` on the right. As the editor paints it: what was chosen
   * for this face in this room, else what the room's walls are painted with as a whole, else the
   * wall's own finish on that face.
   */
  const faceFinish = (wall: Wall | undefined, zone: Zone): string | null => {
    if (!wall) return null
    const towards: Point = [(zone.min[0] + zone.max[0]) / 2, (zone.min[1] + zone.max[1]) / 2]
    const left =
      -(wall.b[1] - wall.a[1]) * (towards[0] - wall.a[0]) +
      (wall.b[0] - wall.a[0]) * (towards[1] - wall.a[1])
    const face = left > 0 ? 'a' : 'b'
    const finish =
      zone.wallOverrides.find((o) => o.wallId === wall.id && o.face === face)?.finish ??
      zone.wallMaterial ??
      wall.slots[face]
    return typeof finish === 'string' && finish ? finish : null
  }
  const rooms: SiteRoom[] = zones.map((zone) => {
    const min: Point = [
      zone.min[0] + wallOn(0, zone.min[0], zone.min[1], zone.max[1]),
      zone.min[1] + wallOn(1, zone.min[1], zone.min[0], zone.max[0]),
    ]
    const max: Point = [
      zone.max[0] - wallOn(0, zone.max[0], zone.min[1], zone.max[1]),
      zone.max[1] - wallOn(1, zone.max[1], zone.min[0], zone.max[0]),
    ]
    const centre: Point = [(zone.min[0] + zone.max[0]) / 2000, (zone.min[1] + zone.max[1]) / 2000]
    // The room's own ceiling, else the one over its middle (a ceiling drawn by hand).
    const above =
      ceilings.find((c) => c.zoneId === zone.id) ??
      ceilings.find((c) => inPolygon(centre, (c.polygon as Point[] | undefined) ?? []))
    const height = mm(Number(above?.height ?? level?.height ?? 2.7))
    const drop = Math.max(0, Math.min(options.ceilingDrop, height - 2200))
    const cove = coves.get(zone.id)
    const band = cove
      ? {
          width: mm(cove.width),
          at: height - drop - mm(cove.drop),
          middle: height - drop,
          light: cove.light,
        }
      : options.border && max[0] - min[0] > BORDER_WIDTH * 3 && max[1] - min[1] > BORDER_WIDTH * 3
        ? { width: BORDER_WIDTH, at: height - drop, middle: height, light: false }
        : undefined
    const border = !!band
    // With a band round the room the lights go in the middle field, clear of the band's edge.
    const inset = band?.width ?? 0
    const ceilingFinish = (above?.slots as { surface?: unknown } | undefined)?.surface
    const side = (axis: 0 | 1, edge: number, at: number): SiteWall => {
      const other = axis === 0 ? 1 : 0
      return {
        axis,
        at,
        from: min[other],
        to: max[other],
        finish: faceFinish(wallAt(axis, edge, zone.min[other], zone.max[other]), zone),
      }
    }
    return {
      id: zone.id,
      name: zone.name,
      floorFinish: zone.floor,
      walls: [
        side(0, zone.min[0], min[0]),
        side(0, zone.max[0], max[0]),
        side(1, zone.min[1], min[1]),
        side(1, zone.max[1], max[1]),
      ],
      min,
      max,
      area: Math.round(((max[0] - min[0]) * (max[1] - min[1])) / 10_000) / 100,
      height,
      finished: height - drop,
      border,
      ...(band ? { band } : {}),
      ceilingFinish: typeof ceilingFinish === 'string' && ceilingFinish ? ceilingFinish : null,
      lights: lightGrid(
        [min[0] + inset, min[1] + inset],
        [max[0] - inset, max[1] - inset],
        options.lightSpacing,
      ),
    }
  })
  const roomAt = (at: Point) =>
    rooms.find(
      (room) =>
        at[0] >= room.min[0] - 1 &&
        at[0] <= room.max[0] + 1 &&
        at[1] >= room.min[1] - 1 &&
        at[1] <= room.max[1] + 1,
    )

  const points: ElectricPoint[] = []
  const add = (key: string, kind: ElectricKind, use: ElectricUse, at: Point, height: number) => {
    const room = roomAt(at)
    points.push({
      key,
      kind,
      use,
      at: [Math.round(at[0]), Math.round(at[1])],
      height,
      room: room?.name ?? '',
    })
  }
  const water: WaterPoint[] = []
  const tap = (key: string, fixture: WaterFixture, at: Point, height: number) =>
    water.push({
      key,
      fixture,
      at: [Math.round(at[0]), Math.round(at[1])],
      height,
      room: roomAt(at)?.name ?? '',
    })

  // ── Kitchen: every appliance has its own point, and the worktop a few to plug things into. ──
  const shapes = new Map(floor.modules.map((shape) => [shape.label, shape]))
  const behind = (label: string): Point | null => {
    const shape = shapes.get(label)
    if (!shape) return null
    const [a, b] = shape.corners as [Point, Point, Point, Point]
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  }
  let onWorktop = 0
  for (const module of takeoff.modules) {
    const at = behind(module.label)
    if (!at) continue
    const key = `e:${module.id}:`
    for (const appliance of module.appliances) {
      if (appliance === 'sink') {
        // A vanity's basin is a sink in a cabinet too; its run is named for it.
        const run = graph.nodes[graph.nodes[module.id]?.parentId ?? '']
        tap(`w:${module.id}`, run?.name === 'Vanity' ? 'basin' : 'sink', at, WATER_HEIGHT.sink)
        continue
      }
      if (appliance === 'dishwasher')
        tap(`w:${module.id}:dw`, 'dishwasher', at, WATER_HEIGHT.dishwasher)
      if (appliance === 'pullOutPantry') continue
      if (appliance === 'hood') add(key + appliance, 'socket', 'hood', at, HEIGHT.hood)
      else if (appliance === 'cooktopInduction')
        add(key + appliance, 'power', appliance, at, HEIGHT.plinth)
      else if (appliance === 'fridge') add(key + appliance, 'socket', appliance, at, HEIGHT.low)
      else
        add(
          key + appliance,
          'socket',
          appliance,
          at,
          appliance === 'microwave' ? HEIGHT.worktop : HEIGHT.plinth,
        )
    }
    // Over plain cabinets, where a kettle and a mixer stand; three pairs serve most kitchens.
    if (
      module.role === 'base' &&
      module.appliances.length === 0 &&
      module.width >= 400 &&
      onWorktop < 3
    ) {
      const run = graph.nodes[graph.nodes[module.id]?.parentId ?? '']
      if (run?.type === 'cabinet' && Number(run.countertopThickness ?? 0) > 0.03) {
        add(`${key}worktop`, 'socketDouble', 'worktop', at, HEIGHT.worktop)
        onWorktop++
      }
    }
  }

  // ── Furniture that wants power where it stands. ──
  const nearestWall = (at: Point): Point => {
    const room = roomAt(at)
    if (!room) return at
    const toEdge: [number, Point][] = [
      [at[0] - room.min[0], [room.min[0], at[1]]],
      [room.max[0] - at[0], [room.max[0], at[1]]],
      [at[1] - room.min[1], [at[0], room.min[1]]],
      [room.max[1] - at[1], [at[0], room.max[1]]],
    ]
    return toEdge.sort((a, b) => a[0] - b[0])[0]![1]
  }
  for (const node of nodes) {
    if (node.type === 'item') {
      const id = String((node.asset as { id?: string } | undefined)?.id ?? '')
      const [x = 0, , z = 0] = (node.position as number[] | undefined) ?? []
      const at = nearestWall([mm(x), mm(z)])
      const key = `e:${node.id}`
      if (id === 'ks-washer') add(key, 'socket', 'washer', at, HEIGHT.washer)
      else if (/^ks-bed-/.test(id)) add(key, 'socketDouble', 'bed', at, HEIGHT.bedside)
      // Taps and drains: ours by id, a supplier's by what its name says it is.
      const asset = node.asset as { id?: string; name?: string; category?: string } | undefined
      const kind = itemKind({ id, name: String(asset?.name ?? ''), category: asset?.category })
      const fixture = ITEM_FIXTURES[kind]
      if (fixture) tap(`w:${node.id}`, fixture, at, WATER_HEIGHT[fixture])
    } else if (node.type === 'cabinet' && (node.name === 'TV unit' || node.name === 'Vanity')) {
      const first = (node.children ?? []).map((id) => graph.nodes[id]).find(Boolean)
      const label = takeoff.modules.find((m) => m.id === first?.id)?.label
      const at = label ? behind(label) : null
      if (!at) continue
      if (node.name === 'TV unit') add(`e:${node.id}`, 'socketDouble', 'tv', at, HEIGHT.low)
      else add(`e:${node.id}`, 'socket', 'vanity', at, HEIGHT.worktop)
    }
  }

  // ── Every room: a switch by each door, and sockets round the walls. ──
  const doors = nodes.flatMap((node) => {
    const wall = node.parentId ? graph.nodes[node.parentId] : undefined
    if (node.type !== 'door' || wall?.type !== 'wall') return []
    const [ax, az] = wall.start as Point
    const [bx, bz] = wall.end as Point
    const length = Math.hypot(bx - ax, bz - az) || 1
    const along = (node.position as number[])[0]!
    const half = Number(node.width ?? 0.9) / 2
    const dir: Point = [(bx - ax) / length, (bz - az) / length]
    const point = (s: number, across: number): Point => [
      mm(ax + dir[0] * s - dir[1] * across),
      mm(az + dir[1] * s + dir[0] * across),
    ]
    return [{ id: node.id, wall, along, half, length, point, thick: Number(wall.thickness ?? 0.1) }]
  })
  for (const door of doors) {
    // 150 mm past the frame, on whichever side has the wall for it, in each room the door opens to.
    const s =
      door.along + door.half + 0.15 < door.length - 0.1
        ? door.along + door.half + 0.15
        : door.along - door.half - 0.15
    for (const side of [-1, 1]) {
      const at = door.point(s, side * (door.thick / 2 + 0.001))
      if (roomAt(at)) add(`e:${door.id}:${side}`, 'switch', 'door', at, HEIGHT.switch)
    }
  }
  const doorSpans = doors.map((door) => [
    door.point(door.along - door.half, 0),
    door.point(door.along + door.half, 0),
  ])
  const nearDoor = (at: Point) =>
    doorSpans.some(([a, b]) => {
      const [x0, x1] = [Math.min(a![0], b![0]) - 350, Math.max(a![0], b![0]) + 350]
      const [y0, y1] = [Math.min(a![1], b![1]) - 350, Math.max(a![1], b![1]) + 350]
      return at[0] >= x0 && at[0] <= x1 && at[1] >= y0 && at[1] <= y1
    })
  for (const room of rooms) {
    const w = room.max[0] - room.min[0]
    const d = room.max[1] - room.min[1]
    // A store room or a toilet needs none; a living room four or five.
    if (room.area < 3.5) continue
    const perimeter = 2 * (w + d)
    const count = Math.min(6, Math.max(1, Math.round(perimeter / 4500)))
    const taken = points.filter((p) => p.room === room.name && p.kind !== 'switch').length
    for (let i = 0; i < Math.max(0, count - Math.floor(taken / 2)); i++) {
      // Round the walls clockwise from the top left corner, stepping past doors.
      for (let nudge = 0; nudge < 6; nudge++) {
        const along = (((i + 0.5) / count) * perimeter + nudge * 450) % perimeter
        // Top wall, right wall, bottom wall, left wall.
        const at: Point =
          along < w
            ? [room.min[0] + along, room.min[1]]
            : along < w + d
              ? [room.max[0], room.min[1] + (along - w)]
              : along < 2 * w + d
                ? [room.max[0] - (along - w - d), room.max[1]]
                : [room.min[0], room.max[1] - (along - 2 * w - d)]
        if (nearDoor(at)) continue
        add(`e:${room.id}:g${i}`, 'socketDouble', 'general', at, HEIGHT.low)
        break
      }
    }
  }

  // ── What the shop changed: points moved, taken away or added, the panel and the riser placed. ──
  const edits = mepEdits(graph)
  const removed = new Set(edits.removed ?? [])
  const moved = edits.moved ?? {}
  const there = (at: [number, number]): Point => [mm(at[0]), mm(at[1])]
  for (const room of rooms) room.lightKeys = room.lights.map((_, i) => `l:${room.id}:${i}`)
  for (const room of rooms) {
    const keys = room.lightKeys ?? []
    const kept = room.lights
      .map((at, i) => ({ at: moved[keys[i]!] ? there(moved[keys[i]!]!) : at, key: keys[i]! }))
      .filter((light) => !removed.has(light.key))
    room.lights = kept.map((light) => light.at)
    room.lightKeys = kept.map((light) => light.key)
  }
  const edited = (list: { key?: string; at: Point; room: string }[]) =>
    list.filter((p) => {
      if (p.key && removed.has(p.key)) return false
      const to = p.key ? moved[p.key] : undefined
      if (to) {
        p.at = there(to)
        p.room = roomAt(p.at)?.name ?? ''
      }
      return true
    })
  const electric = edited(points) as ElectricPoint[]
  const taps = edited(water) as WaterPoint[]
  for (const extra of edits.added ?? []) {
    if (removed.has(extra.key)) continue
    const at = there(moved[extra.key] ?? extra.at)
    const room = roomAt(at)
    if (extra.kind === 'light') {
      if (!room) continue
      room.lights.push(at)
      room.lightKeys?.push(extra.key)
      continue
    }
    electric.push({
      key: extra.key,
      kind: extra.kind,
      use:
        extra.kind === 'switch' ? 'door' : extra.kind === 'power' ? 'cooktopInduction' : 'general',
      at,
      height:
        extra.kind === 'switch'
          ? HEIGHT.switch
          : extra.kind === 'power'
            ? HEIGHT.plinth
            : HEIGHT.low,
      room: room?.name ?? '',
    })
  }

  const counts: SitePlan['counts'] = { socket: 0, socketDouble: 0, power: 0, switch: 0 }
  for (const point of electric) counts[point.kind]++
  return {
    floor,
    rooms,
    points: electric,
    counts,
    lights: rooms.reduce((sum, room) => sum + room.lights.length, 0),
    ...(edits.panel ? { panelAt: there(edits.panel) } : {}),
    water: taps,
    riser: riserOf(taps, rooms, edits.riser ? there(edits.riser) : null, roomAt),
  }
}

/** Taps come out of the wall above a basin's or a sink's top, lower behind a machine. */
const WATER_HEIGHT: Record<WaterFixture, number> = {
  sink: 550,
  basin: 550,
  dishwasher: 300,
  washer: 600,
  toilet: 250,
  bathtub: 700,
  shower: 1100,
}
// What `itemKind` calls the furniture that takes water.
const ITEM_FIXTURES: Partial<Record<string, WaterFixture>> = {
  washer: 'washer',
  toilet: 'toilet',
  bathtub: 'bathtub',
  shower: 'shower',
  sink: 'basin',
}

/**
 * Where the pipes come from: where the shop put it, else in a corner of the room with the most
 * taps, the corner nearest the middle of all of them, where risers usually stand.
 */
function riserOf(
  taps: WaterPoint[],
  rooms: SiteRoom[],
  placed: Point | null,
  roomAt: (at: Point) => SiteRoom | undefined,
): SitePlan['riser'] {
  if (placed) return { at: placed, room: roomAt(placed)?.name ?? '', moved: true }
  if (taps.length === 0) return null
  const counts = new Map<string, number>()
  for (const t of taps) counts.set(t.room, (counts.get(t.room) ?? 0) + 1)
  const busiest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0]
  const room = rooms.find((r) => r.name === busiest)
  const middle: Point = [
    taps.reduce((sum, t) => sum + t.at[0], 0) / taps.length,
    taps.reduce((sum, t) => sum + t.at[1], 0) / taps.length,
  ]
  if (!room) return { at: taps[0]!.at, room: taps[0]!.room, moved: false }
  const corners: Point[] = [
    [room.min[0] + 100, room.min[1] + 100],
    [room.max[0] - 100, room.min[1] + 100],
    [room.max[0] - 100, room.max[1] - 100],
    [room.min[0] + 100, room.max[1] - 100],
  ]
  const at = corners.sort(
    (a, b) =>
      Math.abs(a[0] - middle[0]) +
      Math.abs(a[1] - middle[1]) -
      Math.abs(b[0] - middle[0]) -
      Math.abs(b[1] - middle[1]),
  )[0]!
  return { at: [Math.round(at[0]), Math.round(at[1])], room: room.name, moved: false }
}
