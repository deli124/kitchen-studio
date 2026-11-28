import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { demoDrawing } from '../../../e2e/demo-drawing.mjs'
import { autoDesign, drawnRooms } from './auto-design'
import { cadPlan } from './dxf-plan'
import { siteDxf } from './export'
import { buildHome } from './home'
import { HOME_IDS, HOME_PLANS, type RoomKind } from './home-plans'
import type { TracedWall } from './plan-trace'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import {
  bridgeGaps,
  enclosedArea,
  findRooms,
  planScene,
  splitCrossings,
  squareJoins,
} from './room-finder'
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

  test('a door or window at a corner closes the room: the wall is taken on, or joined across', () => {
    const wall = (start: [number, number], end: [number, number], thickness = 0.2) => ({
      start,
      end,
      thickness,
      openings: [],
    })
    // A room 4 by 3 with the door in its top right corner: the top wall stops a metre short of
    // the right one, which runs on past it, so the two are not on one line.
    const door = [
      wall([0, 0], [3, 0]),
      wall([4, -0.5], [4, 3]),
      wall([0, 3], [4, 3]),
      wall([0, 0], [0, 3]),
    ]
    expect(findRooms(door, 0.05, 0.15)).toHaveLength(0)
    const shut = bridgeGaps(door)
    expect(shut).toHaveLength(5)
    const piece = shut.at(-1)!
    expect([piece.start, piece.end]).toEqual([
      [3, 0],
      [4, 0],
    ])
    expect(piece.openings).toEqual([{ kind: 'door', at: 0.5, width: 1 }])
    expect(findRooms(shut, 0.05, 0.15)).toHaveLength(1)
    // A window the whole of the left side, between two walls that both stop where it begins.
    const window = [wall([0, 0], [4, 0]), wall([4, 0], [4, 2.4]), wall([0, 2.4], [4, 2.4])]
    const closed = bridgeGaps(window)
    expect(closed).toHaveLength(4)
    expect(closed.at(-1)!.openings).toEqual([{ kind: 'window', at: 1.2, width: 2.4 }])
    const rooms = findRooms(closed, 0.05, 0.15)
    expect(rooms).toHaveLength(1)
    expect(rooms[0]!.area).toBeCloseTo(3.8 * 2.2, 0)
    // A short or thin stroke inside the room is a letter or a piece of furniture: not taken on.
    const stroke = wall([1, 1], [1.6, 1], 0.06)
    const table = wall([1, 1.8], [2.5, 1.8], 0.06)
    const kept = bridgeGaps([...closed, stroke, table])
    expect(kept).toHaveLength(6)
    expect(findRooms(kept, 0.05, 0.15)).toHaveLength(1)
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

  test('an L-shaped room comes apart into rectangles, is outlined and furnished in the larger', () => {
    const wall = (
      start: [number, number],
      end: [number, number],
      openings: { kind: 'door' | 'window'; at: number; width: number }[] = [],
    ) => ({ start, end, thickness: 0.2, openings })
    // 7 by 3.6 with an arm 3 wide going on to 6: a window in the long top wall, a door at the
    // foot of the arm.
    const walls = [
      wall([0, 0], [7, 0], [{ kind: 'window', at: 3.5, width: 1.6 }]),
      wall([7, 0], [7, 3.6]),
      wall([3, 3.6], [7, 3.6]),
      wall([3, 3.6], [3, 6]),
      wall([0, 6], [3, 6], [{ kind: 'door', at: 1.5, width: 0.9 }]),
      wall([0, 0], [0, 6]),
    ]
    const [room] = findRooms(walls)
    expect(findRooms(walls)).toHaveLength(1)
    expect(room!.fill).toBeLessThan(0.9)
    expect(room!.area).toBeCloseTo(6.8 * 3.4 + 2.8 * 2.4, 0)
    expect(room!.parts).toHaveLength(2)
    // To a cell of the grid the rooms are found on.
    const near = (part: { min: number[]; max: number[] }, to: number[]) =>
      [...part.min, ...part.max].every((at, i) => Math.abs(at - to[i]!) < 0.06)
    expect(near(room!.parts[0]!, [0.1, 0.1, 6.9, 3.5])).toBe(true)
    expect(near(room!.parts[1]!, [0.1, 3.5, 2.9, 5.9])).toBe(true)
    // The app's own flats are rectangles and stay whole.
    expect(findRooms(walled('euro2').plan.walls).every((found) => found.parts.length === 1)).toBe(
      true,
    )

    const scene = planScene(walls)
    const zones = Object.values(scene.nodes).filter((node) => node.type === 'zone')
    expect(zones).toHaveLength(1)
    expect(zones[0]!.polygon).toEqual([
      [0, 0],
      [7, 0],
      [7, 3.6],
      [3, 3.6],
      [3, 6],
      [0, 6],
    ])
    const [drawn] = drawnRooms(scene)
    expect(drawn!.state).toBe('ready')
    // The whole room's floor, not only the part that is furnished.
    expect(drawn!.area).toBeCloseTo(room!.area, 0)
    expect(drawn!.kind).toBe('kitchenLiving')
    const result = autoDesign(scene, { [drawn!.id]: 'living' }, assets, names)
    expect(result.skipped).toEqual([])
    expect(result.done).toEqual([drawn!.id])
    const placed = Object.values(result.graph.nodes)
      .filter((node) => node.type === 'item' && Array.isArray(node.position))
      .map((node) => node.position as number[])
    expect(placed.length).toBeGreaterThan(3)
    for (const [x, , z] of placed) {
      // Everything stands in the larger arm, and the way through to the other is left clear.
      expect(z!).toBeLessThan(3.5)
      if (x! < 2.9) expect(z!).toBeLessThan(3.1)
    }
    expect(buildQuote(result.graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).hasErrors).toBe(
      false,
    )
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

describe('wall ends on the middle line of the wall they meet', () => {
  const wall = (start: [number, number], end: [number, number], thickness = 0.2) => ({
    start,
    end,
    thickness,
    openings: [] as { kind: 'door' | 'window'; at: number; width: number }[],
  })
  test('an end at the face, a little short or a little past is put on the middle line', () => {
    const across = wall([0, 0], [0, 4])
    const atFace = wall([0.1, 1], [3, 1])
    const short = wall([0.05 + 0.1, 2], [3, 2])
    const past = wall([-0.08, 3], [3, 3])
    past.openings.push({ kind: 'door', at: 1.58, width: 0.9 })
    const [, a, b, c] = squareJoins([across, atFace, short, past])
    expect(a!.start).toEqual([0, 1])
    expect(b!.start).toEqual([0, 2])
    expect(c!.start).toEqual([0, 3])
    // The door stays where it was in the room.
    expect(c!.openings[0]!.at).toBeCloseTo(1.5, 5)
  })
  test('both walls of a corner end on it, and nothing far away moves', () => {
    const [top, side, far] = squareJoins([
      wall([0.12, 0], [4, 0]),
      wall([0, 0.07], [0, 3]),
      wall([1, 2], [3, 2]),
    ])
    expect(top!.start).toEqual([0, 0])
    expect(side!.start).toEqual([0, 0])
    expect(far!.start).toEqual([1, 2])
  })
})

describe('walls drawn across each other', () => {
  const wall = (
    start: [number, number],
    end: [number, number],
    openings: TracedWall['openings'] = [],
  ) => ({ start, end, thickness: 0.12, openings }) satisfies TracedWall
  test('are cut where they cross, each door staying with its piece; walls meeting end on side are left', () => {
    // Four rooms round one corner: a wall 10 m across with a door at 2 m and 8 m, one 7 m down.
    const across = wall(
      [0, 4],
      [10, 4],
      [
        { kind: 'door', at: 2, width: 0.9 },
        { kind: 'door', at: 8, width: 0.9 },
      ],
    )
    const down = wall([6, 0], [6, 7])
    const tee = wall([3, 4], [3, 7])
    const cut = splitCrossings([across, down, tee])
    expect(cut).toHaveLength(5)
    const left = cut.find((w) => w.start[0] === 0 && w.end[0] === 6)!
    const right = cut.find((w) => w.start[0] === 6 && w.end[0] === 10)!
    expect(left.openings).toEqual([{ kind: 'door', at: 2, width: 0.9 }])
    expect(right.openings).toEqual([{ kind: 'door', at: 2, width: 0.9 }])
    expect(
      cut.filter((w) => w.start[0] === 6 && w.end[0] === 6).map((w) => [w.start[1], w.end[1]]),
    ).toEqual([
      [0, 4],
      [4, 7],
    ])
    // The wall that only meets another on its side is as it was.
    expect(cut).toContainEqual(tee)
  })
})
