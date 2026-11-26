import type { RoomKind } from './home-plans'
import type { TracedWall } from './plan-trace'
import { bridgeGaps, enclosedArea, type FoundRoom, findRooms } from './room-finder'

// What is printed on a plan, put to use. A developer's plan says of every room what it is and how
// large; the lines of the drawing say neither. With the words read (by whatever reads them: this
// module only takes the result) three things the lines leave open are settled: the scale, from the
// printed areas; what each room is for, from its name; and where a wall was missed, since two names
// in one room mean two rooms, and their printed areas say where the wall between them stands.

type Point = [number, number]
/** What a printed name says a room is. `outside` is a balcony, a loggia, a terrace. */
export type LabelKind =
  | 'kitchenLiving'
  | 'kitchen'
  | 'living'
  | 'bedroom'
  | 'wet'
  | 'store'
  | 'hall'
  | 'outside'
export type PlanLabel = {
  kind: LabelKind | ''
  /** Square metres, as printed. */
  area: number
  /** Where the label stands, in the walls' own metres. */
  at: Point
}
/** A label as it is read off a picture: where it stands is in parts of the picture's width and height. */
export type PrintedLabel = { kind: LabelKind | ''; area: number; x: number; y: number }
/** The walls of a picture at a scale, as they are read off it, before those on one line are joined. */
export type PlanReader = (metersPerPixel: number) => TracedWall[]
export type SizedPlan = { metersPerPixel: number; walls: TracedWall[] }
type Part = FoundRoom['parts'][number]

/** How wide a crack is closed when nothing says otherwise: twice this, in metres. */
const SEAL = 0.15

const holds = (part: Part, at: Point, slack = 0.1) =>
  at[0] > part.min[0] - slack &&
  at[0] < part.max[0] + slack &&
  at[1] > part.min[1] - slack &&
  at[1] < part.max[1] + slack
const inRoom = (room: FoundRoom, label: PlanLabel) =>
  room.parts.some((part) => holds(part, label.at))
/** Rooms are what is lived in: a loggia's printed area is often halved, and it is not furnished. */
const indoors = (labels: PlanLabel[]) => labels.filter((label) => label.kind !== 'outside')

/**
 * How wide a crack to close when rooms are looked for. A room's name stands inside the room: where
 * a name is left outside every room, the walls round it do not close, and a wider crack is closed
 * until they do. `find` looks for rooms at a given width; the answer is the narrowest of `widths`
 * that puts the most names inside rooms, since closing cracks also closes narrow passages.
 */
export function labelSeal(
  find: (seal: number) => FoundRoom[],
  labels: PlanLabel[],
  widths: number[] = [0.15, 0.25, 0.35, 0.45],
): number {
  const inside = indoors(labels)
  let best = widths[0] ?? 0
  let most = -1
  for (const width of widths) {
    const rooms = find(width)
    const held = inside.filter((label) => rooms.some((room) => inRoom(room, label))).length
    if (held > most) {
      most = held
      best = width
    }
    if (held === inside.length) break
  }
  return best
}

/** The use a room is furnished for, from what its printed name says. */
export function labelUse(label: PlanLabel): RoomKind | null {
  switch (label.kind) {
    case 'kitchenLiving':
    case 'kitchen':
    case 'living':
    case 'bedroom':
    case 'hall':
      return label.kind
    case 'wet':
      return label.area < 2.6 ? 'wc' : 'bath'
    case 'store':
      return 'wardrobe'
    default:
      return null
  }
}

/** The label of each room that has exactly one, by the room's place in the list. */
export function roomLabels(rooms: FoundRoom[], labels: PlanLabel[]): (PlanLabel | null)[] {
  const inside = indoors(labels)
  return rooms.map((room) => {
    const own = inside.filter((label) => inRoom(room, label))
    return own.length === 1 ? own[0]! : null
  })
}

