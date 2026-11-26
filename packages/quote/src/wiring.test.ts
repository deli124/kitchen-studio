import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { siteDxf } from './export'
import { buildHome } from './home'
import { HOME_PLANS, type RoomKind } from './home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { DEFAULT_SITE, type SitePlan, sitePlan } from './site'
import { wiringPlan } from './wiring'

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
const flat = (id: keyof typeof HOME_PLANS, options = DEFAULT_SITE): SitePlan => {
  const home = HOME_PLANS[id]
  const graph = buildHome(
    {
      plan: id,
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
  const bom = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
  return sitePlan(graph, bom, options)
}

describe('the wiring of a flat', () => {
  test('the panel hangs inside, beside the door that leads out', () => {
    for (const id of ['euro2', 'two', 'three'] as const) {
      const site = flat(id)
      const { panel } = wiringPlan(site)
      expect(panel).not.toBeNull()
      expect(panel!.room).toBe('hall')
      // On a wall of a room of that name (a flat may have two halls), and within reach of a door.
      const [x, y] = panel!.at
      const onWall = site.rooms.some(
        (room) =>
          room.name === panel!.room &&
          x >= room.min[0] - 1 &&
          x <= room.max[0] + 1 &&
          y >= room.min[1] - 1 &&
          y <= room.max[1] + 1 &&
          ([room.min[0], room.max[0]].some((edge) => Math.abs(edge - x) < 1) ||
            [room.min[1], room.max[1]].some((edge) => Math.abs(edge - y) < 1)),
      )
      expect(onWall).toBe(true)
      const doors = site.floor.openings.filter((o) => o.kind === 'door')
      const nearest = Math.min(
        ...doors.map((door) => {
          const cx = door.corners.reduce((sum, p) => sum + p[0], 0) / 4
          const cy = door.corners.reduce((sum, p) => sum + p[1], 0) / 4
          return Math.hypot(cx - x, cy - y)
        }),
      )
      expect(nearest).toBeLessThan(1300)
    }
  })

  test('every light, switch and socket is on a circuit, and on one only', () => {
    const site = flat('three')
    const wiring = wiringPlan(site)
    expect(wiring.circuits.reduce((sum, circuit) => sum + circuit.points, 0)).toBe(
      site.points.length + site.lights,
    )
    expect(new Set(wiring.circuits.map((circuit) => circuit.id)).size).toBe(wiring.circuits.length)
    expect(wiring.breakers).toBe(wiring.circuits.length)
  })

  test('lights are apart from sockets, the kitchen and the wet rooms apart from the rest', () => {
    const site = flat('euro2')
    const { circuits } = wiringPlan(site)
    const of = (kind: string) => circuits.filter((circuit) => circuit.kind === kind)
    for (const light of of('light'))
      expect([light.breaker, light.cable, light.rcd]).toEqual([10, '1.5', false])
    for (const kind of ['socket', 'kitchen', 'wet'])
      for (const circuit of of(kind))
        expect([circuit.breaker, circuit.cable, circuit.rcd]).toEqual([16, '2.5', true])
    expect(of('light').length).toBeGreaterThan(0)
    expect(of('socket').length).toBeGreaterThan(0)
    expect(of('kitchen').length).toBeGreaterThan(0)
    // Nothing of a wet room is on a room's socket circuit.
    const wet = site.rooms
      .filter((room) => /ceramic|tile/.test(room.floorFinish ?? ''))
      .map((room) => room.name)
    for (const circuit of of('socket'))
      for (const room of circuit.rooms) expect(wet).not.toContain(room)
    // No circuit carries more than it should.
    const most: Record<string, number> = { light: 16, socket: 8, kitchen: 5, wet: 6 }
    for (const circuit of circuits)
      expect(circuit.points).toBeLessThanOrEqual(most[circuit.kind] ?? 1)
    // A machine that draws much has a line to itself.
    for (const kind of ['hob', 'oven', 'dishwasher', 'washer'])
      for (const line of of(kind)) expect(line.points).toBe(1)
    expect(of('washer').length + of('oven').length + of('dishwasher').length).toBeGreaterThan(0)
  })

  test('cable is measured along the walls, with the falls to each point', () => {
    const site = flat('euro2')
    const wiring = wiringPlan(site)
    for (const circuit of wiring.circuits) {
      // At least as far as from the panel to the furthest point on it, along the walls' directions.
      const far = Math.max(
        ...circuit.path.map(
          (p) => Math.abs(p[0] - wiring.panel!.at[0]) + Math.abs(p[1] - wiring.panel!.at[1]),
        ),
      )
      expect(circuit.length * 1000).toBeGreaterThanOrEqual(far)
      // Every stretch of the path runs one way or the other, never across.
      for (let i = 1; i < circuit.path.length; i++) {
        const [a, b] = [circuit.path[i - 1]!, circuit.path[i]!]
        expect(a[0] === b[0] || a[1] === b[1]).toBe(true)
      }
    }
    const total = wiring.cable['1.5'] + wiring.cable['2.5'] + wiring.cable['6']
    expect(total).toBe(wiring.circuits.reduce((sum, circuit) => sum + circuit.length, 0))
    // A two-room flat takes a few hundred metres, not tens and not thousands.
    expect(total).toBeGreaterThan(120)
    expect(total).toBeLessThan(700)
    expect(wiring.rcds).toBe(Math.ceil(wiring.circuits.filter((c) => c.rcd).length / 3))
  })

  test('more lights are more cable, and the quote follows', () => {
    const few = wiringPlan(flat('euro2')).cable['1.5']
    const many = wiringPlan(flat('euro2', { ...DEFAULT_SITE, lightSpacing: 700 })).cable['1.5']
    expect(many).toBeGreaterThan(few)
  })

  test('the cable, the breakers and the panel are in the quote and in the CAD file', () => {
    const home = HOME_PLANS.euro2
    const graph = buildHome(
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
    const options = { ...DEFAULT_PROJECT_OPTIONS, works: { enabled: true } }
    const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, options)
    const site = sitePlan(graph, quote.takeoff, options.site)
    const wiring = wiringPlan(site)
    const qty = (key: string) => quote.lines.find((line) => line.id === `w_${key}`)?.qty ?? 0
    expect(qty('cable15')).toBe(wiring.cable['1.5'])
    expect(qty('cable25')).toBe(wiring.cable['2.5'])
    expect(qty('cable6')).toBe(wiring.cable['6'])
    expect(qty('breaker')).toBe(wiring.breakers)
    expect(qty('rcd')).toBe(wiring.rcds)
    expect(qty('panel')).toBe(1)
    // Without the builders' work none of it is sold.
    expect(
      buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).lines.some(
        (l) => l.id === 'w_panel',
      ),
    ).toBe(false)
    const dxf = siteDxf(site, [], wiring)
    for (const layer of ['PANEL', 'WIRING']) expect(dxf).toContain(layer)
    expect(dxf).toContain(`${wiring.circuits[0]!.id} ${wiring.circuits[0]!.breaker}A`)
    expect(siteDxf(site)).not.toContain('WIRING')
  })

  test('a plan with no rooms has nothing to wire', () => {
    const site = flat('euro2')
    expect(wiringPlan({ ...site, rooms: [], points: [] })).toMatchObject({
      panel: null,
      circuits: [],
      breakers: 0,
    })
  })
})
