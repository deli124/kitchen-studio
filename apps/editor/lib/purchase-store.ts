import { createHash, randomBytes } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { PriceBook } from '@kitchen/quote/price-book'
import {
  cancelOrder,
  groupPurchases,
  mayEverMove,
  moveOrder,
  orderNumber,
  orderTotal,
  PURCHASE_CATEGORIES,
  PURCHASE_ID,
  PURCHASE_TOKEN,
  type PurchaseCategory,
  type PurchaseOrder,
  PurchaseOrderSchema,
  type PurchaseState,
  type PurchaseSupplier,
  type PurchaseTotal,
  purchaseLines,
  purchaseProgress,
  purchaseTotals,
  regroup,
  type SentLine,
  type StaffOrder,
  type SupplierOrder,
  staffOrder,
  supplierOrder,
} from '@kitchen/quote/purchase'
import { z } from 'zod'
import { accountsEnabled, kindOf, readAccounts, rootDataDir, shopDataDir } from './accounts'
import { type AuditAction, auditFor } from './audit'
import { inOrder, kitchenDataDir, PROJECT_ID, readJson, writeJson } from './kitchen-store'
import type { Partner } from './market'
import { currentSession } from './shop-context'

/**
 * A shop's purchase orders: one file for each project in the shop's own folder, and beside the
 * shops' folders one small file for each link that is out, so a supplier holding only the link (or
 * signed in) is led to the right shop. Links are kept under the hash of their key, never the key.
 *
 * Every function is told where the shop's folder is and who is asking, rather than finding out
 * from the request, so the rules can be tested without a server.
 */
export const MAX_PURCHASES = 40

/** The shop the orders belong to: its kitchen folder, and its id when there are accounts. */
export type PurchasePlace = { kitchenDir: string; shop: string | null }
export type PurchaseAsker = { role: 'owner' | 'staff'; name: string }

const FileSchema = z.object({
  next: z.number().int().min(1),
  orders: z.array(PurchaseOrderSchema).max(MAX_PURCHASES),
})
type Stored = z.infer<typeof FileSchema>
const LinkSchema = z.object({
  shop: z.string().max(40),
  /** Null once the project was deleted: the order is then kept in the shop's archive. */
  project: z.string().regex(PROJECT_ID).nullable(),
  order: z.string().regex(PURCHASE_ID),
  partner: z.string().regex(PURCHASE_ID).nullable(),
})
type Link = z.infer<typeof LinkSchema>

const projectFile = (place: PurchasePlace, project: string) => {
  if (!PROJECT_ID.test(project)) throw new Error('Invalid project id')
  return join(/*turbopackIgnore: true*/ place.kitchenDir, 'purchases', `${project}.json`)
}
const defaultsFile = (place: PurchasePlace) =>
  join(/*turbopackIgnore: true*/ place.kitchenDir, 'purchase-suppliers.json')
const linksDir = () => join(/*turbopackIgnore: true*/ rootDataDir(), 'purchases')
const keyHash = (token: string) => createHash('sha256').update(token).digest('hex')
const linkFile = (token: string) =>
  join(/*turbopackIgnore: true*/ linksDir(), `${keyHash(token)}.json`)
const newId = () => randomBytes(9).toString('base64url')
const newToken = () => randomBytes(16).toString('base64url')

async function readStored(place: PurchasePlace, project: string): Promise<Stored> {
  const stored = await readJson(projectFile(place, project))
  return stored === null ? { next: 1, orders: [] } : FileSchema.parse(stored)
}

type Outcome<T> = { value: T; write: boolean }
const save = <T>(value: T): Outcome<T> => ({ value, write: true })
const leave = <T>(value: T): Outcome<T> => ({ value, write: false })

/** One change to a project's orders at a time; the links follow inside the same turn. */
function change<T>(
  place: PurchasePlace,
  project: string,
  work: (stored: Stored) => Promise<Outcome<T>>,
): Promise<T> {
  const file = projectFile(place, project)
  return inOrder(file, async () => {
    const stored = await readStored(place, project)
    const { value, write } = await work(stored)
    if (write) await writeJson(file, FileSchema.parse(stored))
    return value
  })
}

