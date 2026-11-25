import { describe, expect, test } from 'bun:test'
import { darkThreshold, tracePlan } from './plan-trace'

const MPP = 0.01

function canvas(w: number, h: number) {
  const gray = new Uint8Array(w * h).fill(250)
  const rect = (x: number, y: number, rw: number, rh: number, value = 20) => {
    for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) gray[j * w + i] = value
  }
  return { gray, rect, w, h }
}

/** 8 × 6 m flat: outer walls 300, one inner wall 100 with a door, a window in the top wall. */
function flat() {
  const c = canvas(1000, 800)
  const { rect } = c
  rect(100, 100, 800, 30)
  rect(100, 670, 800, 30)
  rect(100, 100, 30, 600)
  rect(870, 100, 30, 600)
  rect(500, 130, 10, 540)
  // Door in the inner wall, with its leaf drawn as a thin line.
  rect(495, 300, 20, 90, 250)
  rect(510, 300, 88, 2)
  // Window in the top wall: three thin lines.
  rect(200, 100, 160, 30, 250)
  for (const y of [100, 114, 128]) rect(200, y, 160, 2)
  // Furniture and lettering.
  for (const [x, y, w, h] of [
    [150, 450, 200, 2],
    [150, 600, 200, 2],
    [150, 450, 2, 150],
    [350, 450, 2, 152],
    [600, 500, 4, 14],
    [610, 500, 4, 14],
    [604, 506, 6, 3],
  ] as const)
    rect(x, y, w, h)
  return c
}

describe('plan tracing', () => {
  test('finds the walls, the door and the window of a drawn flat', () => {
    const { gray, w, h } = flat()
    const walls = tracePlan(gray, w, h, MPP)
    expect(walls).toHaveLength(5)
    const at = (x0: number, y0: number, x1: number, y1: number) =>
      walls.find(
        (wall) =>
          Math.abs(wall.start[0] - x0) < 0.02 &&
          Math.abs(wall.start[1] - y0) < 0.02 &&
          Math.abs(wall.end[0] - x1) < 0.02 &&
          Math.abs(wall.end[1] - y1) < 0.02,
      )
    const top = at(1.15, 1.15, 8.85, 1.15)!
    expect(top.thickness).toBeCloseTo(0.3, 2)
    expect(top.openings).toHaveLength(1)
    expect(top.openings[0]!.kind).toBe('window')
    expect(top.openings[0]!.width).toBeCloseTo(1.6, 1)
    expect(top.openings[0]!.at).toBeCloseTo(2.8 - 1.15, 1)
    expect(at(1.15, 6.85, 8.85, 6.85)!.openings).toEqual([])
    expect(at(1.15, 1.15, 1.15, 6.85)).toBeDefined()
    expect(at(8.85, 1.15, 8.85, 6.85)).toBeDefined()
    const inner = at(5.05, 1.15, 5.05, 6.85)!
    expect(inner.thickness).toBeCloseTo(0.1, 2)
    expect(inner.openings.map((o) => o.kind)).toEqual(['door'])
    expect(inner.openings[0]!.width).toBeCloseTo(0.9, 1)
  })

  test('grey walls, noise and a tint do not matter', () => {
    const { gray, w, h } = flat()
    let seed = 7
    for (let i = 0; i < gray.length; i++) {
      seed = (seed * 1103515245 + 12345) % 2147483648
      gray[i] = Math.min(255, Math.round((gray[i]! < 128 ? 90 : 225) + (seed % 17) - 8))
    }
    expect(darkThreshold(gray)).toBeGreaterThan(95)
    expect(tracePlan(gray, w, h, MPP)).toHaveLength(5)
  })

  test('two rooms either side of a passage stay two walls', () => {
    const { gray, rect, w, h } = canvas(1000, 400)
    rect(100, 100, 300, 12)
    rect(560, 100, 300, 12)
    expect(tracePlan(gray, w, h, MPP)).toHaveLength(2)
  })

  test('an empty sheet, a black sheet and thin lines have no walls', () => {
    const empty = canvas(300, 300)
    expect(tracePlan(empty.gray, 300, 300, MPP)).toEqual([])
    expect(tracePlan(new Uint8Array(300 * 300).fill(0), 300, 300, MPP)).toEqual([])
    for (let i = 0; i < 20; i++) empty.rect(10, 10 + i * 14, 280, 3)
    expect(tracePlan(empty.gray, 300, 300, MPP)).toEqual([])
  })
})
