import { expect, test } from 'bun:test'
import { Euler, Matrix4, Vector3 } from 'three'
import {
  DEFAULT_PANORAMA,
  fitPanorama,
  joinRows,
  joinViews,
  lookAngle,
  M1_SECONDS_PER_WORK,
  PANORAMA_SIZES,
  PANORAMA_VIEW_ANGLE,
  PANORAMA_VIEWS,
  type PanoramaView,
  panoramaSeconds,
  panoramaSize,
  sharpen,
  smallerPanorama,
  TOUR_FEATURED,
  TOUR_REST,
  timeLeft,
  type Vec3,
  viewBasis,
  viewSide,
  viewWork,
  zoomRange,
} from './panorama'

const REACH = Math.tan((PANORAMA_VIEW_ANGLE * Math.PI) / 360)
const SIDE = 96
const WIDTH = 256

/** Six views of a scene whose colour is a function of direction alone. */
function views(colour: (direction: Vec3) => Vec3, heading = 0): PanoramaView[] {
  return PANORAMA_VIEWS.map(([turn, tilt]) => {
    const basis = viewBasis(heading + turn, tilt)
    const data = new Uint8ClampedArray(SIDE * SIDE * 4)
    for (let j = 0; j < SIDE; j++)
      for (let i = 0; i < SIDE; i++) {
        const u = (((i + 0.5) / SIDE) * 2 - 1) * REACH
        const v = (1 - ((j + 0.5) / SIDE) * 2) * REACH
        const d = [0, 1, 2].map(
          (k) => basis.ahead[k]! + u * basis.right[k]! + v * basis.up[k]!,
        ) as Vec3
        const length = Math.hypot(...d)
        data.set([...colour(d.map((n) => n / length) as Vec3), 255], (j * SIDE + i) * 4)
      }
    return { data, ...basis }
  })
}
const pixel = (out: Uint8ClampedArray, x: number, y: number) => [
  ...out.subarray((y * WIDTH + x) * 4, (y * WIDTH + x) * 4 + 3),
]

test('a view looks where a three.js camera turned and tilted the same way looks', () => {
  for (const [turn, tilt] of [...PANORAMA_VIEWS, [0.7, 0.3], [-2.1, -0.9]] as [number, number][]) {
    const matrix = new Matrix4().makeRotationFromEuler(new Euler(tilt, turn, 0, 'YXZ'))
    const [right, up, back] = [new Vector3(), new Vector3(), new Vector3()]
    matrix.extractBasis(right, up, back)
    const basis = viewBasis(turn, tilt)
    for (const k of [0, 1, 2]) {
      expect(basis.right[k]).toBeCloseTo(right.getComponent(k), 6)
      expect(basis.up[k]).toBeCloseTo(up.getComponent(k), 6)
      expect(basis.ahead[k]).toBeCloseTo(-back.getComponent(k), 6)
    }
  }
})

test('the first view is the middle of the picture, with right to its right and up at the top', () => {
  const flat: Vec3[] = [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [255, 255, 255],
    [0, 0, 0],
  ]
  const six = PANORAMA_VIEWS.map(([turn, tilt], index) => ({
    data: new Uint8ClampedArray(SIDE * SIDE * 4).map((_, i) =>
      i % 4 === 3 ? 255 : flat[index]![i % 4]!,
    ),
    ...viewBasis(turn, tilt),
  }))
  const out = joinViews(six, SIDE, WIDTH, REACH)
  const middle = WIDTH / 4
  expect(out).toHaveLength(WIDTH * (WIDTH / 2) * 4)
  expect(pixel(out, WIDTH / 2, middle)).toEqual([255, 0, 0])
  expect(pixel(out, (WIDTH * 3) / 4, middle)).toEqual([0, 255, 0])
  expect(pixel(out, 2, middle)).toEqual([0, 0, 255])
  expect(pixel(out, WIDTH / 4, middle)).toEqual([255, 255, 0])
  expect(pixel(out, WIDTH / 2, 1)).toEqual([255, 255, 255])
  expect(pixel(out, WIDTH / 2, WIDTH / 2 - 2)).toEqual([0, 0, 0])
  // Near half way between two views both are in the mix, and nothing else is.
  const [r, g, b] = pixel(out, (WIDTH * 5) / 8, middle)
  expect(r).toBeGreaterThan(60)
  expect(g).toBeGreaterThan(60)
  expect(Math.abs(r! + g! - 255)).toBeLessThanOrEqual(2)
  expect(b).toBe(0)
})

