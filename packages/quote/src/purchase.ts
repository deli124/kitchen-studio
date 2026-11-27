import { z } from 'zod'
import type { PriceBook } from './price-book'
import { ACCESSORIES } from './types'

// What a shop buys in for one design: the bill of materials split into orders, one for each
// supplier, at the shop's own purchase prices. An order is frozen when it is made, so a later change
// to the design never changes what a supplier was sent. What the customer pays is never in it.

export const PURCHASE_CATEGORIES = [
  'boards',
  'fronts',
  'worktop',
  'hardware',
  'accessories',
  'surfaces',
] as const
export type PurchaseCategory = (typeof PURCHASE_CATEGORIES)[number]

/**
 * `cancelled` is reached only one way: the shop deleted the project while the order was out. The
 * supplier can still open it, to know it is off rather than lost.
 */
export const PURCHASE_STATES = ['draft', 'sent', 'confirmed', 'arrived', 'cancelled'] as const
export type PurchaseState = (typeof PURCHASE_STATES)[number]

/** Who moves an order on: the shop's owner, one of its staff, or the supplier it was sent to. */
export type PurchaseActor = 'owner' | 'staff' | 'supplier'

export const PURCHASE_ID = /^[A-Za-z0-9_-]{12}$/
export const PURCHASE_TOKEN = /^[A-Za-z0-9_-]{22}$/
export const MAX_PURCHASE_LINES = 200

const word = z.string().regex(/^[A-Za-z0-9_]{1,40}$/)
const money = z.number().finite().min(0).max(1e10)
const quantity = z.number().finite().min(0).max(1e6)
const names = z.object({
  ru: z.string().max(120),
  kk: z.string().max(120),
  zh: z.string().max(120),
  en: z.string().max(120),
})
const UNITS = ['sheet', 'm2', 'm', 'pcs', 'set', 'percent'] as const

/**
 * A line of the quote as the shop's browser worked it out (the boards are taken off the 3D model,
 * which only a browser can do), without what the customer pays for it.
 */
export const SentLineSchema = z.object({
  id: z.string().max(160),
  key: word,
  group: z.enum(['boards', 'fronts', 'worktop', 'hardware', 'services', 'works']),
  qty: quantity,
  unit: z.enum(UNITS),
  cost: money,
  materialId: z.string().max(80).optional(),
  name: z.string().max(120).optional(),
  thickness: z.number().finite().min(0).max(200).optional(),
  rooms: z.array(z.string().max(120)).max(20).optional(),
})
export type SentLine = z.infer<typeof SentLineSchema>

export const PurchaseLineSchema = z.object({
  key: word,
  category: z.enum(PURCHASE_CATEGORIES),
  /** The material or product, in every language; null when the line's own name says it all. */
  names: names.nullable(),
  thickness: z.number().nullable(),
  brand: z.string().max(80),
  rooms: z.array(z.string().max(120)).max(20),
  qty: quantity,
  unit: z.enum(UNITS),
  /** The shop's purchase price for one unit. */
  unitCost: money,
  /** And for the whole line. */
  cost: money,
  /** The supplier's product it is, when the shop chose one from a supplier's shelf. */
  product: z.string().regex(PURCHASE_ID).nullable(),
})
export type PurchaseLine = z.infer<typeof PurchaseLineSchema>

const HistorySchema = z.object({
  at: z.string().max(40),
  who: z.string().max(120),
  side: z.enum(['shop', 'supplier']),
  from: z.enum(PURCHASE_STATES).nullable(),
  to: z.enum(PURCHASE_STATES),
})
export type PurchaseHistory = z.infer<typeof HistorySchema>

const SupplierSchema = z.object({
  id: z.string().regex(PURCHASE_ID),
  name: z.string().max(120),
  phone: z.string().max(40),
  city: z.string().max(60),
})
export type PurchaseSupplier = z.infer<typeof SupplierSchema>