/**
 * By how much every length has to be multiplied for the rooms to come to their printed areas.
 * From the rooms that have one label each where there are a few of them, the middle one of their
 * answers, so that a room read wrong does not carry the rest; otherwise from all the labelled
 * rooms together. 1 where nothing can be said, and never far from 1: a reading that far out is
 * wrong in some other way.
 */
export function labelScale(rooms: FoundRoom[], labels: PlanLabel[]): number {
  const single = roomLabels(rooms, labels)
    .map((label, i) => (label ? Math.sqrt(label.area / rooms[i]!.area) : 0))
    .filter((factor) => factor > 0)
    .sort((a, b) => a - b)
  let factor = 1
  if (single.length >= 3) factor = single[Math.floor(single.length / 2)]!
  else {
    const inside = indoors(labels)
    let printed = 0
    let found = 0
    for (const room of rooms) {
      const own = inside.filter((label) => inRoom(room, label))
      if (own.length === 0) continue
      printed += own.reduce((sum, label) => sum + label.area, 0)
      found += room.area
    }
    if (found > 0) factor = Math.sqrt(printed / found)
  }
  return Math.min(1.35, Math.max(0.75, factor))
}

const areaOf = (parts: Part[]) =>
  parts.reduce((sum, part) => sum + (part.max[0] - part.min[0]) * (part.max[1] - part.min[1]), 0)
/** The parts on one side of a line: `axis` 0 for a line at x = `at`. */
const side = (parts: Part[], axis: 0 | 1, at: number, low: boolean): Part[] =>
  parts.flatMap((part) => {
    const min: Point = [...part.min]
    const max: Point = [...part.max]
    if (low) max[axis] = Math.min(max[axis], at)
    else min[axis] = Math.max(min[axis], at)
    return max[axis] - min[axis] > 0.01 ? [{ min, max }] : []
  })

/**
 * The walls a reader missed. A room with two or more names in it is as many rooms. It is cut by
 * a straight wall between two of its labels, placed where the floor on either side comes nearest
 * to what is printed there, and each side is cut again while it holds more than one name. The
 * walls are thin and have no door: where the door is the drawing did not say either.
 */
export function labelPartitions(rooms: FoundRoom[], labels: PlanLabel[]): TracedWall[] {
  const inside = indoors(labels)
  const walls: TracedWall[] = []
  const cut = (parts: Part[], own: PlanLabel[]) => {
    if (own.length < 2 || parts.length === 0) return
    const whole = areaOf(parts)
    const printed = own.reduce((sum, label) => sum + label.area, 0)
    let best: { axis: 0 | 1; at: number; cost: number } | null = null
    for (const axis of [0, 1] as const) {
      const places = own.map((label) => label.at[axis]).sort((a, b) => a - b)
      for (let i = 0; i + 1 < places.length; i++) {
        // Labels stand in the middle of their rooms; a wall does not run through the print.
        for (let at = places[i]! + 0.3; at <= places[i + 1]! - 0.3; at += 0.05) {
          const low = own.filter((label) => label.at[axis] < at)
          // The printed areas as shares of the room as it was found, so that a scale a little
          // out moves the wall less than it would otherwise.
          const want = (low.reduce((sum, label) => sum + label.area, 0) / printed) * whole
          const have = areaOf(side(parts, axis, at, true))
          const across = parts
            .filter((part) => part.min[axis] < at && part.max[axis] > at)
            .reduce((sum, part) => sum + part.max[1 - axis]! - part.min[1 - axis]!, 0)
          if (across === 0) continue
          // Of two places as good, the shorter wall: rooms are joined at their narrow places.
          const cost = Math.abs(have - want) / whole + across * 0.004
          if (!best || cost < best.cost) best = { axis, at: Math.round(at * 100) / 100, cost }
        }
      }
    }
    if (!best) return
    const { axis, at } = best
    const other = axis === 0 ? 1 : 0
    for (const part of parts) {
      if (part.min[axis] >= at || part.max[axis] <= at) continue
      const start: Point = [0, 0]
      const end: Point = [0, 0]
      start[axis] = end[axis] = at
      // Into the walls at either end, so no crack is left beside them.
      start[other] = Math.round((part.min[other] - 0.1) * 1000) / 1000
      end[other] = Math.round((part.max[other] + 0.1) * 1000) / 1000
      walls.push({ start, end, thickness: 0.08, openings: [] })
    }
    cut(
      side(parts, axis, at - 0.04, true),
      own.filter((label) => label.at[axis] < at),
    )
    cut(
      side(parts, axis, at + 0.04, false),
      own.filter((label) => label.at[axis] >= at),
    )
  }
  for (const room of rooms)
    cut(
      room.parts,
      inside.filter((label) => inRoom(room, label)),
    )
  return walls
}