test('every direction of the joined picture shows what lies in that direction', () => {
  const colour = (d: Vec3): Vec3 => [127 + 120 * d[0], 127 + 120 * d[1], 127 + 120 * d[2]]
  for (const heading of [0, 1.1]) {
    const out = joinViews(views(colour, heading), SIDE, WIDTH, REACH)
    const front = viewBasis(heading, 0)
    let worst = 0
    for (let y = 0; y < WIDTH / 2; y += 3)
      for (let x = 0; x < WIDTH; x += 3) {
        const turn = ((x + 0.5) / WIDTH) * 2 * Math.PI - Math.PI
        const rise = Math.PI / 2 - ((y + 0.5) / (WIDTH / 2)) * Math.PI
        const d = [0, 1, 2].map(
          (k) =>
            Math.cos(rise) * (Math.sin(turn) * front.right[k]! + Math.cos(turn) * front.ahead[k]!) +
            (k === 1 ? Math.sin(rise) : 0),
        ) as Vec3
        const want = colour(d)
        const got = pixel(out, x, y)
        for (const k of [0, 1, 2]) worst = Math.max(worst, Math.abs(got[k]! - want[k]!))
      }
    // Two steps of 255: the rounding of a flat view's pixels and of mixing between them.
    expect(worst).toBeLessThanOrEqual(3)
  }
})

test('the picture is whole: no pixel is left unpainted', () => {
  const out = joinViews(
    views(() => [200, 200, 200]),
    SIDE,
    WIDTH,
    REACH,
  )
  for (let i = 0; i < out.length; i += 4) {
    expect(out[i + 3]).toBe(255)
    expect(out[i]).toBeGreaterThan(190)
  }
})

test('each view has as many pixels to the degree in its middle as the joined picture has', () => {
  for (const { width } of PANORAMA_SIZES) {
    const side = viewSide(width)
    expect(side % 16).toBe(0)
    // Pixels to a degree straight ahead in a flat view `side` wide and 100° across.
    const middle = (side / 2 / REACH) * (Math.PI / 180)
    expect(middle).toBeGreaterThanOrEqual(width / 360)
    expect(middle).toBeLessThan((width / 360) * 1.02)
  }
  expect(viewSide(6144)).toBe(2336)
  expect(viewSide(8192)).toBe(3120)
})

test('a size that does not fit the machine falls to the finest one below that does', () => {
  const roomy = { texture: 16384, canvas: 16384, bytes: 8 * 2 ** 30 * 0.15 }
  expect(fitPanorama('8K', roomy).name).toBe('8K')
  expect(fitPanorama('6K', roomy).name).toBe('6K')
  // Textures up to 2048 a side: the views of 6K and 8K are too big for it.
  expect(fitPanorama('8K', { ...roomy, texture: 2048 }).name).toBe('4K')
  // A canvas that holds no more than 4096 across.
  expect(fitPanorama('8K', { ...roomy, canvas: 4096 }).name).toBe('4K')
  // A machine with 4 GB: 8K needs more than it can spare, 6K does not.
  expect(fitPanorama('8K', { ...roomy, bytes: 4 * 2 ** 30 * 0.15 }).name).toBe('6K')
  // Memory not known: only the graphics limits count.
  expect(fitPanorama('8K', { texture: 16384, canvas: 16384 }).name).toBe('8K')
  // Nothing fits: the smallest is still tried.
  expect(fitPanorama('6K', { texture: 256, canvas: 256 }).name).toBe('2K')
  expect(smallerPanorama('8K')?.name).toBe('6K')
  expect(smallerPanorama('2K')).toBeNull()
  expect(panoramaSize('nonsense').name).toBe(DEFAULT_PANORAMA)
})

test('the time left follows the pace so far, and says nothing before there is a pace', () => {
  const total = 6 * viewWork(6144, 48)
  expect(timeLeft(5_000, total / 100, total)).toBeNull()
  expect(timeLeft(0, 0, total)).toBeNull()
  // A quarter done in a minute: three minutes to go.
  expect(timeLeft(60_000, total / 4, total)).toBeCloseTo(180_000, 3)
  // Slow from the start: after ten seconds a guess is better than nothing.
  expect(timeLeft(12_000, total / 100, total)).toBeCloseTo(12_000 * 99, 3)
  expect(timeLeft(60_000, total, total)).toBe(0)
  // A finer picture is more work, and a view with more passes too.
  expect(viewWork(8192, 48)).toBeGreaterThan(viewWork(6144, 48) * 1.6)
  expect(viewWork(6144, 48)).toBeGreaterThan(viewWork(6144, 24))
  expect(viewWork(2048, 8)).toBeLessThan(viewWork(6144, 48) / 10)
})

test('the viewer opens with the long side across 90°, never taller than 72°, and zooms within reason', () => {
  const across = (up: number, aspect: number) =>
    (360 / Math.PI) * Math.atan(Math.tan((up * Math.PI) / 360) * aspect)
  // A wide window: 90° across, about 59° up and down.
  expect(across(lookAngle(16 / 9), 16 / 9)).toBeCloseTo(90, 6)
  expect(lookAngle(16 / 9)).toBeCloseTo(58.7, 1)
  // The customer's page on a computer, 16:10.
  expect(lookAngle(16 / 10)).toBeCloseTo(64, 0)
  // Nearly square, and a phone held upright: 72° up and down, as before.
  expect(lookAngle(1)).toBe(72)
  expect(lookAngle(4 / 5)).toBe(72)
  expect(lookAngle(390 / 844)).toBe(72)
  for (const aspect of [390 / 844, 4 / 5, 1, 16 / 10, 16 / 9, 21 / 9]) {
    const [closest, widest] = zoomRange(aspect)
    expect(closest).toBeLessThanOrEqual(lookAngle(aspect))
    expect(widest).toBeGreaterThanOrEqual(lookAngle(aspect))
    expect(widest).toBeLessThanOrEqual(95)
    expect(across(widest, aspect)).toBeLessThanOrEqual(120.0001)
  }
})

