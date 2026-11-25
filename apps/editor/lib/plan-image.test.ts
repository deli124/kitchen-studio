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
