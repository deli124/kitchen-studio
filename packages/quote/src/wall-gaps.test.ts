import { describe, expect, test } from 'bun:test'
import {
  crossesWall,
  type Footprint,
  outsideRooms,
  type PlanRoom,
  type PlanWall,
  wallGaps,
  wallSnap,
} from './wall-gaps'

// A 4 × 3 m room, walls 0.2 m thick drawn on their centre lines: inside faces at x = 0.1 and 3.9,
// z = 0.1 and 2.9.
const ROOM: PlanWall[] = [
  { start: [0, 0], end: [4, 0], thickness: 0.2 },
  { start: [4, 0], end: [4, 3], thickness: 0.2 },
  { start: [4, 3], end: [0, 3], thickness: 0.2 },
  { start: [0, 3], end: [0, 0], thickness: 0.2 },
]
const sofa = (x: number, z: number, rotationY = 0): Footprint => ({
  x,
  z,
  width: 2,
  depth: 0.9,
  rotationY,
})
const gapOf = (f: Footprint, side: string) => wallGaps(f, ROOM).find((g) => g.side === side)?.gap

describe('wallGaps', () => {
  test('each side reports how far the wall it faces is, in metres', () => {
    const f = sofa(2, 1.5)
    expect(gapOf(f, 'back')).toBeCloseTo(1.5 - 0.45 - 0.1)
    expect(gapOf(f, 'front')).toBeCloseTo(2.9 - 1.5 - 0.45)
    expect(gapOf(f, 'left')).toBeCloseTo(2 - 1 - 0.1)
    expect(gapOf(f, 'right')).toBeCloseTo(3.9 - 3)
    expect(wallGaps(f, ROOM).every((g) => g.parallel)).toBe(true)
  })

  test('turned a quarter, the sides swap walls and the numbers follow', () => {
    const f = sofa(2, 1.5, Math.PI / 2)
    // Width now runs along z, depth along x.
    expect(gapOf(f, 'left')).toBeCloseTo(1.5 - 1 - 0.1)
    expect(gapOf(f, 'back')! + gapOf(f, 'front')!).toBeCloseTo(3.8 - 0.9)
  })

  test('a side pushed into the wall has a negative gap', () => {
    expect(gapOf(sofa(2, 0.5), 'back')).toBeCloseTo(0.5 - 0.45 - 0.1)
  })

  test('a thin wall the body sits to one side of is measured to its face, not its line', () => {
    const wall: PlanWall = { start: [0, 0], end: [4, 0], thickness: 0.2, justification: 'a' }
    // Face a is the left of start→end, which is +z here: the face is at z = 0.2.
    const gap = wallGaps(sofa(2, 1), [wall]).find((g) => g.side === 'back')?.gap
    expect(gap).toBeCloseTo(1 - 0.45 - 0.2)
  })
})

describe('wallSnap', () => {
  test('a side close to a wall is pulled onto it', () => {
    const [dx, dz] = wallSnap(sofa(2, 0.6), ROOM)!
    expect(dx).toBeCloseTo(0)
    expect(dz).toBeCloseTo(-(0.6 - 0.45 - 0.1))
    expect(gapOf(sofa(2 + dx, 0.6 + dz), 'back')).toBeCloseTo(0)
  })

  test('near two walls it settles into the corner', () => {
    const [dx, dz] = wallSnap(sofa(1.15, 0.6), ROOM)!
    expect(1.15 + dx - 1).toBeCloseTo(0.1)
    expect(0.6 + dz - 0.45).toBeCloseTo(0.1)
  })

  test('a side slightly in the wall is pushed back out', () => {
    const [, dz] = wallSnap(sofa(2, 0.5), ROOM)!
    expect(0.5 + dz - 0.45).toBeCloseTo(0.1)
  })

  test('nothing within reach, nothing to do', () => {
    expect(wallSnap(sofa(2, 1.5), ROOM)).toBeNull()
  })

  test('a wall at an angle to the sofa does not pull it', () => {
    const slanted: PlanWall[] = [{ start: [0, 0], end: [4, 1], thickness: 0.1 }]
    expect(wallSnap(sofa(2, 1.1), slanted)).toBeNull()
  })
})

describe('crossesWall', () => {
  test('flat against a face is allowed, a centimetre into it is not', () => {
    expect(crossesWall(sofa(2, 0.55), ROOM)).toBe(false)
    expect(crossesWall(sofa(2, 0.54), ROOM)).toBe(true)
  })

  test('the middle of the room is clear, through the wall is not', () => {
    expect(crossesWall(sofa(2, 1.5), ROOM)).toBe(false)
    expect(crossesWall(sofa(2, 0), ROOM)).toBe(true)
  })

  test('turned 45° the corners count, not just the sides', () => {
    // Half the diagonal of 2 × 0.9 turned 45° reaches about 1.03 m in z from the centre.
    expect(crossesWall(sofa(2, 1.1, Math.PI / 4), ROOM)).toBe(true)
    expect(crossesWall(sofa(2, 1.5, Math.PI / 4), ROOM)).toBe(false)
  })

  test('curved walls are not judged here', () => {
    expect(crossesWall(sofa(2, 0), [{ ...ROOM[0]!, curveOffset: 0.5 }])).toBe(false)
  })
})

describe('outsideRooms', () => {
  // Two rooms side by side on the walls' centre lines, the second with a hole (a shaft) in it.
  const rooms: PlanRoom[] = [
    {
      polygon: [
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 3],
      ],
    },
    {
      polygon: [
        [4, 0],
        [8, 0],
        [8, 3],
        [4, 3],
      ],
      holes: [
        [
          [6, 1],
          [7, 1],
          [7, 2],
          [6, 2],
        ],
      ],
    },
  ]
  test('inside a room, or across two of them, is in', () => {
    expect(outsideRooms(sofa(2, 1.5), rooms)).toBe(false)
    expect(outsideRooms(sofa(4, 1.5), rooms)).toBe(false)
  })
  test('past the outer wall, or in a hole, is out', () => {
    expect(outsideRooms(sofa(2, -1), rooms)).toBe(true)
    expect(outsideRooms(sofa(2, 2.9), rooms)).toBe(true)
    expect(outsideRooms(sofa(6.5, 1.5), rooms)).toBe(true)
  })
  test('with no rooms yet, nothing is out', () => {
    expect(outsideRooms(sofa(2, -5), [])).toBe(false)
  })
})
