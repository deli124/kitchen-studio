import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { rootDataDir } from './accounts'
import { inOrder, readJson, writeJson } from './kitchen-store'

/**
 * What furniture shops, their customers, renovation crews and suppliers of materials share: who has
 * joined, what suppliers sell, and what a customer and a crew have said to each other about a job.
 * It lives beside the shops' folders, not inside one, because it belongs to none of them.
 *
 * Small JSON files rewritten whole, one change at a time: a town's worth of crews, not a marketplace
 * of millions.
 */
const marketDir = () => join(/*turbopackIgnore: true*/ rootDataDir(), 'market')
const file = (name: string) => join(/*turbopackIgnore: true*/ marketDir(), name)
const newId = () => randomBytes(9).toString('base64url')
const ID = /^[A-Za-z0-9_-]{12}$/
const text = (max: number) => z.string().trim().max(max)
const money = z.number().finite().min(0).max(1e10)

// ── Partners ──

export const PARTNER_KINDS = ['crew', 'supplier'] as const
export type PartnerKind = (typeof PARTNER_KINDS)[number]
/** What a crew does. Shown to customers as words they would use themselves. */
export const CREW_SERVICES = [
  'kitchenFitting',
  'fullRenovation',
  'tiling',
  'plumbing',
  'electrics',
  'painting',
  'floors',
  'ceilings',
] as const

export const ProfileSchema = z.object({
  name: text(120).min(2),
  city: text(60).min(2),
  phone: text(40).min(5),
  about: text(1200),
  services: z.array(z.enum(CREW_SERVICES)).max(CREW_SERVICES.length).default([]),
})
export type Profile = z.infer<typeof ProfileSchema>

const PartnerSchema = ProfileSchema.extend({
  id: z.string().regex(ID),
  kind: z.enum(PARTNER_KINDS),
  /** `pending` until the platform's administrator lets them in; `paused` hides them again. */
  status: z.enum(['pending', 'approved', 'paused']),
  /** The account they sign in with, once approved. */
  shopId: z.string().max(20).nullable(),
  createdAt: z.string().max(40),
  rating: z.object({ sum: z.number().min(0), count: z.number().int().min(0) }),
})
export type Partner = z.infer<typeof PartnerSchema>
/** What anyone may know about a partner. */
export type PublicPartner = Pick<
  Partner,
  'id' | 'kind' | 'name' | 'city' | 'phone' | 'about' | 'services'
> & { stars: number | null; ratings: number }

export const publicPartner = (p: Partner): PublicPartner => ({
  id: p.id,
  kind: p.kind,
  name: p.name,
  city: p.city,
  phone: p.phone,
  about: p.about,
  services: p.services,
  stars: p.rating.count > 0 ? Math.round((p.rating.sum / p.rating.count) * 10) / 10 : null,
  ratings: p.rating.count,
})

const MAX_PARTNERS = 2000
const MAX_PENDING = 300

async function readPartners(): Promise<Partner[]> {
  return z.array(PartnerSchema).parse((await readJson(file('partners.json'))) ?? [])
}
const changePartners = <T>(change: (partners: Partner[]) => T | Promise<T>) =>
  inOrder(file('partners.json'), async () => {
    const partners = await readPartners()
    const result = await change(partners)
    await writeJson(file('partners.json'), partners)
    return result
  })

export async function listPartners(): Promise<Partner[]> {
  return readPartners()
}

export async function approvedPartners(kind: PartnerKind): Promise<Partner[]> {
  return (await readPartners()).filter((p) => p.kind === kind && p.status === 'approved')
}

/** A town's name as people type it: no case, no spaces around, ё as е, no "г." in front. */
const town = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/^г\.\s*/, '')
    .replace(/\s+/g, ' ')

/**
 * The crews a shop's customer is shown: those of the shop's own town. All of them when the shop
 * has not said its town, or no crew has joined there yet, rather than none; and always a crew the
 * customer is already talking to.
 */
export function crewsFor<T extends Pick<Partner, 'id' | 'city'>>(
  crews: T[],
  city: string,
  talking: readonly string[] = [],
): T[] {
  if (!town(city)) return crews
  const here = crews.filter((crew) => town(crew.city) === town(city) || talking.includes(crew.id))
  return here.some((crew) => town(crew.city) === town(city)) ? here : crews
}

export async function partnerOfShop(shopId: string): Promise<Partner | null> {
  return (await readPartners()).find((p) => p.shopId === shopId) ?? null
}

