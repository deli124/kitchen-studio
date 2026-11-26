// Shapes whose sides all run along the plan's two directions: an L-shaped room, a room with a
// corner taken out for a shaft. Two things are asked of them: the outline of several rectangles
// taken together, and the largest rectangle that lies wholly inside an outline. The furnisher
// knows rectangles only, so a room of another shape is furnished in the largest one it holds.

type Point = [number, number]
export type Rect = { x0: number; z0: number; x1: number; z1: number }

/** The values in order, those closer than `near` to the one before taken as the same. */
function lines(values: number[], near: number): number[] {
  const out: number[] = []
  for (const value of [...values].sort((a, b) => a - b))
    if (out.length === 0 || value - out.at(-1)! > near) out.push(value)
  return out
}

const nearest = (list: number[], value: number) =>
  list.reduce((best, at, i) => (Math.abs(at - value) < Math.abs(list[best]! - value) ? i : best), 0)

/**
 * The outline of the rectangles taken together, walked once round with no point in the middle of
 * a side. Sides closer than `near` are one side. Nothing when the rectangles do not hang together
 * or close round a hole, since one outline cannot say that.
 */
export function unionOutline(rects: Rect[], near = 0.06): Point[] | null {
  if (rects.length === 0) return null
  const xs = lines(
    rects.flatMap((r) => [r.x0, r.x1]),
    near,
  )
  const zs = lines(
    rects.flatMap((r) => [r.z0, r.z1]),
    near,
  )
  const [cols, rows] = [xs.length - 1, zs.length - 1]
  if (cols < 1 || rows < 1) return null
  const filled = new Uint8Array(cols * rows)
  for (const r of rects) {
    const [c0, c1] = [nearest(xs, r.x0), nearest(xs, r.x1)]
    const [r0, r1] = [nearest(zs, r.z0), nearest(zs, r.z1)]
    for (let row = r0; row < r1; row++) filled.fill(1, row * cols + c0, row * cols + c1)
  }
  const at = (c: number, r: number) =>
    c >= 0 && c < cols && r >= 0 && r < rows && filled[r * cols + c] === 1
  // Every side of a filled cell that has nothing beyond it, walked with the cell on the right.
  const step = new Map<number, number[]>()
  const key = (c: number, r: number) => r * (cols + 1) + c
  let sides = 0
  const side = (c0: number, r0: number, c1: number, r1: number) => {
    const from = key(c0, r0)
    step.set(from, [...(step.get(from) ?? []), key(c1, r1)])
    sides++
  }
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      if (!at(c, r)) continue
      if (!at(c, r - 1)) side(c, r, c + 1, r)
      if (!at(c + 1, r)) side(c + 1, r, c + 1, r + 1)
      if (!at(c, r + 1)) side(c + 1, r + 1, c, r + 1)
      if (!at(c - 1, r)) side(c, r + 1, c, r)
    }
  const first = step.keys().next().value as number
  const walk: number[] = [first]
  let here = first
  for (let used = 0; used < sides; used++) {
    const next = step.get(here)
    // Two ways on from one point: two cells that touch at a corner only. Not one outline.
    if (!next || next.length !== 1) return null
    here = next[0]!
    if (here === first) {
      if (used + 1 !== sides) return null
      break
    }
    walk.push(here)
  }
  if (here !== first) return null
  const points = walk.map((k): Point => [xs[k % (cols + 1)]!, zs[Math.floor(k / (cols + 1))]!])
  return points.filter((p, i) => {
    const before = points[(i + points.length - 1) % points.length]!
    const after = points[(i + 1) % points.length]!
    return !((before[0] === p[0] && p[0] === after[0]) || (before[1] === p[1] && p[1] === after[1]))
  })
}

/** Whether every side of the outline runs along one of the plan's two directions. */
export function isRectilinear(polygon: Point[], slack = 0.02): boolean {
  return (
    polygon.length >= 4 &&
    polygon.every((p, i) => {
      const q = polygon[(i + 1) % polygon.length]!
      return Math.abs(p[0] - q[0]) < slack || Math.abs(p[1] - q[1]) < slack
    })
  )
}

