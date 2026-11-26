import { type LineRun, wallsFromRuns } from './dxf-plan'
import { darkThreshold, type TracedWall, tracePlan } from './plan-trace'

// Reads the walls of a plan as developers publish them, where the reader of thick dark bars is
// not enough: walls drawn as two thin lines, partitions drawn as one, and drawings in light lines
// on a dark ground. The thick bars are still read as before; this adds what they miss.

type Point = [number, number]

/** A drawing in light lines on a dark ground, turned into dark on light, which every reader expects. */
export function onLight(gray: Uint8Array): Uint8Array {
  let sum = 0
  for (let i = 0; i < gray.length; i += 7) sum += gray[i]!
  if (sum / Math.ceil(gray.length / 7) >= 110) return gray
  const turned = new Uint8Array(gray.length)
  for (let i = 0; i < gray.length; i++) turned[i] = 255 - gray[i]!
  return turned
}

/**
 * The thin straight lines of a drawing, level and upright, in metres from its top left corner: a
 * stretch of dark at least half a metre long and no thicker than a drawn line. A filled wall is
 * many such stretches one on another and is left to the reader of bars.
 */
export function thinLines(
  dark: Uint8Array,
  width: number,
  height: number,
  metersPerPixel: number,
): { along: LineRun[]; across: LineRun[] } {
  const least = Math.max(12, Math.round(0.5 / metersPerPixel))
  // Up to where the reader of bars begins: a line a little thicker than drawn is a thin wall.
  const thickest = Math.max(3, Math.round(0.07 / metersPerPixel))
  const scan = (
    at: (line: number, i: number) => number,
    lines: number,
    length: number,
  ): LineRun[] => {
    type Open = { from: number; to: number; first: number; last: number }
    let open: Open[] = []
    const done: Open[] = []
    for (let line = 0; line < lines; line++) {
      const next: Open[] = []
      let start = -1
      for (let i = 0; i <= length; i++) {
        const on = i < length && at(line, i) === 1
        if (on && start < 0) start = i
        if (!on && start >= 0) {
          if (i - start >= least) {
            // The same line as the one above when they lie mostly over each other.
            const above = open.find(
              (o) =>
                o.last === line - 1 &&
                Math.min(o.to, i) - Math.max(o.from, start) >=
                  0.8 * Math.min(o.to - o.from, i - start),
            )
            if (above) {
              above.last = line
              above.from = Math.min(above.from, start)
              above.to = Math.max(above.to, i)
              next.push(above)
            } else next.push({ from: start, to: i, first: line, last: line })
          }
          start = -1
        }
      }
      for (const o of open) if (!next.includes(o)) done.push(o)
      open = next
    }
    done.push(...open)
    return done
      .filter((o) => o.last - o.first + 1 <= thickest)
      .map((o) => ({
        at: ((o.first + o.last + 1) / 2) * metersPerPixel,
        from: o.from * metersPerPixel,
        to: o.to * metersPerPixel,
      }))
  }
  return {
    along: scan((y, x) => dark[y * width + x]!, height, width),
    across: scan((x, y) => dark[y * width + x]!, width, height),
  }
}

const level = (wall: TracedWall) =>
  Math.abs(wall.end[0] - wall.start[0]) >= Math.abs(wall.end[1] - wall.start[1])
const lengthOf = (wall: TracedWall) =>
  Math.abs(wall.end[0] - wall.start[0]) + Math.abs(wall.end[1] - wall.start[1])

/** How far a point is from a wall's middle line. */
function away(point: Point, wall: TracedWall): number {
  const [ax, ay] = wall.start
  const [bx, by] = wall.end
  const span = (bx - ax) ** 2 + (by - ay) ** 2 || 1
  const t = Math.min(
    1,
    Math.max(0, ((point[0] - ax) * (bx - ax) + (point[1] - ay) * (by - ay)) / span),
  )
  return Math.hypot(point[0] - ax - (bx - ax) * t, point[1] - ay - (by - ay) * t)
}

/** True when a wall lies along another, inside its thickness: the same wall read twice. */
function within(inner: TracedWall, outer: TracedWall): boolean {
  if (level(inner) !== level(outer)) return false
  const slack = outer.thickness / 2 + 0.06
  return away(inner.start, outer) < slack && away(inner.end, outer) < slack
}

/** The area in pixels of the box round everything drawn on a picture: all that is not paper. */
export function drawnExtent(gray: Uint8Array, width: number, height: number): number {
  let [x0, x1, y0, y1] = [width, 0, height, 0]
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (gray[y * width + x]! < 200) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
  return Math.max(0, x1 - x0) * Math.max(0, y1 - y0)
}