type Defaults = Partial<Record<PurchaseCategory, string>>
const DefaultsSchema = z.partialRecord(z.enum(PURCHASE_CATEGORIES), z.string().regex(PURCHASE_ID))
/** The supplier each kind of material last went to. */
async function readDefaults(place: PurchasePlace): Promise<Defaults> {
  return DefaultsSchema.safeParse(await readJson(defaultsFile(place))).data ?? {}
}

async function remember(place: PurchasePlace, category: PurchaseCategory, supplier: string | null) {
  await inOrder(defaultsFile(place), async () => {
    const defaults = await readDefaults(place)
    if (supplier) defaults[category] = supplier
    else delete defaults[category]
    await writeJson(defaultsFile(place), defaults)
  })
}

const about = (order: PurchaseOrder) =>
  [order.projectName, order.number, order.supplier?.name].filter(Boolean).join(' · ')

async function audit(place: PurchasePlace, who: string, action: AuditAction, what: string) {
  if (accountsEnabled() && place.shop) await auditFor(place.shop, who, action, what)
}

const auditOf = (from: PurchaseState, to: PurchaseState): AuditAction =>
  to === 'sent'
    ? 'po_sent'
    : to === 'draft'
      ? 'po_withdrawn'
      : to === 'arrived'
        ? 'po_arrived'
        : from === 'arrived'
          ? 'po_unarrived'
          : 'po_confirmed'

const supplierInfo = (partner: Partner): PurchaseSupplier => ({
  id: partner.id,
  name: partner.name,
  phone: partner.phone,
  city: partner.city,
})

// ── The shop ──

/** The shop of the person asking, and whether they may see what things cost. */
export async function currentPurchaser(): Promise<{ place: PurchasePlace; asker: PurchaseAsker }> {
  const session = await currentSession()
  return {
    place: { kitchenDir: await kitchenDataDir(), shop: session?.shop.id ?? null },
    asker: {
      role: !accountsEnabled() || (session && session.user.role !== 'staff') ? 'owner' : 'staff',
      name: session?.user.name ?? '',
    },
  }
}

/** An owner's view keeps the prices and the link; staff see neither. */
export type ShopOrder = PurchaseOrder | StaffOrder
const seenBy = (asker: PurchaseAsker, order: PurchaseOrder): ShopOrder =>
  asker.role === 'owner' ? order : staffOrder(order)

export async function listPurchases(place: PurchasePlace, asker: PurchaseAsker, project: string) {
  const { orders } = await readStored(place, project)
  return { orders: orders.map((order) => seenBy(asker, order)), progress: purchaseProgress(orders) }
}

export async function readPurchase(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  id: string,
): Promise<ShopOrder | null> {
  if (!PURCHASE_ID.test(id)) return null
  const found = (await readStored(place, project)).orders.find((order) => order.id === id)
  return found ? seenBy(asker, found) : null
}

/** Every order of every project the shop still has, with the project it is in. */
export async function ordersOfShop(
  place: PurchasePlace,
): Promise<{ project: string; order: PurchaseOrder }[]> {
  const dir = join(/*turbopackIgnore: true*/ place.kitchenDir, 'purchases')
  const found: { project: string; order: PurchaseOrder }[] = []
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const project = /^(.+)\.json$/.exec(name)?.[1]
    if (!project || !PROJECT_ID.test(project)) continue
    const stored = await readStored(place, project).catch(() => null)
    for (const order of stored?.orders ?? []) found.push({ project, order })
  }
  return found
}

/** For the order board: how far the buying of each project has got. */
export async function purchaseProgressOf(place: PurchasePlace, project: string) {
  return purchaseProgress((await readStored(place, project)).orders)
}

export type MakeContext = {
  projectName: string
  book: Pick<PriceBook, 'fronts' | 'worktops' | 'brands' | 'company' | 'currency' | 'isSample'>
  /** Whose product each product on the suppliers' shelves is. */
  productSupplier: ReadonlyMap<string, string>
  /** The suppliers a shop may send to now. */
  suppliers: readonly Partner[]
  now?: Date
}

