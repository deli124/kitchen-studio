import type { PriceBook, ProjectOptions } from './price-book'
import { buildQuote, type Quote } from './quote'
import { takeoff } from './takeoff'
import type { SceneGraphLike, Takeoff } from './types'
import type { SurfacePrice } from './works'

export const TIER_IDS = ['economy', 'standard', 'premium'] as const
export type TierId = (typeof TIER_IDS)[number]
export type Tier = { id: TierId } & Pick<ProjectOptions, 'drawerSystem'> & {
    frontId: string
    worktopId: string
  }

/**
 * Three ways to make the same kitchen, read off the shop's own price list: its cheapest front and
 * worktop, the ones in the middle, and its dearest with metal drawers. Nothing to set up, and the
 * tiers move with the prices.
 */
export function tiersOf(book: PriceBook): Tier[] {
  const fronts = [...book.fronts].sort((a, b) => a.perM2 - b.perM2)
  const worktops = [...book.worktops].sort((a, b) => a.perM - b.perM)
  const middle = <T>(list: T[]) => list[Math.floor((list.length - 1) / 2)]!
  return [
    { id: 'economy', frontId: fronts[0]!.id, worktopId: worktops[0]!.id, drawerSystem: 'box' },
    {
      id: 'standard',
      frontId: middle(fronts).id,
      worktopId: middle(worktops).id,
      drawerSystem: 'box',
    },
    {
      id: 'premium',
      frontId: fronts.at(-1)!.id,
      worktopId: worktops.at(-1)!.id,
      drawerSystem: 'metal',
    },
  ]
}

/** The tier the project's own choices amount to, if any. */
export function tierOf(book: PriceBook, options: ProjectOptions): TierId | null {
  // A room of its own material is no longer any one tier.
  if (Object.values(options.rooms).some((room) => room.frontId || room.worktopId)) return null
  const frontId = options.frontId ?? book.fronts[0]!.id
  const worktopId = options.worktopId ?? book.worktops[0]!.id
  return (
    tiersOf(book).find(
      (tier) =>
        tier.frontId === frontId &&
        tier.worktopId === worktopId &&
        tier.drawerSystem === options.drawerSystem,
    )?.id ?? null
  )
}

/**
 * What each tier comes to for this design, everything else (discount, delivery, fitting) as chosen.
 * `current` saves working the boards out again for the drawer system it was made with.
 */
export function tierQuotes(
  graph: SceneGraphLike,
  book: PriceBook,
  options: ProjectOptions,
  current?: Quote,
  surfaces: readonly SurfacePrice[] = [],
): { tier: Tier; quote: Quote }[] {
  const boards = new Map<ProjectOptions['drawerSystem'], Takeoff>()
  if (current) boards.set(options.drawerSystem, current.takeoff)
  return tiersOf(book).map((tier) => {
    const { id: _id, ...choice } = tier
    let bom = boards.get(tier.drawerSystem)
    if (!bom) {
      bom = takeoff(graph, { drawerSystem: tier.drawerSystem })
      boards.set(tier.drawerSystem, bom)
    }
    // A tier is the whole home in one set of materials.
    return {
      tier,
      quote: buildQuote(graph, book, { ...options, ...choice, rooms: {} }, bom, surfaces),
    }
  })
}