/** The floor inside an outline, in the outline's own units squared. */
export function outlineArea(polygon: Point[]): number {
  return (
    Math.abs(
      polygon.reduce((sum, [x, z], i) => {
        const [nx, nz] = polygon[(i + 1) % polygon.length]!
        return sum + x * nz - nx * z
      }, 0),
    ) / 2
  )
}

/**
 * The largest rectangle inside an outline whose sides all run along the plan's two directions.
 * Of two as large, the one that is less of a corridor. Nothing for any other outline.
 */
export function largestInside(polygon: Point[]): Rect | null {
  if (!isRectilinear(polygon)) return null
  const xs = lines(
    polygon.map((p) => p[0]),
    0.02,
  )
  const zs = lines(
    polygon.map((p) => p[1]),
    0.02,
  )
  const [cols, rows] = [xs.length - 1, zs.length - 1]
  if (cols < 1 || rows < 1 || cols * rows > 2500) return null
  const inside = (x: number, z: number) => {
    let odd = false
    for (let i = 0; i < polygon.length; i++) {
      const [ax, az] = polygon[i]!
      const [bx, bz] = polygon[(i + 1) % polygon.length]!
      if (az > z !== bz > z && x < ax + ((z - az) / (bz - az)) * (bx - ax)) odd = !odd
    }
    return odd
  }
  // How many cells in a row are inside, counted up to and including each column.
  const upTo = new Int32Array((cols + 1) * rows)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      upTo[r * (cols + 1) + c + 1] =
        upTo[r * (cols + 1) + c]! +
        (inside((xs[c]! + xs[c + 1]!) / 2, (zs[r]! + zs[r + 1]!) / 2) ? 1 : 0)
  let best: Rect | null = null
  let most = 0
  for (let c0 = 0; c0 < cols; c0++)
    for (let c1 = c0 + 1; c1 <= cols; c1++) {
      let r0 = 0
      for (let r = 0; r <= rows; r++) {
        const whole =
          r < rows && upTo[r * (cols + 1) + c1]! - upTo[r * (cols + 1) + c0]! === c1 - c0
        if (whole) continue
        if (r > r0) {
          const [w, d] = [xs[c1]! - xs[c0]!, zs[r]! - zs[r0]!]
          // A little for the shorter side, so that of two alike the squarer one is taken.
          const worth = w * d + Math.min(w, d) * 1e-3
          if (worth > most) {
            most = worth
            best = { x0: xs[c0]!, z0: zs[r0]!, x1: xs[c1]!, z1: zs[r]! }
          }
        }
        r0 = r + 1
      }
    }
  return best
}

/**
 * The stretches of one side of a rectangle that do not lie on the outline round it: where a
 * rectangle inside an L-shaped room is open to the rest of the room. `axis` is the direction the
 * side runs in (0 along x), `at` where it lies across; each stretch is given from and to.
 */
export function openStretches(
  polygon: Point[],
  axis: 0 | 1,
  at: number,
  from: number,
  to: number,
): [number, number][] {
  const other = axis === 0 ? 1 : 0
  const walled = polygon
    .map((p, i): [Point, Point] => [p, polygon[(i + 1) % polygon.length]!])
    .filter(([p, q]) => Math.abs(p[other] - at) < 0.03 && Math.abs(q[other] - at) < 0.03)
    .map(([p, q]): [number, number] => [Math.min(p[axis], q[axis]), Math.max(p[axis], q[axis])])
    .sort((a, b) => a[0] - b[0])
  const open: [number, number][] = []
  let reached = from
  for (const [a, b] of walled) {
    if (a > reached + 0.03 && a < to) open.push([reached, Math.min(a, to)])
    reached = Math.max(reached, b)
  }
  if (reached < to - 0.03) open.push([reached, to])
  return open
}
