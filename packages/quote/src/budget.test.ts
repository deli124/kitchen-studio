import { describe, expect, test } from 'bun:test'
import { type BudgetChoice, fitBudget } from './budget'
import { buildKitchen, DEFAULT_BRIEF } from './layout'
import { DEFAULT_PROJECT_OPTIONS, type ProjectOptions, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'

describe('what a budget buys', () => {
  const graph = buildKitchen(DEFAULT_BRIEF)
  const book = SAMPLE_PRICE_BOOK
  const options: ProjectOptions = { ...DEFAULT_PROJECT_OPTIONS, discountPercent: 3 }
  const current = buildQuote(graph, book, options)
  // Every set of materials there is, quoted in full: what the quick reckoning must agree with.
  const all = book.fronts.flatMap((front) =>
    book.worktops.flatMap((worktop) =>
      (['box', 'metal'] as const).map((drawerSystem) => {
        const choice: BudgetChoice = { frontId: front.id, worktopId: worktop.id, drawerSystem }
        return { choice, total: buildQuote(graph, book, { ...options, ...choice }).total }
      }),
    ),
  )
  const totals = all.map((one) => one.total).sort((a, b) => a - b)
  const [cheapest, dearest] = [totals[0]!, totals.at(-1)!]
  const fit = (budget: number, from = options, quote = current) =>
    fitBudget(graph, book, from, budget, quote)!

  test('is the dearest set of materials that stays within it', () => {
    expect(dearest).toBeGreaterThan(cheapest * 1.15)
    for (const share of [0.1, 0.35, 0.5, 0.8]) {
      const budget = Math.round(cheapest + (dearest - cheapest) * share)
      const best = Math.max(...totals.filter((total) => total <= budget))
      const found = fit(budget)
      expect(found.fits).toBe(true)
      expect(found.total).toBe(best)
      // The total shown is what that choice really comes to.
      expect(buildQuote(graph, book, { ...options, ...found.choice }).total).toBe(found.total)
    }
  })

  test('says what has to change, and nothing when the design is already the best for the money', () => {
    const top = fit(dearest * 2)
    expect(top.total).toBe(dearest)
    expect(top.current).toBe(current.total)
    expect(top.changes.length).toBeGreaterThan(0)
    const chosen = { ...options, ...top.choice }
    const again = fit(dearest * 2, chosen, buildQuote(graph, book, chosen))
    expect(again.changes).toEqual([])
    expect(again.total).toBe(dearest)
    const kept = fit(current.total)
    expect(kept.total).toBe(current.total)
    expect(kept.changes).toEqual([])
  })

  test('when nothing fits, shows the cheapest and that it does not', () => {
    const none = fit(Math.round(cheapest * 0.6))
    expect(none.fits).toBe(false)
    expect(none.total).toBe(cheapest)
    expect(fitBudget(graph, book, options, 0, current)).toBeNull()
  })

  test('a budget is kept with the project, and old projects have none', () => {
    expect(DEFAULT_PROJECT_OPTIONS.budget).toBe(0)
  })
})
