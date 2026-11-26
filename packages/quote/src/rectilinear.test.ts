import { describe, expect, test } from 'bun:test'
import {
  isRectilinear,
  largestInside,
  openStretches,
  outlineArea,
  unionOutline,
} from './rectilinear'

const L: [number, number][] = [
  [0, 0],
  [7, 0],
  [7, 3.6],
  [3, 3.6],
  [3, 6],
  [0, 6],
]

describe('rooms that are not rectangles', () => {
  test('rectangles taken together have one outline, walked once round', () => {
    expect(unionOutline([{ x0: 0, z0: 0, x1: 4, z1: 3 }])).toEqual([
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ])
    // An L from two rectangles that overlap by half a wall, as the room finder hands them over.
    const outline = unionOutline([
      { x0: 0, z0: 0, x1: 7, z1: 3.6 },
      { x0: 0, z0: 3.5, x1: 3, z1: 6 },
    ])!
    expect(outline).toEqual([
      [0, 0],
      [7, 0],
      [7, 3.6],
      [3, 3.6],
      [3, 6],
      [0, 6],
    ])
    expect(outlineArea(outline)).toBeCloseTo(7 * 3.6 + 3 * 2.4, 6)
    // Sides a few centimetres apart are one side, so the outline has no step in it.
    expect(
      unionOutline([
        { x0: 0, z0: 0, x1: 7, z1: 3.6 },
        { x0: 0.03, z0: 3.6, x1: 3, z1: 6 },
      ]),
    ).toHaveLength(6)
    // A T has eight corners.
    expect(
      unionOutline([
        { x0: 0, z0: 0, x1: 6, z1: 2 },
        { x0: 2, z0: 2, x1: 4, z1: 5 },
      ]),
    ).toHaveLength(8)
  })

  test('rectangles apart, touching at a corner or round a hole have no one outline', () => {
    expect(
      unionOutline([
        { x0: 0, z0: 0, x1: 2, z1: 2 },
        { x0: 3, z0: 0, x1: 5, z1: 2 },
      ]),
    ).toBeNull()
    expect(
      unionOutline([
        { x0: 0, z0: 0, x1: 2, z1: 2 },
        { x0: 2, z0: 2, x1: 4, z1: 4 },
      ]),
    ).toBeNull()
    expect(
      unionOutline([
        { x0: 0, z0: 0, x1: 6, z1: 1 },
        { x0: 0, z0: 4, x1: 6, z1: 5 },
        { x0: 0, z0: 0, x1: 1, z1: 5 },
        { x0: 5, z0: 0, x1: 6, z1: 5 },
      ]),
    ).toBeNull()
    expect(unionOutline([])).toBeNull()
  })

  test('the largest rectangle inside an L is its larger arm', () => {
    expect(largestInside(L)).toEqual({ x0: 0, z0: 0, x1: 7, z1: 3.6 })
    // Walked the other way round, and begun elsewhere, it is the same rectangle.
    expect(largestInside([...L.slice(2), ...L.slice(0, 2)].reverse())).toEqual({
      x0: 0,
      z0: 0,
      x1: 7,
      z1: 3.6,
    })
    // A rectangle with a point in the middle of a side holds itself.
    expect(
      largestInside([
        [0, 0],
        [2, 0],
        [4, 0],
        [4, 3],
        [0, 3],
      ]),
    ).toEqual({ x0: 0, z0: 0, x1: 4, z1: 3 })
    // A corner taken out for a shaft: the room less the strip the shaft stands in.
    expect(
      largestInside([
        [0, 0],
        [5, 0],
        [5, 4],
        [0.6, 4],
        [0.6, 3.4],
        [0, 3.4],
      ]),
    ).toEqual({ x0: 0.6, z0: 0, x1: 5, z1: 4 })
    // Of two as large, the squarer.
    expect(
      largestInside([
        [0, 0],
        [8, 0],
        [8, 2],
        [4, 2],
        [4, 4],
        [0, 4],
      ]),
    ).toEqual({ x0: 0, z0: 0, x1: 4, z1: 4 })
  })

  test('an outline with a slanting side has none', () => {
    const slanted: [number, number][] = [
      [0, 0],
      [4, 0],
      [5, 3],
      [0, 3],
    ]
    expect(isRectilinear(slanted)).toBe(false)
    expect(largestInside(slanted)).toBeNull()
    expect(isRectilinear(L)).toBe(true)
  })

  test('where a side of the rectangle is open to the rest of the room', () => {
    // The larger arm of the L: its far side is wall from x = 3 on and open before that.
    expect(openStretches(L, 0, 3.6, 0, 7)).toEqual([[0, 3]])
    expect(openStretches(L, 0, 0, 0, 7)).toEqual([])
    expect(openStretches(L, 1, 0, 0, 3.6)).toEqual([])
    expect(openStretches(L, 1, 7, 0, 3.6)).toEqual([])
    // The other arm, taken as the rectangle: open along its whole near side.
    expect(openStretches(L, 1, 3, 0, 6)).toEqual([[0, 3.6]])
  })
})
