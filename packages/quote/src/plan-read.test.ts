import { describe, expect, test } from 'bun:test'
import {
  onLight,
  readingTrouble,
  readPlan,
  thinLines,
  withoutPatterns,
  withoutWords,
} from './plan-read'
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

describe('the words of a plan taken out before its walls are read', () => {
  /** A word's box as the reader gives it: in parts of the picture's width and height. */
  const word = (x0: number, y0: number, x1: number, y1: number) => ({
    text: 'Кухня',
    x: x0 / SCALE / W,
    y: y0 / SCALE / H,
    w: (x1 - x0) / SCALE / W,
    h: (y1 - y0) / SCALE / H,
  })
  /** Letters drawn as bold bars, long enough to be read as bits of wall: a big watermark. */
  const letters = (gray: Uint8Array, x0: number, y0: number) => {
    for (let i = 0; i < 4; i++) box(gray, x0 + i * 0.7, y0, x0 + i * 0.7 + 0.08, y0 + 0.6)
    box(gray, x0, y0 + 0.52, x0 + 2.6, y0 + 0.6)
  }

  test('a name across the room does not cut it in two; the walls it is set over stay', () => {
    const gray = sheet()
    thickRoom(gray)
    // Bold letters across the room, from the left wall to the right one, as a watermark is laid.
    box(gray, 2.2, 3.8, 8, 3.88)
    letters(gray, 3, 3.3)
    expect(rooms(gray).length).toBeGreaterThan(1)
    // The reader's box takes in the left wall and the right one: they run on out of it and stay.
    const clean = withoutWords(gray, W, H, [word(1.9, 3.2, 8.4, 3.95)])
    const found = rooms(clean)
    expect(found).toHaveLength(1)
    expect(found[0]!.area).toBeGreaterThan(22)
  })

  test('a piece of filled wall the reader took for a word is kept', () => {
    const gray = sheet()
    thickRoom(gray)
    // A partition from the top wall down to 4.5 m, its lower end in a box the reader made.
    box(gray, 5, 2.2, 5.2, 4.5)
    const clean = withoutWords(gray, W, H, [word(4.7, 4, 5.5, 4.6)])
    expect(clean[Math.round(4.3 / SCALE) * W + Math.round(5.1 / SCALE)]).toBe(0)
    // And the letters of a real word in a box beside it are gone.
    letters(gray, 3, 5)
    const lettered = withoutWords(gray, W, H, [word(2.9, 4.9, 5.7, 5.7)])
    expect(lettered[Math.round(5.3 / SCALE) * W + Math.round(3.04 / SCALE)]).toBe(255)
  })
})

describe('furniture drawn from a wall into the room', () => {
  test('an edge from the wall out into the room is not a wall; a partition by a door is', () => {
    const gray = sheet()
    thickRoom(gray)
    // A wardrobe's side drawn as two lines, from the top wall 2 m into the room, ending in the open.
    box(gray, 4, 2.2, 4.02, 4.2)
    box(gray, 4.12, 2.2, 4.14, 4.2)
    const inRoom = readPlan(gray, W, H, SCALE).filter(
      (wall) =>
        Math.abs(wall.start[0] - wall.end[0]) < 0.01 && wall.start[0] > 3.5 && wall.start[0] < 4.5,
    )
    expect(inRoom).toHaveLength(0)
    // A partition from the bottom wall up, stopping a door's width short of the top one: it stays.
    const parted = sheet()
    thickRoom(parted)
    box(parted, 5, 3.1, 5.02, 6)
    box(parted, 5.12, 3.1, 5.14, 6)
    expect(
      readPlan(parted, W, H, SCALE).some(
        (wall) =>
          Math.abs(wall.start[0] - wall.end[0]) < 0.01 && Math.abs(wall.start[0] - 5.07) < 0.06,
      ),
    ).toBe(true)
  })
})

describe('a reading too poor to build from', () => {
  const wall = (x0: number, y0: number, x1: number, y1: number) => ({
    start: [x0, y0] as [number, number],
    end: [x1, y1] as [number, number],
    thickness: 0.2,
    openings: [],
  })
  // A flat of two rooms: an outline and a partition meeting it in T's.
  const flat = [
    wall(0, 0, 8, 0),
    wall(8, 0, 8, 5),
    wall(8, 5, 0, 5),
    wall(0, 5, 0, 0),
    wall(4, 0, 4, 5),
  ]

  test("a flat whose walls meet at corners and in T's is read", () => {
    expect(readingTrouble(flat)).toBeNull()
  })

  test('almost no walls is too few', () => {
    expect(readingTrouble([])).toBe('few')
    expect(readingTrouble(flat.slice(0, 2))).toBe('few')
    // Three or four walls are built: a one-room rectangle, or one with a side left open.
    expect(readingTrouble(flat.slice(0, 3))).toBeNull()
    expect(readingTrouble(flat.slice(0, 4))).toBeNull()
  })

  test('a floor pattern read as walls crossing all over is a tangle', () => {
    const grid = [
      ...[1, 2, 3, 4].map((y) => wall(0.5, y, 7.5, y)),
      ...[1, 2, 3, 5, 6].map((x) => wall(x, 0.5, x, 4.5)),
    ]
    expect(readingTrouble([...flat, ...grid])).toBe('tangled')
    // A few crossings (a column drawn through, a wardrobe's X) are not.
    expect(readingTrouble([...flat, wall(1, 2, 3, 2), wall(2, 1, 2, 3)])).toBeNull()
  })
})

describe("a floor's pattern drawn in thin lines", () => {
  test('boards side by side, evenly spaced, are taken out; a hollow wall and a lone line stay', () => {
    const boards = Array.from({ length: 10 }, (_, i) => ({ at: 2 + i * 0.12, from: 1, to: 4 }))
    const wall = [
      { at: 0.5, from: 0, to: 6 },
      { at: 0.65, from: 0, to: 6 },
    ]
    const lone = { at: 5, from: 1, to: 4 }
    const { along, across } = withoutPatterns({ along: [...boards, ...wall, lone], across: [] })
    expect(along).toEqual([...wall, lone])
    expect(across).toEqual([])
  })

  test('lines spaced unevenly (a kitchen run, a wardrobe) are not a pattern', () => {
    const runs = [0, 0.05, 0.6, 0.65, 0.7, 1.3, 1.32].map((at) => ({ at, from: 0, to: 3 }))
    expect(withoutPatterns({ along: runs, across: [] }).along).toEqual(runs)
  })
})
