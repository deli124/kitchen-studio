import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  DoorNode,
  LevelNode,
  SiteNode,
  WallNode,
  WindowNode,
  ZoneNode,
} from '@pascal-app/core'
import { createMemoryScene } from './memory-scene'
import type { TracedWall } from './plan-trace'
import { unionOutline } from './rectilinear'
import type { SceneGraphLike } from './types'

// From walls to rooms, and from there to a scene, without the editor: what a plan read from a
// picture or a CAD file needs before it can be furnished on a server or measured in a benchmark.
// Walls run along the plan's two directions, as both readers give them.

type Point = [number, number]
export type FoundRoom = {
  /** The space between the walls, in the walls' own metres. */
  min: Point
  max: Point
  /** Square metres of floor. */
  area: number
  /** How much of the box round it the room fills: 1 for a rectangle, less for an L. */
  fill: number
  /**
   * The room as rectangles, largest first: the box itself for a room that nearly fills it, the
   * two or three an L, a T or a U comes apart into otherwise. Odd corners too small to stand in
   * are left out.
   */
  parts: { min: Point; max: Point }[]
}

/**
 * The rooms the walls close off. The plan is laid on a grid; whatever a flood from outside the
 * walls cannot reach is inside a room, and every patch of it that hangs together is one room.
 * Doors and windows are part of their walls here, so a door does not join two rooms into one.
 *
 * `seal` closes cracks: walls read off a picture seldom meet exactly, and one crack lets the flood
 * into every room. With it, only the floor further than `seal` from any wall is flooded and told
 * apart, which no crack narrower than twice that lets through, and each patch then takes back the
 * floor up to its walls. A room narrower than twice `seal` is lost to it, so it is kept small.
 */
export function findRooms(walls: TracedWall[], cell = 0.05, seal = 0): FoundRoom[] {
  return segment(walls, cell, seal).rooms
}

/** The floor inside the outermost walls, rooms and the walls between them together, in m². */
export function enclosedArea(walls: TracedWall[], cell = 0.05, seal = 0): number {
  return segment(walls, cell, seal).inside
}

