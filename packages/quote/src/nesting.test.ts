import { describe, expect, test } from 'bun:test'
import { nestParts } from './nesting'
import type { NestedSheet, Part } from './types'

const part = (id: string, length: number, width: number, qty = 1): Part => ({
  id,
  moduleId: id,
  moduleLabel: id,
  kind: 'side',
  group: 'carcass',
  length,
  width,
  thickness: 16,
  qty,
  edgeLong: 0,
  edgeShort: 0,
})
const options = { sheet: { length: 2750, width: 1830 }, kerf: 4, trim: 10, grain: false }

function checkSheet(sheet: NestedSheet, kerf: number, trim: number) {
  for (const [i, a] of sheet.placed.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(trim)
    expect(a.y).toBeGreaterThanOrEqual(trim)
    expect(a.x + a.w).toBeLessThanOrEqual(sheet.spec.width - trim + 1e-9)
    expect(a.y + a.h).toBeLessThanOrEqual(sheet.spec.length - trim + 1e-9)
    for (const b of sheet.placed.slice(i + 1)) {
      const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
      const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
      expect(Math.max(gapX, gapY)).toBeGreaterThanOrEqual(kerf - 1e-6)
    }
  }
}

/** A layout is panel-saw friendly when it can be split again and again by edge-to-edge cuts. */
function isGuillotine(parts: { x: number; y: number; w: number; h: number }[]): boolean {
  if (parts.length <= 1) return true
  for (const [pos, size] of [
    ['x', 'w'],
    ['y', 'h'],
  ] as const) {
    for (const cut of new Set(parts.map((p) => p[pos] + p[size]))) {
      const before = parts.filter((p) => p[pos] + p[size] <= cut + 1e-6)
      const after = parts.filter((p) => p[pos] >= cut - 1e-6)
      if (before.length && after.length && before.length + after.length === parts.length)
        return isGuillotine(before) && isGuillotine(after)
    }
  }
  return false
}

describe('nesting', () => {
  test('keeps trim and kerf, never overlaps, and stays cuttable on a panel saw', () => {
    // Deterministic pseudo-random job lists.
    let seed = 7
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648
      return seed / 2147483648
    }
    for (let job = 0; job < 25; job++) {
      const parts = Array.from({ length: 30 }, (_, i) =>
        part(
          `p${i}`,
          Math.round(150 + rnd() * 1900),
          Math.round(60 + rnd() * 700),
          1 + Math.floor(rnd() * 3),
        ),
      )
      const result = nestParts(parts, options)
      const wanted = parts.reduce((sum, p) => sum + p.qty, 0)
      expect(
        result.sheets.reduce((sum, s) => sum + s.placed.length, 0) + result.unplaced.length,
      ).toBe(wanted)
      expect(result.unplaced).toEqual([])
      for (const sheet of result.sheets) {
        checkSheet(sheet, options.kerf, options.trim)
        expect(isGuillotine(sheet.placed)).toBe(true)
      }
    }
  })

  test('reports a part that cannot fit instead of dropping it', () => {
    const result = nestParts([part('huge', 2900, 600), part('ok', 700, 500)], options)
    expect(result.unplaced.map((p) => p.partId)).toEqual(['huge'])
    expect(result.sheets).toHaveLength(1)
  })

  test('does not turn parts when the board has grain', () => {
    const wide = part('wide', 1000, 2000)
    expect(nestParts([wide], options).unplaced).toEqual([])
    expect(nestParts([wide], { ...options, grain: true }).unplaced).toHaveLength(1)
  })

  test('four quarter sheets fit on one sheet', () => {
    const quarter = part('q', (2730 - 4) / 2, (1810 - 4) / 2, 4)
    expect(nestParts([quarter], options).sheets).toHaveLength(1)
  })
})
