// The part of a panorama that is plain arithmetic: which way each of the six views looks, and how
// six flat pictures become one picture of every direction. No canvas and no 3D library, so it can
// be tested by itself.

export type Vec3 = [number, number, number]

/** One square view: its pixels (RGBA, top row first) and the three directions that frame it. */
export type PanoramaView = { data: Uint8ClampedArray; right: Vec3; up: Vec3; ahead: Vec3 }

/** How wide each of a panorama's six views is, in degrees: a quarter turn and a margin to mix in. */
export const PANORAMA_VIEW_ANGLE = 100

/** Front, right, back, left, up, down: how far each view is turned and tilted from the first. */
export const PANORAMA_VIEWS: [turn: number, tilt: number][] = [
  [0, 0],
  [-Math.PI / 2, 0],
  [Math.PI, 0],
  [Math.PI / 2, 0],
  [0, Math.PI / 2],
  [0, -Math.PI / 2],
]

/**
 * Where a camera turned `turn` about the vertical and then tilted `tilt` upward has its right, its
 * up and its ahead. The same turn-then-tilt as a three.js camera with rotation order YXZ.
 */
export function viewBasis(turn: number, tilt: number): { right: Vec3; up: Vec3; ahead: Vec3 } {
  const [st, ct] = [Math.sin(turn), Math.cos(turn)]
  const [sp, cp] = [Math.sin(tilt), Math.cos(tilt)]
  return {
    right: [ct, 0, -st],
    up: [sp * st, cp, sp * ct],
    ahead: [-cp * st, sp, -cp * ct],
  }
}

/**
 * Six square views from one spot, each a little over a quarter turn wide (`reach` is the tangent
 * of half that angle), joined into one picture of the whole turn: `width` wide, half as high, the
 * first view in its middle, right of it what is to the right.
 */
export function joinViews(
  views: PanoramaView[],
  side: number,
  width: number,
  reach: number,
): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(width * (width / 2) * 4)
  joinRows(views, side, width, reach, out, 0, width / 2)
  return out
}

/**
 * Rows `from` up to `to` of what `joinViews` makes, into `out`: a large picture is joined a band at
 * a time, so the page can draw in between.
 */
export function joinRows(
  views: PanoramaView[],
  side: number,
  width: number,
  reach: number,
  out: Uint8ClampedArray,
  from: number,
  to: number,
) {
  const height = width / 2
  const [front] = views
  const basis = views.map((v) => [...v.right, ...v.up, ...v.ahead])
  const [rx, ry, rz] = front!.right
  const [fx, fy, fz] = front!.ahead
  const turns = new Float64Array(width * 2)
  for (let x = 0; x < width; x++) {
    const turn = ((x + 0.5) / width) * 2 * Math.PI - Math.PI
    turns[x * 2] = Math.sin(turn)
    turns[x * 2 + 1] = Math.cos(turn)
  }
  const last = side - 1
  for (let y = from; y < Math.min(to, height); y++) {
    const rise = Math.PI / 2 - ((y + 0.5) / height) * Math.PI
    const level = Math.cos(rise)
    const dy = Math.sin(rise)
    for (let x = 0; x < width; x++) {
      const s = turns[x * 2]! * level
      const c = turns[x * 2 + 1]! * level
      // Level directions are spread between the first view's right and ahead; up is straight up.
      const dx = s * rx + c * fx
      const dz = s * rz + c * fz
      const dh = dy + s * ry + c * fy
      let red = 0
      let green = 0
      let blue = 0
      let total = 0
      for (let i = 0; i < views.length; i++) {
        const b = basis[i]!
        const along = dx * b[6]! + dh * b[7]! + dz * b[8]!
        if (along <= 1e-6) continue
        const u = (dx * b[0]! + dh * b[1]! + dz * b[2]!) / along
        const v = (dx * b[3]! + dh * b[4]! + dz * b[5]!) / along
        // Each view sees a little past its quarter turn. Where two overlap they are mixed, each
        // counting for less towards its own edge, so no line shows where one ends.
        const inside = reach - Math.max(Math.abs(u), Math.abs(v))
        if (inside <= 0) continue
        const weight = inside * inside
        const px = Math.min(last, Math.max(0, ((u / reach + 1) / 2) * side - 0.5))
        const py = Math.min(last, Math.max(0, ((1 - v / reach) / 2) * side - 0.5))
        const x0 = Math.floor(px)
        const y0 = Math.floor(py)
        const x1 = Math.min(last, x0 + 1)
        const y1 = Math.min(last, y0 + 1)
        const ax = px - x0
        const ay = py - y0
        const data = views[i]!.data
        const p00 = (y0 * side + x0) * 4
        const p10 = (y0 * side + x1) * 4
        const p01 = (y1 * side + x0) * 4
        const p11 = (y1 * side + x1) * 4
        const w00 = (1 - ax) * (1 - ay) * weight
        const w10 = ax * (1 - ay) * weight
        const w01 = (1 - ax) * ay * weight
        const w11 = ax * ay * weight
        red += data[p00]! * w00 + data[p10]! * w10 + data[p01]! * w01 + data[p11]! * w11
        green +=
          data[p00 + 1]! * w00 + data[p10 + 1]! * w10 + data[p01 + 1]! * w01 + data[p11 + 1]! * w11
        blue +=
          data[p00 + 2]! * w00 + data[p10 + 2]! * w10 + data[p01 + 2]! * w01 + data[p11 + 2]! * w11
        total += weight
      }
      const o = (y * width + x) * 4
      out[o] = red / total
      out[o + 1] = green / total
      out[o + 2] = blue / total
      out[o + 3] = 255
    }
  }
}