function segment(
  walls: TracedWall[],
  cell: number,
  seal: number,
): { rooms: FoundRoom[]; inside: number } {
  if (walls.length === 0) return { rooms: [], inside: 0 }
  const xs = walls.flatMap((w) => [w.start[0], w.end[0]])
  const ys = walls.flatMap((w) => [w.start[1], w.end[1]])
  const pad = 0.6 + seal
  const [x0, y0] = [Math.min(...xs) - pad, Math.min(...ys) - pad]
  const cols = Math.ceil((Math.max(...xs) + pad - x0) / cell)
  const rows = Math.ceil((Math.max(...ys) + pad - y0) / cell)
  if (cols * rows > 4_000_000) return { rooms: [], inside: 0 }
  const WALL = 1
  const OUTSIDE = 2
  // 0: floor not yet told apart. 1: wall. 2: outside. 3 and up: a room.
  const grid = new Uint16Array(cols * rows)
  for (const wall of walls) {
    const half = wall.thickness / 2
    // A little past each end, so walls that meet at a corner leave no crack between them.
    const ax = Math.min(wall.start[0], wall.end[0]) - half
    const bx = Math.max(wall.start[0], wall.end[0]) + half
    const ay = Math.min(wall.start[1], wall.end[1]) - half
    const by = Math.max(wall.start[1], wall.end[1]) + half
    const c0 = Math.max(0, Math.floor((ax - x0) / cell))
    const c1 = Math.min(cols - 1, Math.ceil((bx - x0) / cell) - 1)
    const r0 = Math.max(0, Math.floor((ay - y0) / cell))
    const r1 = Math.min(rows - 1, Math.ceil((by - y0) / cell) - 1)
    for (let r = r0; r <= r1; r++) grid.fill(WALL, r * cols + c0, r * cols + c1 + 1)
  }
  const near = (at: number): number[] => {
    const c = at % cols
    const out: number[] = []
    if (c > 0) out.push(at - 1)
    if (c < cols - 1) out.push(at + 1)
    if (at >= cols) out.push(at - cols)
    if (at < grid.length - cols) out.push(at + cols)
    return out
  }
  // Floor within `seal` of a wall is kept out of the flood: steps from the nearest wall, by rings.
  const reach = Math.round(seal / cell)
  const shut = new Uint8Array(grid.length)
  if (reach > 0) {
    let ring: number[] = []
    for (let at = 0; at < grid.length; at++) if (grid[at] === WALL) ring.push(at)
    for (let step = 0; step < reach && ring.length > 0; step++) {
      const next: number[] = []
      for (const at of ring)
        for (const beside of near(at))
          if (grid[beside] === 0 && shut[beside] === 0) {
            shut[beside] = 1
            next.push(beside)
          }
      ring = next
    }
  }
  const flood = (from: number, mark: number) => {
    const stack = [from]
    grid[from] = mark
    while (stack.length > 0)
      for (const beside of near(stack.pop()!))
        if (grid[beside] === 0 && shut[beside] === 0) {
          grid[beside] = mark
          stack.push(beside)
        }
  }
  flood(0, OUTSIDE)
  let mark = OUTSIDE
  for (let at = 0; at < grid.length && mark < 65_000; at++)
    if (grid[at] === 0 && shut[at] === 0) flood(at, ++mark)
  // Each patch takes back the floor it was kept from, a ring at a time, so two patches meet in
  // the middle of whatever lies between them.
  if (reach > 0) {
    let ring: number[] = []
    for (let at = 0; at < grid.length; at++) if (grid[at]! >= OUTSIDE) ring.push(at)
    while (ring.length > 0) {
      const next: number[] = []
      for (const at of ring)
        for (const beside of near(at))
          if (grid[beside] === 0) {
            grid[beside] = grid[at]!
            next.push(beside)
          }
      ring = next
    }
  }
  const boxes = new Map<
    number,
    { label: number; count: number; cMin: number; cMax: number; rMin: number; rMax: number }
  >()
  let outside = 0
  for (let at = 0; at < grid.length; at++) {
    const label = grid[at]!
    if (label === OUTSIDE) outside++
    if (label <= OUTSIDE) continue
    const c = at % cols
    const r = (at - c) / cols
    const box = boxes.get(label)
    if (!box) boxes.set(label, { label, count: 1, cMin: c, cMax: c, rMin: r, rMax: r })
    else {
      box.count++
      if (c < box.cMin) box.cMin = c
      if (c > box.cMax) box.cMax = c
      if (r < box.rMin) box.rMin = r
      if (r > box.rMax) box.rMax = r
    }
  }
  const round = (n: number) => Math.round(n * 1000) / 1000
  const rooms: FoundRoom[] = []
  for (const found of boxes.values()) {
    const area = found.count * cell * cell
    // Smaller than a cupboard: a crack between two lines, not a room.
    if (area < 0.6) continue
    const min: Point = [round(x0 + found.cMin * cell), round(y0 + found.rMin * cell)]
    const max: Point = [round(x0 + (found.cMax + 1) * cell), round(y0 + (found.rMax + 1) * cell)]
    const fill = Math.round((area / ((max[0] - min[0]) * (max[1] - min[1]))) * 100) / 100
    const parts: FoundRoom['parts'] = []
    if (fill >= RECTANGLE) parts.push({ min, max })
    else {
      const w = found.cMax - found.cMin + 1
      const h = found.rMax - found.rMin + 1
      const mask = new Uint8Array(w * h)
      for (let r = 0; r < h; r++)
        for (let c = 0; c < w; c++)
          if (grid[(found.rMin + r) * cols + found.cMin + c] === found.label) mask[r * w + c] = 1
      let covered = 0
      while (parts.length < 4 && covered < found.count * 0.97) {
        const part = largestBlock(mask, w, h)
        const [pw, ph] = [(part.c1 - part.c0) * cell, (part.r1 - part.r0) * cell]
        // Less than a place to stand: a notch in a wall, not part of the room's shape.
        if (Math.min(pw, ph) < 0.6 || pw * ph < 0.8) break
        for (let r = part.r0; r < part.r1; r++) mask.fill(0, r * w + part.c0, r * w + part.c1)
        covered += (part.c1 - part.c0) * (part.r1 - part.r0)
        parts.push({
          min: [
            round(x0 + (found.cMin + part.c0) * cell),
            round(y0 + (found.rMin + part.r0) * cell),
          ],
          max: [
            round(x0 + (found.cMin + part.c1) * cell),
            round(y0 + (found.rMin + part.r1) * cell),
          ],
        })
      }
    }
    rooms.push({ min, max, area: Math.round(area * 100) / 100, fill, parts })
  }
  // With no room found the walls do not close, and what is not outside is only the walls.
  const inside = rooms.length > 0 ? (grid.length - outside) * cell * cell : 0
  return { rooms, inside: Math.round(inside * 100) / 100 }
}

