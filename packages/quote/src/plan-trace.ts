/**
 * Finds the walls on a drawn floor plan: thick dark bars along the axes of the picture, with the
 * doors and windows that interrupt them. Walls at an angle, and walls drawn as two thin lines, are
 * left to the person tracing.
 */

export type TracedOpening = {
  kind: 'door' | 'window'
  /** Metres along the wall from its start to the middle of the opening. */
  at: number
  width: number
}

export type TracedWall = {
  /** Metres from the top left corner of the picture. */
  start: [number, number]
  end: [number, number]
  thickness: number
  openings: TracedOpening[]
}

const MIN_THICKNESS = 0.06
const MAX_THICKNESS = 0.6
const MIN_LENGTH = 0.5
/** A bar starts being a wall when it is this much longer than it is thick. */
const SLENDER = 1.6
const MAX_DOOR = 1.05
const MIN_OPENING = 0.4
const MAX_WINDOW = 3
/** Share of a gap that must carry the thin lines of a window symbol. */
const WINDOW_LINES = 0.7
/** Wall ends this close to a crossing wall join it. */
const JOIN = 0.15

/** Luminance below which a pixel counts as drawn: Otsu's split, kept in a sensible range. */
export function darkThreshold(gray: Uint8Array): number {
  const counts = new Array<number>(256).fill(0)
  for (const value of gray) counts[value]!++
  const total = gray.length
  const sumAll = counts.reduce((sum, n, value) => sum + n * value, 0)
  let below = 0
  let sumBelow = 0
  let best = 0
  let threshold = 128
  for (let value = 0; value < 256; value++) {
    below += counts[value]!
    if (below === 0 || below === total) continue
    sumBelow += counts[value]! * value
    const gap = sumBelow / below - (sumAll - sumBelow) / (total - below)
    const score = below * (total - below) * gap * gap
    if (score > best) {
      best = score
      threshold = value
    }
  }
  return Math.min(170, Math.max(50, threshold))
}

type Bar = {
  from: number
  to: number
  /** Centre line and thickness across the bar. */
  center: number
  thickness: number
  openings: { kind: TracedOpening['kind']; from: number; to: number }[]
}

export function tracePlan(
  gray: Uint8Array,
  width: number,
  height: number,
  metersPerPixel: number,
  threshold = darkThreshold(gray),
): TracedWall[] {
  const dark = new Uint8Array(width * height)
  for (let i = 0; i < dark.length; i++) dark[i] = gray[i]! <= threshold ? 1 : 0
  const px = (meters: number) => meters / metersPerPixel
  const horizontal = join(bars(dark, width, height, px), dark, width, height, px)
  const turned = new Uint8Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) turned[x * height + y] = dark[y * width + x]!
  const vertical = join(bars(turned, height, width, px), turned, height, width, px)
  snapEnds(horizontal, vertical, px(JOIN))
  snapEnds(vertical, horizontal, px(JOIN))
  const m = (pixels: number) => Math.round(pixels * metersPerPixel * 1000) / 1000
  const wall = (bar: Bar, across: boolean): TracedWall => ({
    start: across ? [m(bar.center), m(bar.from)] : [m(bar.from), m(bar.center)],
    end: across ? [m(bar.center), m(bar.to)] : [m(bar.to), m(bar.center)],
    thickness: Math.round(m(bar.thickness) * 100) / 100,
    openings: bar.openings.map((o) => ({
      kind: o.kind,
      at: m((o.from + o.to) / 2 - bar.from),
      width: m(o.to - o.from),
    })),
  })
  const long = (bar: Bar) => bar.to - bar.from >= px(MIN_LENGTH)
  return [
    ...horizontal.filter(long).map((bar) => wall(bar, false)),
    ...vertical.filter(long).map((bar) => wall(bar, true)),
  ]
}

