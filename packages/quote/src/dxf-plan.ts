import type { TracedOpening, TracedWall } from './plan-trace'

// Walls, doors and windows from a floor plan drawn in a CAD program and saved as DXF. A wall in such
// a drawing is two lines side by side; where they stop for a stretch there is a door, and where
// more lines run inside the wall there is a window. Only walls along the drawing's two axes are
// read: the rest is left to the person, as with a traced picture.

type Point = [number, number]
type Segment = { a: Point; b: Point; layer: string }

export type CadPlan = {
  walls: TracedWall[]
  /** The drawing's size in metres; wall coordinates are measured from its top left corner. */
  width: number
  height: number
  /** Lines that looked like walls but run at an angle, and so were left out. */
  slanted: number
}
export type CadProblem = 'binary' | 'empty' | 'noWalls'

const MIN_THICKNESS = 0.05
const MAX_THICKNESS = 0.6
const MIN_PIECE = 0.3
const MIN_OPENING = 0.45
const MAX_OPENING = 3.2
/** Layers that are certainly not walls, in the languages drawings are labelled in. */
const NOT_WALLS =
  /dim|text|axis|grid|hatch|furn|elec|light|ceil|plumb|title|frame|ось|разм|текст|мебел|штрих|элек|标注|文字|轴|家具|填充|电|灯|尺寸/i
const WALLS = /wall|mur|wand|стен|қабырға|墙/i
/** DXF `$INSUNITS` to metres. */
const UNIT: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 }

/** The drawing's lines, in its own units, and the unit it says it is in (0 when it does not). */
function read(text: string): { segments: Segment[]; unit: number } {
  const rows = text.split(/\r?\n/)
  const pairs: [number, string][] = []
  for (let i = 0; i + 1 < rows.length; i += 2)
    pairs.push([Number(rows[i]!.trim()), rows[i + 1]!.trim()])
  let unit = 0
  const segments: Segment[] = []
  let section = ''
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i]!
    if (code === 9 && value === '$INSUNITS') unit = UNIT[Number(pairs[i + 1]?.[1])] ?? 0
    if (code === 0 && value === 'SECTION') section = pairs[i + 1]?.[1] ?? ''
    if (code !== 0 || section !== 'ENTITIES') continue
    // One entity: everything up to the next group 0.
    let end = i + 1
    while (end < pairs.length && pairs[end]![0] !== 0) end++
    const body = pairs.slice(i + 1, end)
    const all = (wanted: number) => body.filter(([c]) => c === wanted).map(([, v]) => Number(v))
    const layer = body.find(([c]) => c === 8)?.[1] ?? ''
    if (value === 'LINE') {
      const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = [all(10)[0], all(20)[0], all(11)[0], all(21)[0]]
      segments.push({ a: [x1, y1], b: [x2, y2], layer })
    } else if (value === 'LWPOLYLINE') {
      const xs = all(10)
      const ys = all(20)
      const closed = ((all(70)[0] ?? 0) & 1) === 1
      const count = Math.min(xs.length, ys.length)
      for (let k = 0; k + 1 < count; k++)
        segments.push({ a: [xs[k]!, ys[k]!], b: [xs[k + 1]!, ys[k + 1]!], layer })
      if (closed && count > 2)
        segments.push({ a: [xs[count - 1]!, ys[count - 1]!], b: [xs[0]!, ys[0]!], layer })
    } else if (value === 'POLYLINE') {
      // Its corners follow as VERTEX entities, up to SEQEND.
      const closed = ((all(70)[0] ?? 0) & 1) === 1
      const corners: Point[] = []
      let k = end
      while (k < pairs.length && !(pairs[k]![0] === 0 && pairs[k]![1] === 'SEQEND')) {
        if (pairs[k]![0] === 0 && pairs[k]![1] === 'VERTEX') {
          let stop = k + 1
          while (stop < pairs.length && pairs[stop]![0] !== 0) stop++
          const vertex = pairs.slice(k + 1, stop)
          corners.push([
            Number(vertex.find(([c]) => c === 10)?.[1] ?? 0),
            Number(vertex.find(([c]) => c === 20)?.[1] ?? 0),
          ])
        }
        k++
      }
      for (let n = 0; n + 1 < corners.length; n++)
        segments.push({ a: corners[n]!, b: corners[n + 1]!, layer })
      if (closed && corners.length > 2) segments.push({ a: corners.at(-1)!, b: corners[0]!, layer })
    }
  }
  return { segments, unit }
}