/** A flat grey square with a bright square in its middle, and a little noise everywhere. */
function patch(size: number, noise: number) {
  const data = new Uint8ClampedArray(size * size * 4)
  let seed = 7
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      seed = (seed * 16807) % 2147483647
      const grain = ((seed / 2147483647) * 2 - 1) * noise
      const inside = x >= size / 4 && x < (size * 3) / 4 && y >= size / 4 && y < (size * 3) / 4
      const base = (inside ? 180 : 90) + grain
      data.set([base, base * 0.9, base * 0.8, 255], (y * size + x) * 4)
    }
  return data
}

test('sharpening makes an edge steeper without a rim, and leaves fine grain as it was', () => {
  // A soft edge: the bright square blurred over a few pixels.
  const size = 32
  const sharp = patch(size, 0)
  const soft = new Uint8ClampedArray(sharp)
  for (let y = 0; y < size; y++)
    for (let x = 1; x < size - 1; x++)
      for (let c = 0; c < 3; c++) {
        const at = (y * size + x) * 4 + c
        soft[at] = (sharp[at - 4]! + sharp[at]! * 2 + sharp[at + 4]!) / 4
      }
  const before = new Uint8ClampedArray(soft)
  sharpen(soft, size, size)
  const row = (data: Uint8ClampedArray) =>
    [...Array(size).keys()].map((x) => data[(16 * size + x) * 4 + 1]!)
  const [was, now] = [row(before), row(soft)]
  // Steeper: the step across the edge is bigger than before.
  const step = (r: number[]) => Math.max(...r.slice(1).map((v, x) => Math.abs(v - r[x]!)))
  expect(step(now)).toBeGreaterThan(step(was))
  // No rim: nothing lighter than the light side was or darker than the dark side was.
  expect(Math.max(...now)).toBeLessThanOrEqual(Math.max(...was))
  expect(Math.min(...now)).toBeGreaterThanOrEqual(Math.min(...was))
  // Colour stays: red, green and blue move together.
  for (let i = 0; i < soft.length; i += 4) {
    expect(soft[i]! - before[i]!).toBeCloseTo(soft[i + 1]! - before[i + 1]!, -0.5)
    expect(soft[i + 3]).toBe(255)
  }
  // Grain of a step or so of brightness is under the threshold and does not grow.
  const grain = patch(size, 1.2)
  const kept = new Uint8ClampedArray(grain)
  sharpen(grain, size, size)
  let changed = 0
  for (let y = 2; y < size - 2; y++)
    for (let x = 2; x < size - 2; x++) {
      if (Math.abs(x - size / 4) < 3 || Math.abs(x - (size * 3) / 4) < 3) continue
      if (Math.abs(y - size / 4) < 3 || Math.abs(y - (size * 3) / 4) < 3) continue
      const at = (y * size + x) * 4 + 1
      if (grain[at] !== kept[at]) changed++
    }
  expect(changed).toBe(0)
})

test('a picture joined a band at a time is the picture joined at once', () => {
  const six = views((d) => [127 + 120 * d[0], 127 + 120 * d[1], 127 + 120 * d[2]], 0.4)
  const whole = joinViews(six, SIDE, WIDTH, REACH)
  const bands = new Uint8ClampedArray(whole.length)
  for (let y = 0; y < WIDTH / 2; y += 37) joinRows(six, SIDE, WIDTH, REACH, bands, y, y + 37)
  expect(bands).toEqual(whole)
})

test('a walk of four rooms by default is about an hour and a quarter on the M1, not three and a half', () => {
  const quick = { width: 2048, samples: 4 }
  const at = (size: string, samples: number) => ({ width: panoramaSize(size).width, samples })
  const walk = panoramaSeconds(
    [
      quick,
      at(TOUR_FEATURED.size, TOUR_FEATURED.samples),
      ...[1, 2, 3].flatMap(() => [quick, at(TOUR_REST.size, TOUR_REST.samples)]),
    ],
    M1_SECONDS_PER_WORK,
  )
  expect(walk / 60).toBeGreaterThan(60)
  expect(walk / 60).toBeLessThan(80)
  // The single panorama the speed was measured on comes back as measured: 2554 seconds.
  expect(Math.round(panoramaSeconds([at('6K', 48)], M1_SECONDS_PER_WORK))).toBe(2554)
  const all6K = panoramaSeconds(
    [1, 2, 3, 4].map(() => at('6K', 48)),
    M1_SECONDS_PER_WORK,
  )
  expect(all6K / walk).toBeGreaterThan(2)
  expect(TOUR_FEATURED.samples).toBe(48)
  expect(TOUR_FEATURED.size).toBe('6K')
  expect(TOUR_REST.size).toBe('4K')
})
