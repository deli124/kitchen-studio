import type { PriceBook, ProjectOptions } from './price-book'
import { buildQuote, type Quote } from './quote'
import { takeoff } from './takeoff'
import type { SceneGraphLike, Takeoff } from './types'
import type { SurfacePrice } from './work-keys'

// The customer names a sum; the shop's own price list says what the same design can be made of for
// it. Nothing is redrawn: only the fronts, the worktop and the drawers are chosen again.

export type BudgetChoice = Pick<ProjectOptions, 'drawerSystem'> & {
  frontId: string
  worktopId: string
}
export type BudgetChange = 'front' | 'worktop' | 'drawers'
export type BudgetFit = {
  budget: number
  /** What the design comes to as it is. */
  current: number
  /** The dearest set of materials that stays within the budget, or the cheapest when none does. */
  choice: BudgetChoice
  total: number
  fits: boolean
  /** What differs from the project's own choices; empty when it is already the best for the money. */
  changes: BudgetChange[]
}

const roundUp = (n: number, step: number) => Math.ceil(Number((n / step).toFixed(6))) * step

/**
 * The best the budget buys for this design. Every front with every worktop and both kinds of
 * drawers is far too many quotes to work out one by one, and there is no need: a quote moves in a
 * straight line with the price of the front and of the worktop. Three trial quotes give the slopes,
 * every combination is then reckoned from them, and the one picked is quoted in full, so the total
 * shown is the real one.
 */
export function fitBudget(
  graph: SceneGraphLike,
  book: PriceBook,
  options: ProjectOptions,
  budget: number,
  current: Quote,
  surfaces: readonly SurfacePrice[] = [],
): BudgetFit | null {
  if (!(budget > 0) || current.hasErrors) return null
  const front = book.fronts.find((f) => f.id === options.frontId) ?? book.fronts[0]!
  const worktop = book.worktops.find((w) => w.id === options.worktopId) ?? book.worktops[0]!
  const boards = new Map<ProjectOptions['drawerSystem'], Takeoff>([
    [options.drawerSystem, current.takeoff],
  ])
  const quoteOf = (choice: BudgetChoice): Quote => {
    let bom = boards.get(choice.drawerSystem)
    if (!bom) {
      bom = takeoff(graph, { drawerSystem: choice.drawerSystem })
      boards.set(choice.drawerSystem, bom)
    }
    return buildQuote(graph, book, { ...options, ...choice }, bom, surfaces)
  }
  const own: BudgetChoice = {
    frontId: front.id,
    worktopId: worktop.id,
    drawerSystem: options.drawerSystem,
  }

  // How much the sum before discount and tax moves for one unit of price, and for the other drawers.
  const slope = <M extends { id: string }>(
    list: readonly M[],
    mine: M,
    price: (m: M) => number,
    choose: (m: M) => BudgetChoice,
  ) => {
    const other = [...list]
      .filter((m) => price(m) !== price(mine))
      .sort((a, b) => Math.abs(price(b) - price(mine)) - Math.abs(price(a) - price(mine)))[0]
    return other
      ? (quoteOf(choose(other)).subtotal - current.subtotal) / (price(other) - price(mine))
      : 0
  }
  const perFront = slope(
    book.fronts,
    front,
    (f) => f.perM2,
    (f) => ({ ...own, frontId: f.id }),
  )
  const perWorktop = slope(
    book.worktops,
    worktop,
    (w) => w.perM,
    (w) => ({ ...own, worktopId: w.id }),
  )
  const otherDrawers = options.drawerSystem === 'metal' ? 'box' : 'metal'
  const forDrawers = quoteOf({ ...own, drawerSystem: otherDrawers }).subtotal - current.subtotal

  // A worktop too shallow for the deepest run would only trade one problem for another.
  const deepest = Math.max(0, ...current.takeoff.slabs.map((s) => s.depth))
  const worktops = book.worktops.filter((w) => w.id === worktop.id || w.maxDepth + 25 >= deepest)
  const reckoned = book.fronts.flatMap((f) =>
    worktops.flatMap((w) =>
      ([options.drawerSystem, otherDrawers] as const).map((drawerSystem) => {
        const choice: BudgetChoice = { frontId: f.id, worktopId: w.id, drawerSystem }
        const changes: BudgetChange[] = [
          ...(f.id === front.id ? [] : (['front'] as const)),
          ...(w.id === worktop.id ? [] : (['worktop'] as const)),
          ...(drawerSystem === options.drawerSystem ? [] : (['drawers'] as const)),
        ]
        const subtotal =
          current.subtotal +
          perFront * (f.perM2 - front.perM2) +
          perWorktop * (w.perM - worktop.perM) +
          (changes.includes('drawers') ? forDrawers : 0)
        const net = subtotal * (1 - options.discountPercent / 100)
        return {
          choice,
          changes,
          total: roundUp(net * (1 + book.vatPercent / 100), book.roundTo),
        }
      }),
    ),
  )
  // The most for the money first; of two that come to the same, the one that changes less.
  const within = reckoned
    .filter((r) => r.total <= budget)
    .sort((a, b) => b.total - a.total || a.changes.length - b.changes.length)
  const answer = (pick: (typeof reckoned)[number], total: number): BudgetFit => ({
    budget,
    current: current.total,
    choice: pick.choice,
    total,
    fits: total <= budget,
    changes: pick.changes,
  })
  // Reckoning is a hair off where lines are rounded one by one: the real quote decides.
  for (const pick of within.slice(0, 6)) {
    const total = pick.changes.length === 0 ? current.total : quoteOf(pick.choice).total
    if (total <= budget) return answer(pick, total)
  }
  const cheapest = [...reckoned].sort(
    (a, b) => a.total - b.total || a.changes.length - b.changes.length,
  )[0]!
  return answer(
    cheapest,
    cheapest.changes.length === 0 ? current.total : quoteOf(cheapest.choice).total,
  )
}