/** A straight run along one axis: where it lies across, and from where to where along. */
export type LineRun = { at: number; from: number; to: number }
type Run = LineRun
type Piece = Run & { thickness: number }

const overlap = (a: Run, b: Run): [number, number] => [
  Math.max(a.from, b.from),
  Math.min(a.to, b.to),
]

/** What is left of `[from, to]` once the stretches in `taken` are cut out of it. */
function free(from: number, to: number, taken: [number, number][]): [number, number][] {
  let left: [number, number][] = [[from, to]]
  for (const [t0, t1] of taken)
    left = left.flatMap(([f, t]): [number, number][] =>
      t1 <= f || t0 >= t
        ? [[f, t]]
        : [
            [f, t0],
            [t1, t],
          ],
    )
  return left.filter(([f, t]) => t - f >= MIN_PIECE)
}

/**
 * Walls from the lines that run one way: every two lines a wall's thickness apart, for as far as
 * both run, are the two faces of a wall. The nearest lines are paired first, and a stretch of a
 * line that is one wall's face is not another's.
 */
function pieces(runs: Run[], thinnest: number): Piece[] {
  const candidates: { i: number; j: number; gap: number }[] = []
  const sorted = [...runs].sort((a, b) => a.at - b.at)
  for (let i = 0; i < sorted.length; i++)
    for (let j = i + 1; j < sorted.length; j++) {
      const gap = sorted[j]!.at - sorted[i]!.at
      if (gap > MAX_THICKNESS) break
      if (gap < thinnest) continue
      const [from, to] = overlap(sorted[i]!, sorted[j]!)
      if (to - from >= MIN_PIECE) candidates.push({ i, j, gap })
    }
  candidates.sort((a, b) => a.gap - b.gap)
  const taken = sorted.map((): [number, number][] => [])
  const out: Piece[] = []
  for (const { i, j, gap } of candidates) {
    const [from, to] = overlap(sorted[i]!, sorted[j]!)
    for (const [f, t] of free(from, to, [...taken[i]!, ...taken[j]!])) {
      taken[i]!.push([f, t])
      taken[j]!.push([f, t])
      out.push({ at: (sorted[i]!.at + sorted[j]!.at) / 2, from: f, to: t, thickness: gap })
    }
  }
  return out
}

type Wall = Piece & { openings: TracedOpening[] }

/**
 * Pieces on one line become one wall, the stretches between them its doors and windows: a window
 * where lines of the drawing run inside the gap, a door where nothing does. A thin piece inside a
 * thicker wall is the glass of a window drawn in it.
 */