/** Anyone may ask to join. Nothing is shown to customers until an administrator says yes. */
export async function applyToJoin(
  kind: PartnerKind,
  profile: Profile,
  now = Date.now(),
): Promise<Partner | 'full'> {
  return changePartners((partners) => {
    if (
      partners.length >= MAX_PARTNERS ||
      partners.filter((p) => p.status === 'pending').length >= MAX_PENDING
    )
      return 'full'
    const partner: Partner = {
      ...profile,
      services: kind === 'crew' ? profile.services : [],
      id: newId(),
      kind,
      status: 'pending',
      shopId: null,
      createdAt: new Date(now).toISOString(),
      rating: { sum: 0, count: 0 },
    }
    partners.push(partner)
    return partner
  })
}

/** Ties the application to the account made for it and shows the partner to everyone. */
export async function approvePartner(id: string, shopId: string): Promise<Partner | null> {
  return changePartners((partners) => {
    const partner = partners.find((p) => p.id === id && p.status === 'pending')
    if (!partner) return null
    partner.status = 'approved'
    partner.shopId = shopId
    return partner
  })
}

export async function setPartnerPaused(id: string, paused: boolean): Promise<boolean> {
  return changePartners((partners) => {
    const partner = partners.find((p) => p.id === id && p.status !== 'pending')
    if (partner) partner.status = paused ? 'paused' : 'approved'
    return !!partner
  })
}

/** An application that was not let in. Partners who were are paused instead, so their deals stay. */
export async function rejectApplication(id: string): Promise<boolean> {
  return changePartners((partners) => {
    const index = partners.findIndex((p) => p.id === id && p.status === 'pending')
    if (index >= 0) partners.splice(index, 1)
    return index >= 0
  })
}

export async function updateProfile(shopId: string, profile: Profile): Promise<Partner | null> {
  return changePartners((partners) => {
    const partner = partners.find((p) => p.shopId === shopId)
    if (!partner) return null
    Object.assign(partner, profile, { services: partner.kind === 'crew' ? profile.services : [] })
    return partner
  })
}

// ── A customer and a crew agreeing on a job ──

const MessageSchema = z.object({
  from: z.enum(['customer', 'crew']),
  text: text(600),
  /** What this side would do the job for, or pay for it. */
  price: money.nullable(),
  at: z.string().max(40),
})
const DealSchema = z.object({
  id: z.string().regex(ID),
  crewId: z.string().regex(ID),
  /** The customer is whoever holds the link to this proposal; only its hash is kept here. */
  customerKey: z.string().length(64),
  projectName: text(200),
  shopName: text(120),
  customerName: text(120),
  customerPhone: text(60),
  status: z.enum(['talking', 'agreed', 'declined']),
  messages: z.array(MessageSchema).max(80),
  agreed: z.object({ price: money, at: z.string().max(40) }).nullable(),
  rating: z
    .object({ stars: z.number().int().min(1).max(5), text: text(600), at: z.string().max(40) })
    .nullable(),
  createdAt: z.string().max(40),
  /**
   * Which shop's project the job is, so that once it is agreed the crew can read its drawings and
   * quantities (never its prices). The customer's link itself is never kept. Left out by deals made
   * before there was this; `shop` is null without accounts.
   */
  job: z
    .object({ shop: z.string().max(20).nullable(), project: z.string().max(64) })
    .nullable()
    .optional(),
})
export type Deal = z.infer<typeof DealSchema>
export type DealProblem = 'missing' | 'closed' | 'no_price' | 'full' | 'rated' | 'not_agreed'

const MAX_DEALS_PER_CUSTOMER = 6
const MAX_DEALS = 20_000
export const customerKeyOf = (token: string) => createHash('sha256').update(token).digest('hex')

async function readDeals(): Promise<Deal[]> {
  return z.array(DealSchema).parse((await readJson(file('deals.json'))) ?? [])
}
const changeDeals = <T>(change: (deals: Deal[]) => T | Promise<T>) =>
  inOrder(file('deals.json'), async () => {
    const deals = await readDeals()
    const result = await change(deals)
    await writeJson(file('deals.json'), deals)
    return result
  })

export async function dealsOfCustomer(token: string): Promise<Deal[]> {
  const key = customerKeyOf(token)
  return (await readDeals()).filter((d) => d.customerKey === key)
}

