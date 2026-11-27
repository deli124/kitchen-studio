/**
 * A person's favourites in the item library, and what they put in a room last. Kept by the server
 * for each signed-in person (in their shop's data), so it follows them to another computer; without
 * accounts it is the one person at this computer's. Here: what it is and how it changes, the same
 * in the browser (at once) and on the server (for good).
 */
import { z } from 'zod'

/** "The last dozen or so" pieces put in a room. */
export const RECENT_MAX = 12
export const FAVORITES_MAX = 100
/** A catalog id (`ks-sofa-2`, `cc0-…`, `market-<product>`): nothing that could name a path. */
export const PICK_ID = /^[A-Za-z0-9._:-]{1,120}$/

export type Picks = { favorites: string[]; recent: string[] }
export const NO_PICKS: Picks = { favorites: [], recent: [] }

const Id = z.string().regex(PICK_ID)
export const PickChangeSchema = z.union([
  z.strictObject({ favorite: Id, on: z.boolean() }),
  z.strictObject({ used: Id }),
])
export type PickChange = z.infer<typeof PickChangeSchema>

/** Newest first, each once, at most `max`. */
const front = (id: string, ids: string[], max: number) =>
  [id, ...ids.filter((other) => other !== id)].slice(0, max)

export function applyPick(picks: Picks, change: PickChange): Picks {
  if ('used' in change) return { ...picks, recent: front(change.used, picks.recent, RECENT_MAX) }
  const favorites = change.on
    ? front(change.favorite, picks.favorites, FAVORITES_MAX)
    : picks.favorites.filter((id) => id !== change.favorite)
  return { ...picks, favorites }
}

/** The star clicked: on when it was off, off when it was on. */
export function toggleFavorite(picks: Picks, id: string): PickChange {
  return { favorite: id, on: !picks.favorites.includes(id) }
}

/** What was stored, or sent back, as far as it makes sense: anything else is left out. */
export function cleanPicks(value: unknown): Picks {
  const list = (key: keyof Picks, max: number) => {
    const raw = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : null
    if (!Array.isArray(raw)) return []
    const ids = raw.filter((id): id is string => typeof id === 'string' && PICK_ID.test(id))
    return [...new Set(ids)].slice(0, max)
  }
  return { favorites: list('favorites', FAVORITES_MAX), recent: list('recent', RECENT_MAX) }
}

/** The catalog's pieces for a list of ids, in the list's order; ids the catalog no longer has are left out. */
export function pickedItems<T extends { id: string }>(
  ids: readonly string[],
  catalog: readonly T[],
): T[] {
  const byId = new Map(catalog.map((item) => [item.id, item]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}

/** A node as far as telling a placement goes. */
type Placed = { type?: string; asset?: { id?: string }; metadata?: unknown }

/** The piece that follows the pointer before it is put down is a node too, marked as passing. */
const passing = (node: Placed) =>
  typeof node.metadata === 'object' &&
  node.metadata !== null &&
  (node.metadata as { isTransient?: unknown }).isTransient === true

/**
 * Which catalog piece was just put in a room, given the nodes that appeared in one change of the
 * scene and the piece the library had armed: one or two new nodes, one of them that piece (a
 * cabinet for the cabinet tool), put down rather than still following the pointer. A project
 * opening, a layout or an undo brings many at once or none of the armed one, and is not a placement.
 */
export function placedPiece(
  fresh: readonly Placed[],
  armed: { id: string; tool?: string } | null,
): string | null {
  if (!armed || fresh.length === 0 || fresh.length > 2) return null
  const tool = armed.tool ?? 'item'
  const placed = fresh.some(
    (node) =>
      !passing(node) &&
      (tool === 'item' ? node.type === 'item' && node.asset?.id === armed.id : node.type === tool),
  )
  return placed ? armed.id : null
}
