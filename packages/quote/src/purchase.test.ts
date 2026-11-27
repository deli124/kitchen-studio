import { describe, expect, test } from 'bun:test'
import { buildKitchen, DEFAULT_BRIEF } from './layout'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import {
  cancelOrder,
  canMove,
  groupPurchases,
  lineProduct,
  mayEverMove,
  moveOrder,
  movesFrom,
  orderNumber,
  orderTotal,
  PURCHASE_STATES,
  type PurchaseActor,
  type PurchaseGroup,
  type PurchaseOrder,
  PurchaseOrderSchema,
  purchaseCategory,
  purchaseLines,
  purchaseProgress,
  purchaseTotals,
  regroup,
  type SentLine,
  SentLineSchema,
  staffOrder,
  supplierOrder,
} from './purchase'
import { buildQuote } from './quote'

const book = { ...SAMPLE_PRICE_BOOK, brands: { hinge: 'Blum' } }
const quote = buildQuote(buildKitchen({ ...DEFAULT_BRIEF }), book, {
  ...DEFAULT_PROJECT_OPTIONS,
  install: true,
  delivery: true,
})
/** What the browser sends: the quote's lines without what the customer pays. */
const sent: SentLine[] = quote.lines.map(({ price: _price, ...line }) => SentLineSchema.parse(line))
const TILE = 'Tile1234abcd'
const tile: SentLine = {
  id: `s_floor@library:market-${TILE}`,
  key: 'surfaceFloor',
  group: 'works',
  qty: 12.5,
  unit: 'm2',
  cost: 93_750,
  name: 'Grey tile 60×60',
}
const laying: SentLine = {
  id: 'w_floorTile',
  key: 'w_floorTile',
  group: 'works',
  qty: 12,
  unit: 'm2',
  cost: 108_000,
}
const SUPPLIER = 'SupplierAAAA'

function order(group: PurchaseGroup, status: PurchaseOrder['status'] = 'draft'): PurchaseOrder {
  return PurchaseOrderSchema.parse({
    id: `${group.category.slice(0, 6).padEnd(6, 'x')}000000`,
    number: '20261127-ABCD-1',
    group: group.group,
    category: group.category,
    project: 'abcdef',
    projectName: 'Kitchen of Aigerim',
    supplier: group.supplier
      ? { id: group.supplier, name: 'Tiles One', phone: '+7 701 000 00 00', city: 'Almaty' }
      : null,
    company: { name: 'Shop A', phone: '', address: '' },
    currency: 'KZT',
    isSample: false,
    lines: group.lines,
    total: orderTotal(group.lines),
    status,
    token: status === 'draft' ? null : 'T'.repeat(22),
    sentAt: status === 'draft' ? null : '2026-11-27T10:00:00.000Z',
    note: '',
    history: [
      { at: '2026-11-27T09:00:00.000Z', who: 'Owner A', side: 'shop', from: null, to: 'draft' },
    ],
    createdAt: '2026-11-27T09:00:00.000Z',
    createdBy: 'Owner A',
  })
}