/**
 * The walls of a plan's picture: the thick bars, the walls drawn as two thin lines, and the
 * partitions drawn as one line from wall to wall. Furniture is drawn in thin lines too, so a thin
 * wall is kept only if it hangs together with the rest of the walls, end to end, and what stands
 * loose in the middle of a room is dropped. `shade` moves what counts as drawn: grey levels, up
 * for paler lines.
 */
export function readPlan(
  picture: Uint8Array,
  width: number,
  height: number,
  metersPerPixel: number,
  shade = 0,
): TracedWall[] {
  const gray = onLight(picture)
  // A drawing in pale grey has nothing dark in it at all: what counts as drawn is then whatever
  // is clearly not paper, or the whole of it would be read as an empty sheet.
  const counts = new Uint32Array(256)
  for (let i = 0; i < gray.length; i++) counts[gray[i]!]!++
  let darkest = 0
  for (let seen = 0; darkest < 255 && seen < gray.length * 0.02; darkest++) seen += counts[darkest]!
  // `shade` is the person's own correction: up to take paler lines for drawn, down for fewer.
  const threshold = Math.min(
    245,
    Math.max(
      15,
      (darkest > 150 ? Math.round(darkest + (255 - darkest) * 0.5) : darkThreshold(gray)) + shade,
    ),
  )
  const thick = tracePlan(gray, width, height, metersPerPixel, threshold)
  const dark = new Uint8Array(width * height)
  for (let i = 0; i < dark.length; i++) dark[i] = gray[i]! <= threshold ? 1 : 0
  const lines = thinLines(dark, width, height, metersPerPixel)
  // Two thin lines a wall's thickness apart: a wall drawn hollow.
  const hollow = wallsFromRuns(lines.along, lines.across).filter(
    (wall) => lengthOf(wall) >= 0.8 && !thick.some((bar) => within(wall, bar)),
  )
  // One thin line: a partition, when it is long and not one face of a hollow wall or of a bar.
  const single: TracedWall[] = []
  const lone = (run: LineRun, flat: boolean): TracedWall => ({
    start: flat ? [run.from, run.at] : [run.at, run.from],
    end: flat ? [run.to, run.at] : [run.at, run.to],
    thickness: 0.08,
    openings: [],
  })
  for (const [runs, flat] of [
    [lines.along, true],
    [lines.across, false],
  ] as const)
    for (const run of runs) {
      if (run.to - run.from < 1) continue
      const wall = lone(run, flat)
      const face = [...thick, ...hollow].some((other) => {
        if (level(other) !== flat) return false
        const slack = other.thickness / 2 + 0.08
        return away(wall.start, other) < slack || away(wall.end, other) < slack
      })
      if (!face) single.push(wall)
    }
  // What hangs together: begin with the bars (or, in a drawing with none, the longest hollow
  // wall), and take in every thin wall both of whose ends reach a wall already taken.
  const kept: TracedWall[] = [...thick]
  let pool = [...hollow, ...single]
  if (kept.length < 4 && hollow.length > 0) {
    const longest = [...hollow].sort((a, b) => lengthOf(b) - lengthOf(a))[0]!
    kept.push(longest)
    pool = pool.filter((wall) => wall !== longest)
  }
  const reaches = (point: Point, self: TracedWall) =>
    kept.some((wall) => wall !== self && away(point, wall) < wall.thickness / 2 + 0.25)
  for (let grew = true; grew; ) {
    grew = false
    for (const wall of [...pool]) {
      // A hollow wall is taken on one end's word: it is a wall by its drawing. A single line has
      // to span from wall to wall, or it is the edge of a table.
      const ends = Number(reaches(wall.start, wall)) + Number(reaches(wall.end, wall))
      if (ends >= (hollow.includes(wall) ? 1 : 2)) {
        kept.push(wall)
        pool = pool.filter((other) => other !== wall)
        grew = true
      }
    }
  }
  // A thin line is dark right through the bar it runs into, and so is read to the bar's far
  // face: it ends on the bar's middle line, as walls that meet do.
  return kept.map((wall) => {
    if (!single.includes(wall)) return wall
    const flat = level(wall)
    const along = flat ? 0 : 1
    const ended = (point: Point): Point => {
      const bar = thick.find(
        (other) => level(other) !== flat && away(point, other) < other.thickness / 2 + 0.03,
      )
      if (!bar) return point
      const moved: Point = [...point]
      moved[along] = bar.start[along]
      return moved
    }
    return { ...wall, start: ended(wall.start), end: ended(wall.end) }
  })
}
