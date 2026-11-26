import { describe, expect, test } from 'bun:test'
import { DEFAULT_TILING, layTiles } from './tiling'

const area = (points: [number, number][]) =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!
      return sum + x * ny - nx * y
    }, 0),
  ) / 2

describe('laying a floor', () => {
  test('a room that is a whole number of tiles takes exactly that many', () => {
    const laid = layTiles([0, 0], [3000, 2400], { ...DEFAULT_TILING, joint: 0 })!
    expect([laid.whole, laid.cut, laid.pieces]).toEqual([20, 0, 20])
  })

  test('cut rows at the walls are counted, and two halves come out of one tile', () => {
    // 3.3 m wide: five whole tiles and a half one in each of four rows.
    const laid = layTiles([0, 0], [3300, 2400], { ...DEFAULT_TILING, joint: 0 })!
    expect([laid.whole, laid.cut]).toEqual([20, 4])
    expect(laid.pieces).toBe(22)
    // 3.4 m: the cut pieces are 400 wide, and two of them are more than one tile.
    expect(layTiles([0, 0], [3400, 2400], { ...DEFAULT_TILING, joint: 0 })!.pieces).toBe(24)
  })

  test('every pattern covers the whole floor, joints aside', () => {
    for (const pattern of ['straight', 'brick', 'third', 'diagonal'] as const)
      for (const start of ['corner', 'centre'] as const) {
        const laid = layTiles([500, 200], [4130, 3070], {
          ...DEFAULT_TILING,
          pattern,
          start,
          width: 600,
          height: 300,
        })!
        const covered = laid.tiles.reduce((sum, tile) => sum + area(tile.corners), 0)
        const floor = 3630 * 2870
        expect(covered).toBeGreaterThan(floor * 0.97)
        expect(covered).toBeLessThanOrEqual(floor + 1)
        expect(laid.pieces).toBeGreaterThanOrEqual(Math.ceil(covered / (600 * 300)))
        expect(laid.pieces).toBeLessThanOrEqual(laid.whole + laid.cut)
        for (const tile of laid.tiles)
          for (const [x, y] of tile.corners) {
            expect(x).toBeGreaterThanOrEqual(500 - 0.001)
            expect(x).toBeLessThanOrEqual(4130 + 0.001)
            expect(y).toBeGreaterThanOrEqual(200 - 0.001)
            expect(y).toBeLessThanOrEqual(3070 + 0.001)
          }
      }
  })

  test('from the middle the cuts at opposite walls match', () => {
    const laid = layTiles([0, 0], [3300, 2400], { ...DEFAULT_TILING, joint: 0, start: 'centre' })!
    const xs = laid.tiles
      .filter((tile) => !tile.whole)
      .map((tile) => {
        const all = tile.corners.map((p) => p[0])
        return Math.round(Math.max(...all) - Math.min(...all))
      })
    expect(new Set(xs)).toEqual(new Set([450]))
  })

  test('turned tiles cost more of them, and a brick bond shifts every other row', () => {
    const room: [[number, number], [number, number]] = [
      [0, 0],
      [3600, 3000],
    ]
    const straight = layTiles(...room, DEFAULT_TILING)!
    const diagonal = layTiles(...room, { ...DEFAULT_TILING, pattern: 'diagonal' })!
    expect(diagonal.pieces).toBeGreaterThan(straight.pieces)
    const brick = layTiles(...room, { ...DEFAULT_TILING, pattern: 'brick', joint: 0 })!
    const starts = (y: number) =>
      brick.tiles
        .filter((t) => Math.min(...t.corners.map((p) => p[1])) === y)
        .map((t) => Math.min(...t.corners.map((p) => p[0])))
    expect(starts(0)).toContain(600)
    expect(starts(600)).toContain(300)
  })

  test('a mosaic is not drawn piece by piece', () => {
    expect(layTiles([0, 0], [6000, 5000], { ...DEFAULT_TILING, width: 25, height: 25 })).toBeNull()
  })
})