/**
 * Orders made from the design as it is now. Drafts are made again; orders that went out stay as they
 * were sent, and what they were made for is not made twice (`held`).
 */
export async function makePurchases(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  sent: readonly SentLine[],
  context: MakeContext,
): Promise<'empty' | 'full' | { held: PurchaseCategory[] }> {
  const lines = purchaseLines(sent, context.book)
  if (lines.length === 0) return 'empty'
  const suppliers = new Map(context.suppliers.map((partner) => [partner.id, partner]))
  const remembered = await readDefaults(place)
  const defaults: Defaults = {}
  for (const category of PURCHASE_CATEGORIES) {
    const id = remembered[category]
    if (id && suppliers.has(id)) defaults[category] = id
  }
  const groups = groupPurchases(
    lines,
    (product) => {
      const owner = context.productSupplier.get(product)
      return owner && suppliers.has(owner) ? owner : null
    },
    defaults,
  )
  const now = context.now ?? new Date()
  return change<'full' | { held: PurchaseCategory[] }>(place, project, async (stored) => {
    const { keep, make, held } = regroup(stored.orders, groups)
    if (keep.length + make.length > MAX_PURCHASES) return leave('full')
    const made = make.map((group, index): PurchaseOrder => {
      const partner = group.supplier ? suppliers.get(group.supplier) : undefined
      return {
        id: newId(),
        number: orderNumber(now, project, stored.next + index),
        group: group.group,
        category: group.category,
        project,
        projectName: context.projectName.slice(0, 200),
        supplier: partner ? supplierInfo(partner) : null,
        company: context.book.company,
        currency: context.book.currency,
        isSample: context.book.isSample,
        lines: group.lines,
        total: orderTotal(group.lines),
        status: 'draft',
        token: null,
        sentAt: null,
        note: '',
        cancelledAt: null,
        history: [
          { at: now.toISOString(), who: asker.name, side: 'shop', from: null, to: 'draft' },
        ],
        createdAt: now.toISOString(),
        createdBy: asker.name.slice(0, 120),
      }
    })
    stored.next += made.length
    stored.orders = [...keep, ...made]
    await audit(place, asker.name, 'po_made', `${context.projectName} · ${made.length}`)
    return save({ held: held.map((group) => group.category) })
  })
}

export type PurchaseProblem = 'missing' | 'not_allowed' | 'forbidden'

/** Whom a draft goes to; the kind it is of goes to the same supplier next time. */
export async function assignPurchase(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  id: string,
  supplier: Partner | null,
): Promise<PurchaseProblem | 'ok'> {
  const outcome = await change<PurchaseProblem | PurchaseOrder>(place, project, async (stored) => {
    const order = stored.orders.find((o) => o.id === id)
    if (!order) return leave('missing')
    if (order.status !== 'draft') return leave('not_allowed')
    order.supplier = supplier ? supplierInfo(supplier) : null
    await audit(place, asker.name, 'po_assigned', about(order))
    return save(order)
  })
  if (typeof outcome === 'string') return outcome
  if (outcome.group.startsWith('c:')) await remember(place, outcome.category, supplier?.id ?? null)
  return 'ok'
}

/** A draft nobody needs: the shop buys it some other way. */
export async function discardPurchase(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  id: string,
): Promise<PurchaseProblem | 'ok'> {
  return change<PurchaseProblem | 'ok'>(place, project, async (stored) => {
    const order = stored.orders.find((o) => o.id === id)
    if (!order) return leave('missing')
    if (order.status !== 'draft') return leave('not_allowed')
    stored.orders = stored.orders.filter((o) => o !== order)
    await audit(place, asker.name, 'po_discarded', about(order))
    return save('ok')
  })
}

async function writeLink(token: string, link: Link) {
  await writeJson(linkFile(token), LinkSchema.parse(link))
}
async function dropLink(token: string | null) {
  if (token) await rm(linkFile(token), { force: true })
}