/** A room that fills this much of the box round it is taken for a rectangle with notches. */
const RECTANGLE = 0.9

/** The largest block of set cells, columns c0 up to c1 and rows r0 up to r1, the ends not in it. */
function largestBlock(mask: Uint8Array, w: number, h: number) {
  let best = { c0: 0, c1: 0, r0: 0, r1: 0 }
  let most = 0
  // For each row, how many set cells stand in each column up to it; then the widest stretch that
  // is at least so high, for every height there is.
  const high = new Int32Array(w + 1)
  const stack: number[] = []
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) high[c] = mask[r * w + c] === 1 ? high[c]! + 1 : 0
    stack.length = 0
    for (let c = 0; c <= w; c++) {
      while (stack.length > 0 && high[stack.at(-1)!]! >= high[c]!) {
        const tall = high[stack.pop()!]!
        const from = stack.length > 0 ? stack.at(-1)! + 1 : 0
        if (tall * (c - from) > most) {
          most = tall * (c - from)
          best = { c0: from, c1: c, r0: r + 1 - tall, r1: r + 1 }
        }
      }
      stack.push(c)
    }
  }
  return best
}

/**
 * Walls on one line with a stretch missing between them are one wall with an opening in it. A
 * picture of a plan shows a window as thin lines and a door as an arc, and a reader that looks for
 * thick dark bars finds the wall on either side and nothing between: the room is then open to the
 * outside and cannot be found. The gap is taken for a door when it is as narrow as one, for a
 * window otherwise; a gap wider than `most` is left a gap.
 */
export function bridgeGaps(walls: TracedWall[], most = 2.6): TracedWall[] {
  const out: TracedWall[] = []
  for (const axis of [0, 1] as const) {
    // `axis` is the way the wall runs; `other` is where it lies across.
    const other = axis === 0 ? 1 : 0
    const along = walls
      .filter(
        (w) => Math.abs(w.end[axis] - w.start[axis]) >= Math.abs(w.end[other] - w.start[other]),
      )
      .map((w) => (w.start[axis] <= w.end[axis] ? w : flipped(w, axis)))
      .sort((a, b) => a.start[other] - b.start[other] || a.start[axis] - b.start[axis])
    const lines: TracedWall[][] = []
    for (const wall of along) {
      const line = lines.find(
        (group) => Math.abs(group[0]!.start[other] - wall.start[other]) < 0.15,
      )
      if (line) line.push(wall)
      else lines.push([wall])
    }
    for (const line of lines) {
      line.sort((a, b) => a.start[axis] - b.start[axis])
      let run = { ...line[0]!, openings: [...line[0]!.openings] }
      for (const next of line.slice(1)) {
        const gap = next.start[axis] - run.end[axis]
        if (gap > most) {
          out.push(run)
          run = { ...next, openings: [...next.openings] }
          continue
        }
        const from = run.start[axis]
        const openings = [...run.openings]
        if (gap > 0.3)
          openings.push({
            kind: gap <= 1.05 ? 'door' : 'window',
            at: Math.round((run.end[axis] + gap / 2 - from) * 1000) / 1000,
            width: Math.round(gap * 1000) / 1000,
          })
        for (const opening of next.openings)
          openings.push({ ...opening, at: opening.at + next.start[axis] - from })
        const end: Point = [...run.end]
        end[axis] = Math.max(run.end[axis], next.end[axis])
        run = { ...run, end, thickness: Math.max(run.thickness, next.thickness), openings }
      }
      out.push(run)
    }
  }
  return closeCorners(out, most)
}

/**
 * Walls that cross, each running on past the other, cut where they cross. Four rooms meeting at a
 * point are often drawn as two long walls across each other; the editor finds rooms only where
 * walls meet end to end or end on side, so across they would close none. A door or window goes
 * with the piece it stands in. Only level and upright walls are cut.
 */
