import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SAMPLE_PRICE_BOOK } from '@kitchen/quote/price-book'
import type { PurchaseOrder, SentLine } from '@kitchen/quote/purchase'
import type { Partner } from './market'
import {
  assignPurchase,
  confirmByLink,
  confirmByPartner,
  deletePurchases,
  discardPurchase,
  listPurchases,
  type MakeContext,
  makePurchases,
  moveShopPurchase,
  ordersOfPartner,
  type PurchaseAsker,
  type PurchasePlace,
  purchaseForSupplier,
  purchaseTotalsAll,
  relinkPurchase,
} from './purchase-store'

let dir: string
let place: PurchasePlace
const before = { data: process.env.PASCAL_DATA_DIR, accounts: process.env.KS_ACCOUNTS }
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ks-po-'))
  process.env.PASCAL_DATA_DIR = dir
  delete process.env.KS_ACCOUNTS
  place = { kitchenDir: join(dir, 'kitchen'), shop: null }
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  if (before.data === undefined) delete process.env.PASCAL_DATA_DIR
  else process.env.PASCAL_DATA_DIR = before.data
  if (before.accounts !== undefined) process.env.KS_ACCOUNTS = before.accounts
})

const owner: PurchaseAsker = { role: 'owner', name: 'Owner A' }
const staff: PurchaseAsker = { role: 'staff', name: 'Staff A' }
const supplier = (id: string, name: string): Partner => ({
  id,
  kind: 'supplier',
  status: 'approved',
  shopId: null,
  name,
  city: 'Almaty',
  phone: '+7 701 000 00 00',
  about: '',
  services: [],
  createdAt: '2026-11-01T00:00:00.000Z',
  rating: { sum: 0, count: 0 },
})
const tiles = supplier('TilesOneAAAA', 'Tiles One')
const boards = supplier('BoardsTwoBBB', 'Boards Two')
const TILE = 'Tile1234abcd'
const PROJECT = 'kitchen-1'
const sent = (sheets = 3): SentLine[] => [
  {
    id: 'carcassSheet.16',
    key: 'carcassSheet',
    group: 'boards',
    qty: sheets,
    unit: 'sheet',
    cost: sheets * 21_000,
    thickness: 16,
  },
  {
    id: 'front',
    key: 'front',
    group: 'fronts',
    qty: 2.4,
    unit: 'm2',
    cost: 60_000,
    materialId: SAMPLE_PRICE_BOOK.fronts[0]!.id,
  },
  { id: 'hinge', key: 'hinge', group: 'hardware', qty: 12, unit: 'pcs', cost: 14_400 },
  { id: 'assembly', key: 'assembly', group: 'services', qty: 6, unit: 'pcs', cost: 30_000 },
  {
    id: `s_floor@library:market-${TILE}`,
    key: 'surfaceFloor',
    group: 'works',
    qty: 10,
    unit: 'm2',
    cost: 75_000,
    name: 'Grey tile',
  },
]
const context: MakeContext = {
  projectName: 'Kitchen of Aigerim',
  book: SAMPLE_PRICE_BOOK,
  productSupplier: new Map([[TILE, tiles.id]]),
  suppliers: [tiles, boards],
}
const ownOrders = async () => (await listPurchases(place, owner, PROJECT)).orders as PurchaseOrder[]
const byGroup = async (group: string) => (await ownOrders()).find((o) => o.group === group)!

test('orders are made by supplier and kind; staff see no price and no link', async () => {
  expect(await makePurchases(place, owner, PROJECT, sent(), context)).toEqual({ held: [] })
  const orders = await ownOrders()
  expect(orders.map((o) => o.group)).toEqual([
    'c:boards',
    'c:fronts',
    'c:hardware',
    `p:${tiles.id}`,
  ])
  expect(orders.every((o) => o.status === 'draft' && o.token === null)).toBe(true)
  expect((await byGroup(`p:${tiles.id}`)).supplier?.name).toBe('Tiles One')
  expect((await byGroup('c:boards')).total).toBe(63_000)
  const seen = JSON.stringify(await listPurchases(place, staff, PROJECT))
  expect(seen).not.toContain('63000')
  expect(seen).not.toContain('unitCost')
  expect(await makePurchases(place, owner, PROJECT, sent().slice(3, 4), context)).toBe('empty')
})

test('a link leads the supplier to its order only, until it is replaced or taken back', async () => {
  await makePurchases(place, owner, PROJECT, sent(), context)
  const tile = await byGroup(`p:${tiles.id}`)
  expect(await moveShopPurchase(place, staff, PROJECT, tile.id, 'sent')).toBe('forbidden')
  expect(await moveShopPurchase(place, owner, PROJECT, tile.id, 'confirmed')).toBe('not_allowed')
  expect(await moveShopPurchase(place, owner, PROJECT, tile.id, 'sent')).toBe('ok')
  const token = (await byGroup(`p:${tiles.id}`)).token!
  const shown = await purchaseForSupplier(token)
  expect(shown?.total).toBe(75_000)
  expect(JSON.stringify(shown)).not.toMatch(/Aigerim|Owner A|kitchen-1/)
  expect(await purchaseForSupplier('x'.repeat(22))).toBeNull()
  expect((await ordersOfPartner(tiles)).map((o) => o.id)).toEqual([tile.id])
  expect(await ordersOfPartner(boards)).toEqual([])
  expect(await confirmByPartner(boards, tile.id, '')).toBe('gone')

  expect(await relinkPurchase(place, owner, PROJECT, tile.id)).toBe('ok')
  const fresh = (await byGroup(`p:${tiles.id}`)).token!
  expect(fresh).not.toBe(token)
  expect(await purchaseForSupplier(token)).toBeNull()
  expect(await confirmByLink(token, '')).toBe('gone')
  const confirmed = await confirmByLink(fresh, 'Wednesday')
  expect(confirmed).toMatchObject({ status: 'confirmed', note: 'Wednesday' })
  expect(await confirmByLink(fresh, '')).toBe('not_allowed')
  expect(await moveShopPurchase(place, staff, PROJECT, tile.id, 'arrived')).toBe('ok')
  expect((await listPurchases(place, staff, PROJECT)).progress).toEqual({
    orders: 4,
    sent: 1,
    arrived: 1,
  })
  const history = (await byGroup(`p:${tiles.id}`)).history.map((h) => `${h.who}:${h.to}`)
  expect(history).toEqual([
    'Owner A:draft',
    'Owner A:sent',
    'Tiles One:confirmed',
    'Staff A:arrived',
  ])

  // Taken back, the link stops working at once.
  const board = await byGroup('c:boards')
  await moveShopPurchase(place, owner, PROJECT, board.id, 'sent')
  const boardToken = (await byGroup('c:boards')).token!
  expect(await purchaseForSupplier(boardToken)).not.toBeNull()
  expect(await moveShopPurchase(place, owner, PROJECT, board.id, 'draft')).toBe('ok')
  expect(await purchaseForSupplier(boardToken)).toBeNull()
})

