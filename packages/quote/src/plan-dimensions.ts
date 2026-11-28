import { darkThreshold } from './plan-trace'

// What a plan's picture says of its own size and where the drawing is on it: the dimension lines
// a designer draws outside the walls, each with its length in millimetres written on it, and,
// on a screenshot of a phone, the bars and margins around the drawing that are not part of it.

/** A line of text read off a picture: where it stands is in parts of the picture's width and height. */
export type PlacedText = { text: string; x: number; y: number; w: number; h: number }

/** A box in pixels: left, top, right, bottom. */
export type Bounds = { x0: number; y0: number; x1: number; y1: number }

/**
 * The part of a picture the drawing is on. Rows (then columns) with anything drawn in them come
 * in bands parted by empty ones; the band with the most drawn in it is the drawing, and bands
 * close to it (its title, its dimensions) go with it. A screenshot's status bar, the file's name
 * and the empty margins around the page fall away. Null when there is nothing to take off.
 */
export function drawingBounds(gray: Uint8Array, width: number, height: number): Bounds | null {
  const threshold = Math.min(160, darkThreshold(gray))
  const rows = new Uint32Array(height)
  const cols = new Uint32Array(width)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (gray[y * width + x]! <= threshold) {
        rows[y]!++
        cols[x]!++
      }
  const band = (counts: Uint32Array, from: number, to: number): [number, number] | null => {
    const span = to - from
    // Gaps narrower than this belong to the drawing: the white between a wall and its dimensions.
    const gap = Math.max(8, Math.round(span * 0.04))
    const bands: { a: number; b: number; ink: number }[] = []
    let current: { a: number; b: number; ink: number } | null = null
    let empty = 0
    for (let i = from; i < to; i++) {
      if (counts[i]! > 0) {
        if (current && empty <= gap) current.b = i
        else {
          current = { a: i, b: i, ink: 0 }
          bands.push(current)
        }
        current.ink += counts[i]!
        empty = 0
      } else empty++
    }
    if (bands.length === 0) return null
    const main = bands.reduce((best, b) => (b.ink > best.ink ? b : best))
    return [main.a, main.b + 1]
  }
  const ys = band(rows, 0, height)
  if (!ys) return null
  // Columns counted again inside the rows kept, so the status bar's icons do not widen them.
  cols.fill(0)
  for (let y = ys[0]; y < ys[1]; y++)
    for (let x = 0; x < width; x++) if (gray[y * width + x]! <= threshold) cols[x]!++
  const xs = band(cols, 0, width)
  if (!xs) return null
  const pad = Math.round(Math.max(xs[1] - xs[0], ys[1] - ys[0]) * 0.02)
  const bounds = {
    x0: Math.max(0, xs[0] - pad),
    y0: Math.max(0, ys[0] - pad),
    x1: Math.min(width, xs[1] + pad),
    y1: Math.min(height, ys[1] + pad),
  }
  // Only worth it when a good part of the picture goes, and what goes is not paper: a plan with
  // white margins is left as it is, a screenshot's grey ground and bars are not.
  const kept = ((bounds.x1 - bounds.x0) * (bounds.y1 - bounds.y0)) / (width * height)
  if (kept >= 0.75) return null
  let outside = 0
  let ground = 0
  for (let y = 0; y < height; y += 2)
    for (let x = 0; x < width; x += 2) {
      if (x >= bounds.x0 && x < bounds.x1 && y >= bounds.y0 && y < bounds.y1) continue
      outside++
      if (gray[y * width + x]! < PAPER) ground++
    }
  return ground >= outside * 0.3 ? bounds : null
}

/** Lighter than this is paper; a phone's grey page background is darker. */
const PAPER = 248

/** Paler than paper by this much is drawn, for a dimension line. */
const PALE = 210

/** A length written on a dimension line: millimetres, as a whole number of three to five digits. */
const MILLIMETRES = /^\d{3,5}$/

export type DimensionScale = {
  metersPerPixel: number
  /** The lengths that agree with each other, in millimetres. */
  lengths: number[]
  /** Two or more lengths agree: sure enough to go on without asking. */
  sure: boolean
}

/**
 * The scale of a picture from its dimension lines: for each length in millimetres read off it,
 * the line it is written on, measured from mark to mark. The lengths agreeing best are believed;
 * two that agree within 3 % make it sure. Null when no length was found on a line.
 */