function join(found: Piece[], runs: Run[]): Wall[] {
  const thick = [...found].sort((a, b) => b.thickness - a.thickness)
  const walls: Wall[] = []
  const glass: Piece[] = []
  for (const piece of thick) {
    const host = walls.find(
      (wall) =>
        Math.abs(wall.at - piece.at) < wall.thickness / 2 + 0.02 &&
        piece.thickness < wall.thickness * 0.8 &&
        // Inside the wall, or in a gap of it: a window is drawn both ways, with the wall's faces
        // running through it or stopping at its sides.
        piece.from > wall.from - MAX_OPENING &&
        piece.to < wall.to + MAX_OPENING,
    )
    if (host) glass.push(piece)
    else walls.push({ ...piece, openings: [] })
  }
  // Along one line: pieces that touch or overlap are one stretch of wall, and the stretches of one
  // line, with gaps no wider than a wide opening between them, are one wall.
  const lines: Wall[][] = []
  for (const wall of [...walls].sort((a, b) => a.from - b.from)) {
    const line = lines.find(
      (group) =>
        Math.abs(group[0]!.at - wall.at) < 0.06 &&
        wall.from - Math.max(...group.map((piece) => piece.to)) <= MAX_OPENING,
    )
    if (line) line.push(wall)
    else lines.push([wall])
  }
  const inside = (wall: Run & { thickness: number }, from: number, to: number) =>
    runs.some(
      (run) =>
        Math.abs(run.at - wall.at) < wall.thickness / 2 + 0.03 &&
        Math.min(run.to, to) - Math.max(run.from, from) > (to - from) * 0.5,
    )
  const joined = lines.map((group): Wall => {
    const length = group.reduce((sum, piece) => sum + (piece.to - piece.from), 0)
    const stretches: [number, number][] = []
    for (const piece of group) {
      const last = stretches.at(-1)
      if (last && piece.from <= last[1] + 0.05) last[1] = Math.max(last[1], piece.to)
      else stretches.push([piece.from, piece.to])
    }
    const wall: Wall = {
      at: group.reduce((sum, piece) => sum + piece.at * (piece.to - piece.from), 0) / length,
      from: stretches[0]![0],
      to: stretches.at(-1)![1],
      thickness: Math.max(...group.map((piece) => piece.thickness)),
      openings: [],
    }
    for (let i = 1; i < stretches.length; i++) {
      const from = stretches[i - 1]![1]
      const to = stretches[i]![0]
      if (to - from < MIN_OPENING) continue
      wall.openings.push({
        kind: inside(wall, from, to) ? 'window' : 'door',
        at: (from + to) / 2 - wall.from,
        width: to - from,
      })
    }
    return wall
  })
  for (const pane of glass) {
    const host = joined.find(
      (wall) =>
        Math.abs(wall.at - pane.at) < wall.thickness / 2 + 0.02 &&
        pane.from > wall.from - 0.05 &&
        pane.to < wall.to + 0.05,
    )
    const at = (pane.from + pane.to) / 2
    const width = pane.to - pane.from
    if (!host || width < MIN_OPENING || width > MAX_OPENING) continue
    const there = host.openings.some((o) => Math.abs(o.at + host.from - at) < (o.width + width) / 2)
    if (there) {
      for (const o of host.openings)
        if (Math.abs(o.at + host.from - at) < (o.width + width) / 2) o.kind = 'window'
    } else host.openings.push({ kind: 'window', at: at - host.from, width })
  }
  return joined.filter((wall) => wall.to - wall.from >= 0.5)
}

/**
 * Reads the walls of a DXF drawing. `problem` instead of a plan when the file is not a text DXF, has
 * nothing drawn in it, or nothing in it looks like a wall.
 */
