import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { elevations, plan as floorPlan } from './drawings'
import { buildHome, type HomeBrief, homePlan, wallSegments } from './home'
import { HOME_IDS, HOME_PLANS, ROOM_IDS, type RoomKind, singleRoomSize } from './home-plans'
import { LayoutError } from './layout'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { roomShares } from './rooms'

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
const brief = (plan: HomeBrief['plan'], scale = 1, extra: Partial<HomeBrief> = {}): HomeBrief => {
  const size =
    plan in HOME_PLANS
      ? HOME_PLANS[plan as keyof typeof HOME_PLANS]
      : singleRoomSize(plan as (typeof ROOM_IDS)[number])
  return {
    plan,
    width: Math.round(size.w * 1000 * scale),
    depth: Math.round(size.d * 1000 * scale),
    ceiling: 2700,
    mirror: false,
    furniture: true,
    frontStyle: 'slab',
    handle: 'bar',
    wardrobeDoors: 'hinged',
    ...extra,
  }
}
type Node = {
  id: string
  type: string
  parentId?: string | null
  position: number[]
  rotation: number[]
  asset: { id: string; dimensions: number[] }
  polygon: [number, number][]
  name: string
  width: number
  height: number
}
const nodesOf = (graph: { nodes: Record<string, unknown> }) => Object.values(graph.nodes) as Node[]

const cases: HomeBrief[] = [
  ...HOME_IDS.flatMap((id) =>
    [0.95, 1, 1.12].flatMap((scale) => [brief(id, scale), brief(id, scale, { mirror: true })]),
  ),
  ...ROOM_IDS.flatMap((id) => [brief(id), brief(id, 1.25), brief(id, 1, { mirror: true })]),
]

describe('plans', () => {
  test('rooms fill the plan, and every door and window has a wall', () => {
    for (const b of cases) {
      const p = homePlan(b)
      const area = p.rooms.reduce((sum, room) => sum + room.w * room.d, 0)
      expect(area).toBeCloseTo(p.w * p.d, 1)
      const graph = buildHome(b, assets, names)
      const doors = nodesOf(graph).filter((n) => n.type === 'door')
      const windows = nodesOf(graph).filter((n) => n.type === 'window')
      expect(doors.length).toBe(p.doors.length)
      expect(windows.length).toBe(p.windows.length)
      // Nobody is locked in: every room can be reached from the entrance.
      const touching = (x: number, z: number) =>
        p.rooms
          .map((room, i) =>
            x >= room.x - 0.02 &&
            x <= room.x + room.w + 0.02 &&
            z >= room.z - 0.02 &&
            z <= room.z + room.d + 0.02
              ? i
              : -1,
          )
          .filter((i) => i >= 0)
      const reached = new Set(
        p.doors
          .filter((d) => d.kind === 'entry' || p.rooms.length === 1)
          .flatMap((d) => touching(d.x, d.z)),
      )
      for (let round = 0; round < p.rooms.length; round++)
        for (const d of p.doors) {
          const at = touching(d.x, d.z)
          if (at.some((i) => reached.has(i))) for (const i of at) reached.add(i)
        }
      expect(reached.size).toBe(p.rooms.length)
    }
  })

  test('walls meet end to end and are never drawn twice', () => {
    for (const id of HOME_IDS) {
      const walls = wallSegments(HOME_PLANS[id])
      const keys = walls.map((w) =>
        [w.from, w.to]
          .map((p) => p.join())
          .sort()
          .join('|'),
      )
      expect(new Set(keys).size).toBe(keys.length)
      const ends = new Map<string, number>()
      for (const w of walls)
        for (const p of [w.from, w.to]) ends.set(p.join(), (ends.get(p.join()) ?? 0) + 1)
      for (const count of ends.values()) expect(count).toBeGreaterThanOrEqual(2)
    }
  })

  test('squeezed too far, it says how much it needs', () => {
    expect(() => buildHome(brief('two', 0.5), assets, names)).toThrow(LayoutError)
  })
})