export function splitCrossings(walls: TracedWall[], margin = 0.05): TracedWall[] {
  const level = (w: TracedWall) => Math.abs(w.start[1] - w.end[1]) < 1e-6
  const upright = (w: TracedWall) => Math.abs(w.start[0] - w.end[0]) < 1e-6
  // Where each wall is cut, as distances from its start.
  const cuts = new Map<TracedWall, number[]>()
  for (const a of walls) {
    if (!level(a)) continue
    const [ax0, ax1] = [Math.min(a.start[0], a.end[0]), Math.max(a.start[0], a.end[0])]
    const ay = a.start[1]
    for (const b of walls) {
      if (!upright(b)) continue
      const [by0, by1] = [Math.min(b.start[1], b.end[1]), Math.max(b.start[1], b.end[1])]
      const bx = b.start[0]
      if (bx <= ax0 + margin || bx >= ax1 - margin || ay <= by0 + margin || ay >= by1 - margin)
        continue
      cuts.set(a, [...(cuts.get(a) ?? []), Math.abs(bx - a.start[0])])
      cuts.set(b, [...(cuts.get(b) ?? []), Math.abs(ay - b.start[1])])
    }
  }
  return walls.flatMap((wall) => {
    const at = cuts.get(wall)
    if (!at) return [wall]
    const length = Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])
    const point = (d: number): [number, number] => [
      wall.start[0] + ((wall.end[0] - wall.start[0]) * d) / length,
      wall.start[1] + ((wall.end[1] - wall.start[1]) * d) / length,
    ]
    const marks = [0, ...[...new Set(at)].sort((x, y) => x - y), length]
    return marks.slice(1).map((to, i) => {
      const from = marks[i]!
      return {
        start: point(from),
        end: point(to),
        thickness: wall.thickness,
        openings: wall.openings
          .filter((o) => o.at >= from && o.at < to)
          .map((o) => ({ ...o, at: o.at - from })),
      }
    })
  })
}

/**
 * Wall ends put on the middle line of the wall they meet. A picture gives an end where the line
 * stops: on the face of the wall across, a few centimetres short of it, or a few past it. The
 * editor joins walls only where an end lies on the other wall's middle line, and marks every other
 * end as a gap or an overlap; rooms do not close there. An end within `reach` of a wall running
 * the other way, and inside that wall's length (or just past its end, at a corner), is moved onto
 * its middle line, whichever way that is. Run twice, so that both walls of a corner end on it.
 */
export function squareJoins(walls: TracedWall[], reach = 0.4): TracedWall[] {
  let out = walls.map((wall) => ({ ...wall, openings: [...wall.openings] }))
  for (let pass = 0; pass < 2; pass++)
    out = out.map((wall) => {
      const axis = runsAlong(wall)
      const across = axis === 0 ? 1 : 0
      const lies = wall.start[across]
      let start: Point = [...wall.start]
      let end: Point = [...wall.end]
      for (const which of ['start', 'end'] as const) {
        const point = which === 'start' ? start : end
        let best: number | null = null
        for (const other of out) {
          if (other === wall || runsAlong(other) === axis) continue
          // `other` runs across: its middle line is at `line` along this wall's axis.
          const line = other.start[axis]
          const move = line - point[axis]
          if (Math.abs(move) > reach) continue
          const [o0, o1] = [other.start[across], other.end[across]].sort((a, b) => a - b) as [
            number,
            number,
          ]
          const corner = other.thickness / 2 + 0.12
          if (lies < o0 - corner || lies > o1 + corner) continue
          if (best === null || Math.abs(move) < Math.abs(best)) best = move
        }
        if (best === null || Math.abs(best) < 1e-4) continue
        const moved: Point = [...point]
        moved[axis] = Math.round((point[axis] + best) * 1000) / 1000
        if (which === 'start') start = moved
        else end = moved
      }
      // Openings are measured from the start, which may have moved.
      const shift =
        (wall.start[axis] - start[axis]) * (Math.sign(wall.end[axis] - wall.start[axis]) || 1)
      const length = Math.abs(end[axis] - start[axis])
      return {
        ...wall,
        start,
        end,
        openings: wall.openings
          .map((o) => ({ ...o, at: Math.round((o.at + shift) * 1000) / 1000 }))
          .filter((o) => o.at - o.width / 2 >= 0 && o.at + o.width / 2 <= length),
      }
    })
  return out.filter((wall) => lengthOf(wall) >= 0.1)
}

