import { expect, test } from 'bun:test'
import { Euler, Matrix4, Vector3 } from 'three'
import {
  joinViews,
  PANORAMA_VIEW_ANGLE,
  PANORAMA_VIEWS,
  type PanoramaView,
  type Vec3,
  viewBasis,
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
