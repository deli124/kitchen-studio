import type { RoomKind } from './home-plans'
import type { TracedWall } from './plan-trace'
import type { FoundRoom } from './room-finder'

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
type Part = FoundRoom['parts'][number]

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
