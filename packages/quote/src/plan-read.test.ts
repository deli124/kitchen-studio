import { describe, expect, test } from 'bun:test'
import { onLight, readPlan, thinLines } from './plan-read'
import { bridgeGaps, findRooms } from './room-finder'

// A drawing on a sheet 12 by 9 metres at a centimetre to the dot: what a picture of a plan is.
const SCALE = 0.01
const [W, H] = [1200, 900]
const sheet = (ground = 255) => new Uint8Array(W * H).fill(ground)
const box = (gray: Uint8Array, x0: number, y0: number, x1: number, y1: number, ink = 0) => {
  for (let y = Math.round(y0 / SCALE); y < Math.round(y1 / SCALE); y++)
    gray.fill(ink, y * W + Math.round(x0 / SCALE), y * W + Math.round(x1 / SCALE))
}
/** A room 6 by 4 metres with walls 0.2 thick, its top left corner at 2, 2. */
const thickRoom = (gray: Uint8Array, ink = 0) => {
  box(gray, 2, 2, 8.2, 2.2, ink)
  box(gray, 2, 6, 8.2, 6.2, ink)
  box(gray, 2, 2, 2.2, 6.2, ink)
  box(gray, 8, 2, 8.2, 6.2, ink)
}
const rooms = (gray: Uint8Array) => findRooms(bridgeGaps(readPlan(gray, W, H, SCALE)), 0.05, 0.15)

describe('reading a plan as developers draw them', () => {
  test('a partition drawn as one thin line divides the room', () => {
    const gray = sheet()
    thickRoom(gray)
    expect(rooms(gray)).toHaveLength(1)
    box(gray, 5, 2.2, 5.02, 6)
    const found = rooms(gray)
    expect(found).toHaveLength(2)
    for (const room of found) expect(room.area).toBeGreaterThan(9)
  })

  test('a table drawn in thin lines in the middle of the room is not a wall', () => {
    const gray = sheet()
    thickRoom(gray)
    // Its four edges, 1.6 by 0.9, touching nothing.
    box(gray, 4, 3.5, 5.6, 3.52)
    box(gray, 4, 4.4, 5.6, 4.42)
    box(gray, 4, 3.5, 4.02, 4.42)
    box(gray, 5.6, 3.5, 5.62, 4.42)
    expect(readPlan(gray, W, H, SCALE)).toHaveLength(4)
    expect(rooms(gray)).toHaveLength(1)
  })

  test('walls drawn hollow, as two thin lines each, are walls', () => {
    const gray = sheet()
    const line = 0.02
    // The same room, every wall an outline: outer and inner rectangle.
    for (const [x0, y0, x1, y1] of [
      [2, 2, 8.2, 6.2],
      [2.2, 2.2, 8, 6],
    ] as const) {
      box(gray, x0, y0, x1, y0 + line)
      box(gray, x0, y1 - line, x1, y1)
      box(gray, x0, y0, x0 + line, y1)
      box(gray, x1 - line, y0, x1, y1)
    }
    const walls = readPlan(gray, W, H, SCALE)
    expect(walls.length).toBeGreaterThanOrEqual(4)
    for (const wall of walls) expect(wall.thickness).toBeCloseTo(0.2, 1)
    const found = rooms(gray)
    expect(found).toHaveLength(1)
    expect(found[0]!.area).toBeCloseTo(5.8 * 3.8, 0)
  })

  test('a hollow wall is one wall: not its faces, nor a dimension line, worktop or terrace beside it', () => {
    const gray = sheet()
    const line = 0.02
    const outline = (x0: number, y0: number, x1: number, y1: number) => {
      box(gray, x0, y0, x1, y0 + line)
      box(gray, x0, y1 - line, x1, y1)
      box(gray, x0, y0, x0 + line, y1)
      box(gray, x1 - line, y0, x1, y1)
    }
    // Walls 0.4 thick, as a house's outer walls are drawn.
    outline(2, 2, 8.4, 6.4)
    outline(2.4, 2.4, 8, 6)
    // A dimension line 0.6 outside the top wall, longer than it, with its ticks.
    box(gray, 1.6, 1.4, 8.8, 1.4 + line)
    for (const x of [2, 8.4]) box(gray, x, 1.25, x + line, 1.6)
    // The front of a worktop 0.6 into the room, from wall to wall.
    box(gray, 2.4, 3, 8, 3 + line)
    // A terrace drawn hugging the bottom wall's outer face.
    box(gray, 3, 6.44, 7, 6.44 + line)
    const walls = readPlan(gray, W, H, SCALE)
    expect(walls).toHaveLength(4)
    for (const wall of walls) expect(wall.thickness).toBeCloseTo(0.4, 1)
    const found = rooms(gray)
    expect(found).toHaveLength(1)
    // Inside the walls' faces: 5.6 by 3.6, less what the grid the rooms are found on rounds off.
    expect(found[0]!.area).toBeGreaterThan(5.6 * 3.6 * 0.9)
    expect(found[0]!.area).toBeLessThan(5.6 * 3.6 * 1.05)
  })

  test('light lines on a dark ground are read the same', () => {
    const gray = sheet(30)
    thickRoom(gray, 235)
    box(gray, 5, 2.2, 5.02, 6, 235)
    expect(onLight(gray)[0]).toBe(225)
    expect(rooms(gray)).toHaveLength(2)
    // A light sheet comes back as it is.
    const plain = sheet()
    expect(onLight(plain)).toBe(plain)
  })

  test('a filled wall is not taken for thin lines, and short strokes are not lines', () => {
    const gray = sheet()
    thickRoom(gray)
    box(gray, 3, 3, 3.3, 3.02)
    const dark = Uint8Array.from(gray, (g) => (g < 128 ? 1 : 0))
    const lines = thinLines(dark, W, H, SCALE)
    expect(lines.along).toEqual([])
    expect(lines.across).toEqual([])
  })
})
