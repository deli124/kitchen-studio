import { join } from 'node:path'
import type { PurchaseOrder, SupplierOrder } from '@kitchen/quote/purchase'
import { z } from 'zod'
import { kindOf, rootDataDir, type Session } from './accounts'
import { inOrder, readJson, writeJson } from './kitchen-store'
import { type Deal, dealsOfCrew, partnerOfShop } from './market'
import { ordersOfPartner, ordersOfShop, placeOf } from './purchase-store'

/**
 * What the other side did that this person has not looked at yet: a supplier confirming a shop's
 * order, a shop sending (or calling off) a supplier's, a customer writing to a crew. Nothing is
 * pushed anywhere; the desks ask now and then, and the person opening a thing marks it seen.
 *
 * Every item is found from what this person can open anyway, so a count never tells of another
 * shop, supplier or crew. What was seen is kept per person, beside the shops' folders.
 */
export type InboxItem = {
  /** `po:<order id>` or `deal:<deal id>`. */
  key: string
  /** When the other side last did something to it. */
  at: string
  /** For a shop: the project the order is in, so the board can mark the card. */
  project?: string
}
export type Inbox = { count: number; fresh: { key: string; project?: string }[] }

const latest = (stamps: (string | null | undefined)[]) =>
  stamps.reduce<string>((best, at) => (at && at > best ? at : best), '')

/** A shop hears of what its suppliers did: confirmed, with a note. */
export function shopItems(orders: readonly { project: string; order: PurchaseOrder }[]) {
  const items: InboxItem[] = []
  for (const { project, order } of orders) {
    const at = latest(order.history.filter((h) => h.side === 'supplier').map((h) => h.at))
    if (at) items.push({ key: `po:${order.id}`, at, project })
  }
  return items
}

/** A supplier hears of what shops did to the orders it holds: sent, taken in, called off. */
export function supplierItems(orders: readonly SupplierOrder[]) {
  const items: InboxItem[] = []
  for (const order of orders) {
    const at = latest(order.history.filter((h) => h.side === 'shop').map((h) => h.at))
    if (at) items.push({ key: `po:${order.id}`, at })
  }
  return items
}

/** Who took the price: the side that did not name it last. */
function agreedBy(deal: Deal): 'customer' | 'crew' | null {
  if (deal.status !== 'agreed') return null
  const named = [...deal.messages].reverse().find((m) => m.price !== null)
  return named ? (named.from === 'crew' ? 'customer' : 'crew') : null
}

/** A crew hears of what customers did: wrote, offered, shook on its price, rated the job. */
export function crewItems(deals: readonly Deal[]) {
  const items: InboxItem[] = []
  for (const deal of deals) {
    const at = latest([
      ...deal.messages.filter((m) => m.from === 'customer').map((m) => m.at),
      agreedBy(deal) === 'customer' ? deal.agreed?.at : null,
      deal.rating?.at,
    ])
    if (at) items.push({ key: `deal:${deal.id}`, at })
  }
  return items
}

export type Seen = Record<string, string>
export function inbox(items: readonly InboxItem[], seen: Seen): Inbox {
  const fresh = items
    .filter((item) => item.at > (seen[item.key] ?? ''))
    .map(({ key, project }) => (project ? { key, project } : { key }))
  return { count: fresh.length, fresh }
}

/**
 * Marks `keys` (or everything) seen as of now. Only this person's own items are kept, so a key
 * made up for someone else's order leaves no trace, and the file never grows past what they hold.
 */
export function markSeen(items: readonly InboxItem[], seen: Seen, keys: readonly string[] | 'all') {
  const next: Seen = {}
  const wanted = keys === 'all' ? null : new Set(keys)
  for (const item of items) {
    const before = seen[item.key]
    if (!wanted || wanted.has(item.key))
      next[item.key] = item.at > (before ?? '') ? item.at : before!
    else if (before) next[item.key] = before
  }
  return next
}

// ── Where it is kept and whose it is ──

/** The person whose list it is: the account, or the one person at a computer without accounts. */
export type Reader = { id: string; session: Session | null }
const READER = /^(?:[a-z0-9]{12}|local)$/
const seenFile = (reader: Reader) => {
  if (!READER.test(reader.id)) throw new Error('Invalid reader')
  return join(/*turbopackIgnore: true*/ rootDataDir(), 'inbox', `${reader.id}.json`)
}
const SeenSchema = z.record(z.string().max(40), z.string().max(40))

async function readSeen(reader: Reader): Promise<Seen> {
  return SeenSchema.safeParse(await readJson(seenFile(reader))).data ?? {}
}

/** What this person can open that the other side may have changed. */
export async function itemsOf(reader: Reader): Promise<InboxItem[]> {
  const { session } = reader
  if (!session) return shopItems(await ordersOfShop(placeOf('')))
  const kind = kindOf(session.shop)
  if (kind === 'shop') return shopItems(await ordersOfShop(placeOf(session.shop.id)))
  const partner = await partnerOfShop(session.shop.id)
  if (partner?.status !== 'approved' || partner.kind !== kind) return []
  return kind === 'supplier'
    ? supplierItems(await ordersOfPartner(partner))
    : crewItems(await dealsOfCrew(partner.id))
}

export async function readInbox(reader: Reader): Promise<Inbox> {
  const [items, seen] = await Promise.all([itemsOf(reader), readSeen(reader)])
  return inbox(items, seen)
}

export async function seeInbox(reader: Reader, keys: readonly string[] | 'all'): Promise<Inbox> {
  const file = seenFile(reader)
  return inOrder(file, async () => {
    const [items, seen] = await Promise.all([itemsOf(reader), readSeen(reader)])
    const next = markSeen(items, seen, keys)
    await writeJson(file, next)
    return inbox(items, next)
  })
}
