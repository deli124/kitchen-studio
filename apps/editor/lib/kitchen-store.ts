import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import {
  DEFAULT_PROJECT_OPTIONS,
  type PriceBook,
  PriceBookSchema,
  type ProjectOptions,
  ProjectOptionsSchema,
  retailBook,
  SAMPLE_PRICE_BOOK,
} from '@kitchen/quote/price-book'
import { z } from 'zod'
import { readAccounts, shopDataDir } from './accounts'
import { currentDataDir, currentSession, isOwner } from './shop-context'

export async function kitchenDataDir() {
  return join(/*turbopackIgnore: true*/ await currentDataDir(), 'kitchen')
}

/** Shop prices and per-project choices live as JSON next to the shop's scene database. */
async function dataFile(...parts: string[]) {
  return join(/*turbopackIgnore: true*/ await kitchenDataDir(), ...parts)
}

export const PROJECT_ID = /^[A-Za-z0-9_-]{1,64}$/

export async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Write to a side file first: a crash must never leave half a price list. */
export async function writeJson(file: string, value: unknown) {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  await writeFile(temporary, JSON.stringify(value, null, 2))
  await rename(temporary, file)
}

const parseBook = (stored: unknown) =>
  stored === null ? SAMPLE_PRICE_BOOK : PriceBookSchema.parse(stored)

/**
 * A shop that has not written its company's name yet is still called something: the name its
 * account was opened under. Otherwise its customers' proposals and its suppliers' orders carry the
 * app's own name, and a supplier cannot tell who ordered.
 */
function named(book: PriceBook, shopName: string | undefined): PriceBook {
  return book.company.name.trim() || !shopName
    ? book
    : { ...book, company: { ...book.company, name: shopName } }
}

/** Purchase prices and margin. Only for owners, and for work done on the server. */
export async function readPriceBook(): Promise<PriceBook> {
  const book = parseBook(await readJson(await dataFile('prices.json')))
  return named(book, (await currentSession())?.shop.name)
}

/** What the person asking may see: staff get selling prices, with no way back to the purchase price. */
export async function visiblePriceBook(): Promise<PriceBook> {
  const book = await readPriceBook()
  return (await isOwner()) ? book : retailBook(book)
}

/** The name and phone on a customer's AR page, where nobody is signed in. */
export async function shopContact(shopId: string | null): Promise<PriceBook['company']> {
  const dir = shopId === null ? await currentDataDir() : shopDataDir(shopId)
  const book = parseBook(
    await readJson(join(/*turbopackIgnore: true*/ dir, 'kitchen', 'prices.json')),
  )
  return named(book, shopId ? readAccounts().shops.find((s) => s.id === shopId)?.name : undefined)
    .company
}

/** The town a shop works in, as written in its contract settings: empty when nobody wrote it. */
export async function shopCity(shopId: string | null): Promise<string> {
  const dir = shopId === null ? await currentDataDir() : shopDataDir(shopId)
  return parseBook(await readJson(join(/*turbopackIgnore: true*/ dir, 'kitchen', 'prices.json')))
    .contract.city
}

export const HiddenFinishesSchema = z
  .object({ hidden: z.array(z.string().regex(/^library:[a-z0-9-]{1,60}$/)).max(200) })
  .strict()

/** Finishes this shop does not sell. Projects that already use one keep it. */
export async function readHiddenFinishes(): Promise<string[]> {
  return (
    HiddenFinishesSchema.safeParse(await readJson(await dataFile('finishes.json'))).data?.hidden ??
    []
  )
}

export async function writeHiddenFinishes(hidden: string[]) {
  await writeJson(await dataFile('finishes.json'), HiddenFinishesSchema.parse({ hidden }))
}

export async function writePriceBook(book: PriceBook) {
  await writeJson(await dataFile('prices.json'), PriceBookSchema.parse(book))
}

export async function readOptions(id: string, kitchenDir?: string): Promise<ProjectOptions> {
  if (!PROJECT_ID.test(id)) throw new Error('Invalid project id')
  const stored = await readJson(
    join(
      /*turbopackIgnore: true*/ kitchenDir ?? (await kitchenDataDir()),
      'projects',
      `${id}.json`,
    ),
  )
  if (stored === null) return DEFAULT_PROJECT_OPTIONS
  return ProjectOptionsSchema.parse(stored)
}

/** A deleted project must not leave the customer's name and phone behind. */
export async function deleteOptions(id: string) {
  if (!PROJECT_ID.test(id)) return
  await rm(await dataFile('projects', `${id}.json`), { force: true })
}

/** Two windows may save one project at once; changes to a file are applied one after another. */
const queues = new Map<string, Promise<unknown>>()
export function inOrder<T>(key: string, work: () => Promise<T>): Promise<T> {
  const next = (queues.get(key) ?? Promise.resolve()).then(work, work)
  queues.set(key, next)
  void next.finally(() => queues.get(key) === next && queues.delete(key)).catch(() => {})
  return next
}

/** The order is edited on the board too, so a quote window never overwrites it. */
export async function writeOptions(id: string, options: ProjectOptions): Promise<ProjectOptions> {
  return inOrder(await dataFile(id), async () => {
    const next = ProjectOptionsSchema.parse({ ...options, order: (await readOptions(id)).order })
    await writeJson(await dataFile('projects', `${id}.json`), next)
    return next
  })
}

export async function writeOrder(
  id: string,
  patch: Partial<ProjectOptions['order']>,
  kitchenDir?: string,
): Promise<ProjectOptions> {
  const dir = kitchenDir ?? (await kitchenDataDir())
  return inOrder(join(/*turbopackIgnore: true*/ dir, id), async () => {
    const current = await readOptions(id, dir)
    const order = { ...current.order, ...patch }
    // The list of payments is the truth; a bare sum counts only where there is no list yet.
    if (order.payments.length > 0 || patch.payments)
      order.paid = order.payments.reduce((sum, payment) => sum + payment.amount, 0)
    const next = ProjectOptionsSchema.parse({ ...current, order })
    await writeJson(join(/*turbopackIgnore: true*/ dir, 'projects', `${id}.json`), next)
    return next
  })
}