/** The shop moves an order on: sends it (with a new link), takes it back, or takes the goods in. */
export async function moveShopPurchase(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  id: string,
  to: PurchaseState,
  now = new Date(),
): Promise<PurchaseProblem | 'ok'> {
  if (!mayEverMove(asker.role, to)) return 'forbidden'
  return change<PurchaseProblem | 'ok'>(place, project, async (stored) => {
    const index = stored.orders.findIndex((o) => o.id === id)
    const order = stored.orders[index]
    if (!order) return leave('missing')
    const moved = moveOrder(order, asker.role, to, asker.name, now, {
      token: to === 'sent' ? newToken() : undefined,
    })
    if (moved === 'not_allowed') return leave(moved)
    if (moved.token !== order.token) {
      if (moved.token)
        await writeLink(moved.token, {
          shop: place.shop ?? '',
          project,
          order: id,
          partner: moved.supplier?.id ?? null,
        })
      await dropLink(order.token)
    }
    stored.orders[index] = moved
    await audit(place, asker.name, auditOf(order.status, to), about(moved))
    return save('ok')
  })
}

/** A new key for an order that is out, when the old link went to the wrong person. */
export async function relinkPurchase(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  id: string,
): Promise<PurchaseProblem | 'ok'> {
  return change<PurchaseProblem | 'ok'>(place, project, async (stored) => {
    const order = stored.orders.find((o) => o.id === id)
    if (!order) return leave('missing')
    if (!order.token || order.status === 'draft') return leave('not_allowed')
    const token = newToken()
    await writeLink(token, {
      shop: place.shop ?? '',
      project,
      order: id,
      partner: order.supplier?.id ?? null,
    })
    await dropLink(order.token)
    order.token = token
    await audit(place, asker.name, 'po_relinked', about(order))
    return save('ok')
  })
}

const archiveFile = (place: PurchasePlace) =>
  join(/*turbopackIgnore: true*/ place.kitchenDir, 'purchase-archive.json')
const ArchiveSchema = z.object({ orders: z.array(PurchaseOrderSchema) })
async function readArchive(place: PurchasePlace): Promise<PurchaseOrder[]> {
  const stored = await readJson(archiveFile(place))
  return stored === null ? [] : ArchiveSchema.parse(stored).orders
}

/**
 * A project that is deleted takes its drafts along. What went out to a supplier is kept apart,
 * without the project: an order still out is called off, one that arrived stays as it was. Their
 * links keep working, read only, so a supplier who was getting the goods ready learns it is off
 * instead of seeing it vanish; and what was bought still counts.
 */
export async function deletePurchases(
  place: PurchasePlace,
  asker: PurchaseAsker,
  project: string,
  now = new Date(),
) {
  await change<null>(place, project, async (stored) => {
    const kept: { before: PurchaseOrder; after: PurchaseOrder }[] = []
    for (const order of stored.orders) {
      if (order.status === 'draft') continue
      const off = order.status === 'arrived' ? order : cancelOrder(order, asker.name, now)
      if (off !== 'not_allowed')
        kept.push({ before: order, after: { ...off, project: '', projectName: '' } })
    }
    if (kept.length > 0)
      await inOrder(archiveFile(place), async () => {
        const archive = await readArchive(place)
        archive.push(...kept.map(({ after }) => after))
        await writeJson(archiveFile(place), ArchiveSchema.parse({ orders: archive }))
      })
    for (const { before, after } of kept) {
      if (after.token)
        await writeLink(after.token, {
          shop: place.shop ?? '',
          project: null,
          order: after.id,
          partner: after.supplier?.id ?? null,
        })
      if (after.status === 'cancelled')
        await audit(place, asker.name, 'po_cancelled', about(before))
    }
    for (const order of stored.orders) if (order.status === 'draft') await dropLink(order.token)
    await rm(projectFile(place, project), { force: true })
    return leave(null)
  })
}

// ── The supplier ──

/** Where an order a link leads to lives: its project, or (null) the archive of deleted projects. */
type Found = { place: PurchasePlace; project: string | null; order: PurchaseOrder }

export const placeOf = (shop: string): PurchasePlace => ({
  kitchenDir: join(
    /*turbopackIgnore: true*/ accountsEnabled() ? shopDataDir(shop) : rootDataDir(),
    'kitchen',
  ),
  shop: accountsEnabled() ? shop : null,
})
const shopIsOpen = (shop: string) =>
  !accountsEnabled() || readAccounts().shops.some((s) => s.id === shop && !s.suspended)