/** How wide a full turn can be made, from the quickest to the finest. */
export const PANORAMA_SIZES = [
  { name: '2K', width: 2048 },
  { name: '4K', width: 4096 },
  { name: '6K', width: 6144 },
  { name: '8K', width: 8192 },
] as const
export type PanoramaSize = (typeof PANORAMA_SIZES)[number]

/** What a panorama and a walk through the home are made at unless asked otherwise. */
export const DEFAULT_PANORAMA = '6K'

/** Passes per view. Crops of wood grain and of the edges of fronts stop changing beyond this. */
export const PANORAMA_SAMPLES = 48

/** The first look, ready in moments, while the real one is traced. */
export const QUICK_PANORAMA = { size: '2K', samples: 4 } as const

/**
 * A walk through the whole home unless asked otherwise: the room it is shown for (the one with
 * the most cabinets) as sharp as a single panorama, the others at 4K and 24 passes. On the M1
 * these times come from, 6K at 48 passes took 43 minutes; 4K at 24 works out at about 10, so a
 * flat of four rooms is about an hour and a quarter, quick looks included, where every room at 6K
 * was nearly three hours and with the main room at 8K three and a half. 24 passes and not fewer:
 * at 24 the grain was still clean after cleaning (RMSE 4.45 against 64 passes, 3.09 at 48).
 * Every room at one size, 6K or 8K included, is still a choice in the dialog.
 */
export const TOUR_FEATURED = { size: '6K', samples: PANORAMA_SAMPLES } as const
export const TOUR_REST = { size: '4K', samples: 24 } as const

export const panoramaSize = (name: string): PanoramaSize =>
  PANORAMA_SIZES.find((size) => size.name === name) ?? PANORAMA_SIZES[2]

/** The size below, or null below the smallest. */
export function smallerPanorama(name: string): PanoramaSize | null {
  const index = PANORAMA_SIZES.findIndex((size) => size.name === name)
  return index > 0 ? PANORAMA_SIZES[index - 1]! : null
}

/**
 * How many pixels across each of the six views needs to be: in the middle of a view, where a flat
 * picture has the fewest pixels to a degree, as many as the joined picture has (`width` / 360).
 */
export function viewSide(width: number): number {
  const exact = (width * Math.tan((PANORAMA_VIEW_ANGLE * Math.PI) / 360)) / Math.PI
  return Math.ceil(exact / 16) * 16
}

/** What the machine allows, as far as the page can tell. */
export type GraphicsLimits = {
  /** The largest side of a texture or drawing surface the tracer may use. */
  texture: number
  /** The widest joined picture a 2D canvas still holds and draws. */
  canvas: number
  /** Memory one panorama may take, in bytes, where the browser says how much the machine has. */
  bytes?: number
}

/**
 * Memory a panorama holds at its peak: one view's colour, albedo, normal and cleaned result as
 * floats, while the views done so far wait as bytes; then the joined picture twice over.
 */
export function panoramaBytes(width: number): number {
  const side = viewSide(width)
  return Math.max(
    side * side * 16 * 4 + side * side * 4 * 5,
    ((width * width) / 2) * 4 * 2 + side * side * 4 * 6,
  )
}

/**
 * The finest size, no finer than `wanted`, that this machine can make: its views within the
 * tracer's textures, the joined picture within a canvas, both within memory. The smallest when
 * nothing fits; trying is still better than nothing.
 */
export function fitPanorama(wanted: string, limits: GraphicsLimits): PanoramaSize {
  for (
    let size: PanoramaSize | null = panoramaSize(wanted);
    size;
    size = smallerPanorama(size.name)
  ) {
    if (viewSide(size.width) > limits.texture || size.width > limits.canvas) continue
    if (limits.bytes !== undefined && panoramaBytes(size.width) > limits.bytes) continue
    return size
  }
  return PANORAMA_SIZES[0]
}

/**
 * How long a view takes, in passes over a million pixels: its own passes, then cleaning, sharpening
 * and joining it (about `CLEAN_PASSES` passes' worth) and getting the tracer ready (`SETUP`).
 * Measured on an M1: tracing is nearly all of it.
 */
export const CLEAN_PASSES = 1
export const SETUP = 1
export const viewWork = (width: number, samples: number) => {
  const side = viewSide(width)
  return ((side * side) / 1e6) * (samples + CLEAN_PASSES) + SETUP
}

/**
 * Seconds a unit of `viewWork` takes on the M1 the times above were measured on (6K at 48 passes:
 * 2554 seconds for the six views), for a first guess on a machine that has not traced yet.
 */
