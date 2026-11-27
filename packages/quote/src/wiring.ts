import type { ElectricPoint, SitePlan, SiteRoom } from './site'
import { isTileFinish } from './work-keys'

// The wiring behind the sockets and lights: where the panel hangs, which points share a circuit,
// what breaker and cable each circuit takes, and how much cable it is. Worked out from the builders'
// plan by the rules a flat is wired by; the electrician checks it against the house's supply and
// may route the cables otherwise, which is why the lengths carry an allowance.

type Point = [number, number]

export const CIRCUIT_KINDS = [
  'light',
  'socket',
  'kitchen',
  'wet',
  'hob',
  'oven',
  'dishwasher',
  'washer',
] as const
export type CircuitKind = (typeof CIRCUIT_KINDS)[number]
/** Copper, three cores, by the cross-section of one in mm². */
export type CableSize = '1.5' | '2.5' | '6'

export type Circuit = {
  /** L1, S2, K1…: what is written on the drawing and on the panel. */
  id: string
  kind: CircuitKind
  rooms: string[]
  /** Lights, sockets and switches on it. */
  points: number
  /** Amperes. */
  breaker: 10 | 16 | 32
  cable: CableSize
  /** Behind a residual-current device: every socket is, and everything in a wet room. */
  rcd: boolean
  /** Metres of cable, with the rises and falls and an allowance. */
  length: number
  /** From the panel through its points, for the drawing. Millimetres, as the plan. */
  path: Point[]
}
export type Wiring = {
  panel: { at: Point; room: string } | null
  circuits: Circuit[]
  /** Metres by cable size. */
  cable: Record<CableSize, number>
  breakers: number
  rcds: number
}

const RULES: Record<
  CircuitKind,
  Pick<Circuit, 'breaker' | 'cable' | 'rcd'> & { letter: string; most: number }
> = {
  light: { breaker: 10, cable: '1.5', rcd: false, letter: 'L', most: 16 },
  socket: { breaker: 16, cable: '2.5', rcd: true, letter: 'S', most: 8 },
  kitchen: { breaker: 16, cable: '2.5', rcd: true, letter: 'K', most: 5 },
  wet: { breaker: 16, cable: '2.5', rcd: true, letter: 'W', most: 6 },
  hob: { breaker: 32, cable: '6', rcd: true, letter: 'P', most: 1 },
  oven: { breaker: 16, cable: '2.5', rcd: true, letter: 'P', most: 1 },
  dishwasher: { breaker: 16, cable: '2.5', rcd: true, letter: 'P', most: 1 },
  washer: { breaker: 16, cable: '2.5', rcd: true, letter: 'P', most: 1 },
}
/** The panel's middle above the floor, and what is added to every run for joints and slack. */
const PANEL_HEIGHT = 1500
const ALLOWANCE = 1.1

type Stop = { at: Point; room: string; drop: number }

/**
 * Where the panel hangs: inside, beside the door that leads out of the flat, which is the door in
 * a wall on the outside of the plan. A plan without one gets it in a corner of its first room.
 */
function panelOf(site: SitePlan): Wiring['panel'] {
  const { floor, rooms } = site
  if (rooms.length === 0) return null
  const inRoom = (at: Point) =>
    rooms.find(
      (room) =>
        at[0] > room.min[0] - 260 &&
        at[0] < room.max[0] + 260 &&
        at[1] > room.min[1] - 260 &&
        at[1] < room.max[1] + 260,
    )
  // Where the shop hung it.
  if (site.panelAt) return { at: site.panelAt, room: inRoom(site.panelAt)?.name ?? rooms[0]!.name }
  for (const door of floor.openings.filter((o) => o.kind === 'door')) {
    const xs = door.corners.map((p) => p[0])
    const ys = door.corners.map((p) => p[1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const middle: Point = [(x0 + x1) / 2, (y0 + y1) / 2]
    const outside =
      Math.min(middle[0] - floor.min[0], floor.max[0] - middle[0]) < 320 ||
      Math.min(middle[1] - floor.min[1], floor.max[1] - middle[1]) < 320
    if (!outside) continue
    // Along the wall the door is in, a hand's breadth clear of its frame, on either side.
    const along = x1 - x0 > y1 - y0 ? 0 : 1
    for (const side of [1, -1]) {
      const at: Point = [...middle]
      at[along] += side * (door.width / 2 + 400)
      const room = inRoom(at)
      if (!room) continue
      // On the room's side of the wall.
      const across = along === 0 ? 1 : 0
      at[across] =
        Math.abs(middle[across] - room.min[across]) < Math.abs(middle[across] - room.max[across])
          ? room.min[across]
          : room.max[across]
      at[along] = Math.min(room.max[along] - 200, Math.max(room.min[along] + 200, at[along]))
      return { at: [Math.round(at[0]), Math.round(at[1])], room: room.name }
    }
  }
  const first = rooms[0]!
  return { at: [first.min[0] + 300, first.min[1]], room: first.name }
}

export const span = (a: Point, b: Point) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1])

