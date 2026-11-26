import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { finishesInUse } from './finishes'
import { buildHome } from './home'
import { HOME_PLANS, type RoomKind } from './home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { DEFAULT_SITE, sitePlan } from './site'
import { applyStyle, HOME_STYLES, STYLE_IDS, styleUpdates } from './styles'

const list = JSON.parse(
  readFileSync(
    new URL('../../editor/src/components/ui/item-catalog/ks-items.json', import.meta.url),
    'utf8',
  ),
) as AssetInput[]
const assets = Object.fromEntries(list.map((asset) => [asset.id, asset]))
const kinds = [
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
const names = Object.fromEntries(kinds.map((kind) => [kind, kind])) as Record<RoomKind, string>
const home = HOME_PLANS.euro2
const flat = () =>
  buildHome(
    {
      plan: 'euro2',
      width: home.w * 1000,
      depth: home.d * 1000,
      ceiling: 2700,
      mirror: false,
      furniture: true,
      frontStyle: 'slab',
      handle: 'bar',
      wardrobeDoors: 'hinged',
    },
    assets,
    names,
  )

describe('a look for the whole home', () => {
  test('puts its finishes on every cabinet, floor and wall, and moves nothing', () => {
    const graph = flat()
    const before = JSON.stringify(graph)
    for (const id of STYLE_IDS) {
      const style = HOME_STYLES[id]
      const styled = applyStyle(graph, style)
      expect(JSON.stringify(graph)).toBe(before)
      expect(finishesInUse(styled, 'frontLower')).toEqual([style.frontLower])
      expect(finishesInUse(styled, 'frontUpper')).toEqual([style.frontUpper])
      expect(finishesInUse(styled, 'worktop')).toEqual([style.worktop])
      const zones = Object.values(styled.nodes).filter((node) => node.type === 'zone')
      const floors = zones.map((zone) => (zone.floor as { finish: string }).finish)
      // The bathroom stays tiled, in the look's tile; the rooms get the look's floor and walls.
      expect(floors.filter((finish) => finish === style.wetFloor)).toHaveLength(1)
      expect(floors.filter((finish) => finish === style.floor)).toHaveLength(zones.length - 1)
      expect(zones.filter((zone) => zone.wallMaterial === style.wall)).toHaveLength(
        zones.length - 1,
      )
      // Where everything stands is as it was.
      const places = (g: typeof graph) =>
        Object.values(g.nodes).map((node) => [node.id, node.position, node.parentId])
      expect(places(styled)).toEqual(places(graph))
    }
  })

  test('the builders see it too: the bathroom is still the tiled room', () => {
    const graph = applyStyle(flat(), HOME_STYLES.dark)
    const bom = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
    const site = sitePlan(graph, bom, DEFAULT_SITE)
    expect(
      site.rooms.filter((room) => room.floorFinish === HOME_STYLES.dark.wetFloor),
    ).toHaveLength(1)
    const dry = site.rooms.filter((room) => room.floorFinish === HOME_STYLES.dark.floor)
    expect(dry.length).toBe(site.rooms.length - 1)
    for (const room of dry)
      expect(
        room.walls.every((wall) => wall.finish === null || wall.finish === HOME_STYLES.dark.wall),
      ).toBe(true)
  })

  test("a floor laid with somebody's own product is left alone", () => {
    const graph = flat()
    const zone = Object.values(graph.nodes).find((node) => node.type === 'zone')!
    zone.floor = { finish: 'library:market-abc' }
    const touched = styleUpdates(graph, HOME_STYLES.warm).map((update) => update.id)
    expect(touched).not.toContain(zone.id)
    expect(touched.length).toBeGreaterThan(10)
  })

  test('one look after another: the second is what the home has, with nothing of the first', () => {
    let graph = flat()
    for (const id of ['dark', 'warm', 'white', 'sage', 'dark'] as const) {
      graph = applyStyle(graph, HOME_STYLES[id])
      const style = HOME_STYLES[id]
      expect(finishesInUse(graph, 'frontLower')).toEqual([style.frontLower])
      expect(finishesInUse(graph, 'frontUpper')).toEqual([style.frontUpper])
      expect(finishesInUse(graph, 'worktop')).toEqual([style.worktop])
      expect(finishesInUse(graph, 'handle')).toEqual([style.handle])
    }
    // The same look twice changes nothing more.
    expect(JSON.stringify(applyStyle(graph, HOME_STYLES.dark))).toBe(JSON.stringify(graph))
  })

  test('one edit to a cabinet carries all its finishes', () => {
    const updates = styleUpdates(flat(), HOME_STYLES.sage)
    expect(new Set(updates.map((update) => update.id)).size).toBe(updates.length)
    const both = updates.find((update) => {
      const slots = update.data.slots as Record<string, string> | undefined
      return slots?.front && slots?.hardware
    })
    expect(both).toBeDefined()
  })
})
