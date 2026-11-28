import { expect, test } from 'bun:test'
import type { PurchaseOrder, SupplierOrder } from '@kitchen/quote/purchase'
import { crewItems, inbox, markSeen, shopItems, supplierItems } from './inbox'
import type { Deal } from './market'

const history = (...entries: ['shop' | 'supplier', string, PurchaseOrder['status']][]) =>
  entries.map(([side, at, to]) => ({ at, side, to, from: null, who: 'x' }))
const order = (id: string, h: ReturnType<typeof history>) =>
  ({ id, history: h }) as unknown as PurchaseOrder

test('a shop hears only of what suppliers did', () => {
  const items = shopItems([
    { project: 'p1', order: order('A', history(['shop', '2026-11-28T08:00:00.000Z', 'sent'])) },
    {
      project: 'p1',
      order: order(
        'B',
        history(
          ['shop', '2026-11-28T08:00:00.000Z', 'sent'],
          ['supplier', '2026-11-28T09:00:00.000Z', 'confirmed'],
          ['shop', '2026-11-28T10:00:00.000Z', 'arrived'],
        ),
      ),
    },
  ])
  expect(items).toEqual([{ key: 'po:B', at: '2026-11-28T09:00:00.000Z', project: 'p1' }])
})

test('a supplier hears of the shop sending, taking in and calling off, not of its own confirming', () => {
  const sent = { id: 'A', history: history(['shop', '2026-11-28T08:00:00.000Z', 'sent']) }
  const confirmed = {
    id: 'B',
    history: history(
      ['shop', '2026-11-28T08:00:00.000Z', 'sent'],
      ['supplier', '2026-11-28T09:00:00.000Z', 'confirmed'],
    ),
  }
  const items = supplierItems([sent, confirmed] as unknown as SupplierOrder[])
  expect(items).toEqual([
    { key: 'po:A', at: '2026-11-28T08:00:00.000Z' },
    { key: 'po:B', at: '2026-11-28T08:00:00.000Z' },
  ])
})

const deal = (over: Partial<Deal>): Deal => ({
  id: 'D1',
  crewId: 'C1',
  customerKey: 'k'.repeat(64),
  projectName: 'Kitchen',
  shopName: 'Shop',
  customerName: 'Aigul',
  customerPhone: '+7 701',
  status: 'talking',
  messages: [],
  agreed: null,
  rating: null,
  createdAt: '2026-11-28T08:00:00.000Z',
  ...over,
})

test('a crew hears of the customer writing, taking its price and rating, not of its own words', () => {
  const asked = deal({
    messages: [
      { from: 'customer', text: 'hi', price: 100, at: '2026-11-28T08:00:00.000Z' },
      { from: 'crew', text: 'ok', price: 150, at: '2026-11-28T09:00:00.000Z' },
    ],
  })
  expect(crewItems([asked])).toEqual([{ key: 'deal:D1', at: '2026-11-28T08:00:00.000Z' }])
  // The customer took the crew's price: that is news to the crew.
  const took = {
    ...asked,
    status: 'agreed' as const,
    agreed: { price: 150, at: '2026-11-28T10:00:00.000Z' },
  }
  expect(crewItems([took])[0]?.at).toBe('2026-11-28T10:00:00.000Z')
  // The crew took the customer's price itself: nothing new for the crew.
  const crewTook = deal({
    messages: [{ from: 'customer', text: '', price: 100, at: '2026-11-28T08:00:00.000Z' }],
    status: 'agreed',
    agreed: { price: 100, at: '2026-11-28T10:00:00.000Z' },
    rating: { stars: 5, text: '', at: '2026-11-29T10:00:00.000Z' },
  })
  expect(crewItems([crewTook])[0]?.at).toBe('2026-11-29T10:00:00.000Z')
})

test('seen until the other side does something again; strangers’ keys leave no trace', () => {
  const items = [
    { key: 'po:A', at: '2026-11-28T08:00:00.000Z', project: 'p1' },
    { key: 'po:B', at: '2026-11-28T09:00:00.000Z', project: 'p2' },
  ]
  expect(inbox(items, {})).toEqual({
    count: 2,
    fresh: [
      { key: 'po:A', project: 'p1' },
      { key: 'po:B', project: 'p2' },
    ],
  })
  const seen = markSeen(items, {}, ['po:A', 'po:someone-else'])
  expect(seen).toEqual({ 'po:A': '2026-11-28T08:00:00.000Z' })
  expect(inbox(items, seen).count).toBe(1)
  const later = [{ ...items[0]!, at: '2026-11-28T11:00:00.000Z' }, items[1]!]
  expect(inbox(later, seen).fresh).toEqual([
    { key: 'po:A', project: 'p1' },
    { key: 'po:B', project: 'p2' },
  ])
  const all = markSeen(later, seen, 'all')
  expect(inbox(later, all).count).toBe(0)
  // An item that is gone (a deleted project) is forgotten.
  expect(markSeen([later[1]!], all, [])).toEqual({ 'po:B': '2026-11-28T09:00:00.000Z' })
})
