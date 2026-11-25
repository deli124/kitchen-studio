import type { Quote, QuoteLine } from './quote'

export type CompareRow = {
  key: string
  line: QuoteLine
  estimate: number
  actual: number | null
  /** Per cent by which the estimate is above (+) or below (−) what it really took. */
  off: number | null
}

export type Comparison = {
  rows: CompareRow[]
  total: { estimate: number; actual: number | null; off: number | null }
  filled: number
  /** Mean size of the errors, whichever way they go. */
  meanError: number | null
  /** The line furthest from reality, when one is more than 5 % off. */
  worst: CompareRow | null
}

export const compareKey = (line: Pick<QuoteLine, 'key' | 'thickness'>) =>
  line.thickness ? `${line.key}.${line.thickness}` : line.key

/** A share of the whole says nothing about quantities, and is never counted at the workshop. */
const COUNTED = (line: QuoteLine) => line.unit !== 'percent'

const off = (estimate: number, actual: number | null) =>
  actual === null || actual === 0 ? null : ((estimate - actual) / actual) * 100

/** Sets the estimate beside what a finished kitchen really took. */
export function compare(quote: Quote, actual: Record<string, number>): Comparison {
  const value = (key: string) => (Object.hasOwn(actual, key) ? actual[key]! : null)
  const rows = quote.lines.filter(COUNTED).map((line): CompareRow => {
    const key = compareKey(line)
    const real = value(key)
    return { key, line, estimate: line.qty, actual: real, off: off(line.qty, real) }
  })
  const known = rows.filter((row) => row.off !== null)
  const worst = known.reduce<CompareRow | null>(
    (a, b) => (a === null || Math.abs(b.off!) > Math.abs(a.off!) ? b : a),
    null,
  )
  const paid = value('total')
  return {
    rows,
    total: { estimate: quote.total, actual: paid, off: off(quote.total, paid) },
    filled: known.length,
    meanError:
      known.length === 0
        ? null
        : known.reduce((sum, row) => sum + Math.abs(row.off!), 0) / known.length,
    worst: worst && Math.abs(worst.off!) > 5 ? worst : null,
  }
}