export async function dealsOfCrew(crewId: string): Promise<Deal[]> {
  return (await readDeals()).filter((d) => d.crewId === crewId)
}

/** What a crew's desk is told about a deal: not the customer's key, and not where the job is kept. */
export type CrewDeal = Omit<Deal, 'customerKey' | 'job'> & { drawings: boolean }
export const dealForCrew = ({ customerKey: _key, job, ...deal }: Deal): CrewDeal => ({
  ...deal,
  drawings: deal.status === 'agreed' && !!job,
})

/** The job behind a deal this crew has agreed on, or null for anything else. */
export async function agreedJob(
  crewId: string,
  dealId: string,
): Promise<{ deal: Deal; job: NonNullable<Deal['job']> } | null> {
  if (!ID.test(dealId)) return null
  const deal = (await readDeals()).find((d) => d.id === dealId && d.crewId === crewId)
  return deal?.status === 'agreed' && deal.job ? { deal, job: deal.job } : null
}

export type Word = { text: string; price: number | null }

/** The customer writes to a crew for the first time. One conversation per crew. */
export async function askCrew(
  token: string,
  crewId: string,
  about: Pick<Deal, 'projectName' | 'shopName' | 'customerName' | 'customerPhone'>,
  word: Word,
  now = Date.now(),
  job: Deal['job'] = null,
): Promise<Deal | DealProblem> {
  if (!(await approvedPartners('crew')).some((p) => p.id === crewId)) return 'missing'
  const key = customerKeyOf(token)
  return changeDeals((deals) => {
    const mine = deals.filter((d) => d.customerKey === key)
    const existing = mine.find((d) => d.crewId === crewId)
    if (existing) return say(existing, 'customer', word, now)
    if (mine.length >= MAX_DEALS_PER_CUSTOMER || deals.length >= MAX_DEALS) return 'full'
    const at = new Date(now).toISOString()
    const deal: Deal = {
      id: newId(),
      crewId,
      customerKey: key,
      ...about,
      status: 'talking',
      messages: [{ from: 'customer', ...word, at }],
      agreed: null,
      rating: null,
      createdAt: at,
      job,
    }
    deals.push(deal)
    return deal
  })
}

function say(deal: Deal, from: 'customer' | 'crew', word: Word, now: number): Deal | DealProblem {
  if (deal.status !== 'talking') return 'closed'
  if (deal.messages.length >= 80) return 'full'
  deal.messages.push({ from, ...word, at: new Date(now).toISOString() })
  return deal
}

/** The price the other side last named: what `from` would be agreeing to. */
export function priceOnTheTable(deal: Deal, from: 'customer' | 'crew'): number | null {
  for (let i = deal.messages.length - 1; i >= 0; i--) {
    const message = deal.messages[i]!
    if (message.price !== null) return message.from === from ? null : message.price
  }
  return null
}

type Side = { by: 'customer'; token: string } | { by: 'crew'; crewId: string }
const own = (deal: Deal, side: Side) =>
  side.by === 'customer'
    ? deal.customerKey === customerKeyOf(side.token)
    : deal.crewId === side.crewId

/** Another message, with or without a price. Each side reaches only its own conversations. */
export async function sayInDeal(
  side: Side,
  dealId: string,
  word: Word,
  now = Date.now(),
): Promise<Deal | DealProblem> {
  return changeDeals((deals) => {
    const deal = deals.find((d) => d.id === dealId && own(d, side))
    return deal ? say(deal, side.by, word, now) : 'missing'
  })
}

/** Takes the price the other side last named. Nobody can agree to a price of their own. */
export async function agreeInDeal(
  side: Side,
  dealId: string,
  now = Date.now(),
): Promise<Deal | DealProblem> {
  return changeDeals((deals) => {
    const deal = deals.find((d) => d.id === dealId && own(d, side))
    if (!deal) return 'missing'
    if (deal.status !== 'talking') return 'closed'
    const price = priceOnTheTable(deal, side.by)
    if (price === null) return 'no_price'
    deal.status = 'agreed'
    deal.agreed = { price, at: new Date(now).toISOString() }
    return deal
  })
}

export async function declineDeal(side: Side, dealId: string): Promise<Deal | DealProblem> {
  return changeDeals((deals) => {
    const deal = deals.find((d) => d.id === dealId && own(d, side))
    if (!deal) return 'missing'
    if (deal.status !== 'talking') return 'closed'
    deal.status = 'declined'
    return deal
  })
}

