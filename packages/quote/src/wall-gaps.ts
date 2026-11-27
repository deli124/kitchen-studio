// Where a piece of furniture stands against the walls of its room, in plan: how far each of its
// sides is from the wall it faces, how far to slide it to touch a wall that is close, and whether
// it cuts into one. Plan coordinates are the level's [x, z] in metres, like the walls' own.

export type PlanPoint = [number, number]

/** A wall as the scene stores it: the reference line, thickness, and which side the body is on. */
export type PlanWall = {
  start: PlanPoint
  end: PlanPoint
  thickness?: number
  justification?: 'a' | 'b'
  curveOffset?: number
}

/** A furniture footprint: centre, width (local x) and depth (local z), turned by `rotationY`. */
export type Footprint = { x: number; z: number; width: number; depth: number; rotationY: number }

/** One side of the footprint and the wall it faces. `gap` is negative when the side is in the wall. */
export type WallGap = {
  side: 'back' | 'front' | 'left' | 'right'
  gap: number
  /** Straight out from that side, unit length. */
  dir: PlanPoint
  /** The middle of the side, and where a line from it straight out meets the wall's face. */
  from: PlanPoint
  to: PlanPoint
  /** The wall face runs along this side, so sliding by `gap` lays the side flat against it. */
  parallel: boolean
}

/** Walls farther than this from a side are not worth a number on the screen. */
const FAR = 8
/** A side within this of a parallel wall face is pulled onto it while it moves. */
export const SNAP_REACH = 0.15
/** Sides this close to a face (a slip of the pointer, rounding) are touching it, not in the wall. */
const TOUCH = 0.003

// The footprint's axes follow the spatial grid's corner convention (`planFootprintCorners` in
// core): local x maps to (cos, sin), local z to (-sin, cos).
function axes(rotationY: number): { x: PlanPoint; z: PlanPoint } {
  const cos = Math.cos(rotationY)
  const sin = Math.sin(rotationY)
  return { x: [cos, sin], z: [-sin, cos] }
}

export function footprintCorners(f: Footprint, inset = 0): PlanPoint[] {
  const { x, z } = axes(f.rotationY)
  const hw = Math.max(0, f.width / 2 - inset)
  const hd = Math.max(0, f.depth / 2 - inset)
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([u, v]) => [f.x + u! * x[0] + v! * z[0], f.z + u! * x[1] + v! * z[1]] as PlanPoint)
}

/** The wall's two faces as segments (the body lies between them). Curved walls are left out. */
function faces(wall: PlanWall): [PlanPoint, PlanPoint][] {
  if (Math.abs(wall.curveOffset ?? 0) > 1e-6) return []
  const [sx, sz] = wall.start
  const [ex, ez] = wall.end
  const length = Math.hypot(ex - sx, ez - sz)
  if (length < 1e-6) return []
  const t = wall.thickness ?? 0.1
  const offsets =
    wall.justification === 'a' ? [t, 0] : wall.justification === 'b' ? [0, -t] : [t / 2, -t / 2]
  const nx = -(ez - sz) / length
  const nz = (ex - sx) / length
  return offsets.map((o) => [
    [sx + nx * o, sz + nz * o],
    [ex + nx * o, ez + nz * o],
  ])
}

/** The wall's body as a quadrilateral in plan. */
function body(wall: PlanWall): PlanPoint[] | null {
  const [a, b] = faces(wall)
  return a && b ? [a[0], a[1], b[1], b[0]] : null
}

/** Distance along the ray (origin + t·dir, dir unit length) to the segment, or null if it misses. */
function rayHit(origin: PlanPoint, dir: PlanPoint, [p, q]: [PlanPoint, PlanPoint]): number | null {
  const ex = q[0] - p[0]
  const ez = q[1] - p[1]
  const denom = dir[0] * ez - dir[1] * ex
  if (Math.abs(denom) < 1e-9) return null
  const wx = p[0] - origin[0]
  const wz = p[1] - origin[1]
  const t = (wx * ez - wz * ex) / denom
  const s = (wx * dir[1] - wz * dir[0]) / denom
  return s < -1e-9 || s > 1 + 1e-9 ? null : t
}

/**
 * For each side of the footprint, the nearest wall face straight out from the middle of that side.
 * A side already in a wall reports the face it went through, so the gap comes out negative.
 */