export function cadPlan(text: string): CadPlan | { problem: CadProblem } {
  if (/^AC10\d\d|^AutoCAD Binary DXF/.test(text.slice(0, 40))) return { problem: 'binary' }
  const { segments, unit } = read(text)
  if (segments.length === 0) return { problem: text.includes('ENTITIES') ? 'empty' : 'binary' }
  // Walls on a layer named for them, when the drawing has one; otherwise all but what cannot be.
  const named = segments.filter((s) => WALLS.test(s.layer))
  const used = named.length >= 4 ? named : segments.filter((s) => !NOT_WALLS.test(s.layer))
  const xs = used.flatMap((s) => [s.a[0], s.b[0]])
  const ys = used.flatMap((s) => [s.a[1], s.b[1]])
  if (xs.length === 0) return { problem: 'noWalls' }
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  // A drawing that does not say its unit: a flat is some metres across, whatever it is drawn in.
  const span = Math.max(x1 - x0, y1 - y0)
  const scale = unit || (span > 1000 ? 0.001 : span > 100 ? 0.01 : 1)
  // In metres from the top left, the way a picture is measured: a drawing's y runs upwards.
  const metres = (p: Point): Point => [(p[0] - x0) * scale, (y1 - p[1]) * scale]
  const along: Run[] = []
  const across: Run[] = []
  let slanted = 0
  for (const segment of used) {
    const a = metres(segment.a)
    const b = metres(segment.b)
    const [dx, dy] = [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
    const length = Math.hypot(dx, dy)
    if (length < 0.08) continue
    if (dy <= length * 0.012)
      along.push({ at: (a[1] + b[1]) / 2, from: Math.min(a[0], b[0]), to: Math.max(a[0], b[0]) })
    else if (dx <= length * 0.012)
      across.push({ at: (a[0] + b[0]) / 2, from: Math.min(a[1], b[1]), to: Math.max(a[1], b[1]) })
    else if (length > 0.8) slanted++
  }
  const walls = wallsFromRuns(along, across)
  if (walls.length === 0) return { problem: 'noWalls' }
  const round = (n: number) => Math.round(n * 1000) / 1000
  return {
    walls,
    width: round((x1 - x0) * scale),
    height: round((y1 - y0) * scale),
    slanted,
  }
}

/**
 * Walls from the straight lines of a drawing, level ones and upright ones, in metres: lines two by
 * two into walls, walls on one line into one with its doors and windows, each taken on to the
 * middle of the wall it meets and cut where another ends on it. The same for a CAD file's lines
 * and for the thin lines found in a picture.
 */
export function wallsFromRuns(
  along: LineRun[],
  across: LineRun[],
  thinnest = MIN_THICKNESS,
): TracedWall[] {
  const horizontal = join(pieces(along, thinnest), along)
  const vertical = join(pieces(across, thinnest), across)
  if (horizontal.length + vertical.length === 0) return []
  // A wall drawn up to the face of the wall it meets is taken on to that wall's middle, so the
  // corners close and the rooms between them can be found.
  const reach = (wall: Wall, others: Wall[]) => {
    for (const end of ['from', 'to'] as const) {
      const meets = others.find(
        (other) =>
          Math.abs(other.at - wall[end]) < other.thickness / 2 + 0.08 &&
          wall.at > other.from - MAX_THICKNESS &&
          wall.at < other.to + MAX_THICKNESS,
      )
      if (!meets) continue
      const moved = meets.at - wall[end]
      if (end === 'from') for (const opening of wall.openings) opening.at -= moved
      wall[end] = meets.at
    }
  }
  for (const wall of horizontal) reach(wall, vertical)
  for (const wall of vertical) reach(wall, horizontal)
  // A wall is cut where another ends on it, so every room has walls of its own all the way round.
  const cut = (walls: Wall[], others: Wall[]): Wall[] =>
    walls.flatMap((wall) => {
      const at = [
        ...new Set(
          others
            .filter(
              (other) =>
                other.at > wall.from + 0.2 &&
                other.at < wall.to - 0.2 &&
                (Math.abs(other.from - wall.at) < 0.02 || Math.abs(other.to - wall.at) < 0.02),
            )
            .map((other) => other.at),
        ),
      ].sort((a, b) => a - b)
      // Not through a door or a window: the wall it would leave on either side would not hold one.
      const clear = at.filter((point) =>
        wall.openings.every((o) => Math.abs(o.at + wall.from - point) > o.width / 2 + 0.05),
      )
      const ends = [wall.from, ...clear, wall.to]
      return ends.slice(1).map((to, i): Wall => {
        const from = ends[i]!
        return {
          ...wall,
          from,
          to,
          openings: wall.openings
            .filter((o) => o.at + wall.from > from && o.at + wall.from < to)
            .map((o) => ({ ...o, at: o.at + wall.from - from })),
        }
      })
    })
  const level = cut(horizontal, vertical)
  const upright = cut(vertical, horizontal)
  const round = (n: number) => Math.round(n * 1000) / 1000
  const traced = (wall: Wall, level: boolean): TracedWall => ({
    start: level ? [round(wall.from), round(wall.at)] : [round(wall.at), round(wall.from)],
    end: level ? [round(wall.to), round(wall.at)] : [round(wall.at), round(wall.to)],
    thickness: round(wall.thickness),
    openings: wall.openings
      .map((o) => ({ kind: o.kind, at: round(o.at), width: round(o.width) }))
      .sort((a, b) => a.at - b.at),
  })
  return [...level.map((w) => traced(w, true)), ...upright.map((w) => traced(w, false))]
}