describe('what is bought', () => {
  test('materials are bought; the shop’s own and the builders’ work is not', () => {
    const kinds = new Map(sent.map((line) => [line.key, purchaseCategory(line)]))
    expect(kinds.get('carcassSheet')).toBe('boards')
    expect(kinds.get('edge')).toBe('boards')
    expect(kinds.get('front')).toBe('fronts')
    expect(kinds.get('worktop')).toBe('worktop')
    expect(kinds.get('sinkCutout')).toBe('worktop')
    expect(kinds.get('plinth')).toBe('accessories')
    expect(kinds.get('hinge')).toBe('hardware')
    // Cutting the boards is the shop's own work too, not something a supplier is paid for.
    expect(kinds.has('cutting')).toBe(true)
    for (const own of ['cutting', 'assembly', 'install', 'delivery'])
      expect(kinds.get(own)).toBeNull()
    expect(purchaseCategory(tile)).toBe('surfaces')
    expect(purchaseCategory(laying)).toBeNull()
    expect(purchaseCategory({ key: 'wasteBin', group: 'hardware' })).toBe('accessories')
  })

  test('lines keep the quantity and the purchase price, named as the price list names them', () => {
    const lines = purchaseLines([...sent, tile, laying], book)
    expect(lines.some((line) => ['assembly', 'cutting', 'w_floorTile'].includes(line.key))).toBe(
      false,
    )
    const front = lines.find((line) => line.key === 'front')!
    const source = quote.lines.find((line) => line.key === 'front')!
    expect(front.qty).toBe(source.qty)
    expect(front.cost).toBe(source.cost)
    expect(front.unitCost).toBeCloseTo(source.cost / source.qty, 1)
    expect(front.names?.ru).toBe(book.fronts.find((f) => f.id === source.materialId)!.names.ru)
    expect(lines.find((line) => line.key === 'hinge')!.brand).toBe('Blum')
    const board = lines.find((line) => line.key === 'carcassSheet')!
    expect(board.thickness).toBeGreaterThan(0)
    expect(board.unitCost).toBe(
      book.carcassSheets.find((s) => s.thickness === board.thickness)!.price,
    )
    const laid = lines.find((line) => line.key === 'surfaceFloor')!
    expect(laid.product).toBe(TILE)
    expect(laid.names?.zh).toBe('Grey tile 60×60')
    expect(laid.unitCost).toBe(7500)
    // Nothing of what the customer pays comes along.
    expect(JSON.stringify(lines)).not.toContain('"price"')
  })

  test('a line names a supplier’s product only when it is one', () => {
    expect(lineProduct(tile)).toBe(TILE)
    expect(lineProduct({ id: 's_wall@library:market-Tile1234abcd' })).toBe(TILE)
    expect(lineProduct({ id: 's_floor@library:cc0-oak' })).toBeNull()
    expect(lineProduct({ id: 'front@market-Tile1234abcd' })).toBeNull()
  })
})

describe('one order for each supplier', () => {
  const lines = purchaseLines([...sent, tile], book)

  test('a chosen supplier’s products go to it, the rest by kind to nobody yet', () => {
    const groups = groupPurchases(lines, (product) => (product === TILE ? SUPPLIER : null))
    const keys = groups.map((group) => group.group)
    expect(keys).toEqual([
      'c:boards',
      'c:fronts',
      'c:worktop',
      'c:hardware',
      'c:accessories',
      `p:${SUPPLIER}`,
    ])
    expect(groups.find((g) => g.group === `p:${SUPPLIER}`)!.supplier).toBe(SUPPLIER)
    expect(groups.filter((g) => g.group.startsWith('c:')).every((g) => g.supplier === null)).toBe(
      true,
    )
    // Every bought line is in exactly one order.
    expect(groups.flatMap((g) => g.lines)).toHaveLength(lines.length)
    expect(groups.reduce((sum, g) => sum + orderTotal(g.lines), 0)).toBe(orderTotal(lines))
  })

  test('a product of a supplier who is gone is bought like anything else', () => {
    const groups = groupPurchases(lines, () => null)
    expect(groups.find((g) => g.group === 'c:surfaces')!.lines[0]!.product).toBe(TILE)
  })

  test('a kind goes to the supplier the shop last sent it to', () => {
    const groups = groupPurchases(lines, () => null, { boards: SUPPLIER })
    expect(groups.find((g) => g.group === 'c:boards')!.supplier).toBe(SUPPLIER)
    expect(groups.find((g) => g.group === 'c:fronts')!.supplier).toBeNull()
  })

  test('the number says the day, the project and which one', () => {
    expect(orderNumber(new Date('2026-11-27T20:00:00Z'), 'ab-Cd9xyz', 3)).toBe('20261128-ABCD-3')
  })
})