export const M1_SECONDS_PER_WORK = 2554 / (6 * viewWork(6144, PANORAMA_SAMPLES))

/** Seconds a set of panoramas will take at `secondsPerWork`, quick looks before them included. */
export function panoramaSeconds(
  jobs: readonly { width: number; samples: number }[],
  secondsPerWork: number,
): number {
  return jobs.reduce((sum, job) => sum + 6 * viewWork(job.width, job.samples) * secondsPerWork, 0)
}

/**
 * Milliseconds still to go at the pace so far; null while too little is done to tell (less than a
 * fortieth of the work and less than ten seconds of it).
 */
export function timeLeft(elapsed: number, done: number, total: number): number | null {
  if (done <= 0 || total <= 0 || elapsed <= 0) return null
  if (done < total / 40 && elapsed < 10_000) return null
  return Math.max(0, (elapsed / done) * (total - done))
}

/** The up-and-down angle, in degrees, at which the long side of a frame `aspect` wide spans `span`. */
function upright(aspect: number, span: number) {
  return aspect >= 1 ? (360 / Math.PI) * Math.atan(Math.tan((span * Math.PI) / 360) / aspect) : span
}

/**
 * How wide the viewer opens, as its up-and-down angle in degrees: the long side of the frame spans
 * 90°, and up and down never more than 72°. Wider than that a flat view stretches what is near its
 * edges, and a picture is spread over fewer pixels than it has.
 */
export const lookAngle = (aspect: number) => Math.min(72, upright(aspect, 90))

/** How close one can zoom and how wide, as up-and-down angles: the long side from 120° in to 30° up and down. */
export const zoomRange = (aspect: number): [closest: number, widest: number] => [
  Math.min(30, lookAngle(aspect)),
  Math.max(lookAngle(aspect), Math.min(95, upright(aspect, 120))),
]

/** How the cleaned views are sharpened. */
export type Sharpening = {
  /** Spread of the blur that tells detail from what is around it, in pixels. */
  radius: number
  /** How much of the detail is added back. */
  amount: number
  /** Brightness differences this small (of 255) are left alone: they are what is left of the noise. */
  threshold: number
}
/**
 * Chosen by eye on crops of a 6K kitchen: edges about a quarter crisper (the spread of brightness
 * across them), flat walls as smooth as before; stronger looked sharpened.
 */
export const SHARPENING: Sharpening = { radius: 1, amount: 1, threshold: 2 }

/**
 * A light unsharp mask on brightness alone, in place on RGBA bytes `width` × `height`. Detail under
 * the threshold is left alone, so leftover grain does not grow; no pixel is made lighter or darker
 * than the lightest or darkest pixel next to it, so an edge gets steeper without a light or dark rim.
 */
export function sharpen(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  { radius, amount, threshold }: Sharpening = SHARPENING,
) {
  const count = width * height
  const light = new Float32Array(count)
  for (let i = 0, p = 0; i < count; i++, p += 4)
    light[i] = 0.2126 * data[p]! + 0.7152 * data[p + 1]! + 0.0722 * data[p + 2]!
  const reach = Math.max(1, Math.ceil(radius * 2.5))
  const weights = new Float32Array(reach * 2 + 1)
  let sum = 0
  for (let k = -reach; k <= reach; k++) {
    weights[k + reach] = Math.exp(-(k * k) / (2 * radius * radius))
    sum += weights[k + reach]!
  }
  for (let k = 0; k < weights.length; k++) weights[k] = weights[k]! / sum
  const across = new Float32Array(count)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let total = 0
      for (let k = -reach; k <= reach; k++)
        total += light[row + Math.min(width - 1, Math.max(0, x + k))]! * weights[k + reach]!
      across[row + x] = total
    }
  }
  for (let y = 0; y < height; y++) {
    const row = y * width
    const above = Math.max(0, y - 1) * width
    const below = Math.min(height - 1, y + 1) * width
    for (let x = 0; x < width; x++) {
      let soft = 0
      for (let k = -reach; k <= reach; k++)
        soft += across[Math.min(height - 1, Math.max(0, y + k)) * width + x]! * weights[k + reach]!
      const i = row + x
      const here = light[i]!
      const detail = here - soft
      const kept =
        detail > threshold ? detail - threshold : detail < -threshold ? detail + threshold : 0
      if (kept === 0) continue
      const l = x > 0 ? x - 1 : x
      const r = x < width - 1 ? x + 1 : x
      const a = light[above + l]!
      const b = light[above + x]!
      const c = light[above + r]!
      const d = light[row + l]!
      const e = light[row + r]!
      const f = light[below + l]!
      const g = light[below + x]!
      const h = light[below + r]!
      const low = Math.min(here, a, b, c, d, e, f, g, h)
      const high = Math.max(here, a, b, c, d, e, f, g, h)
      const change = Math.min(high, Math.max(low, here + amount * kept)) - here
      const p = i * 4
      data[p] = data[p]! + change
      data[p + 1] = data[p + 1]! + change
      data[p + 2] = data[p + 2]! + change
    }
  }
}