/** Dark bars that run along x. */
function bars(dark: Uint8Array, width: number, height: number, px: (m: number) => number): Bar[] {
  const thin = Math.max(2, px(MIN_THICKNESS))
  const thick = px(MAX_THICKNESS)
  // How far the drawing runs along x through each pixel, so a bar can be told from a post.
  const along = new Uint16Array(width * height)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; ) {
      if (!dark[y * width + x]) {
        x++
        continue
      }
      let end = x
      while (end < width && dark[y * width + end]) end++
      for (let i = x; i < end; i++) along[y * width + i] = end - x
      x = end
    }
  type Open = Bar & { count: number }
  const done: Bar[] = []
  let open: Open[] = []
  for (let x = 0; x <= width; x++) {
    const next: Open[] = []
    if (x < width)
      for (let y = 0; y < height; ) {
        if (!dark[y * width + x]) {
          y++
          continue
        }
        let end = y
        while (end < height && dark[end * width + x]) end++
        const t = end - y
        const center = (y + end) / 2
        const middle = Math.min(height - 1, Math.floor(center))
        const run = along[middle * width + x]!
        if (t >= thin && t <= thick && run >= t * SLENDER) {
          const before = open.find(
            (bar) =>
              Math.abs(bar.center - center) <= 1.5 && Math.abs(bar.thickness - t) <= thin / 2 + 1,
          )
          if (before) {
            open = open.filter((bar) => bar !== before)
            // The average follows a wall that is a pixel wider here and there.
            before.center = (before.center * before.count + center) / (before.count + 1)
            before.thickness = (before.thickness * before.count + t) / (before.count + 1)
            before.count++
            before.to = x + 1
            next.push(before)
          } else next.push({ from: x, to: x + 1, center, thickness: t, count: 1, openings: [] })
        }
        y = end
      }
    done.push(...open)
    open = next
  }
  return done
    .filter((bar) => bar.to - bar.from >= thin)
    .map(({ from, to, center, thickness }) => ({ from, to, center, thickness, openings: [] }))
}

/** Puts together what crossings, doors and windows cut apart. */
function join(
  parts: Bar[],
  dark: Uint8Array,
  width: number,
  height: number,
  px: (m: number) => number,
): Bar[] {
  const sorted = [...parts].sort((a, b) => a.from - b.from)
  const out: Bar[] = []
  for (const part of sorted) {
    const mate = out
      .filter(
        (bar) =>
          Math.abs(bar.center - part.center) <= Math.max(2, bar.thickness * 0.4) &&
          part.thickness / bar.thickness < 1.8 &&
          bar.thickness / part.thickness < 1.8 &&
          part.from >= bar.to - 2,
      )
      .sort((a, b) => b.to - a.to)[0]
    const gap = mate ? part.from - mate.to : 0
    const kind = mate && gap > 0 ? between(mate, part, dark, width, height, px) : 'same'
    if (mate && kind) {
      if (kind === 'door' || kind === 'window')
        mate.openings.push({ kind, from: mate.to, to: part.from })
      const a = mate.to - mate.from
      const b = part.to - part.from
      mate.center = (mate.center * a + part.center * b) / (a + b)
      mate.thickness = (mate.thickness * a + part.thickness * b) / (a + b)
      mate.to = part.to
    } else out.push({ ...part, openings: [...part.openings] })
  }
  return out
}

/** What interrupts a wall between two of its parts; null when they are two different walls. */
function between(
  a: Bar,
  b: Bar,
  dark: Uint8Array,
  width: number,
  height: number,
  px: (m: number) => number,
): 'same' | 'door' | 'window' | null {
  const gap = b.from - a.to
  const top = Math.max(0, Math.floor(Math.min(a.center, b.center) - a.thickness / 2) - 1)
  const bottom = Math.min(height - 1, Math.ceil(Math.max(a.center, b.center) + a.thickness / 2) + 1)
  let lined = 0
  let filled = 0
  for (let x = a.to; x < b.from; x++) {
    let count = 0
    for (let y = top; y <= bottom; y++) count += dark[y * width + x]!
    if (count > 0) lined++
    if (count >= a.thickness * 0.8) filled++
  }
  // A crossing wall, or a spot where the bar is a little thicker than elsewhere.
  if (filled >= gap * 0.8) return 'same'
  if (gap < px(MIN_OPENING)) return gap <= px(0.12) ? 'same' : null
  if (lined >= gap * WINDOW_LINES && gap <= px(MAX_WINDOW)) return 'window'
  return gap <= px(MAX_DOOR) ? 'door' : null
}

/** Ends that stop at, or just short of, a crossing wall reach its centre line. */
function snapEnds(bars: Bar[], crossing: Bar[], slack: number) {
  for (const bar of bars)
    for (const end of ['from', 'to'] as const) {
      const at = bar[end]
      const near = crossing
        .filter(
          (c) =>
            Math.abs(c.center - at) <= c.thickness / 2 + slack &&
            bar.center >= c.from - c.thickness / 2 - bar.thickness / 2 - slack &&
            bar.center <= c.to + c.thickness / 2 + bar.thickness / 2 + slack,
        )
        .sort((x, y) => Math.abs(x.center - at) - Math.abs(y.center - at))[0]
      if (near) bar[end] = near.center
    }
}