/** Once, by the customer, and only for a job that was agreed: nobody rates a crew they never hired. */
export async function rateCrew(
  token: string,
  dealId: string,
  stars: number,
  words: string,
  now = Date.now(),
): Promise<Deal | DealProblem> {
  const rated = await changeDeals((deals) => {
    const deal = deals.find((d) => d.id === dealId && d.customerKey === customerKeyOf(token))
    if (!deal) return 'missing' as const
    if (deal.status !== 'agreed') return 'not_agreed' as const
    if (deal.rating) return 'rated' as const
    deal.rating = { stars, text: words, at: new Date(now).toISOString() }
    return deal
  })
  if (typeof rated !== 'string')
    await changePartners((partners) => {
      const crew = partners.find((p) => p.id === rated.crewId)
      if (crew) crew.rating = { sum: crew.rating.sum + stars, count: crew.rating.count + 1 }
    })
  return rated
}

/** What customers wrote about a crew, newest first, without saying who they are. */
export async function reviewsOf(
  crewId: string,
): Promise<{ stars: number; text: string; at: string }[]> {
  return (await readDeals())
    .filter((d) => d.crewId === crewId && d.rating)
    .map((d) => d.rating!)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 20)
}

// ── What suppliers sell ──

export const PRODUCT_CATEGORIES = [
  'tile',
  'flooring',
  'wallPanel',
  'worktop',
  'front',
  'hardware',
  'sanitary',
  'lighting',
  'furniture',
  'other',
] as const
const FILE_NAME = /^[A-Za-z0-9_-]{12}\.(webp|jpg|png|glb)$/

export const ProductInput = z.object({
  name: text(120).min(2),
  category: z.enum(PRODUCT_CATEGORIES),
  /**
   * `surface`: something laid or stuck on, known by a picture of its face and the size of one
   * piece. `object`: something that stands in the room, known by its three sizes.
   */
  shape: z.enum(['surface', 'object']),
  unit: z.enum(['m2', 'm', 'pcs']),
  price: money,
  /** Millimetres: one tile or board for a surface; width, height and depth for an object. */
  width: z.number().int().min(10).max(6000),
  height: z.number().int().min(10).max(6000),
  depth: z.number().int().min(0).max(6000),
  note: text(600),
})
export type ProductInput = z.infer<typeof ProductInput>
const ProductSchema = ProductInput.extend({
  id: z.string().regex(ID),
  partnerId: z.string().regex(ID),
  photo: z.string().regex(FILE_NAME).nullable(),
  /** A GLB to stand in a room; how it was made is kept so nobody takes a box for a scan. */
  model: z.string().regex(FILE_NAME).nullable(),
  modelBy: z.enum(['ai', 'box']).nullable(),
  createdAt: z.string().max(40),
})
export type Product = z.infer<typeof ProductSchema>

const MAX_PRODUCTS_PER_SUPPLIER = 400

async function readProducts(): Promise<Product[]> {
  return z.array(ProductSchema).parse((await readJson(file('products.json'))) ?? [])
}
const changeProducts = <T>(change: (products: Product[]) => T | Promise<T>) =>
  inOrder(file('products.json'), async () => {
    const products = await readProducts()
    const result = await change(products)
    await writeJson(file('products.json'), products)
    return result
  })

export async function productsOf(partnerId: string): Promise<Product[]> {
  return (await readProducts()).filter((p) => p.partnerId === partnerId)
}

export async function saveProduct(
  partnerId: string,
  input: ProductInput,
  id: string | null,
  now = Date.now(),
): Promise<Product | 'missing' | 'full'> {
  return changeProducts((products) => {
    if (id) {
      const product = products.find((p) => p.id === id && p.partnerId === partnerId)
      if (!product) return 'missing'
      Object.assign(product, input)
      return product
    }
    if (products.filter((p) => p.partnerId === partnerId).length >= MAX_PRODUCTS_PER_SUPPLIER)
      return 'full'
    const product: Product = {
      ...input,
      id: newId(),
      partnerId,
      photo: null,
      model: null,
      modelBy: null,
      createdAt: new Date(now).toISOString(),
    }
    products.push(product)
    return product
  })
}

const filesDir = (partnerId: string) => {
  if (!ID.test(partnerId)) throw new Error('Invalid partner id')
  return join(/*turbopackIgnore: true*/ marketDir(), 'files', partnerId)
}