test('making again keeps what went out and remembers whom each kind goes to', async () => {
  await makePurchases(place, owner, PROJECT, sent(), context)
  const tile = await byGroup(`p:${tiles.id}`)
  await moveShopPurchase(place, owner, PROJECT, tile.id, 'sent')
  const board = await byGroup('c:boards')
  expect(await assignPurchase(place, owner, PROJECT, board.id, boards)).toBe('ok')
  expect(await assignPurchase(place, owner, PROJECT, tile.id, boards)).toBe('not_allowed')
  // The design changes: more boards.
  expect(await makePurchases(place, owner, PROJECT, sent(5), context)).toEqual({
    held: ['surfaces'],
  })
  const orders = await ownOrders()
  expect(orders.filter((o) => o.group === `p:${tiles.id}`).map((o) => [o.id, o.status])).toEqual([
    [tile.id, 'sent'],
  ])
  expect(orders.find((o) => o.id === tile.id)!.lines).toEqual(tile.lines)
  const remade = orders.find((o) => o.group === 'c:boards')!
  expect(remade.id).not.toBe(board.id)
  expect(remade.total).toBe(105_000)
  expect(remade.supplier?.id).toBe(boards.id)
  expect(orders).toHaveLength(4)
  expect(await discardPurchase(place, owner, PROJECT, remade.id)).toBe('ok')
  expect(await discardPurchase(place, owner, PROJECT, tile.id)).toBe('not_allowed')
  expect(await ownOrders()).toHaveLength(3)
})

test('a deleted project calls off what is out; the supplier still sees it, read only', async () => {
  await makePurchases(place, owner, PROJECT, sent(), context)
  const tile = await byGroup(`p:${tiles.id}`)
  const board = await byGroup('c:boards')
  await moveShopPurchase(place, owner, PROJECT, tile.id, 'sent')
  await moveShopPurchase(place, owner, PROJECT, board.id, 'sent')
  await moveShopPurchase(place, owner, PROJECT, board.id, 'arrived')
  const before = await purchaseTotalsAll()
  expect(before.find((row) => row.supplier === tiles.id)).toMatchObject({
    orders: 1,
    total: 75_000,
    cancelledOrders: 0,
    cancelled: 0,
  })
  const tileToken = (await byGroup(`p:${tiles.id}`)).token!
  const boardToken = (await byGroup('c:boards')).token!
  const now = new Date('2026-11-27T09:30:00.000Z')
  await deletePurchases(place, owner, PROJECT, now)
  expect(await ownOrders()).toEqual([])

  // The order still out is off, and says so; nobody can confirm it any more.
  const off = await purchaseForSupplier(tileToken)
  expect(off).toMatchObject({ status: 'cancelled', cancelledAt: now.toISOString(), total: 75_000 })
  expect(off!.history.at(-1)).toMatchObject({ side: 'shop', from: 'sent', to: 'cancelled' })
  expect(await confirmByLink(tileToken, '')).toBe('not_allowed')
  expect((await ordersOfPartner(tiles)).map((o) => [o.id, o.status])).toEqual([
    [tile.id, 'cancelled'],
  ])
  expect(await confirmByPartner(tiles, tile.id, '')).toBe('not_allowed')
  // What arrived stays as it was.
  expect((await purchaseForSupplier(boardToken))?.status).toBe('arrived')
  expect(readdirSync(join(dir, 'purchases'))).toHaveLength(2)

  // What was bought still counts; what was called off is counted apart.
  const after = await purchaseTotalsAll()
  expect(after.find((row) => row.supplier === tiles.id)).toMatchObject({
    orders: 0,
    total: 0,
    cancelledOrders: 1,
    cancelled: 75_000,
  })
  expect(after.find((row) => row.supplier === null)).toMatchObject({
    orders: 1,
    total: 63_000,
    cancelled: 0,
  })
  const archive = readFileSync(join(dir, 'kitchen', 'purchase-archive.json'), 'utf8')
  expect(JSON.parse(archive).orders).toHaveLength(2)
  expect(archive).not.toMatch(/Aigerim|kitchen-1/)

  // A project with only drafts leaves nothing behind.
  await makePurchases(place, owner, 'kitchen-2', sent(), context)
  await deletePurchases(place, owner, 'kitchen-2')
  expect(
    JSON.parse(readFileSync(join(dir, 'kitchen', 'purchase-archive.json'), 'utf8')).orders,
  ).toHaveLength(2)
  expect(readdirSync(join(dir, 'purchases'))).toHaveLength(2)
})
