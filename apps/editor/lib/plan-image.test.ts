import { describe, expect, test } from 'bun:test'
import { tracedNodes } from './plan-image'

describe('traced plan on the floor', () => {
  // 10 m wide at scale 1: 500 px across is 20 mm a pixel.
  const width = 500
  const height = 400
  const gray = new Uint8Array(width * height).fill(255)
  for (let y = 195; y < 205; y++) for (let x = 50; x < 450; x++) gray[y * width + x] = 0
  const plan = { gray, width, height }

  test('stands where the picture lies', () => {
    const guide = { position: [5, 0, 4], rotation: [0, 0, 0], scale: 1 } as const
    const { walls, openings } = tracedNodes(guide as never, plan, 2.7, 0)
    expect(openings).toEqual([])
    expect(walls).toHaveLength(1)
    expect(walls[0]).toMatchObject({ start: [1, 4], end: [9, 4], thickness: 0.2, height: 2.7 })
  })

  test('follows the scale and a turned picture', () => {
    const guide = { position: [0, 0, 0], rotation: [0, Math.PI / 2, 0], scale: 2 } as const
    const [wall] = tracedNodes(guide as never, plan, 2.7, 0).walls
    expect(wall!.start[0]).toBeCloseTo(0, 6)
    expect(Math.abs(wall!.start[1])).toBeCloseTo(8, 6)
    expect(Math.abs(wall!.end[1])).toBeCloseTo(8, 6)
    expect(wall!.thickness).toBeCloseTo(0.4, 6)
  })
})

describe('a room photographed off a plan', () => {
  // 20 mm a pixel. A room 6 m by 4.2 m in bars 0.2 m thick; the top wall is drawn in two parts
  // with a window's 1.6 m between them, and a thin line divides the room from wall to wall.
  const width = 500
  const height = 400
  const gray = new Uint8Array(width * height).fill(255)
  const bar = (x0: number, y0: number, x1: number, y1: number, level = 0) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) gray[y * width + x] = level
  }
  bar(100, 100, 210, 110)
  bar(290, 100, 400, 110)
  bar(100, 300, 400, 310)
  bar(100, 100, 110, 310)
  bar(390, 100, 400, 310)
  bar(330, 110, 332, 300)
  const guide = { position: [5, 0, 4], rotation: [0, 0, 0], scale: 1 } as const

  test('the wall with a window in it is one wall, and the thin partition is a wall too', () => {
    const { walls, openings } = tracedNodes(guide as never, { gray, width, height }, 2.7, 0)
    expect(walls).toHaveLength(5)
    const top = walls.find((wall) => wall.start[1] === wall.end[1] && wall.start[1] < 3)!
    // From the middle of one side wall to the middle of the other.
    expect(Math.abs(top.end[0] - top.start[0])).toBeCloseTo(5.8, 1)
    expect(openings).toHaveLength(1)
    expect(openings[0]!.kind).toBe('window')
    expect(openings[0]!.width).toBeCloseTo(1.6, 1)
    const partition = walls.find((wall) => wall.thickness < 0.15)!
    expect(partition.start[0]).toBeCloseTo(6.62, 1)
    // From the middle of the top wall to the middle of the bottom one, not to their far faces.
    expect(Math.abs(partition.end[1] - partition.start[1])).toBeCloseTo(4, 1)
  })

  test('the shade moves what counts as drawn', () => {
    // The same partition in grey: drawn as the reader takes it, paper once the person asks for
    // only the darkest lines.
    const pale = gray.slice()
    for (let y = 110; y < 300; y++) for (let x = 330; x < 332; x++) pale[y * width + x] = 110
    const plan = { gray: pale, width, height }
    expect(tracedNodes(guide as never, plan, 2.7, 0).walls).toHaveLength(5)
    expect(tracedNodes(guide as never, plan, 2.7, -80).walls).toHaveLength(4)
  })
})