export async function deleteProduct(partnerId: string, id: string): Promise<boolean> {
  const gone = await changeProducts((products) => {
    const index = products.findIndex((p) => p.id === id && p.partnerId === partnerId)
    return index >= 0 ? products.splice(index, 1)[0]! : null
  })
  for (const name of [gone?.photo, gone?.model])
    if (name) await rm(join(/*turbopackIgnore: true*/ filesDir(partnerId), name), { force: true })
  return !!gone
}

export const MAX_PHOTO_BYTES = 3 * 1024 * 1024
export const MAX_MODEL_BYTES = 24 * 1024 * 1024

/** Told by its first bytes, never by what the sender calls it. */
export function fileKind(bytes: Uint8Array): 'webp' | 'jpg' | 'png' | 'glb' | null {
  const at = (i: number) => bytes[i]
  const ascii = (from: number, word: string) =>
    [...word].every((letter, i) => at(from + i) === letter.charCodeAt(0))
  if (bytes.length < 16) return null
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'webp'
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'jpg'
  if (at(0) === 0x89 && ascii(1, 'PNG')) return 'png'
  if (ascii(0, 'glTF') && at(4) === 2) return 'glb'
  return null
}

/** A photo or a model for one of the supplier's own products. The old one is removed. */
export async function saveProductFile(
  partnerId: string,
  productId: string,
  what: 'photo' | 'model',
  bytes: Uint8Array,
  modelBy: 'ai' | 'box' | null = null,
): Promise<Product | 'missing' | 'bad_file' | 'too_large'> {
  const kind = fileKind(bytes)
  const picture = kind === 'webp' || kind === 'jpg' || kind === 'png'
  if (what === 'photo' ? !picture : kind !== 'glb') return 'bad_file'
  if (bytes.length > (what === 'photo' ? MAX_PHOTO_BYTES : MAX_MODEL_BYTES)) return 'too_large'
  const name = `${newId()}.${kind}`
  const dir = filesDir(partnerId)
  const product = await changeProducts(async (products) => {
    const found = products.find((p) => p.id === productId && p.partnerId === partnerId)
    if (!found) return 'missing' as const
    await mkdir(dir, { recursive: true })
    await writeFile(join(/*turbopackIgnore: true*/ dir, name), bytes)
    const old = found[what]
    found[what] = name
    if (what === 'model') found.modelBy = modelBy
    return { found, old }
  })
  if (product === 'missing') return 'missing'
  if (product.old) await rm(join(/*turbopackIgnore: true*/ dir, product.old), { force: true })
  return product.found
}

/** Null unless the file belongs to a supplier who is shown to everyone. */
export async function readMarketFile(
  partnerId: string,
  name: string,
): Promise<{ bytes: Uint8Array; kind: 'webp' | 'jpg' | 'png' | 'glb' } | null> {
  if (!ID.test(partnerId) || !FILE_NAME.test(name)) return null
  if (!(await approvedPartners('supplier')).some((p) => p.id === partnerId)) return null
  const bytes = await readFile(join(/*turbopackIgnore: true*/ filesDir(partnerId), name)).catch(
    () => null,
  )
  return bytes ? { bytes, kind: name.split('.').pop() as 'webp' | 'jpg' | 'png' | 'glb' } : null
}

export async function readOwnProductFile(
  partnerId: string,
  name: string,
): Promise<Uint8Array | null> {
  if (!FILE_NAME.test(name)) return null
  return readFile(join(/*turbopackIgnore: true*/ filesDir(partnerId), name)).catch(() => null)
}

export type CatalogProduct = Product & {
  /** The shop's own upload, seen by that shop only, rather than something a supplier sells. */
  own?: boolean
  supplier: PublicPartner
  photoUrl: string | null
  modelUrl: string | null
}

/** Everything approved suppliers sell, for shops to design with. */
export async function catalog(): Promise<CatalogProduct[]> {
  const suppliers = new Map((await approvedPartners('supplier')).map((p) => [p.id, p]))
  return (await readProducts())
    .filter((product) => suppliers.has(product.partnerId))
    .map((product) => ({
      ...product,
      supplier: publicPartner(suppliers.get(product.partnerId)!),
      photoUrl: product.photo ? marketFileUrl(product.partnerId, product.photo) : null,
      modelUrl: product.model ? marketFileUrl(product.partnerId, product.model) : null,
    }))
}

export const marketFileUrl = (partnerId: string, name: string) =>
  `/api/market/files/${partnerId}/${name}`
