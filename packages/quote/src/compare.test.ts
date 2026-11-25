import { expect, test } from 'bun:test'
import { compare, compareKey } from './compare'
import { buildKitchen, DEFAULT_BRIEF } from './layout'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'

const quote = buildQuote(buildKitchen(DEFAULT_BRIEF), SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
const hinge = quote.lines.find((l) => l.key === 'hinge')!

test('nothing filled in says nothing', () => {
  const result = compare(quote, {})
  expect([result.filled, result.meanError, result.worst, result.total.off]).toEqual([
    0,
    null,
    null,
    null,
  ])
  expect(new Set(result.rows.map((r) => r.key)).size).toBe(result.rows.length)
  expect(result.rows.some((r) => r.line.unit === 'percent')).toBe(false)
})

test('signs, the mean and the worst line', () => {
  const edge = quote.lines.find((l) => l.key === 'edge')!
  const result = compare(quote, {
    [compareKey(hinge)]: hinge.qty * 2,
    [compareKey(edge)]: edge.qty / 1.1,
    total: quote.total,
  })
  expect(result.rows.find((r) => r.key === 'hinge')!.off).toBeCloseTo(-50, 6)
  expect(result.rows.find((r) => r.key === 'edge')!.off).toBeCloseTo(10, 6)
  expect(result.meanError).toBeCloseTo(30, 6)
  expect(result.worst!.key).toBe('hinge')
  expect(result.total.off).toBe(0)
})
