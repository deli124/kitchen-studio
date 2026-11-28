import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { elevations, plan as floorPlan } from './drawings'
import { siteDxf } from './export'
import { buildHome, type HomeBrief, homePlan, wallSegments } from './home'
import {
  floorArea,
  HOME_IDS,
  HOME_PLANS,
  type HomePlan,
  ROOM_IDS,
  type RoomKind,
  singleRoomSize,
} from './home-plans'
import { buildKitchen, DEFAULT_BRIEF, LayoutError } from './layout'
import { DEFAULT_PROJECT_OPTIONS, ProjectOptionsSchema, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { roomShares } from './rooms'
import { DEFAULT_SITE, lightGrid, sitePlan } from './site'
import { tierOf, tierQuotes } from './tiers'
import { DEFAULT_TILING, floorTilings } from './tiling'
import { renovation } from './works'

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

/** Where a node's footprint lies on the floor: cabinets nest, each turned about Y. */
function footprint(all: Record<string, Node>, node: Node, w: number, d: number) {
  const place = (n: Node, x: number, z: number): [number, number] => {
    const [px = 0, , pz = 0] = n.position ?? []
    const turn = typeof n.rotation === 'number' ? n.rotation : (n.rotation?.[1] ?? 0)
    const [c, s] = [Math.cos(turn), Math.sin(turn)]
    const at: [number, number] = [px + x * c + z * s, pz - x * s + z * c]
    const parent = n.parentId ? all[n.parentId] : undefined
    return parent && (parent.type === 'cabinet' || parent.type === 'cabinet-module')
      ? place(parent, ...at)
      : at
  }
  const corners = [
    [-w / 2, -d / 2],
    [w / 2, d / 2],
  ].map(([x, z]) => place(node, x!, z!))
  return {
    x0: Math.min(corners[0]![0], corners[1]![0]),
    x1: Math.max(corners[0]![0], corners[1]![0]),
    z0: Math.min(corners[0]![1], corners[1]![1]),
    z1: Math.max(corners[0]![1], corners[1]![1]),
  }
}

describe('furnishing', () => {
  test('curtains never hang through a cabinet: they stop at its side, or there are none', () => {
    let curtains = 0
    for (const b of cases) {
      const graph = buildHome(b, assets, names)
      const all = graph.nodes as unknown as Record<
        string,
        Node & { depth: number; scale?: number[] }
      >
      const cabinets = Object.values(all)
        .filter((n) => n.type === 'cabinet-module')
        .map((n) => footprint(all, n, n.width, n.depth))
      for (const n of Object.values(all)) {
        if (n.type !== 'item' || !n.asset.id.startsWith('ks-curtains')) continue
        curtains++
        const [w = 0, , d = 0] = n.asset.dimensions
        const box = footprint(all, n, w * (n.scale?.[0] ?? 1), d)
        const into = cabinets.find(
          (c) =>
            box.x0 < c.x1 - 0.01 &&
            box.x1 > c.x0 + 0.01 &&
            box.z0 < c.z1 - 0.01 &&
            box.z1 > c.z0 + 0.01,
        )
        expect(into, `${b.plan} ×${b.width} ${b.mirror ? 'mirrored' : ''}`).toBeUndefined()
      }
    }
    expect(curtains).toBeGreaterThan(50)
  })

  test('a home has what its rooms are for', () => {
    for (const b of cases) {
      const graph = buildHome(b, assets, names)
      const ids = nodesOf(graph)
        .filter((n) => n.type === 'item')
        .map((n) => n.asset.id)
      const kinds = new Set(homePlan(b).rooms.map((room) => room.kind))
      if (kinds.has('bedroom')) expect(ids.some((id) => id.startsWith('ks-bed-m-1'))).toBe(true)
      if (kinds.has('kids')) expect(ids).toContain('ks-bed-m-90')
      if (kinds.has('living') || kinds.has('kitchenLiving'))
        expect(ids.some((id) => id.startsWith('ks-sofa-m-'))).toBe(true)
      if (kinds.has('bath'))
        expect(ids.some((id) => id === 'ks-bathtub-170' || id === 'ks-shower-90')).toBe(true)
      expect(ids.filter((id) => id === 'ks-toilet').length).toBe(
        homePlan(b).rooms.filter((room) => room.kind === 'bath' || room.kind === 'wc').length,
      )
      if (kinds.has('kitchen') || kinds.has('kitchenLiving')) {
        const text = JSON.stringify(nodesOf(graph).filter((n) => n.type === 'cabinet-module'))
        expect(text).toContain('cooktop')
        expect(text).toContain('"sink"')
        expect(ids.some((id) => id.startsWith('ks-dining-table-m-'))).toBe(true)
      }
    }
  })

  test('the furniture is the modern line, and the older pieces where a catalog has not got it', () => {
    const older = new Set([
      'ks-sofa-2',
      'ks-sofa-3',
      'ks-sofa-corner',
      'ks-armchair',
      'ks-coffee-table',
      'ks-bed-90',
      'ks-bed-140',
      'ks-bed-160',
      'ks-nightstand',
      'ks-dining-table-90',
      'ks-dining-table-140',
      'ks-dining-table-180',
      'ks-chair',
      'ks-desk-120',
      'ks-office-chair',
      'ks-bench',
    ])
    const used = (graph: ReturnType<typeof buildHome>) =>
      nodesOf(graph)
        .filter((n) => n.type === 'item')
        .map((n) => n.asset.id)
    const all = new Set(cases.flatMap((b) => used(buildHome(b, assets, names))))
    expect([...all].filter((id) => older.has(id))).toEqual([])
    for (const id of [
      'ks-sofa-m-corner',
      'ks-sofa-m-2',
      'ks-coffee-table-m',
      'ks-side-table-m',
      'ks-armchair-m',
      'ks-bed-m-90',
      'ks-bed-m-140',
      'ks-bed-m-160',
      'ks-nightstand-m',
      'ks-dining-table-m-90',
      'ks-chair-m',
      'ks-desk-m-120',
      'ks-office-chair-m',
      'ks-bench-m',
      'ks-shoe-cabinet-m',
      'ks-bookshelf-m',
    ])
      expect([...all]).toContain(id)
    // The living room of a two-room flat: a modern sofa, and a modern bed in the bedroom.
    const two = used(buildHome(brief('two'), assets, names))
    expect(two.some((id) => /^ks-sofa-m-/.test(id))).toBe(true)
    expect(two.some((id) => /^ks-bed-m-1[468]0$/.test(id))).toBe(true)
    // A catalog of only the older pieces still furnishes the same rooms with them.
    const plain = Object.fromEntries(Object.entries(assets).filter(([id]) => !/-m(-|$)/.test(id)))
    const old = used(buildHome(brief('two'), plain, names))
    expect(old.some((id) => /^ks-sofa-(2|3|corner)$/.test(id))).toBe(true)
    expect(old.some((id) => /^ks-bed-1[46]0$/.test(id))).toBe(true)
    expect(old.some((id) => /-m(-|$)/.test(id))).toBe(false)
  })

  test('furniture stands clear of other furniture, of cabinets and of doors; tall pieces of windows', () => {
    type Box = { x0: number; x1: number; z0: number; z1: number }
    const overlap = (a: Box, b: Box, t = 0.01) =>
      a.x0 < b.x1 - t && a.x1 > b.x0 + t && a.z0 < b.z1 - t && a.z1 > b.z0 + t
    /** The floor a piece takes, in its own frame: a corner sofa takes an L, not its whole box. */
    const parts = (id: string, w: number, d: number): Box[] => {
      const whole = { x0: -w / 2, x1: w / 2, z0: -d / 2, z1: d / 2 }
      if (!id.startsWith('ks-sofa-m-corner')) return [whole]
      const right = id === 'ks-sofa-m-corner' ? 1 : -1
      const chaise = right > 0 ? { x0: w / 2 - 0.9, x1: w / 2 } : { x0: -w / 2, x1: -w / 2 + 0.9 }
      return [
        { ...whole, z1: -d / 2 + 0.92 },
        { ...chaise, z0: -d / 2, z1: d / 2 },
      ]
    }
    const turned = (n: Node, b: Box): Box => {
      const [x = 0, , z = 0] = n.position
      const t = n.rotation[1] ?? 0
      const [c, s] = [Math.cos(t), Math.sin(t)]
      const xs = [b.x0, b.x1].flatMap((u) => [b.z0, b.z1].map((v) => x + u * c + v * s))
      const zs = [b.x0, b.x1].flatMap((u) => [b.z0, b.z1].map((v) => z - u * s + v * c))
      return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) }
    }
    /** In front of a door or a window: as wide as it is, `reach` into the rooms either side. */
    const before = (p: HomePlan, o: { x: number; z: number; width: number }, reach: number) => {
      const vertical =
        p.rooms.some(
          (room) => Math.abs(room.x - o.x) < 0.02 || Math.abs(room.x + room.w - o.x) < 0.02,
        ) &&
        !p.rooms.some(
          (room) =>
            o.x > room.x + 0.05 &&
            o.x < room.x + room.w - 0.05 &&
            (Math.abs(room.z - o.z) < 0.02 || Math.abs(room.z + room.d - o.z) < 0.02),
        )
      const [along, across] = [o.width / 2, reach]
      return vertical
        ? { x0: o.x - across, x1: o.x + across, z0: o.z - along, z1: o.z + along }
        : { x0: o.x - along, x1: o.x + along, z0: o.z - across, z1: o.z + across }
    }
    // Chairs are pulled up under their tables and desks on purpose.
    const floor = (id: string) => /-m(-|$)/.test(id) && !/^ks-(chair|office-chair)-m$/.test(id)
    let checked = 0
    for (const b of cases) {
      const graph = buildHome(b, assets, names)
      const p = homePlan(b)
      const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
      const cabinets = floorPlan(graph, quote.takeoff)
        .modules.filter((m) => !m.upper)
        .map((m) => ({
          x0: Math.min(...m.corners.map((c) => c[0])) / 1000,
          x1: Math.max(...m.corners.map((c) => c[0])) / 1000,
          z0: Math.min(...m.corners.map((c) => c[1])) / 1000,
          z1: Math.max(...m.corners.map((c) => c[1])) / 1000,
        }))
      const pieces = nodesOf(graph)
        .filter((n) => n.type === 'item' && floor(n.asset.id))
        .map((n) => {
          const [w = 0, h = 0, d = 0] = n.asset.dimensions
          return { id: n.asset.id, h, boxes: parts(n.asset.id, w, d).map((box) => turned(n, box)) }
        })
      const where = `${b.plan} ×${b.width} ${b.mirror ? 'mirrored' : ''}`
      for (const [i, one] of pieces.entries()) {
        checked++
        for (const box of one.boxes) {
          for (const two of pieces.slice(i + 1))
            for (const other of two.boxes)
              expect(`${where} ${one.id}/${two.id} ${overlap(box, other)}`).toContain(' false')
          for (const cabinet of cabinets)
            expect(`${where} ${one.id}/cabinet ${overlap(box, cabinet)}`).toContain(' false')
          for (const door of p.doors)
            expect(`${where} ${one.id}/door ${overlap(box, before(p, door, 0.3))}`).toContain(
              ' false',
            )
          // A headboard may stand under a sill; a shelf or a cabinet would stand in front of the glass.
          if (one.h > 1.05)
            for (const window of p.windows)
              expect(`${where} ${one.id}/window ${overlap(box, before(p, window, 0.3))}`).toContain(
                ' false',
              )
        }
      }
    }
    expect(checked).toBeGreaterThan(300)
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

describe('a room of its own material', () => {
  const graph = buildHome(brief('euro3'), assets, names)
  const zone = (kind: RoomKind) => nodesOf(graph).find((n) => n.type === 'zone' && n.name === kind)!
  const plain = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
  const line = (quote: typeof plain, id: string) => quote.lines.find((l) => l.id === id)

  test('a project of several rooms lists them, with what each has to choose', () => {
    const kitchen = plain.rooms.find((room) => room.name === 'kitchenLiving')!
    const bedroom = plain.rooms.find((room) => room.name === 'bedroom')!
    expect(kitchen).toMatchObject({ id: zone('kitchenLiving').id, fronts: true, worktop: true })
    expect(bedroom).toMatchObject({ id: zone('bedroom').id, fronts: true })
    // Nothing chosen yet: one line of fronts, and it names no rooms.
    expect(plain.lines.filter((l) => l.key === 'front').length).toBe(1)
    expect(line(plain, 'front')!.rooms).toBeUndefined()
  })

  test('its fronts and worktop are priced apart, and nothing is counted twice', () => {
    const own = buildQuote(graph, SAMPLE_PRICE_BOOK, {
      ...DEFAULT_PROJECT_OPTIONS,
      rooms: {
        [zone('kitchenLiving').id]: { frontId: 'mdf-paint', worktopId: 'quartz' },
        // Naming the project's own material changes nothing.
        [zone('bedroom').id]: { frontId: 'ldsp' },
      },
    })
    expect(own.hasErrors).toBe(false)
    expect(own.total).toBeGreaterThan(plain.total)
    const painted = line(own, 'front@mdf-paint')!
    expect(painted.rooms).toEqual(['kitchenLiving'])
    expect(painted.materialId).toBe('mdf-paint')
    expect(line(own, 'front')!.rooms).not.toContain('kitchenLiving')
    expect(line(own, 'front')!.qty + painted.qty).toBeCloseTo(line(plain, 'front')!.qty, 1)
    // Washbasins and chests of drawers elsewhere keep the project's own top.
    const stone = line(own, 'worktop@quartz')!
    expect(stone.rooms).toEqual(['kitchenLiving'])
    expect(line(own, 'worktop')!.rooms).not.toContain('kitchenLiving')
    expect(line(own, 'worktop')!.qty + stone.qty).toBeCloseTo(line(plain, 'worktop')!.qty, 1)
    // Everything else is the same kitchen.
    for (const l of plain.lines.filter((l) => l.group === 'boards' || l.group === 'hardware'))
      expect(line(own, l.id)).toEqual(l)
    const shares = roomShares(graph, own, SAMPLE_PRICE_BOOK, {
      ...DEFAULT_PROJECT_OPTIONS,
      rooms: { [zone('kitchenLiving').id]: { frontId: 'mdf-paint', worktopId: 'quartz' } },
    })
    expect(shares.reduce((sum, room) => sum + room.total, 0)).toBe(own.total)
  })

  test('a project saved before rooms could choose still opens, and a tier covers every room', () => {
    const { rooms: _rooms, ...old } = DEFAULT_PROJECT_OPTIONS
    expect(ProjectOptionsSchema.parse(old).rooms).toEqual({})
    const options = {
      ...DEFAULT_PROJECT_OPTIONS,
      rooms: { [zone('bedroom').id]: { frontId: 'mdf-paint' } },
    }
    expect(tierOf(SAMPLE_PRICE_BOOK, options)).toBeNull()
    const [economy] = tierQuotes(graph, SAMPLE_PRICE_BOOK, options)
    expect(economy!.quote.total).toBe(plain.total)
  })
})

describe('tops', () => {
  test('a chest of drawers is topped with its own board, a kitchen and a washbasin with a worktop', () => {
    const graph = buildHome(brief('two', 1.12), assets, names)
    const runs = nodesOf(graph).filter((n) => n.type === 'cabinet')
    expect(runs.map((n) => n.name)).toContain('Chest of drawers')
    const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    const under = quote.takeoff.slabs.map((slab) => {
      const node = graph.nodes[slab.runId]!
      return node.type === 'cabinet' ? node.name : graph.nodes[node.parentId!]!.name
    })
    expect(new Set(under)).toEqual(new Set(['Kitchen run', 'Corner Base Run', 'Vanity']))
    // The tops of the chest and the television unit are cut from the carcass sheets instead.
    const tops = quote.takeoff.parts.filter((p) => p.kind === 'top' && p.edgeShort === 2)
    expect(tops.length).toBeGreaterThanOrEqual(2)
    expect(tops.every((p) => p.group === 'carcass' && p.thickness === 16)).toBe(true)
  })
})

describe("the builders' plan", () => {
  const site = (graph: ReturnType<typeof buildHome>, options = DEFAULT_SITE) => {
    const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    return sitePlan(graph, quote.takeoff, options)
  }

  test('lights are spread evenly, as near the wanted spacing as the room allows', () => {
    expect(lightGrid([0, 0], [3600, 2400], 1200)).toEqual([
      [600, 600],
      [1800, 600],
      [3000, 600],
      [600, 1800],
      [1800, 1800],
      [3000, 1800],
    ])
    // A narrow room still gets one row down its middle.
    expect(lightGrid([0, 0], [900, 2400], 1200)).toEqual([
      [450, 600],
      [450, 1800],
    ])
  })

  test('a kitchen gets a point for every appliance, at the height each one needs', () => {
    const kitchen = site(buildKitchen({ ...DEFAULT_BRIEF }))
    const use = (name: string) => kitchen.points.filter((p) => p.use === name)
    expect(use('fridge').map((p) => [p.kind, p.height])).toEqual([['socket', 300]])
    expect(use('cooktopInduction').map((p) => [p.kind, p.height])).toEqual([['power', 100]])
    expect(use('oven').map((p) => p.height)).toEqual([100])
    expect(use('dishwasher').length).toBe(1)
    expect(use('hood').map((p) => p.height)).toEqual([2100])
    // Pairs above the worktop, and none where there is a sink.
    expect(use('worktop').length).toBeGreaterThanOrEqual(1)
    expect(use('worktop').every((p) => p.kind === 'socketDouble' && p.height === 1100)).toBe(true)
    expect(use('sink')).toEqual([])
    // One room, 3600 × 3000 between the walls, with its switch by the door.
    expect(kitchen.rooms.length).toBe(1)
    expect([
      kitchen.rooms[0]!.max[0] - kitchen.rooms[0]!.min[0],
      kitchen.rooms[0]!.max[1] - kitchen.rooms[0]!.min[1],
    ]).toEqual([3600, 3000])
    expect(kitchen.rooms[0]!.area).toBe(10.8)
    expect(use('door').length).toBe(1)
    expect(kitchen.counts.switch).toBe(1)
    const counted = Object.values(kitchen.counts).reduce((a, b) => a + b, 0)
    expect(counted).toBe(kitchen.points.length)
  })

  test('every room of a flat has its size, its lights, and a switch by each door inside it', () => {
    for (const id of ['euro3', 'old2'] as const) {
      const graph = buildHome(brief(id), assets, names)
      const flat = site(graph)
      const plan = homePlan(brief(id))
      expect(flat.rooms.length).toBe(plan.rooms.length)
      // The sizes are the ones between the walls, as the gallery counts the floor area.
      const total = flat.rooms.reduce((sum, room) => sum + room.area, 0)
      expect(total).toBeCloseTo(floorArea(plan), 0)
      for (const room of flat.rooms) {
        expect(room.lights.length).toBeGreaterThanOrEqual(1)
        for (const [x, y] of room.lights) {
          expect(x).toBeGreaterThan(room.min[0])
          expect(x).toBeLessThan(room.max[0])
          expect(y).toBeGreaterThan(room.min[1])
          expect(y).toBeLessThan(room.max[1])
        }
      }
      // Every point is in a room, on or just inside its walls.
      expect(flat.points.every((p) => p.room !== '')).toBe(true)
      // A door between two rooms is switched from both; the entrance from inside only.
      const inner = plan.doors.filter((d) => d.kind === 'door').length
      expect(flat.counts.switch).toBeGreaterThanOrEqual(inner)
      expect(flat.points.some((p) => p.use === 'bed')).toBe(true)
    }
  })

  test('the ceiling hangs as far below the slab as asked, but never under 2200 mm', () => {
    const graph = buildKitchen({ ...DEFAULT_BRIEF, ceiling: 2700 })
    expect(site(graph, { ...DEFAULT_SITE, ceilingDrop: 150 }).rooms[0]!.finished).toBe(2550)
    expect(site(graph, { ...DEFAULT_SITE, ceilingDrop: 0 }).rooms[0]!.finished).toBe(2700)
    expect(site(graph, { ...DEFAULT_SITE, ceilingDrop: 600 }).rooms[0]!.finished).toBe(2200)
    const wide = site(graph, { ...DEFAULT_SITE, lightSpacing: 3000 })
    expect(wide.lights).toBeLessThan(site(graph).lights)
    // The CAD file carries walls, lights and points on their own layers.
    const cad = siteDxf(site(graph))
    for (const layer of ['WALL', 'ROOM', 'LIGHT', 'ELECTRIC', 'DIMENSION'])
      expect(cad).toContain(layer)
    expect(cad).toContain('P h100')
    expect(cad).toContain('SW h900')
  })
})

describe("the builders' work", () => {
  const flat = () => {
    const graph = buildHome(brief('euro2'), assets, names)
    return { graph, bom: buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff }
  }
  test('is counted off the plan and priced by the rates', () => {
    const { graph, bom } = flat()
    const site = sitePlan(graph, bom, { ...DEFAULT_SITE, border: true })
    const lines = renovation(site, SAMPLE_PRICE_BOOK.works)
    const of = (key: string) => lines.find((line) => line.key === key)
    const floors = site.rooms.reduce((sum, room) => sum + room.area, 0)
    // Every floor is laid with something, with a little over for cutting.
    expect((of('floorLaminate')?.qty ?? 0) + (of('floorTile')?.qty ?? 0)).toBeCloseTo(
      floors * 1.07,
      0,
    )
    expect(of('floorTile')!.qty).toBeGreaterThan(0)
    expect(of('ceiling')!.qty).toBeCloseTo(floors, 0)
    // Walls come to more than floors in any flat, and a tiled room has no skirting.
    expect(of('wallPaint')!.qty).toBeGreaterThan(floors)
    expect(of('wallTile')!.qty).toBeGreaterThan(0)
    expect(of('skirting')!.qty).toBeGreaterThan(10)
    expect(of('ceilingBand')!.qty).toBeGreaterThan(0)
    expect(of('electricPoint')!.qty).toBe(
      site.counts.socket + site.counts.socketDouble + site.counts.power + site.counts.switch,
    )
    expect(of('light')!.qty).toBe(site.lights)
    expect(of('doorInstall')!.qty).toBe(4)
    for (const line of lines)
      expect(line.price).toBe(Math.round(line.qty * SAMPLE_PRICE_BOOK.works[line.key]))
  })
  test('enters the quote only when asked for, and adds up', () => {
    const { graph } = flat()
    const without = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    const withWorks = buildQuote(graph, SAMPLE_PRICE_BOOK, {
      ...DEFAULT_PROJECT_OPTIONS,
      works: { enabled: true },
    })
    expect(without.lines.some((line) => line.group === 'works')).toBe(false)
    const works = withWorks.lines.filter((line) => line.group === 'works')
    expect(works.length).toBeGreaterThan(6)
    expect(withWorks.subtotal - without.subtotal).toBe(
      works.reduce((sum, line) => sum + line.price, 0),
    )
    // Sold as entered: no margin on top.
    for (const line of works) expect(line.cost).toBe(line.price)
  })
  test('follows the plan: lights set closer mean more of them to fit', () => {
    const { graph, bom } = flat()
    const before = renovation(sitePlan(graph, bom, DEFAULT_SITE), SAMPLE_PRICE_BOOK.works)
    const closer = renovation(
      sitePlan(graph, bom, { ...DEFAULT_SITE, lightSpacing: 800 }),
      SAMPLE_PRICE_BOOK.works,
    )
    const lights = (lines: typeof before) => lines.find((line) => line.key === 'light')!.qty
    expect(lights(closer)).toBeGreaterThan(lights(before))
  })
  test('a wall is tiled or painted as it is finished on the side of its room', () => {
    const { graph, bom } = flat()
    const plain = sitePlan(graph, bom, DEFAULT_SITE)
    // A dry room: nothing chosen for its walls, so they are painted.
    const index = plain.rooms.findIndex(
      (room) => !/tile|ceramic/.test(room.floorFinish ?? '') && room.area > 8,
    )
    const room = plain.rooms[index]!
    expect(room.walls).toHaveLength(4)
    expect(room.walls.every((wall) => wall.finish === null)).toBe(true)
    // Both faces of every wall are given a finish of their own: each room must read its own side.
    for (const node of Object.values(graph.nodes))
      if (node.type === 'wall')
        node.slots = { a: `library:face-a-${node.id}`, b: `library:face-b-${node.id}` }
    const faced = sitePlan(graph, bom, DEFAULT_SITE)
    for (const [i, other] of faced.rooms.entries())
      for (const wall of other.walls) {
        if (!wall.finish) continue
        const [, face, id] = wall.finish.match(/face-(a|b)-(.+)$/)!
        const node = graph.nodes[id!]!
        const [ax, ay] = node.start as [number, number]
        const [bx, by] = node.end as [number, number]
        const mid = [(other.min[0] + other.max[0]) / 2000, (other.min[1] + other.max[1]) / 2000]
        const left = -(by - ay) * (mid[0]! - ax) + (bx - ax) * (mid[1]! - ay)
        expect([i, face]).toEqual([i, left > 0 ? 'a' : 'b'])
      }
    expect(faced.rooms[index]!.walls.filter((wall) => wall.finish).length).toBeGreaterThanOrEqual(3)
    // The room's own paint goes over the wall's, and one wall painted otherwise over the room's.
    const zones = Object.values(graph.nodes).filter((node) => node.type === 'zone')
    const zone = zones.find((node) => node.name === room.name)!
    zone.wallMaterial = 'library:preset-sage'
    const own = sitePlan(graph, bom, DEFAULT_SITE).rooms[index]!
    expect(own.walls.every((wall) => wall.finish === 'library:preset-sage')).toBe(true)
    const [, face, wallId] = faced.rooms[index]!.walls.find((w) => w.finish)!.finish!.match(
      /face-(a|b)-(.+)$/,
    )!
    zone.wallOverrides = [{ wallId, face, finish: 'library:flooring-tile86' }]
    const one = sitePlan(graph, bom, DEFAULT_SITE).rooms[index]!
    expect(one.walls.filter((wall) => wall.finish === 'library:flooring-tile86')).toHaveLength(1)
    expect(one.walls.filter((wall) => wall.finish === 'library:preset-sage')).toHaveLength(3)
    delete zone.wallMaterial
    delete zone.wallOverrides

    // One wall of the dry room is tiled: that much less paint and skirting, that much more tile.
    for (const node of Object.values(graph.nodes)) if (node.type === 'wall') delete node.slots
    const before = renovation(plain, SAMPLE_PRICE_BOOK.works)
    const tiled = structuredClone(plain)
    const wall = tiled.rooms[index]!.walls[0]!
    wall.finish = 'library:flooring-tile86'
    const after = renovation(tiled, SAMPLE_PRICE_BOOK.works)
    const qty = (lines: typeof before, key: string) => lines.find((l) => l.key === key)?.qty ?? 0
    expect(qty(after, 'wallTile')).toBeGreaterThan(qty(before, 'wallTile') + 3)
    expect(qty(after, 'wallPaint')).toBeLessThan(qty(before, 'wallPaint') - 3)
    expect(qty(after, 'skirting')).toBeLessThan(qty(before, 'skirting'))
    expect(qty(after, 'wallTile') + qty(after, 'wallPaint')).toBeGreaterThan(
      qty(before, 'wallTile') + qty(before, 'wallPaint'),
    )
  })
  test('the tiled floors of a flat are laid out piece by piece, in the size the project names', () => {
    const { graph, bom } = flat()
    const site = sitePlan(graph, bom, DEFAULT_SITE)
    const laid = floorTilings(site, DEFAULT_TILING)
    const wet = site.rooms.filter((room) => /ceramic|tile/.test(room.floorFinish ?? ''))
    expect(wet.length).toBeGreaterThan(0)
    expect(laid.map((floor) => floor.name)).toEqual(wet.map((room) => room.name))
    for (const floor of laid) {
      const room = site.rooms[floor.room]!
      expect([floor.width, floor.height, floor.product]).toEqual([600, 600, null])
      // Enough tiles to cover the floor, and not wildly more.
      expect(floor.tiling.pieces * 0.36).toBeGreaterThanOrEqual(room.area * 0.98)
      expect(floor.tiling.pieces * 0.36).toBeLessThan(room.area * 1.6 + 1)
    }
    // A wooden floor is not set out, and the builders' CAD file carries the joints.
    expect(laid.length).toBeLessThan(site.rooms.length)
    expect(siteDxf(site, laid)).toContain('TILE')
    expect(siteDxf(site)).not.toContain('TILE')
  })
  test("what is laid with a supplier's tile is bought at the supplier's price", () => {
    const { graph } = flat()
    const zone = Object.values(graph.nodes).find((node) => node.type === 'zone')!
    const tile = {
      ref: 'library:market-kerama600',
      name: 'Kerama 600',
      unit: 'm2' as const,
      price: 9000,
      width: 600,
      height: 600,
      tile: true,
    }
    zone.floor = { finish: tile.ref }
    const options = { ...DEFAULT_PROJECT_OPTIONS, works: { enabled: true } }
    const plain = buildQuote(graph, SAMPLE_PRICE_BOOK, options)
    const priced = buildQuote(graph, SAMPLE_PRICE_BOOK, options, undefined, [tile])
    const site = sitePlan(graph, priced.takeoff, options.site)
    const room = site.rooms.find((r) => r.floorFinish === tile.ref)!
    const line = priced.lines.find((l) => l.id === `s_floor@${tile.ref}`)!
    expect(line).toMatchObject({
      group: 'works',
      key: 'surfaceFloor',
      unit: 'm2',
      name: 'Kerama 600',
    })
    expect(line.qty).toBe(Math.ceil(room.area * 1.07 * 10) / 10)
    expect(line.price).toBe(Math.round(line.qty * 9000))
    expect(line.cost).toBe(line.price)
    // Known for a tile, so a tiler lays it, though nothing in its name says so.
    const tileWork = (q: typeof plain) => q.lines.find((l) => l.id === 'w_floorTile')?.qty ?? 0
    expect(tileWork(priced)).toBeGreaterThan(tileWork(plain))
    expect(plain.lines.some((l) => l.key === 'surfaceFloor')).toBe(false)
    // Sold by the piece: counted off the layout of that floor, with a few to spare.
    const byPiece = { ...tile, unit: 'pcs' as const, price: 3300 }
    const pieces = buildQuote(graph, SAMPLE_PRICE_BOOK, options, undefined, [byPiece]).lines.find(
      (l) => l.key === 'surfaceFloor',
    )!
    const [laid] = floorTilings(site, DEFAULT_TILING, [byPiece]).filter((f) => f.ref === tile.ref)
    expect(laid!.tiling.whole).toBeGreaterThan(0)
    expect(pieces.qty).toBe(Math.ceil(laid!.tiling.pieces * 1.03))
    expect(pieces.qty).toBeGreaterThanOrEqual(Math.ceil(room.area / 0.36))
    expect(pieces.qty).toBeLessThan((room.area * 1.3) / 0.36)
    // Laid at an angle the same floor takes more tiles, and the quote says so.
    const turned = buildQuote(
      graph,
      SAMPLE_PRICE_BOOK,
      { ...options, site: { ...options.site, tile: { ...DEFAULT_TILING, pattern: 'diagonal' } } },
      undefined,
      [byPiece],
    ).lines.find((l) => l.key === 'surfaceFloor')!
    expect(turned.qty).toBeGreaterThan(pieces.qty)
    // Without the builders' work in the quote the shop sells no tile either.
    const furnitureOnly = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS, undefined, [
      tile,
    ])
    expect(furnitureOnly.lines.some((l) => l.key === 'surfaceFloor')).toBe(false)
  })
})

describe('the small things in a room', () => {
  const decor = JSON.parse(
    readFileSync(
      new URL('../../editor/src/components/ui/item-catalog/cc0-items.json', import.meta.url),
      'utf8',
    ),
  ) as AssetInput[]
  const everything = { ...assets, ...Object.fromEntries(decor.map((asset) => [asset.id, asset])) }
  type Placed = { type: string; position: number[]; asset?: { id: string } }
  const placed = (graph: { nodes: Record<string, unknown> }, id: string) =>
    (Object.values(graph.nodes) as Placed[]).filter(
      (node) => node.type === 'item' && node.asset?.id === id,
    )

  test('a flat is dressed: worktop, table and chest, and a lamp over the table', () => {
    const graph = buildHome(brief('euro2'), everything, names)
    const bare = buildHome(brief('euro2'), assets, names)
    // The kettle stands on the worktop, inside the flat.
    const [kettle] = placed(graph, 'cc0-vintage-electric-kettle')
    expect(kettle).toBeDefined()
    expect(kettle!.position[1]).toBeCloseTo(0.858, 2)
    expect(placed(graph, 'cc0-wooden-cutting-board')).toHaveLength(1)
    // On the dining table, at its height, and a lamp hanging from the ceiling above it.
    const [table] = (Object.values(graph.nodes) as Placed[]).filter((node) =>
      node.asset?.id.startsWith('ks-dining-table'),
    )
    const [vase] = placed(graph, 'cc0-ceramic-vase-02')
    expect(vase!.position[1]).toBeCloseTo(0.75, 2)
    expect(
      Math.hypot(
        vase!.position[0]! - table!.position[0]!,
        vase!.position[2]! - table!.position[2]!,
      ),
    ).toBeLessThan(0.5)
    const [lamp] = placed(graph, 'cc0-modern-ceiling-lamp-01')
    expect(lamp!.position[1]).toBeCloseTo(2.7, 2)
    expect(lamp!.position[0]).toBeCloseTo(table!.position[0]!, 2)
    // Nothing else moved, and the price is the same: these are not cabinets.
    const count = (g: typeof graph) => Object.values(g.nodes).length
    expect(count(graph)).toBeGreaterThan(count(bare) + 8)
    const price = (g: typeof graph) =>
      buildQuote(g, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).total
    expect(price(graph)).toBe(price(bare))
  })

  test('without the models, or without furniture, nothing is added', () => {
    const bare = buildHome(brief('euro2'), assets, names)
    expect(placed(bare, 'cc0-vintage-electric-kettle')).toHaveLength(0)
    const empty = buildHome(brief('euro2', 1, { furniture: false }), everything, names)
    expect((Object.values(empty.nodes) as Placed[]).filter((n) => n.type === 'item')).toHaveLength(
      0,
    )
  })

  test('a kitchen from the wizard has its worktop dressed, the same every time', () => {
    const one = buildKitchen(DEFAULT_BRIEF, everything)
    const two = buildKitchen(DEFAULT_BRIEF, everything)
    const spots = (g: typeof one) =>
      (Object.values(g.nodes) as Placed[])
        .filter((n) => n.type === 'item')
        .map((n) => `${n.asset?.id}@${n.position.join(',')}`)
        .sort()
    expect(spots(one).length).toBeGreaterThan(2)
    expect(spots(one)).toEqual(spots(two))
    expect(
      Object.values(buildKitchen(DEFAULT_BRIEF).nodes).some((n) => (n as Placed).type === 'item'),
    ).toBe(false)
  })
})
