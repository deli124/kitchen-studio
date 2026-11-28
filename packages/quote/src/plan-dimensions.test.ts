import { describe, expect, test } from 'bun:test'
import { dimensionScale, drawingBounds } from './plan-dimensions'

const W = 600
const H = 1000
const sheet = (ground = 255) => new Uint8Array(W * H).fill(ground)
const box = (gray: Uint8Array, x0: number, y0: number, x1: number, y1: number, ink = 0) => {
  for (let y = y0; y < y1; y++) gray.fill(ink, y * W + x0, y * W + x1)
}

describe('the drawing on a screenshot', () => {
  test('the status bar, the file name and the margins fall away', () => {
    // Grey around a white page, the clock and the file's name above it, the plan on the page.
    const gray = sheet(243)
    box(gray, 20, 20, 80, 40) // the clock
    box(gray, 200, 90, 400, 110) // the file's name
    box(gray, 30, 300, 570, 760, 255) // the page
    for (const [x0, y0, x1, y1] of [
      [100, 350, 500, 356],
      [100, 700, 500, 706],
      [100, 350, 106, 706],
      [494, 350, 500, 706],
    ] as const)
      box(gray, x0, y0, x1, y1)
    box(gray, 100, 330, 500, 331) // a dimension line, just outside
    const bounds = drawingBounds(gray, W, H)!
    expect(bounds.y0).toBeGreaterThan(110)
    expect(bounds.y0).toBeLessThanOrEqual(330)
    expect(bounds.y1).toBeGreaterThanOrEqual(706)
    expect(bounds.y1).toBeLessThan(800)
    expect(bounds.x0).toBeLessThanOrEqual(100)
    expect(bounds.x1).toBeGreaterThanOrEqual(500)
  })

  test('white paper round a plan is left: it is the plan, not a screenshot', () => {
    const gray = sheet()
    for (const [x0, y0, x1, y1] of [
      [100, 350, 500, 356],
      [100, 700, 500, 706],
      [100, 350, 106, 706],
      [494, 350, 500, 706],
    ] as const)
      box(gray, x0, y0, x1, y1)
    expect(drawingBounds(gray, W, H)).toBeNull()
  })

  test('a plan framed tight is left as it is', () => {
    const gray = sheet()
    box(gray, 10, 10, 590, 16)
    box(gray, 10, 980, 590, 986)
    box(gray, 10, 10, 16, 986)
    box(gray, 584, 10, 590, 986)
    expect(drawingBounds(gray, W, H)).toBeNull()
  })
})

describe('the scale from the dimension lines', () => {
  /** A dimension line from x0 to x1 at y, ticks across both ends, and its text above it. */
  const dimension = (gray: Uint8Array, x0: number, x1: number, y: number, ink = 120) => {
    box(gray, x0, y, x1, y + 1, ink)
    for (const x of [x0, x1])
      for (let k = -5; k <= 5; k++) box(gray, x - k, y + k, x - k + 1, y + k + 1, 60)
  }
  const word = (text: string, x0: number, x1: number, y: number) => ({
    text,
    x: x0 / W,
    y: (y - 14) / H,
    w: (x1 - x0) / W,
    h: 12 / H,
  })

  test('a length is measured from tick to tick, though the next dimension runs on from it', () => {
    // 10 mm a pixel: 4300 and 400 side by side on one line.
    const gray = sheet()
    dimension(gray, 60, 490, 200)
    dimension(gray, 490, 530, 200)
    const scale = dimensionScale([word('4300', 250, 300, 200)], gray, W, H)!
    expect(scale.metersPerPixel).toBeCloseTo(0.01, 3)
    // One length alone is believed but not sure.
    expect(scale.sure).toBe(false)
  })

  test('two lengths that agree make it sure', () => {
    const gray = sheet()
    dimension(gray, 60, 490, 200)
    dimension(gray, 490, 530, 200)
    dimension(gray, 60, 530, 100)
    const scale = dimensionScale(
      [word('4300', 250, 300, 200), word('4700', 250, 300, 100)],
      gray,
      W,
      H,
    )!
    expect(scale.metersPerPixel).toBeCloseTo(0.01, 3)
    expect(scale.sure).toBe(true)
    expect(scale.lengths.sort()).toEqual([4300, 4700])
  })

  test('numbers on no line, and words that are not lengths, give nothing', () => {
    const gray = sheet()
    expect(dimensionScale([word('4300', 250, 300, 500)], gray, W, H)).toBeNull()
    dimension(gray, 60, 490, 200)
    expect(
      dimensionScale(
        [word('Кухня', 250, 300, 200), word('12,5', 250, 300, 200), word('18,40', 250, 300, 200)],
        gray,
        W,
        H,
      ),
    ).toBeNull()
  })
})
