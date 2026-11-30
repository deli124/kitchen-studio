import { type LineRun, wallsFromRuns } from './dxf-plan'
import type { PlacedText } from './plan-dimensions'
import { darkThreshold, type TracedWall, tracePlan } from './plan-trace'

// Reads the walls of a plan as developers publish them, where the reader of thick dark bars is
// not enough: walls drawn as two thin lines, partitions drawn as one, and drawings in light lines
// on a dark ground. The thick bars are still read as before; this adds what they miss.

type Point = [number, number]

/**
 * The thinnest wall drawn hollow in a picture. Two lines closer than this are a line drawn beside
 * a wall's face (a terrace's edge, a worktop) far more often than a wall.
 */
const THINNEST = 0.08
/** Narrower than this, a strip between a line and a wall is furniture along it, not a room. */
const NARROWEST = 0.75
/** A hollow wall shorter than this has to meet walls at both ends, as a single line does. */
const SHORT_HOLLOW = 1.5
/** Farther than this from every wall, a thin wall's end stands loose in the room: furniture. */
const LOOSE = 1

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

/**
 * Lines closer than this, side by side, may be a floor's pattern; as many as `PATTERN_COUNT`
 * of them evenly spaced are one. Looser (4 or 6 lines, 0.2 or 0.3 m) cost the benchmark a flat:
 * a wardrobe's or a kitchen's lines along a wall go with the boards. At the app's own shade the
 * 48 plans read the same with or without this; with the slider pushed to lighter, where boards
 * and tiles come out, marked wall ends go 192 -> 178 and rooms found on their own 42 -> 46.
 */
const PATTERN_STEP = 0.2
const PATTERN_COUNT = 8

/**
 * A floor's pattern (boards, a tile grid, hatching) drawn in thin lines: many lines side by side,
 * evenly and closely spaced, over the same stretch. Taken out; a wall drawn hollow is two lines.
 */
export function withoutPatterns(lines: { along: LineRun[]; across: LineRun[] }) {
  const sift = (runs: LineRun[]): LineRun[] => {
    const sorted = [...runs].sort((a, b) => a.at - b.at)
    const dropped = new Set<LineRun>()
    for (let i = 0; i < sorted.length; i++) {
      const row = [sorted[i]!]
      for (let j = i + 1; j < sorted.length; j++) {
        const last = row[row.length - 1]!
        const next = sorted[j]!
        if (next.at - last.at > PATTERN_STEP) break
        const shared = Math.min(last.to, next.to) - Math.max(last.from, next.from)
        if (shared < 0.6 * Math.min(last.to - last.from, next.to - next.from)) continue
        if (row.length >= 2) {
          const step = row[1]!.at - row[0]!.at
          if (Math.abs(next.at - last.at - step) > Math.max(0.03, step * 0.3)) continue
        }
        row.push(next)
      }
      if (row.length >= PATTERN_COUNT) for (const run of row) dropped.add(run)
    }
    return runs.filter((run) => !dropped.has(run))
  }
  return { along: sift(lines.along), across: sift(lines.across) }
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

/**
 * True when a thin line is one face of the walls already read: one of its ends stops inside a
 * wall's thickness, or for at least half its length it runs inside the thickness (and a little
 * more, for the line's own width) of walls lying the same way. A face runs on past a wall's ends
 * at a corner, and along a wall cut into pieces where others meet it, so its ends or any one piece
 * alone do not say it; kept, it would stand beside the wall as a second one.
 */
function faceOf(line: TracedWall, walls: TracedWall[], flat: boolean): boolean {
  const across = flat ? 1 : 0
  const along = flat ? 0 : 1
  const [l0, l1] = [line.start[along], line.end[along]].sort((a, b) => a - b) as [number, number]
  const spans: [number, number][] = []
  for (const wall of walls) {
    if (level(wall) !== flat) continue
    const slack = wall.thickness / 2 + 0.08
    if (away(line.start, wall) < slack || away(line.end, wall) < slack) return true
    if (Math.abs(line.start[across] - wall.start[across]) >= slack) continue
    const [w0, w1] = [wall.start[along], wall.end[along]].sort((a, b) => a - b) as [number, number]
    if (Math.min(l1, w1) > Math.max(l0, w0)) spans.push([Math.max(l0, w0), Math.min(l1, w1)])
  }
  return covered(spans) >= (l1 - l0) * 0.5
}

/** How much of a line the stretches cover, counting what two of them share once. */
function covered(spans: [number, number][]): number {
  let total = 0
  let reach = Number.NEGATIVE_INFINITY
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    if (b <= reach) continue
    total += b - Math.max(a, reach)
    reach = b
  }
  return total
}