/** The order a link leads to, if it is still out. */
async function follow(link: Link): Promise<Found | null> {
  if (!shopIsOpen(link.shop)) return null
  const place = placeOf(link.shop)
  const orders =
    link.project === null
      ? await readArchive(place)
      : (await readStored(place, link.project)).orders
  const order = orders.find((o) => o.id === link.order)
  return order?.token && order.status !== 'draft' ? { place, project: link.project, order } : null
}

/** Null when the key is unknown, replaced, taken back, or its shop is gone or suspended. */
async function findByToken(token: string): Promise<Found | null> {
  if (!PURCHASE_TOKEN.test(token)) return null
  const link = LinkSchema.safeParse(await readJson(linkFile(token)))
  const found = link.success ? await follow(link.data) : null
  // The order must still be out under this very key.
  return found && found.order.token === token ? found : null
}

export async function purchaseForSupplier(token: string): Promise<SupplierOrder | null> {
  const found = await findByToken(token)
  return found ? supplierOrder(found.order) : null
}

async function confirm(found: Found, who: string, note: string, now: Date) {
  // An order of a deleted project is called off or has arrived: there is nothing left to confirm.
  const project = found.project
  if (project === null) return 'not_allowed' as const
  return change<'gone' | 'not_allowed' | SupplierOrder>(found.place, project, async (stored) => {
    const index = stored.orders.findIndex((o) => o.id === found.order.id)
    const order = stored.orders[index]
    if (!order || order.token !== found.order.token || order.status === 'draft')
      return leave('gone')
    const moved = moveOrder(order, 'supplier', 'confirmed', who, now, { note })
    if (moved === 'not_allowed') return leave(moved)
    stored.orders[index] = moved
    await audit(found.place, who, 'po_confirmed', about(moved))
    return save(supplierOrder(moved))
  })
}

/** With the link alone: whoever holds it speaks for the supplier the order went to. */
export async function confirmByLink(token: string, note: string, now = new Date()) {
  const found = await findByToken(token)
  return found ? confirm(found, found.order.supplier?.name ?? '', note, now) : ('gone' as const)
}

/** Every order out to this supplier, from every shop, found by the links that name it. */
async function partnerOrders(partner: Partner): Promise<Found[]> {
  const names = await readdir(linksDir()).catch(() => [] as string[])
  const found: Found[] = []
  for (const name of names) {
    if (!/^[0-9a-f]{64}\.json$/.test(name)) continue
    const link = LinkSchema.safeParse(await readJson(join(linksDir(), name))).data
    if (link?.partner !== partner.id) continue
    const out = await follow(link)
    if (out && out.order.supplier?.id === partner.id) found.push(out)
  }
  return found
}

/** A supplier signed in to its desk sees what was sent to it, and nothing else. */
export async function ordersOfPartner(partner: Partner): Promise<SupplierOrder[]> {
  return (await partnerOrders(partner))
    .map(({ order }) => supplierOrder(order))
    .sort((a, b) => (b.sentAt ?? '').localeCompare(a.sentAt ?? ''))
}

export async function confirmByPartner(
  partner: Partner,
  id: string,
  note: string,
  now = new Date(),
): Promise<'gone' | 'not_allowed' | SupplierOrder> {
  const found = (await partnerOrders(partner)).find(({ order }) => order.id === id)
  return found ? confirm(found, partner.name, note, now) : 'gone'
}

// ── The platform ──

/** What went to each supplier each month, over every shop. */
export async function purchaseTotalsAll(): Promise<PurchaseTotal[]> {
  const shops = accountsEnabled()
    ? readAccounts()
        .shops.filter((shop) => kindOf(shop) === 'shop')
        .map((shop) => shop.id)
    : ['']
  const orders: { shop: string; order: PurchaseOrder }[] = []
  for (const shop of shops) {
    const place = placeOf(shop)
    for (const { order } of await ordersOfShop(place)) orders.push({ shop, order })
    for (const order of await readArchive(place).catch(() => [])) orders.push({ shop, order })
  }
  return purchaseTotals(orders)
}