describe('frozen once made', () => {
  const first = groupPurchases(purchaseLines(sent, book), () => null)
  test('making again replaces the drafts and leaves what went out as it was sent', () => {
    const boards = order(first.find((g) => g.group === 'c:boards')!, 'sent')
    const fronts = order(first.find((g) => g.group === 'c:fronts')!)
    // The design changes: a different number of boards, another front.
    const changed = groupPurchases(
      purchaseLines(
        sent.map((line) =>
          line.key === 'carcassSheet' || line.key === 'front'
            ? { ...line, qty: line.qty + 1, cost: line.cost * 2 }
            : line,
        ),
        book,
      ),
      () => null,
    )
    const { keep, make, held } = regroup([boards, fronts], changed)
    expect(keep).toEqual([boards])
    expect(held.map((g) => g.group)).toEqual(['c:boards'])
    expect(make.map((g) => g.group)).not.toContain('c:boards')
    expect(make.map((g) => g.group)).toContain('c:fronts')
    expect(keep[0]!.lines).toEqual(boards.lines)
    // Taken back to a draft, it is made again from the design as it is now.
    const back = moveOrder(boards, 'owner', 'draft', 'Owner A', new Date())
    expect(back).not.toBe('not_allowed')
    expect(regroup([back as PurchaseOrder], changed).make.map((g) => g.group)).toContain('c:boards')
  })
})

describe('who moves an order on', () => {
  const all: PurchaseActor[] = ['owner', 'staff', 'supplier']
  const allowed = (actor: PurchaseActor) =>
    PURCHASE_STATES.flatMap((from) =>
      PURCHASE_STATES.filter((to) => canMove(actor, from, to)).map((to) => `${from}>${to}`),
    )

  test('each side has its own steps and no others', () => {
    expect(allowed('owner')).toEqual([
      'draft>sent',
      'sent>draft',
      'sent>arrived',
      'confirmed>draft',
      'confirmed>arrived',
      'arrived>confirmed',
    ])
    expect(allowed('staff')).toEqual(['sent>arrived', 'confirmed>arrived'])
    expect(allowed('supplier')).toEqual(['sent>confirmed'])
    for (const actor of all)
      for (const state of PURCHASE_STATES) expect(canMove(actor, state, state)).toBe(false)
    expect(movesFrom('owner', 'draft')).toEqual(['sent'])
    expect(mayEverMove('staff', 'sent')).toBe(false)
    expect(mayEverMove('supplier', 'arrived')).toBe(false)
  })

  const group = groupPurchases(purchaseLines(sent, book), () => null)[0]!
  const now = new Date('2026-11-27T12:00:00Z')

  test('sending needs a link; the move is written down', () => {
    const draft = order(group)
    expect(moveOrder(draft, 'owner', 'sent', 'Owner A', now)).toBe('not_allowed')
    const sentOrder = moveOrder(draft, 'owner', 'sent', 'Owner A', now, {
      token: 'k'.repeat(22),
    }) as PurchaseOrder
    expect(sentOrder.status).toBe('sent')
    expect(sentOrder.token).toBe('k'.repeat(22))
    expect(sentOrder.sentAt).toBe(now.toISOString())
    expect(sentOrder.history.at(-1)).toEqual({
      at: now.toISOString(),
      who: 'Owner A',
      side: 'shop',
      from: 'draft',
      to: 'sent',
    })
    expect(moveOrder(sentOrder, 'staff', 'draft', 'Staff A', now)).toBe('not_allowed')
    expect(moveOrder(sentOrder, 'supplier', 'arrived', 'Tiles', now)).toBe('not_allowed')
    const confirmed = moveOrder(sentOrder, 'supplier', 'confirmed', 'Tiles One', now, {
      note: '  on Wednesday ',
    }) as PurchaseOrder
    expect(confirmed.note).toBe('on Wednesday')
    expect(confirmed.history.at(-1)!.side).toBe('supplier')
    expect(moveOrder(confirmed, 'supplier', 'confirmed', 'Tiles One', now)).toBe('not_allowed')
    const arrived = moveOrder(confirmed, 'staff', 'arrived', 'Staff A', now) as PurchaseOrder
    expect(arrived.status).toBe('arrived')
    expect(arrived.note).toBe('on Wednesday')
    const back = moveOrder(confirmed, 'owner', 'draft', 'Owner A', now) as PurchaseOrder
    expect([back.token, back.sentAt, back.note]).toEqual([null, null, ''])
  })

  test('a supplier cannot confirm a draft or one taken back', () => {
    expect(moveOrder(order(group), 'supplier', 'confirmed', 'Tiles One', now)).toBe('not_allowed')
  })

  test('only deleting the project calls an order off, and nobody moves it after that', () => {
    for (const actor of all)
      for (const state of PURCHASE_STATES) {
        expect(canMove(actor, state, 'cancelled')).toBe(false)
        expect(canMove(actor, 'cancelled', state)).toBe(false)
      }
    for (const state of ['draft', 'arrived'] as const)
      expect(cancelOrder(order(group, state), 'Owner A', now)).toBe('not_allowed')
    for (const state of ['sent', 'confirmed'] as const) {
      const off = cancelOrder(order(group, state), 'Owner A', now) as PurchaseOrder
      expect(off.status).toBe('cancelled')
      expect(off.cancelledAt).toBe(now.toISOString())
      // The supplier can still open it by its link.
      expect(off.token).toBe('T'.repeat(22))
      expect(off.history.at(-1)).toMatchObject({ side: 'shop', from: state, to: 'cancelled' })
      expect(cancelOrder(off, 'Owner A', now)).toBe('not_allowed')
      for (const actor of all)
        for (const to of PURCHASE_STATES)
          expect(moveOrder(off, actor, to, 'x', now)).toBe('not_allowed')
      expect(supplierOrder(off).cancelledAt).toBe(now.toISOString())
    }
  })
})