/** How far a point is from a wall's middle line, the wall's thickness left out. */
const offWall = (point: Point, wall: TracedWall) => {
  const [ax, ay] = wall.start
  const [bx, by] = wall.end
  const x = Math.min(Math.max(point[0], Math.min(ax, bx)), Math.max(ax, bx))
  const y = Math.min(Math.max(point[1], Math.min(ay, by)), Math.max(ay, by))
  return Math.hypot(point[0] - x, point[1] - y) - wall.thickness / 2
}
const lengthOf = (wall: TracedWall) =>
  Math.abs(wall.end[0] - wall.start[0]) + Math.abs(wall.end[1] - wall.start[1])
const runsAlong = (wall: TracedWall): 0 | 1 =>
  Math.abs(wall.end[0] - wall.start[0]) >= Math.abs(wall.end[1] - wall.start[1]) ? 0 : 1

/**
 * The gaps at corners. A door or a window at the corner of a room, or where a wall meets another
 * in a T, leaves a wall ending short of the one it meets, and not on its line, so the gap is not
 * bridged above. A wall end that touches no other wall is taken on along its own line to the first
 * wall across it within `most`; or, where none is, joined straight across to the loose end of a
 * wall beside it that stops at the same place, as the two walls either side of a corner window do.
 * The piece put in is all opening: a door when it is as narrow as one, a window otherwise.
 */
export function closeCorners(walls: TracedWall[], most = 2.6): TracedWall[] {
  const out = [...walls]
  const loose = (point: Point, self: TracedWall) =>
    !out.some((wall) => wall !== self && offWall(point, wall) < 0.1)
  const opening = (length: number): TracedWall['openings'] =>
    length > 0.3
      ? [
          {
            kind: length <= 1.05 ? 'door' : 'window',
            at: Math.round((length / 2) * 1000) / 1000,
            width: Math.round(length * 1000) / 1000,
          },
        ]
      : []
  // Only walls: a short or thin stroke is a letter or a piece of furniture, and taken on it cuts
  // rooms into pieces.
  const real = (wall: TracedWall) => lengthOf(wall) >= 1 && wall.thickness >= 0.1
  for (const wall of walls) {
    if (!real(wall)) continue
    const axis = runsAlong(wall)
    const other = axis === 0 ? 1 : 0
    for (const [end, from] of [
      [wall.end, wall.start],
      [wall.start, wall.end],
    ] as const) {
      if (!loose(end, wall)) continue
      const way = Math.sign(end[axis] - from[axis]) || 1
      // On along its line: the nearest wall standing across it.
      let reach = most
      let met: number | null = null
      for (const across of out) {
        if (across === wall || runsAlong(across) !== other || lengthOf(across) < 1) continue
        const gap = (across.start[axis] - end[axis]) * way
        const lo = Math.min(across.start[other], across.end[other]) - across.thickness / 2
        const hi = Math.max(across.start[other], across.end[other]) + across.thickness / 2
        if (gap > 0.05 && gap <= reach && end[other] > lo - 0.1 && end[other] < hi + 0.1) {
          reach = gap
          met = across.start[axis]
        }
      }
      if (met !== null) {
        const to: Point = [...end]
        to[axis] = met
        out.push({
          start: [...end],
          end: to,
          thickness: wall.thickness,
          openings: opening(reach),
        })
        continue
      }
      // Across to a wall beside it that stops where it does, its end loose too.
      let near: { at: Point; length: number } | null = null
      for (const beside of out) {
        if (beside === wall || runsAlong(beside) !== axis || !real(beside)) continue
        for (const [tip, back] of [
          [beside.end, beside.start],
          [beside.start, beside.end],
        ] as const) {
          const length = Math.abs(tip[other] - end[other])
          if (
            Math.abs(tip[axis] - end[axis]) < 0.15 &&
            Math.sign(tip[axis] - back[axis]) === way &&
            length > 0.3 &&
            length <= most &&
            (!near || length < near.length) &&
            loose(tip, beside)
          )
            near = { at: tip, length }
        }
      }
      if (near) {
        const line = Math.round(((end[axis] + near.at[axis]) / 2) * 1000) / 1000
        const start: Point = [...end]
        const stop: Point = [...near.at]
        start[axis] = stop[axis] = line
        const [a, b] = start[other] <= stop[other] ? [start, stop] : [stop, start]
        out.push({
          start: a,
          end: b,
          thickness: Math.max(wall.thickness, 0.1),
          openings: opening(near.length),
        })
      }
    }
  }
  return out
}