export function dimensionScale(
  words: PlacedText[],
  gray: Uint8Array,
  width: number,
  height: number,
): DimensionScale | null {
  // A dimension line is drawn thinner than a wall and comes out pale on a small picture: anything
  // clearly not paper is taken for drawn.
  const threshold = Math.max(darkThreshold(gray), PALE)
  const dark = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && gray[y * width + x]! <= threshold
  const found: { length: number; scale: number }[] = []
  for (const word of words) {
    // "13 000" is a length; "18,40" or "4.0" is an area or a height, never a length.
    const text = word.text.replace(/\s/g, '')
    if (!MILLIMETRES.test(text)) continue
    const length = Number(text)
    if (length < 500 || length > 40_000) continue
    const box = {
      x0: Math.round(word.x * width),
      y0: Math.round(word.y * height),
      x1: Math.round((word.x + word.w) * width),
      y1: Math.round((word.y + word.h) * height),
    }
    const upright = box.y1 - box.y0 > box.x1 - box.x0
    const pixels = upright
      ? lineAcross(box, dark, (x, y) => [y, x] as const, height, true)
      : lineAcross(box, dark, (x, y) => [x, y] as const, width, false)
    if (pixels && pixels >= 20) found.push({ length, scale: length / 1000 / pixels })
  }
  if (found.length === 0) return null
  // The scale most others agree with.
  let best = found.map((f) => found.filter((g) => Math.abs(g.scale / f.scale - 1) <= 0.03))
  best = best.sort((a, b) => b.length - a.length)
  const agree = best[0]!
  return {
    metersPerPixel: agree.reduce((sum, f) => sum + f.scale, 0) / agree.length,
    lengths: agree.map((f) => f.length),
    sure: agree.length >= 2,
  }
}

/**
 * The length in pixels of the dimension line a number is written on: the nearest straight dark
 * run beside the text that reaches past both its ends, cut at the marks that cross it (ticks,
 * the lines out to the wall) on either side of the text. `swap` turns a picture's (x, y) into
 * (along, across) for a line that runs upright.
 */
function lineAcross(
  box: Bounds,
  dark: (x: number, y: number) => boolean,
  swap: (along: number, across: number) => readonly [number, number],
  extent: number,
  upright: boolean,
): number | null {
  // Along and across the line, in the line's own terms.
  const [a0, a1] = upright ? [box.y0, box.y1] : [box.x0, box.x1]
  const [c0, c1] = upright ? [box.x0, box.x1] : [box.y0, box.y1]
  const size = c1 - c0
  const middle = Math.round((a0 + a1) / 2)
  const at = (along: number, across: number) => dark(...swap(along, across))
  const reach = Math.max(4, Math.round(size * 1.6))
  for (let step = 0; step <= reach; step++)
    for (const across of [c1 + step, c0 - step]) {
      // The line passes under (or over) the middle of the text, within a pixel.
      let on = -1
      for (let d = 0; d <= 1 && on < 0; d++)
        for (const k of [0, d, -d]) if (at(middle, across + k)) on = across + k
      if (on < 0) continue
      const run = (dir: 1 | -1) => {
        let i = middle
        let miss = 0
        while (i + dir >= 0 && i + dir < extent) {
          const next = i + dir
          if (at(next, on) || at(next, on - 1) || at(next, on + 1)) miss = 0
          else if (++miss > 2) break
          i = next
        }
        return i - dir * miss
      }
      const [from, to] = [run(-1), run(1)]
      if (from > a0 - 2 || to < a1 + 2) continue
      // A mark crossing the line: dark a few pixels to both sides of it near the same place. On
      // a small picture a tick is only a few pixels long, so two to four pixels off will do.
      const crossed = (i: number) => {
        const near = (off: number) => {
          for (let k = -off; k <= off; k++) if (at(i + k, on + off) || at(i + k, on - off)) return 1
          return 0
        }
        const side = (off: number) => {
          let above = false
          let below = false
          for (let k = -off; k <= off; k++) {
            above ||= at(i + k, on - off)
            below ||= at(i + k, on + off)
          }
          return above && below
        }
        return near(2) > 0 && (side(2) || side(3) || side(4))
      }
      let left = from
      for (let i = middle - Math.round((a1 - a0) / 2) - 2; i > from; i--)
        if (crossed(i)) {
          left = i
          break
        }
      let right = to
      for (let i = middle + Math.round((a1 - a0) / 2) + 2; i < to; i++)
        if (crossed(i)) {
          right = i
          break
        }
      return right - left
    }
  return null
}
