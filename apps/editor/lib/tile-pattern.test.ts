import { describe, expect, test } from 'bun:test'
import { TILE_PATTERNS } from '@kitchen/quote/tiling'
import { patternDraws, patternPlacement, patternRows } from './tile-pattern'

describe('a tile photo laid in a pattern', () => {
  test('a straight and a diagonal lay repeat the photo as it is, the diagonal turned', () => {
    expect(patternPlacement(600, 300, 'straight')).toEqual({
      repeatX: 1000 / 600,
      repeatY: 1000 / 300,
      rotation: 0,
    })
    expect(patternPlacement(600, 600, 'diagonal').rotation).toBeCloseTo(Math.PI / 4)
    expect(patternRows('straight')).toEqual([0])
  })

  test('a bond repeats over as many rows as it takes to come round', () => {
    expect(patternPlacement(600, 300, 'brick').repeatY).toBeCloseTo(1000 / 600)
    expect(patternPlacement(600, 300, 'third').repeatY).toBeCloseTo(1000 / 900)
    // The piece stays its own width in every pattern.
    for (const pattern of TILE_PATTERNS)
      expect(patternPlacement(600, 300, pattern).repeatX).toBeCloseTo(1000 / 600)
  })

  test('every row of the picture is covered from edge to edge', () => {
    for (const pattern of TILE_PATTERNS) {
      const rows = patternRows(pattern).length
      for (let row = 0; row < rows; row++) {
        const spans = patternDraws(pattern)
          .filter((one) => one.row === row)
          .map((one) => [one.x, one.x + 1] as const)
          .sort((a, b) => a[0] - b[0])
        expect(spans[0]![0]).toBeLessThanOrEqual(0)
        expect(spans.at(-1)![1]).toBeGreaterThanOrEqual(1)
        for (let i = 1; i < spans.length; i++) expect(spans[i]![0]).toBeCloseTo(spans[i - 1]![1])
      }
    }
  })
})
