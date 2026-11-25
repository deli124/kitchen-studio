import { expect, test } from 'bun:test'
import { contractClauses } from './contract'

const facts = {
  proposal: { version: 3, date: '01.12.2026' },
  total: 'T-1',
  prepay: 'P-1',
  rest: 'R-1',
  prepayPercent: 70,
  days: 31,
  warrantyMonths: 18,
}

test('every language has the same clauses and names every number', () => {
  const [first, ...others] = (['ru', 'kk', 'zh', 'en'] as const).map((lang) =>
    contractClauses(lang, facts),
  )
  for (const clauses of [first!, ...others]) {
    expect(clauses.map((c) => c.items.length)).toEqual(first!.map((c) => c.items.length))
    const text = JSON.stringify(clauses)
    for (const part of ['3', '01.12.2026', 'T-1', 'P-1', 'R-1', '70', '31', '18'])
      expect(text).toContain(part)
  }
})