/** The floor of the flat as its print gives it: every room that is lived in, added up. */
export const printedArea = (labels: { kind: string; area: number }[]) =>
  labels.reduce((sum, label) => sum + (label.kind === 'outside' ? 0 : label.area), 0)

/**
 * The scale of a picture nobody measured, from the flat's floor area alone. `extent` is the area
 * in pixels of the box round everything drawn. That box is taken for the flat first; then the box
 * round the walls themselves, which leaves out titles, logos and watermarks; then the floor the
 * outer walls enclose, which is right for a flat of any shape: a box round an L-shaped flat is a
 * third larger than the flat.
 */
export function areaScale(read: PlanReader, area: number, extent: number, seal = SEAL): SizedPlan {
  let metersPerPixel = Math.sqrt(area / Math.max(1, extent * 0.85))
  const rough = read(metersPerPixel)
  if (rough.length >= 4) {
    const xs = rough.flatMap((wall) => [wall.start[0], wall.end[0]])
    const ys = rough.flatMap((wall) => [wall.start[1], wall.end[1]])
    const box = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
    if (box > 1) metersPerPixel *= Math.sqrt(area / (box * 0.85))
  }
  let walls = bridgeGaps(read(metersPerPixel))
  const inside = enclosedArea(walls, 0.05, seal)
  if (inside > 5) {
    metersPerPixel *= Math.sqrt((area * 1.1) / inside)
    walls = bridgeGaps(read(metersPerPixel))
  }
  return { metersPerPixel, walls }
}

/**
 * A plan read with its print. The cracks are closed as wide as it takes for the names to stand
 * inside rooms; the scale is set again until the rooms come to their printed areas, unless it was
 * measured (`measured`), since a length someone gave is believed over areas that were read; and
 * the walls that two names in one room say are missing are `added`.
 */
export function printedPlan(
  read: PlanReader,
  printed: PrintedLabel[],
  width: number,
  height: number,
  start: SizedPlan,
  { seal: least = SEAL, measured = false }: { seal?: number; measured?: boolean } = {},
): SizedPlan & { added: TracedWall[]; seal: number; labels: PlanLabel[] } {
  const placed = (by: number): PlanLabel[] =>
    printed.map((label) => ({
      kind: label.kind,
      area: label.area,
      at: [label.x * width * by, label.y * height * by],
    }))
  let { metersPerPixel, walls } = start
  let seal = least
  for (let round = 0; round < 3; round++) {
    const labels = placed(metersPerPixel)
    seal = labelSeal(
      (crack) => findRooms(walls, 0.05, crack),
      labels,
      [0, 1, 2, 3].map((step) => Math.round((least + step / 10) * 100) / 100),
    )
    const factor = measured ? 1 : labelScale(findRooms(walls, 0.05, seal), labels)
    if (Math.abs(factor - 1) <= 0.03) break
    metersPerPixel *= factor
    walls = bridgeGaps(read(metersPerPixel))
  }
  const labels = placed(metersPerPixel)
  const added = labelPartitions(findRooms(walls, 0.05, seal), labels)
  return { metersPerPixel, walls, added, seal, labels }
}