/** The ends of a wall that stop on a wall running the other way. */
function joinedEnds(wall: TracedWall, walls: TracedWall[]): number {
  const on = (point: Point) =>
    walls.some(
      (other) =>
        other !== wall &&
        level(other) !== level(wall) &&
        away(point, other) < other.thickness / 2 + 0.1,
    )
  return Number(on(wall.start)) + Number(on(wall.end))
}

/**
 * Walls side by side, the band of one touching the other's, for most of a wall's length: one of
 * them is a line of the drawing paired with a wall's face (a dimension line outside it, the edge
 * of a worktop inside), not a wall. The one whose ends meet fewer walls goes; two that are both
 * joined at their ends, as two flats' walls back to back, both stay.
 */
function besideOthers(walls: TracedWall[]): TracedWall[] {
  const joined = new Map(walls.map((wall) => [wall, joinedEnds(wall, walls)]))
  return walls.filter((wall) => {
    const flat = level(wall)
    const across = flat ? 1 : 0
    const along = flat ? 0 : 1
    const [l0, l1] = [wall.start[along], wall.end[along]].sort((a, b) => a - b) as [number, number]
    const spans: [number, number][] = []
    let best = 0
    for (const other of walls) {
      if (other === wall || level(other) !== flat) continue
      const apart = Math.abs(wall.start[across] - other.start[across])
      if (apart > (wall.thickness + other.thickness) / 2 + 0.06) continue
      const [o0, o1] = [other.start[along], other.end[along]].sort((a, b) => a - b) as [
        number,
        number,
      ]
      if (Math.min(l1, o1) <= Math.max(l0, o0)) continue
      spans.push([Math.max(l0, o0), Math.min(l1, o1)])
      best = Math.max(best, joined.get(other)!)
    }
    return !(covered(spans) >= (l1 - l0) * 0.5 && joined.get(wall)! < best)
  })
}

/**
 * True when a single line runs, for nearly all its length, closer to a wall beside it than a room
 * can be narrow: the front edge of a worktop or a row of cabinets drawn along the wall, which
 * reaches from wall to wall like a partition would and would cut a strip off the room.
 */
function inFrontOf(line: TracedWall, walls: TracedWall[]): boolean {
  const flat = level(line)
  const across = flat ? 1 : 0
  const along = flat ? 0 : 1
  const [l0, l1] = [line.start[along], line.end[along]].sort((a, b) => a - b) as [number, number]
  const spans: [number, number][] = []
  for (const wall of walls) {
    if (wall === line || level(wall) !== flat) continue
    const apart = Math.abs(line.start[across] - wall.start[across]) - wall.thickness / 2
    if (apart > NARROWEST) continue
    const [w0, w1] = [wall.start[along], wall.end[along]].sort((a, b) => a - b) as [number, number]
    if (Math.min(l1, w1) > Math.max(l0, w0)) spans.push([Math.max(l0, w0), Math.min(l1, w1)])
  }
  return covered(spans) >= (l1 - l0) * 0.8
}

/**
 * A picture with the words read off it taken out, before its walls are read: a room's name, its
 * area, a title or a listing site's watermark is drawn in strokes as dark as the walls, and read
 * as short walls it cuts rooms up and leaves wall ends nobody can join. In each word's box (a
 * little larger) what is drawn becomes paper, unless it runs on out of the box, across or down
 * (a wall or a line the words were set over or beside), or is too thick to be a stroke (a piece of
 * filled wall the reader took for a word): those stay whole. Boxes too large to be words are left
 * alone.
 */