/** The stops in the order a cable would be pulled: from the panel, each time to the nearest left. */
export function chain<T extends { at: Point }>(from: Point, stops: T[]): T[] {
  const left = [...stops]
  const out: T[] = []
  let here = from
  while (left.length > 0) {
    let nearest = 0
    for (let i = 1; i < left.length; i++)
      if (span(here, left[i]!.at) < span(here, left[nearest]!.at)) nearest = i
    const [next] = left.splice(nearest, 1)
    out.push(next!)
    here = next!.at
  }
  return out
}

/**
 * The circuits of the flat. Lights and their switches run together, a few rooms to a circuit.
 * Sockets are apart from lights; the kitchen's are apart from the rooms', a wet room's apart from
 * both, and a hob, an oven, a dishwasher and a washing machine each have a line of their own. A
 * cable runs under the ceiling and falls to each point, and is measured along the walls' two
 * directions, not straight across.
 */
export function wiringPlan(site: SitePlan): Wiring {
  const panel = panelOf(site)
  const empty: Wiring = {
    panel,
    circuits: [],
    cable: { '1.5': 0, '2.5': 0, '6': 0 },
    breakers: 0,
    rcds: 0,
  }
  if (!panel) return empty
  const roomOf = (name: string): SiteRoom | undefined =>
    site.rooms.find((room) => room.name === name)
  const ceiling = (name: string) => roomOf(name)?.finished ?? 2600
  const wet = (name: string) => isTileFinish(roomOf(name)?.floorFinish ?? null)
  const stop = (point: ElectricPoint): Stop => ({
    at: point.at,
    room: point.room,
    drop: Math.max(0, ceiling(point.room) - point.height),
  })
  // What each point is fed from.
  const groups = new Map<CircuitKind, Stop[]>(CIRCUIT_KINDS.map((kind) => [kind, []]))
  for (const point of site.points) {
    const kind: CircuitKind =
      point.kind === 'switch'
        ? 'light'
        : point.kind === 'power' || point.use === 'cooktopInduction'
          ? 'hob'
          : point.use === 'oven' || point.use === 'dishwasher' || point.use === 'washer'
            ? point.use
            : wet(point.room) || point.use === 'vanity'
              ? 'wet'
              : ['worktop', 'fridge', 'hood', 'microwave', 'cooktopGas'].includes(point.use)
                ? 'kitchen'
                : 'socket'
    groups.get(kind)!.push(stop(point))
  }
  for (const room of site.rooms)
    for (const light of room.lights)
      groups.get('light')!.push({ at: light, room: room.name, drop: 100 })

  const circuits: Circuit[] = []
  const numbers = new Map<string, number>()
  const add = (kind: CircuitKind, stops: Stop[]) => {
    if (stops.length === 0) return
    const rule = RULES[kind]
    const number = (numbers.get(rule.letter) ?? 0) + 1
    numbers.set(rule.letter, number)
    const ordered = chain(panel.at, stops)
    const path: Point[] = [panel.at]
    let run = Math.max(0, ceiling(panel.room) - PANEL_HEIGHT)
    let here = panel.at
    for (const next of ordered) {
      // Along one wall's direction, then the other's.
      if (here[0] !== next.at[0] && here[1] !== next.at[1]) path.push([next.at[0], here[1]])
      path.push(next.at)
      run += span(here, next.at) + next.drop
      here = next.at
    }
    circuits.push({
      id: `${rule.letter}${number}`,
      kind,
      rooms: [...new Set(ordered.map((s) => s.room).filter(Boolean))],
      points: ordered.length,
      breaker: rule.breaker,
      cable: rule.cable,
      rcd: rule.rcd,
      length: Math.ceil((run / 1000) * ALLOWANCE),
      path,
    })
  }
  for (const kind of CIRCUIT_KINDS) {
    const stops = groups.get(kind)!
    const { most } = RULES[kind]
    if (most === 1) {
      for (const one of stops) add(kind, [one])
      continue
    }
    // Room by room, so a circuit serves whole rooms next to one another, never more points than
    // it should carry; a single room with more than that is split.
    const byRoom = new Map<string, Stop[]>()
    for (const one of chain(panel.at, stops))
      byRoom.set(one.room, [...(byRoom.get(one.room) ?? []), one])
    let batch: Stop[] = []
    for (const inRoom of byRoom.values())
      for (let i = 0; i < inRoom.length; i += most) {
        const part = inRoom.slice(i, i + most)
        if (batch.length > 0 && batch.length + part.length > most) {
          add(kind, batch)
          batch = []
        }
        batch.push(...part)
      }
    add(kind, batch)
  }
  const cable = { ...empty.cable }
  for (const circuit of circuits) cable[circuit.cable] += circuit.length
  return {
    panel,
    circuits,
    cable,
    breakers: circuits.length,
    // One device guards up to three circuits, as panels in flats are usually put together.
    rcds: Math.ceil(circuits.filter((circuit) => circuit.rcd).length / 3),
  }
}
