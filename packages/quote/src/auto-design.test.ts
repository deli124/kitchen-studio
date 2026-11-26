import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { autoDesign, drawnRooms } from './auto-design'
import { buildHome } from './home'
import { HOME_IDS, HOME_PLANS, type RoomKind } from './home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import type { SceneGraphLike } from './types'

const list = JSON.parse(
  readFileSync(
    new URL('../../editor/src/components/ui/item-catalog/ks-items.json', import.meta.url),
    'utf8',
  ),
) as AssetInput[]
const assets = Object.fromEntries(list.map((asset) => [asset.id, asset]))
const KINDS: RoomKind[] = [
  'living',
  'kitchenLiving',
  'kitchen',
  'bedroom',
  'kids',
  'office',
  'bath',
  'wc',
  'hall',
  'wardrobe',
]
const names = Object.fromEntries(KINDS.map((kind) => [kind, kind])) as Record<RoomKind, string>

/** A flat as somebody would have drawn it: walls, doors, windows and rooms, and nothing in them. */
function drawn(id: (typeof HOME_IDS)[number], named = true): SceneGraphLike {
  const plan = HOME_PLANS[id]
  const graph = buildHome(
    {
      plan: id,
      width: Math.round(plan.w * 1000),
      depth: Math.round(plan.d * 1000),
      ceiling: 2700,
      mirror: false,
      furniture: false,
      frontStyle: 'slab',
      handle: 'bar',
      wardrobeDoors: 'hinged',
    },
    assets,
    names,
  )
  const gone = new Set<string>()
  const drop = (id: string) => {
    gone.add(id)
    for (const child of (graph.nodes[id]?.children as string[] | undefined) ?? []) drop(child)
  }
  for (const node of Object.values(graph.nodes))
    if (node.type === 'item' || node.type === 'cabinet' || node.type === 'slab') drop(node.id)
  const nodes = Object.fromEntries(
    Object.entries(graph.nodes)
      .filter(([id]) => !gone.has(id))
      .map(([id, node]) => [
        id,
        {
          ...node,
          ...(Array.isArray(node.children)
            ? { children: (node.children as string[]).filter((child) => !gone.has(child)) }
            : {}),
          ...(node.type === 'zone' && !named ? { name: '' } : {}),
        },
      ]),
  )
  return { ...graph, nodes }
}
const guessed = (graph: SceneGraphLike) =>
  Object.fromEntries(drawnRooms(graph).map((room) => [room.id, room.kind]))
const standing = (graph: SceneGraphLike) =>
  Object.values(graph.nodes).filter((node) => node.type === 'item' || node.type === 'cabinet')