describe('what each side sees', () => {
  const groups = groupPurchases(purchaseLines([...sent, tile], book), (p) =>
    p === TILE ? SUPPLIER : null,
  )
  const sentOrder = order(groups.at(-1)!, 'sent')

  test('staff see what and how much, never the price or the link', () => {
    const seen = staffOrder(sentOrder)
    const text = JSON.stringify(seen)
    expect(seen.total).toBeNull()
    expect(seen.token).toBeNull()
    expect(text).not.toContain('unitCost')
    expect(text).not.toContain('"cost"')
    expect(text).not.toContain(String(sentOrder.total))
    expect(seen.lines[0]!.qty).toBe(sentOrder.lines[0]!.qty)
  })

  test('a supplier sees its order at purchase prices, not the customer’s project or the shop’s people', () => {
    const seen = supplierOrder(sentOrder)
    const text = JSON.stringify(seen)
    expect(seen.total).toBe(sentOrder.total)
    expect(text).not.toContain('Aigerim')
    expect(text).not.toContain('Owner A')
    expect(text).not.toContain('TTTT')
    expect(text).not.toContain('"price"')
  })
})

describe('how far, and how much', () => {
  const groups = groupPurchases(purchaseLines([...sent, tile], book), (p) =>
    p === TILE ? SUPPLIER : null,
  )
  test('progress counts the orders that arrived', () => {
    const orders = [
      order(groups[0]!, 'arrived'),
      order(groups[1]!, 'confirmed'),
      order(groups[2]!),
      order(groups[3]!, 'cancelled'),
    ]
    expect(purchaseProgress(orders)).toEqual({ orders: 3, sent: 2, arrived: 1 })
    expect(purchaseProgress([])).toEqual({ orders: 0, sent: 0, arrived: 0 })
  })

  test('totals by month and supplier count only what went out', () => {
    const tiles = order(groups.at(-1)!, 'confirmed')
    const boards = order(groups[0]!, 'sent')
    const late = { ...order(groups[1]!, 'arrived'), sentAt: '2026-10-31T20:30:00.000Z' }
    const rows = purchaseTotals([
      { shop: 'A', order: tiles },
      { shop: 'B', order: { ...tiles, total: 1000 } },
      { shop: 'A', order: boards },
      { shop: 'A', order: order(groups[2]!) },
      { shop: 'A', order: late },
      { shop: 'C', order: { ...tiles, status: 'cancelled' as const, total: 500 } },
    ])
    // Half past eight in the evening on the 31st in UTC is already November in Almaty.
    expect(rows).toEqual([
      {
        month: '2026-11',
        supplier: null,
        name: '',
        orders: 2,
        total: boards.total + late.total,
        cancelledOrders: 0,
        cancelled: 0,
        shops: 1,
        currency: 'KZT',
      },
      {
        month: '2026-11',
        supplier: SUPPLIER,
        name: 'Tiles One',
        // The one called off is shown apart and not counted as bought.
        orders: 2,
        total: tiles.total + 1000,
        cancelledOrders: 1,
        cancelled: 500,
        shops: 3,
        currency: 'KZT',
      },
    ])
  })
})