function flipped(wall: TracedWall, axis: 0 | 1): TracedWall {
  const length = Math.abs(wall.end[axis] - wall.start[axis])
  return {
    ...wall,
    start: wall.end,
    end: wall.start,
    openings: wall.openings.map((opening) => ({ ...opening, at: length - opening.at })),
  }
}

/**
 * A scene from walls: the walls with their doors and windows, and a room for every space they
 * close off, its outline on the middle lines of the walls round it. A room that is not near
 * enough to a rectangle is outlined as the two or three rectangles it comes apart into.
 */
export function planScene(walls: TracedWall[], ceiling = 2.7, seal = 0): SceneGraphLike {
  const scene = createMemoryScene()
  const add = <T extends { id: string }>(node: T, parent?: string): T => {
    scene.createNode(node as unknown as AnyNode, parent as AnyNodeId | undefined)
    return node
  }
  const xs = walls.flatMap((w) => [w.start[0], w.end[0]])
  const ys = walls.flatMap((w) => [w.start[1], w.end[1]])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const site = add(
    SiteNode.parse({
      name: 'Site',
      polygon: {
        type: 'polygon',
        points: [
          [x0 - 1.5, y0 - 1.5],
          [x1 + 1.5, y0 - 1.5],
          [x1 + 1.5, y1 + 1.5],
          [x0 - 1.5, y1 + 1.5],
        ],
      },
    }),
  )
  const building = add(BuildingNode.parse({ name: 'Home' }), site.id)
  const level = add(LevelNode.parse({ level: 0, height: ceiling }), building.id)
  for (const wall of walls) {
    const made = add(
      WallNode.parse({
        start: wall.start,
        end: wall.end,
        thickness: Math.max(0.05, wall.thickness),
        height: ceiling,
      }),
      level.id,
    )
    for (const opening of wall.openings)
      add(
        opening.kind === 'door'
          ? DoorNode.parse({
              position: [opening.at, 1.025, 0],
              wallId: made.id,
              width: opening.width,
              height: 2.05,
            })
          : WindowNode.parse({
              position: [opening.at, 1.55, 0],
              wallId: made.id,
              width: opening.width,
              height: 1.4,
            }),
        made.id,
      )
  }
  // A side of a room lies on the middle of the wall that stands just beyond it.
  const lineBeyond = (axis: 0 | 1, at: number, outward: 1 | -1, from: number, to: number) => {
    const other = axis === 0 ? 1 : 0
    const near = walls
      .filter((w) => {
        const level =
          Math.abs(w.start[other] - w.end[other]) > Math.abs(w.start[axis] - w.end[axis])
        const gap = (w.start[axis] - at) * outward
        return (
          level &&
          gap > -0.03 &&
          gap < w.thickness / 2 + 0.12 &&
          Math.min(w.start[other], w.end[other]) < to - 0.05 &&
          Math.max(w.start[other], w.end[other]) > from + 0.05
        )
      })
      .sort((a, b) => Math.abs(a.start[axis] - at) - Math.abs(b.start[axis] - at))[0]
    return near ? near.start[axis] : at
  }
  let number = 0
  for (const room of findRooms(walls, 0.05, seal)) {
    const parts = room.parts.map(({ min, max }) => ({
      x0: lineBeyond(0, min[0], -1, min[1], max[1]),
      x1: lineBeyond(0, max[0], 1, min[1], max[1]),
      z0: lineBeyond(1, min[1], -1, min[0], max[0]),
      z1: lineBeyond(1, max[1], 1, min[0], max[0]),
    }))
    // All the parts where they make one outline; the largest alone where they do not.
    const polygon = unionOutline(parts) ?? unionOutline(parts.slice(0, 1))
    if (!polygon) continue
    add(ZoneNode.parse({ name: `Room ${++number}`, polygon }), level.id)
  }
  return {
    nodes: scene.nodes as unknown as SceneGraphLike['nodes'],
    rootNodeIds: scene.rootNodeIds,
  }
}