export function withoutWords(
  gray: Uint8Array,
  width: number,
  height: number,
  words: readonly PlacedText[],
): Uint8Array {
  const clean = gray.slice()
  const ink = Math.max(darkThreshold(gray), 200)
  const dark = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && gray[y * width + x]! <= ink
  for (const word of words) {
    if (word.w * word.h > 0.06 || word.h > 0.12 || word.w > 0.6) continue
    const pad = Math.max(1, Math.round(word.h * height * 0.15))
    const x0 = Math.max(0, Math.floor(word.x * width) - pad)
    const x1 = Math.min(width, Math.ceil((word.x + word.w) * width) + pad)
    const y0 = Math.max(0, Math.floor(word.y * height) - pad)
    const y1 = Math.min(height, Math.ceil((word.y + word.h) * height) + pad)
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        if (!dark(x, y)) {
          clean[y * width + x] = 255
          continue
        }
        // Out of the box along its row, or along its column: part of something larger.
        let [left, right, up, down] = [x, x, y, y]
        while (dark(left - 1, y)) left--
        while (dark(right + 1, y)) right++
        while (dark(x, up - 1)) up--
        while (dark(x, down + 1)) down++
        const out = left < x0 || right >= x1 || up < y0 || down >= y1
        // As thick both ways as a good part of the word is high: a filled piece of wall the reader
        // took for a word (a short wall by a toilet), not a letter's stroke.
        const solid = Math.min(right - left, down - up) + 1 >= Math.max(4, word.h * height * 0.3)
        if (!(out || solid)) clean[y * width + x] = 255
      }
  }
  return clean
}

/**
 * Fewer walls than this were read off a plan: no room can come of them. Three walls are still
 * built (a plain one-room rectangle reads as four, a picture can leave one side open), and the
 * editor then says itself when they enclose no room. 5 caught the browser scenarios' plain
 * two-room rectangle (four walls and one the print adds).
 */
const FEWEST = 3
/**
 * Walls that run right through each other more often than this: furniture, a floor's pattern or
 * fills read as walls. Real walls meet at corners and in T's; on the 48 benchmark plans the
 * well-read ones have at most 5 such crossings and the ones read as a tangle 23 to 99.
 */
const TANGLED = 12
/** How far past a crossing both walls have to go on for it to count, in metres. */
const THROUGH = 0.3

/**
 * Whether what was read off a plan is plainly not its walls: almost none were found (`few`), or
 * they cross each other all over (`tangled`). Such a reading is not built: the person is told,
 * and offered other ways on.
 */
export function readingTrouble(walls: readonly TracedWall[]): 'few' | 'tangled' | null {
  if (walls.length < FEWEST) return 'few'
  const flat = walls.filter(level)
  const upright = walls.filter((wall) => !level(wall))
  let crossings = 0
  for (const a of flat) {
    const y = (a.start[1] + a.end[1]) / 2
    const [x0, x1] = [Math.min(a.start[0], a.end[0]), Math.max(a.start[0], a.end[0])]
    for (const b of upright) {
      const x = (b.start[0] + b.end[0]) / 2
      const [y0, y1] = [Math.min(b.start[1], b.end[1]), Math.max(b.start[1], b.end[1])]
      if (x > x0 + THROUGH && x < x1 - THROUGH && y > y0 + THROUGH && y < y1 - THROUGH)
        if (++crossings > TANGLED) return 'tangled'
    }
  }
  return null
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
  const lines = withoutPatterns(thinLines(dark, width, height, metersPerPixel))
  // Two thin lines a wall's thickness apart: a wall drawn hollow.
  const hollow = wallsFromRuns(lines.along, lines.across, THINNEST).filter(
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
      if (!faceOf(wall, [...thick, ...hollow], flat)) single.push(wall)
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
      // A hollow wall is taken on one end's word: it is a wall by its drawing. A single line, or
      // a short hollow piece (two edges of a bed, say), has to span from wall to wall.
      const ends = Number(reaches(wall.start, wall)) + Number(reaches(wall.end, wall))
      if (ends >= (hollow.includes(wall) && lengthOf(wall) >= SHORT_HOLLOW ? 1 : 2)) {
        kept.push(wall)
        pool = pool.filter((other) => other !== wall)
        grew = true
      }
    }
  }
  // A thin wall with an end out in the room, far from every other wall, is furniture's edge (a
  // bed's side, a sofa's back) that hangs together with the walls at its other end only. A piece of
  // partition by a door has the next piece a door's width away, and stays.
  for (let pruned = true; pruned; ) {
    pruned = false
    for (const wall of [...kept]) {
      if (thick.includes(wall)) continue
      const free = (point: Point) =>
        !kept.some((other) => other !== wall && away(point, other) < other.thickness / 2 + LOOSE)
      if (free(wall.start) || free(wall.end)) {
        kept.splice(kept.indexOf(wall), 1)
        pruned = true
      }
    }
  }
  const walls = besideOthers(kept)
  // A thin line is dark right through the bar it runs into, and so is read to the bar's far
  // face: it ends on the bar's middle line, as walls that meet do.
  return walls
    .filter((wall) => !(single.includes(wall) && inFrontOf(wall, walls)))
    .map((wall) => {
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