describe('furnishing', () => {
  test('a home has what its rooms are for', () => {
    for (const b of cases) {
      const graph = buildHome(b, assets, names)
      const ids = nodesOf(graph)
        .filter((n) => n.type === 'item')
        .map((n) => n.asset.id)
      const kinds = new Set(homePlan(b).rooms.map((room) => room.kind))
      if (kinds.has('bedroom')) expect(ids.some((id) => id.startsWith('ks-bed-1'))).toBe(true)
      if (kinds.has('kids')) expect(ids).toContain('ks-bed-90')
      if (kinds.has('living') || kinds.has('kitchenLiving'))
        expect(ids.some((id) => id.startsWith('ks-sofa'))).toBe(true)
      if (kinds.has('bath'))
        expect(ids.some((id) => id === 'ks-bathtub-170' || id === 'ks-shower-90')).toBe(true)
      expect(ids.filter((id) => id === 'ks-toilet').length).toBe(
        homePlan(b).rooms.filter((room) => room.kind === 'bath' || room.kind === 'wc').length,
      )
      if (kinds.has('kitchen') || kinds.has('kitchenLiving')) {
        const text = JSON.stringify(nodesOf(graph).filter((n) => n.type === 'cabinet-module'))
        expect(text).toContain('cooktop')
        expect(text).toContain('"sink"')
        expect(ids.some((id) => id.startsWith('ks-dining-table'))).toBe(true)
      }
    }
  })

  test('everything stands inside its walls, and cabinets neither overlap nor block a door', () => {
    for (const b of cases) {
      const graph = buildHome(b, assets, names)
      const p = homePlan(b)
      const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
      expect(quote.hasErrors).toBe(false)
      expect(quote.warnings.map((w) => w.code)).toEqual(['samplePrices'])
      const floor = floorPlan(graph, quote.takeoff)
      const boxes = floor.modules.map((m) => ({
        label: m.label,
        upper: m.upper,
        x0: Math.min(...m.corners.map((c) => c[0])),
        x1: Math.max(...m.corners.map((c) => c[0])),
        z0: Math.min(...m.corners.map((c) => c[1])),
        z1: Math.max(...m.corners.map((c) => c[1])),
      }))
      for (const box of boxes) {
        // In exactly one room, clear of its walls.
        const inside = p.rooms.filter(
          (room) =>
            box.x0 >= (room.x + 0.05) * 1000 - 1 &&
            box.x1 <= (room.x + room.w - 0.05) * 1000 + 1 &&
            box.z0 >= (room.z + 0.05) * 1000 - 1 &&
            box.z1 <= (room.z + room.d - 0.05) * 1000 + 1,
        )
        expect(`${b.plan} ${box.label} ${inside.length}`).toBe(`${b.plan} ${box.label} 1`)
        if (!box.upper)
          for (const d of p.doors) {
            const across = d.width * 500
            const near =
              box.x0 < d.x * 1000 + across &&
              box.x1 > d.x * 1000 - across &&
              box.z0 < d.z * 1000 + 300 &&
              box.z1 > d.z * 1000 - 300
            const nearZ =
              box.z0 < d.z * 1000 + across &&
              box.z1 > d.z * 1000 - across &&
              box.x0 < d.x * 1000 + 300 &&
              box.x1 > d.x * 1000 - 300
            const vertical =
              p.rooms.some(
                (room) => Math.abs(room.x - d.x) < 0.02 || Math.abs(room.x + room.w - d.x) < 0.02,
              ) &&
              !p.rooms.some(
                (room) =>
                  d.x > room.x + 0.05 &&
                  d.x < room.x + room.w - 0.05 &&
                  (Math.abs(room.z - d.z) < 0.02 || Math.abs(room.z + room.d - d.z) < 0.02),
              )
            expect(
              `${b.plan} ${b.width} ${b.mirror} ${JSON.stringify(box)} ${JSON.stringify(d)} ${vertical ? nearZ : near}`,
            ).toContain(' false')
          }
      }
      const lower = boxes.filter((box) => !box.upper)
      for (const [i, one] of lower.entries())
        for (const two of lower.slice(i + 1))
          expect(
            `${b.plan} ${b.width} ${b.mirror} ${JSON.stringify(one)} ${JSON.stringify(two)} ${one.x0 < two.x1 - 2 && one.x1 > two.x0 + 2 && one.z0 < two.z1 - 2 && one.z1 > two.z0 + 2}`,
          ).toContain(' false')
      for (const item of nodesOf(graph).filter((n) => n.type === 'item')) {
        const [x, , z] = item.position as [number, number, number]
        expect(x).toBeGreaterThan(0)
        expect(x).toBeLessThan(p.w)
        expect(z).toBeGreaterThan(0)
        expect(z).toBeLessThan(p.d)
      }
      // Drawings still find every cabinet once.
      const drawn = elevations(graph, quote.takeoff).flatMap((view) =>
        view.modules.map((m) => m.label),
      )
      expect(new Set(drawn).size).toBe(drawn.length)
      expect(drawn.length).toBe(quote.takeoff.modules.length)
    }
  })

  test('the rooms share the price out exactly, and every cabinet is in one', () => {
    const b = brief('three')
    const graph = buildHome(b, assets, names)
    const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    const shares = roomShares(graph, quote, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    expect(shares.length).toBeGreaterThan(4)
    expect(shares.reduce((sum, share) => sum + share.total, 0)).toBe(quote.total)
    expect(shares.reduce((sum, share) => sum + share.cabinets, 0)).toBe(
      quote.takeoff.modules.filter((m) => m.hasCarcass).length,
    )
    for (const share of shares) expect(share.total).toBeGreaterThan(0)
    expect(quote.takeoff.modules.every((m) => m.room)).toBe(true)
    // Two halls are two rooms.
    expect(shares.map((share) => share.name)).toContain('hall 2')
    for (const view of elevations(graph, quote.takeoff))
      expect(
        new Set(
          view.modules.map((m) => quote.takeoff.modules.find((x) => x.label === m.label)!.room),
        ).size,
      ).toBe(1)
    const one = buildHome(brief('bath'), assets, names)
    expect(
      roomShares(
        one,
        buildQuote(one, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS),
        SAMPLE_PRICE_BOOK,
        DEFAULT_PROJECT_OPTIONS,
      ),
    ).toEqual([])
  })

  test('without furniture only what the shop makes is left', () => {
    const graph = buildHome(brief('two', 1, { furniture: false }), assets, names)
    expect(nodesOf(graph).some((n) => n.type === 'item')).toBe(false)
    expect(nodesOf(graph).some((n) => n.type === 'cabinet-module')).toBe(true)
  })

  test('every model it uses is in the catalog, with a file and a picture', () => {
    const used = new Set(
      cases.flatMap((b) =>
        nodesOf(buildHome(b, assets, names))
          .filter((n) => n.type === 'item')
          .map((n) => n.asset.id),
      ),
    )
    expect(used.size).toBeGreaterThan(18)
    for (const asset of list)
      for (const path of [asset.src, asset.thumbnail] as string[])
        expect(
          readFileSync(new URL(`../../../apps/editor/public${path}`, import.meta.url)).byteLength,
        ).toBeGreaterThan(300)
  })
})