describe('a design for a plan that was drawn', () => {
  test('a room that is named for its use is taken at its word', () => {
    for (const id of HOME_IDS) {
      const rooms = drawnRooms(drawn(id))
      expect(rooms.length).toBe(HOME_PLANS[id].rooms.length)
      // Unless the room is too small for it: then it is the next thing down that fits.
      expect(rooms.filter((room) => room.kind === room.name).length).toBeGreaterThanOrEqual(
        rooms.length - 1,
      )
      expect(rooms.every((room) => room.state === 'ready' && room.area > 0.8)).toBe(true)
    }
  })

  test('rooms without names are told apart by their size, windows and doors', () => {
    for (const id of HOME_IDS) {
      const plan = HOME_PLANS[id]
      const rooms = drawnRooms(drawn(id, false))
      const kinds = rooms.map((room) => room.kind)
      const count = (kind: RoomKind) => kinds.filter((k) => k === kind).length
      // One room to live in and somewhere to cook, whatever else there is.
      expect(count('living') + count('kitchenLiving')).toBe(1)
      expect(count('kitchen') + count('kitchenLiving')).toBe(1)
      // The wet rooms are found among the windowless ones, as many as the plan has.
      const wet = plan.rooms.filter((room) => room.kind === 'bath' || room.kind === 'wc').length
      expect(count('bath') + count('wc')).toBe(wet)
      expect(count('hall')).toBeGreaterThanOrEqual(1)
    }
  })

  test('every empty room is furnished, the quote prices it, and nothing drawn is changed', () => {
    for (const id of ['euro2', 'two', 'three'] as const) {
      const before = drawn(id, false)
      const count = Object.keys(before.nodes).length
      expect(standing(before)).toHaveLength(0)
      const result = autoDesign(before, guessed(before), assets, names)
      expect(Object.keys(before.nodes)).toHaveLength(count)
      expect(result.skipped).toEqual([])
      expect(result.done).toHaveLength(HOME_PLANS[id].rooms.length)
      expect(standing(result.graph).length).toBeGreaterThan(12)
      const quote = buildQuote(result.graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
      expect(quote.hasErrors).toBe(false)
      expect(quote.takeoff.modules.filter((m) => m.hasCarcass).length).toBeGreaterThan(5)
      expect(quote.total).toBeGreaterThan(500_000)
      // The rooms are named after their use and have a floor; walls, doors and windows are as drawn.
      const after = drawnRooms(result.graph)
      expect(after.every((room) => room.state === 'furnished' && room.name !== '')).toBe(true)
      for (const type of ['wall', 'door', 'window', 'zone'])
        expect(Object.values(result.graph.nodes).filter((n) => n.type === type)).toHaveLength(
          Object.values(before.nodes).filter((n) => n.type === type).length,
        )
      for (const zone of Object.values(result.graph.nodes).filter((n) => n.type === 'zone'))
        expect(typeof (zone.floor as { finish?: unknown }).finish).toBe('string')
      // A second run finds nothing left to do.
      const again = autoDesign(result.graph, guessed(result.graph), assets, names)
      expect(again.done).toEqual([])
      expect(standing(again.graph)).toHaveLength(standing(result.graph).length)
    }
  })

  test('a room left out stays empty, and one too small for its use is said to be', () => {
    const before = drawn('euro2', false)
    const rooms = drawnRooms(before)
    const smallest = [...rooms].sort((a, b) => a.area - b.area)[0]!
    const kinds: Record<string, RoomKind | null> = { ...guessed(before), [smallest.id]: 'living' }
    const largest = [...rooms].sort((a, b) => b.area - a.area)[0]!
    kinds[largest.id] = null
    const result = autoDesign(before, kinds, assets, names)
    expect(result.skipped).toEqual([{ id: smallest.id, reason: 'small' }])
    expect(result.done).not.toContain(largest.id)
    expect(drawnRooms(result.graph).find((room) => room.id === largest.id)!.state).toBe('ready')
  })

  test('a rectangle with a point in the middle of a side, where another wall meets it, is one still', () => {
    const before = drawn('euro2', false)
    for (const zone of Object.values(before.nodes).filter((node) => node.type === 'zone')) {
      const [a, b, c, d] = zone.polygon as [number, number][]
      // As the editor writes a room whose wall is cut by a wall of the room next door.
      zone.polygon = [
        a!,
        [(a![0] + b![0]) / 2, (a![1] + b![1]) / 2],
        b!,
        c!,
        [(c![0] + d![0]) / 2, (c![1] + d![1]) / 2],
        d!,
      ]
    }
    // Rooms found between imported walls are only numbered: they take the name of their use.
    const zones = Object.values(before.nodes).filter((node) => node.type === 'zone')
    zones.forEach((zone, i) => {
      zone.name = i === 0 ? '我的书房' : `房间 ${i + 1}`
    })
    expect(drawnRooms(before).every((room) => room.state === 'ready')).toBe(true)
    const result = autoDesign(before, guessed(before), assets, names)
    expect(result.done).toHaveLength(HOME_PLANS.euro2.rooms.length)
    const named = Object.values(result.graph.nodes)
      .filter((node) => node.type === 'zone')
      .map((zone) => String(zone.name))
    expect(named.filter((name) => /^房间 \d+$/.test(name))).toEqual([])
    expect(named).toContain('我的书房')
  })

  test('a room that is not a rectangle is not furnished', () => {
    const before = drawn('one', false)
    const zone = Object.values(before.nodes).find((node) => node.type === 'zone')!
    const [a, b, c, d] = zone.polygon as [number, number][]
    zone.polygon = [a!, b!, c!, [(c![0] + d![0]) / 2, (c![1] + a![1]) / 2], d!]
    expect(drawnRooms(before).find((room) => room.id === zone.id)!.state).toBe('shape')
    expect(autoDesign(before, guessed(before), assets, names).done).not.toContain(zone.id)
  })
})