export const PurchaseOrderSchema = z.object({
  id: z.string().regex(PURCHASE_ID),
  number: z.string().max(40),
  /** What it was made for: one supplier's own products (`p:<id>`) or a kind of material (`c:<kind>`). */
  group: z.string().max(40),
  category: z.enum(PURCHASE_CATEGORIES),
  project: z.string().max(64),
  projectName: z.string().max(200),
  /** Null until the shop says whom it goes to; it can be sent as a link to anyone even then. */
  supplier: SupplierSchema.nullable(),
  company: z.object({
    name: z.string().max(120),
    phone: z.string().max(60),
    address: z.string().max(200),
  }),
  currency: z.string().max(3),
  isSample: z.boolean(),
  lines: z.array(PurchaseLineSchema).min(1).max(MAX_PURCHASE_LINES),
  total: money,
  status: z.enum(PURCHASE_STATES),
  /** The key of the supplier's link while the order is out; a draft has none. */
  token: z.string().regex(PURCHASE_TOKEN).nullable(),
  /** When it was last sent: the month it is counted in. */
  sentAt: z.string().max(40).nullable(),
  /** What the supplier wrote when confirming: a delivery date, most often. */
  note: z.string().max(300),
  /** When the shop called it off by deleting the project. */
  cancelledAt: z.string().max(40).nullable().default(null),
  history: z.array(HistorySchema).max(100),
  createdAt: z.string().max(40),
  createdBy: z.string().max(120),
})
export type PurchaseOrder = z.infer<typeof PurchaseOrderSchema>

// ── From the quote to lines and orders ──

const SURFACE = /^s_(?:floor|wall)@library:market-([A-Za-z0-9_-]{12})$/
/** The product on a supplier's shelf a line is of: a tile or a board laid on a floor or a wall. */
export const lineProduct = (line: Pick<SentLine, 'id'>): string | null =>
  SURFACE.exec(line.id)?.[1] ?? null

const ACCESSORY_KEYS = new Set<string>([...ACCESSORIES, 'plinth'])