export function wallGaps(f: Footprint, walls: readonly PlanWall[]): WallGap[] {
  const { x, z } = axes(f.rotationY)
  const sides: { side: WallGap['side']; dir: PlanPoint; half: number }[] = [
    { side: 'back', dir: [-z[0], -z[1]], half: f.depth / 2 },
    { side: 'front', dir: z, half: f.depth / 2 },
    { side: 'left', dir: [-x[0], -x[1]], half: f.width / 2 },
    { side: 'right', dir: x, half: f.width / 2 },
  ]
  const segments = walls.flatMap(faces)
  const gaps: WallGap[] = []
  for (const { side, dir, half } of sides) {
    let best: { t: number; segment: [PlanPoint, PlanPoint] } | null = null
    for (const segment of segments) {
      const t = rayHit([f.x, f.z], dir, segment)
      // From the centre outward only; a face behind the centre belongs to the other side.
      if (t === null || t < 1e-6 || t - half > FAR) continue
      if (!best || t < best.t) best = { t, segment }
    }
    if (!best) continue
    const [p, q] = best.segment
    const length = Math.hypot(q[0] - p[0], q[1] - p[1])
    // Parallel when the face runs across the ray, within about 3°.
    const along = Math.abs((dir[0] * (q[0] - p[0]) + dir[1] * (q[1] - p[1])) / length)
    gaps.push({
      side,
      gap: best.t - half,
      dir,
      from: [f.x + dir[0] * half, f.z + dir[1] * half],
      to: [f.x + dir[0] * best.t, f.z + dir[1] * best.t],
      parallel: along < 0.05,
    })
  }
  return gaps
}

/**
 * How far to slide the footprint so a side close to a parallel wall lies against it: at most one
 * wall along its depth and one along its width, so it settles into a corner too. Null when no wall
 * is within reach.
 */
export function wallSnap(
  f: Footprint,
  walls: readonly PlanWall[],
  reach = SNAP_REACH,
): PlanPoint | null {
  const gaps = wallGaps(f, walls)
  let dx = 0
  let dz = 0
  let moved = false
  for (const pair of [
    ['back', 'front'],
    ['left', 'right'],
  ] as const) {
    const near = gaps
      .filter((g) => pair.includes(g.side as never) && g.parallel && Math.abs(g.gap) <= reach)
      .sort((a, b) => Math.abs(a.gap) - Math.abs(b.gap))[0]
    if (!near || Math.abs(near.gap) < 1e-6) continue
    dx += near.dir[0] * near.gap
    dz += near.dir[1] * near.gap
    moved = true
  }
  return moved ? [dx, dz] : null
}

/** Separating-axis test for two convex polygons in plan. */
function convexOverlap(a: readonly PlanPoint[], b: readonly PlanPoint[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!
      const q = poly[(i + 1) % poly.length]!
      const nx = q[1] - p[1]
      const nz = p[0] - q[0]
      const project = (pts: readonly PlanPoint[]) => pts.map(([x, z]) => x * nx + z * nz)
      const pa = project(a)
      const pb = project(b)
      if (Math.max(...pa) <= Math.min(...pb) || Math.max(...pb) <= Math.min(...pa)) return false
    }
  }
  return true
}

/** Whether the footprint cuts into any wall. Standing flat against a face is not cutting in. */
export function crossesWall(f: Footprint, walls: readonly PlanWall[]): boolean {
  const corners = footprintCorners(f, TOUCH)
  return walls.some((wall) => {
    const quad = body(wall)
    return quad !== null && convexOverlap(corners, quad)
  })
}

/** A room as the scene's zone stores it: its outline in plan, and any holes cut out of it. */
export type PlanRoom = { polygon: readonly PlanPoint[]; holes?: readonly (readonly PlanPoint[])[] }

function inPolygon([x, z]: PlanPoint, polygon: readonly PlanPoint[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i]!
    const [xj, zj] = polygon[j]!
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

/**
 * Whether any part of the footprint is outside every room: its centre and its corners (2 cm in, so
 * a piece flat against a wall counts as in) must each be in some room. With no rooms on the level
 * (an empty project, walls not yet closed) nothing is outside.
 */
export function outsideRooms(f: Footprint, rooms: readonly PlanRoom[]): boolean {
  if (rooms.length === 0) return false
  const inRoom = (p: PlanPoint) =>
    rooms.some(
      (room) =>
        inPolygon(p, room.polygon) && !(room.holes ?? []).some((hole) => inPolygon(p, hole)),
    )
  return [[f.x, f.z] as PlanPoint, ...footprintCorners(f, 0.02)].some((p) => !inRoom(p))
}
