import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { demoDrawing } from '../../../e2e/demo-drawing.mjs'
import { autoDesign, drawnRooms } from './auto-design'
import { cadPlan } from './dxf-plan'
import { siteDxf } from './export'
import { buildHome } from './home'
import { HOME_IDS, HOME_PLANS, type RoomKind } from './home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { bridgeGaps, enclosedArea, findRooms, planScene } from './room-finder'
import { DEFAULT_SITE, sitePlan } from './site'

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
const walled = (id: (typeof HOME_IDS)[number]) => {
  const home = HOME_PLANS[id]
  const graph = buildHome(
    {
      plan: id,
      width: home.w * 1000,
      depth: home.d * 1000,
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
  const bom = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
  const site = sitePlan(graph, bom, DEFAULT_SITE)
  const plan = cadPlan(siteDxf(site))
  if ('problem' in plan) throw new Error(plan.problem)
  return { plan, site, home }
}

describe('rooms between walls', () => {
  test("every room of the app's own flats is found, at its size", () => {
    for (const id of HOME_IDS) {
      const { plan, site, home } = walled(id)
      const rooms = findRooms(plan.walls)
      expect(rooms).toHaveLength(home.rooms.length)
      expect(rooms.every((room) => room.fill > 0.97)).toBe(true)
      const found = rooms.map((room) => room.area).sort((a, b) => a - b)
      const drawn = site.rooms.map((room) => room.area).sort((a, b) => a - b)
      for (const [i, area] of found.entries()) expect(Math.abs(area - drawn[i]!)).toBeLessThan(0.6)
    }
  })

  test('walls that do not close have no room between them, and none have none', () => {
    const { plan } = walled('one')
    expect(findRooms([])).toEqual([])
    const open = plan.walls.filter((wall) => Math.abs(wall.thickness - 0.2) > 0.01)
    expect(findRooms(open).length).toBeLessThan(HOME_PLANS.one.rooms.length)
  })

  test('a wall with a stretch missing is one wall with an opening, and its room closes', () => {
    const wall = (start: [number, number], end: [number, number]) => ({
      start,
      end,
      thickness: 0.2,
      openings: [],
    })
    // A room 4 by 3: the top wall read in two parts with a window's width between them, the left
    // wall in two with a door's width, as a picture's reader gives them.
    const read = [
      wall([0, 0], [1, 0]),
      wall([2.8, 0], [4, 0]),
      wall([0, 3], [4, 3]),
      wall([0, 0], [0, 1]),
      wall([0, 1.9], [0, 3]),
      wall([4, 0], [4, 3]),
    ]
    expect(findRooms(read)).toHaveLength(0)
    const whole = bridgeGaps(read)
    expect(whole).toHaveLength(4)
    const top = whole.find((w) => w.start[1] === 0 && w.end[1] === 0)!
    expect([top.start[0], top.end[0]]).toEqual([0, 4])
    expect(top.openings).toEqual([{ kind: 'window', at: 1.9, width: 1.8 }])
    const left = whole.find((w) => w.start[0] === 0 && w.end[0] === 0)!
    expect(left.openings).toEqual([{ kind: 'door', at: 1.45, width: 0.9 }])
    const rooms = findRooms(whole)
    expect(rooms).toHaveLength(1)
    expect(rooms[0]!.area).toBeCloseTo(3.8 * 2.8, 0)
    // A gap too wide to be an opening stays a gap, and walls on different lines are not joined.
    expect(bridgeGaps([wall([0, 0], [1, 0]), wall([5, 0], [6, 0])])).toHaveLength(2)
    expect(bridgeGaps([wall([0, 0], [1, 0]), wall([1.5, 0.6], [3, 0.6])])).toHaveLength(2)
    // What is already whole comes back as it was.
    const { plan } = walled('euro2')
    expect(findRooms(bridgeGaps(plan.walls))).toHaveLength(findRooms(plan.walls).length)
  })

  test('a crack between walls that do not quite meet does not let the outside in', () => {
    const wall = (start: [number, number], end: [number, number]) => ({
      start,
      end,
      thickness: 0.1,
      openings: [],
    })
    // Two rooms side by side; the wall between them stops 0.3 short of the top wall, and the
    // bottom and right walls leave the corner between them open, as walls read off a picture do.
    const read = [
      wall([0, 0], [8, 0]),
      wall([0, 3], [7.8, 3]),
      wall([0, 0], [0, 3]),
      wall([8, 0], [8, 2.75]),
      wall([4, 0.4], [4, 3]),
    ]
    expect(findRooms(read)).toHaveLength(0)
    const rooms = findRooms(read, 0.05, 0.25)
    expect(rooms).toHaveLength(2)
    for (const room of rooms) expect(room.area).toBeGreaterThan(10)
    expect(rooms.reduce((sum, room) => sum + room.area, 0)).toBeCloseTo(7.8 * 2.9, 0)
    expect(enclosedArea(read, 0.05, 0.25)).toBeGreaterThan(23)
    // Walls that close are found the same with or without it.
    for (const id of ['euro2', 'three'] as const) {
      const { plan } = walled(id)
      const plain = findRooms(plan.walls)
        .map((room) => room.area)
        .sort((a, b) => a - b)
      const sealed = findRooms(plan.walls, 0.05, 0.25)
        .map((room) => room.area)
        .sort((a, b) => a - b)
      expect(sealed).toHaveLength(plain.length)
      for (const [i, area] of sealed.entries()) expect(Math.abs(area - plain[i]!)).toBeLessThan(0.3)
    }
  })

  test('a drawing becomes a furnished design without the editor: the demo, start to end', () => {
    const plan = cadPlan(demoDrawing())
    if ('problem' in plan) throw new Error(plan.problem)
    const scene = planScene(plan.walls)
    const count = (type: string) =>
      Object.values(scene.nodes).filter((node) => node.type === type).length
    expect([count('wall'), count('door'), count('window'), count('zone')]).toEqual([13, 4, 3, 4])
    const rooms = drawnRooms(scene)
    expect(rooms.every((room) => room.state === 'ready')).toBe(true)
    expect(rooms.map((room) => room.kind).sort()).toEqual([
      'bath',
      'bedroom',
      'hall',
      'kitchenLiving',
    ])
    const result = autoDesign(
      scene,
      Object.fromEntries(rooms.map((room) => [room.id, room.kind])),
      assets,
      names,
    )
    expect(result.skipped).toEqual([])
    expect(result.done).toHaveLength(4)
    const quote = buildQuote(result.graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    expect(quote.hasErrors).toBe(false)
    expect(quote.total).toBeGreaterThan(500_000)
    const named = Object.values(result.graph.nodes)
      .filter((node) => node.type === 'zone')
      .map((zone) => zone.name)
    expect(named.sort()).toEqual(['bath', 'bedroom', 'hall', 'kitchenLiving'])
  })
})