/** What a line is bought as, or null when it is not bought at all but the shop's or builders' work. */
export function purchaseCategory(line: Pick<SentLine, 'key' | 'group'>): PurchaseCategory | null {
  switch (line.group) {
    case 'boards':
      return 'boards'
    case 'fronts':
      return 'fronts'
    case 'worktop':
      // The cut-outs and joints are made by whoever makes the worktop; the plinth is a fitting.
      return line.key === 'plinth' ? 'accessories' : 'worktop'
    case 'hardware':
      return ACCESSORY_KEYS.has(line.key) ? 'accessories' : 'hardware'
    case 'services':
      // Cutting, assembly, fitting and delivery are the shop's own work, not bought in.
      return null
    case 'works':
      // Laying is the builders' work; what they lay is bought.
      return line.key === 'surfaceFloor' || line.key === 'surfaceWall' ? 'surfaces' : null
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** The lines a shop buys, named and priced as its price list has them. */
export function purchaseLines(
  sent: readonly SentLine[],
  book: Pick<PriceBook, 'fronts' | 'worktops' | 'brands'>,
): PurchaseLine[] {
  return sent.flatMap((line): PurchaseLine[] => {
    const category = purchaseCategory(line)
    if (!category || line.qty <= 0) return []
    const material = line.materialId
      ? (line.key === 'worktop' ? book.worktops : book.fronts).find((m) => m.id === line.materialId)
      : undefined
    const own = line.name?.slice(0, 120)
    return [
      {
        key: line.key,
        category,
        names: own ? { ru: own, kk: own, zh: own, en: own } : (material?.names ?? null),
        thickness: line.thickness ?? null,
        brand: book.brands[line.key] ?? '',
        rooms: line.rooms ?? [],
        qty: line.qty,
        unit: line.unit,
        unitCost: round2(line.cost / line.qty),
        cost: Math.round(line.cost),
        product: lineProduct(line),
      },
    ]
  })
}

export type PurchaseGroup = {
  group: string
  category: PurchaseCategory
  supplier: string | null
  lines: PurchaseLine[]
}

/**
 * One order for each supplier whose products were chosen, and one for each kind of material nobody
 * was chosen for yet, going to the supplier the shop last sent that kind to, when there is one.
 */
export function groupPurchases(
  lines: readonly PurchaseLine[],
  supplierOf: (product: string) => string | null,
  remembered: Partial<Record<PurchaseCategory, string>> = {},
): PurchaseGroup[] {
  const groups = new Map<string, PurchaseGroup>()
  for (const line of lines) {
    const supplier = line.product ? supplierOf(line.product) : null
    const key = supplier ? `p:${supplier}` : `c:${line.category}`
    let group = groups.get(key)
    if (!group) {
      group = {
        group: key,
        category: line.category,
        supplier: supplier ?? remembered[line.category] ?? null,
        lines: [],
      }
      groups.set(key, group)
    }
    group.lines.push(line)
  }
  const order = (g: PurchaseGroup) => PURCHASE_CATEGORIES.indexOf(g.category)
  return [...groups.values()].sort((a, b) => order(a) - order(b) || a.group.localeCompare(b.group))
}

export const orderTotal = (lines: readonly Pick<PurchaseLine, 'cost'>[]) =>
  lines.reduce((sum, line) => sum + line.cost, 0)

/**
 * Making the orders again replaces the drafts only. What has gone out stays as it was sent, and its
 * group is not made again: a supplier must not get the same boards twice. To change one that has
 * gone out, the shop takes it back to a draft first.
 */
export function regroup(
  existing: readonly PurchaseOrder[],
  groups: readonly PurchaseGroup[],
): { keep: PurchaseOrder[]; make: PurchaseGroup[]; held: PurchaseGroup[] } {
  const keep = existing.filter((order) => order.status !== 'draft')
  const out = new Set(keep.map((order) => order.group))
  return {
    keep,
    make: groups.filter((group) => !out.has(group.group)),
    held: groups.filter((group) => out.has(group.group)),
  }
}

/** A short number to say on the phone: the day, the project, and which order of it. */
export function orderNumber(now: Date, project: string, sequence: number): string {
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Almaty',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(now)
    .replaceAll('-', '')
  return `${day}-${project
    .replace(/[^A-Za-z0-9]/g, '')
    .slice(0, 4)
    .toUpperCase()}-${sequence}`
}

// ── Who may move an order on ──

const MOVES: Record<PurchaseActor, readonly (readonly [PurchaseState, PurchaseState])[]> = {
  owner: [
    ['draft', 'sent'],
    // Taken back: the link stops working, and the order can be changed and made again.
    ['sent', 'draft'],
    ['confirmed', 'draft'],
    // The goods came, whether or not the supplier pressed the button first.
    ['sent', 'arrived'],
    ['confirmed', 'arrived'],
    // Marked as arrived by mistake.
    ['arrived', 'confirmed'],
  ],
  // Staff take the goods in. Sending is the owner's: the order carries purchase prices.
  staff: [
    ['sent', 'arrived'],
    ['confirmed', 'arrived'],
  ],
  supplier: [['sent', 'confirmed']],
}

export const canMove = (actor: PurchaseActor, from: PurchaseState, to: PurchaseState) =>
  MOVES[actor].some(([a, b]) => a === from && b === to)

/** Where this person can take an order that stands here. */
export const movesFrom = (actor: PurchaseActor, from: PurchaseState): PurchaseState[] =>
  MOVES[actor].filter(([a]) => a === from).map(([, b]) => b)

/** Whether this person can ever take an order there, from wherever it stands. */
export const mayEverMove = (actor: PurchaseActor, to: PurchaseState) =>
  MOVES[actor].some(([, b]) => b === to)

/**
 * The order moved on, with who did it and when. Sending needs the key of the new link; taking an
 * order back forgets its link and what the supplier said.
 */
export function moveOrder(
  order: PurchaseOrder,
  actor: PurchaseActor,
  to: PurchaseState,
  who: string,
  now: Date,
  extra: { token?: string; note?: string } = {},
): PurchaseOrder | 'not_allowed' {
  if (!canMove(actor, order.status, to)) return 'not_allowed'
  if (to === 'sent' && !extra.token && !order.token) return 'not_allowed'
  const at = now.toISOString()
  return {
    ...order,
    status: to,
    token: to === 'draft' ? null : to === 'sent' ? (extra.token ?? order.token) : order.token,
    sentAt: to === 'draft' ? null : to === 'sent' ? at : order.sentAt,
    note:
      to === 'draft'
        ? ''
        : actor === 'supplier'
          ? (extra.note ?? '').trim().slice(0, 300)
          : order.note,
    history: [
      ...order.history,
      {
        at,
        who: who.slice(0, 120),
        side: actor === 'supplier' ? ('supplier' as const) : ('shop' as const),
        from: order.status,
        to,
      },
    ].slice(-100),
  }
}

/**
 * The shop deleted the project while the order was out: it is off. Nobody, from any side, can move
 * it on from there; it stays only so the supplier knows, and for what was bought.
 */
export function cancelOrder(
  order: PurchaseOrder,
  who: string,
  now: Date,
): PurchaseOrder | 'not_allowed' {
  if (order.status !== 'sent' && order.status !== 'confirmed') return 'not_allowed'
  const at = now.toISOString()
  return {
    ...order,
    status: 'cancelled',
    cancelledAt: at,
    history: [
      ...order.history,
      {
        at,
        who: who.slice(0, 120),
        side: 'shop' as const,
        from: order.status,
        to: 'cancelled' as const,
      },
    ].slice(-100),
  }
}

// ── What each side sees ──

export type StaffLine = Omit<PurchaseLine, 'unitCost' | 'cost'>
/** Staff see what was ordered and where it stands, never what it cost, and never the link. */
export type StaffOrder = Omit<PurchaseOrder, 'lines' | 'total' | 'token'> & {
  lines: StaffLine[]
  total: null
  token: null
}
export function staffOrder(order: PurchaseOrder): StaffOrder {
  return {
    ...order,
    lines: order.lines.map(({ unitCost: _unit, cost: _cost, ...line }) => line),
    total: null,
    token: null,
  }
}

/**
 * What a supplier sees of an order sent to it: what to deliver at what price, and the shop to
 * deliver to. Not the customer's project, not who in the shop did what, and not its link.
 */
export type SupplierOrder = Pick<
  PurchaseOrder,
  | 'id'
  | 'number'
  | 'category'
  | 'supplier'
  | 'company'
  | 'currency'
  | 'isSample'
  | 'lines'
  | 'total'
  | 'status'
  | 'sentAt'
  | 'note'
  | 'createdAt'
  | 'cancelledAt'
> & { history: Omit<PurchaseHistory, 'who'>[] }
export function supplierOrder(order: PurchaseOrder): SupplierOrder {
  return {
    id: order.id,
    number: order.number,
    category: order.category,
    supplier: order.supplier,
    company: order.company,
    currency: order.currency,
    isSample: order.isSample,
    lines: order.lines,
    total: order.total,
    status: order.status,
    sentAt: order.sentAt,
    note: order.note,
    createdAt: order.createdAt,
    cancelledAt: order.cancelledAt,
    history: order.history
      .filter((entry) => entry.to !== 'draft')
      .map(({ who: _who, ...entry }) => entry),
  }
}

// ── How far it has got, and how much went through ──

export type PurchaseProgress = { orders: number; sent: number; arrived: number }
export function purchaseProgress(all: readonly Pick<PurchaseOrder, 'status'>[]) {
  const orders = all.filter((order) => order.status !== 'cancelled')
  return {
    orders: orders.length,
    sent: orders.filter((order) => order.status !== 'draft').length,
    arrived: orders.filter((order) => order.status === 'arrived').length,
  } satisfies PurchaseProgress
}

export type PurchaseTotal = {
  /** `2026-11`, in Kazakhstan's time. */
  month: string
  /** Null for orders sent to somebody who has not joined. */
  supplier: string | null
  name: string
  /** The orders that stand (sent, confirmed or arrived), and what they come to. */
  orders: number
  total: number
  /** Called off by the shop after they went out: shown apart, never counted as bought. */
  cancelledOrders: number
  cancelled: number
  shops: number
  currency: string
}

const monthOf = (at: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit' })
    .format(new Date(at))
    .slice(0, 7)

/**
 * What went to each supplier each month, counted from the orders that are out (sent, confirmed or
 * arrived) by the month they were last sent in: what a commission would one day be reckoned from.
 * Orders the shop called off are counted apart.
 */
export function purchaseTotals(
  orders: readonly {
    shop: string
    order: Pick<PurchaseOrder, 'status' | 'sentAt' | 'supplier' | 'total' | 'currency'>
  }[],
): PurchaseTotal[] {
  const rows = new Map<string, PurchaseTotal & { shopSet: Set<string> }>()
  for (const { shop, order } of orders) {
    if (order.status === 'draft' || !order.sentAt) continue
    const month = monthOf(order.sentAt)
    const supplier = order.supplier?.id ?? null
    const key = `${month}|${supplier ?? ''}|${order.currency}`
    let row = rows.get(key)
    if (!row) {
      row = {
        month,
        supplier,
        name: order.supplier?.name ?? '',
        orders: 0,
        total: 0,
        cancelledOrders: 0,
        cancelled: 0,
        shops: 0,
        currency: order.currency,
        shopSet: new Set(),
      }
      rows.set(key, row)
    }
    if (order.status === 'cancelled') {
      row.cancelledOrders++
      row.cancelled += order.total
    } else {
      row.orders++
      row.total += order.total
    }
    row.shopSet.add(shop)
    row.shops = row.shopSet.size
  }
  return [...rows.values()]
    .map(({ shopSet: _shops, ...row }) => row)
    .sort((a, b) => b.month.localeCompare(a.month) || b.total - a.total)
}
