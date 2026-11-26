import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { type CadPlan, cadPlan } from './dxf-plan'
import { siteDxf } from './export'
import { buildHome } from './home'
import { HOME_PLANS, type RoomKind } from './home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { DEFAULT_SITE, sitePlan } from './site'

type Line = [number, number, number, number]
const dxf = (lines: Line[], layer = '0', header = '') =>
  [
    header,
    '0\nSECTION\n2\nENTITIES',
    ...lines.map(
      ([x1, y1, x2, y2]) => `0\nLINE\n8\n${layer}\n10\n${x1}\n20\n${y1}\n11\n${x2}\n21\n${y2}`,
    ),
    '0\nENDSEC\n0\nEOF\n',
  ]
    .filter(Boolean)
    .join('\n')
const read = (text: string) => {
  const plan = cadPlan(text)
  if ('problem' in plan) throw new Error(plan.problem)
  return plan
}
const lengthOf = (wall: CadPlan['walls'][number]) =>
  Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])

// One room, 4 by 3 metres outside, walls 200 thick, drawn in millimetres with y upwards: a door
// 900 wide in the bottom wall and a window 1200 wide, drawn as two lines inside the top wall.
const ROOM: Line[] = [
  [0, 0, 1500, 0],
  [2400, 0, 4000, 0],
  [200, 200, 1500, 200],
  [2400, 200, 3800, 200],
  [1500, 0, 1500, 200],
  [2400, 0, 2400, 200],
  [0, 3000, 4000, 3000],
  [200, 2800, 3800, 2800],
  [1000, 2870, 2200, 2870],
  [1000, 2930, 2200, 2930],
  [0, 0, 0, 3000],
  [200, 200, 200, 2800],
  [4000, 0, 4000, 3000],
  [3800, 200, 3800, 2800],
]

describe('a floor plan drawn in CAD', () => {
  test('two lines side by side are a wall, and the walls meet at their middles', () => {
    const plan = read(dxf(ROOM))
    expect([plan.width, plan.height]).toEqual([4, 3])
    expect(plan.walls).toHaveLength(4)
    for (const wall of plan.walls) expect(wall.thickness).toBeCloseTo(0.2)
    // Corners close: every end lies on the middle line of the wall it meets.
    const ends = plan.walls.flatMap((wall) => [wall.start, wall.end].map((p) => p.join()))
    expect(new Set(ends)).toEqual(new Set(['0.1,0.1', '3.9,0.1', '0.1,2.9', '3.9,2.9']))
  })

  test('a gap in a wall is a door, and lines inside a wall are a window', () => {
    const plan = read(dxf(ROOM))
    const level = plan.walls.filter((wall) => wall.start[1] === wall.end[1])
    const top = level.find((wall) => wall.start[1] < 1)!
    const bottom = level.find((wall) => wall.start[1] > 2)!
    expect(top.openings).toEqual([{ kind: 'window', at: 1.5, width: 1.2 }])
    expect(bottom.openings).toEqual([{ kind: 'door', at: 1.85, width: 0.9 }])
    const upright = plan.walls.filter((wall) => wall.start[0] === wall.end[0])
    expect(upright.every((wall) => wall.openings.length === 0)).toBe(true)
  })

  test('a window drawn in a gap of the wall, its faces stopping at its sides, is a window too', () => {
    // The same room with the top wall broken for the window and two lines across the gap.
    const broken = ROOM.filter(
      (line) => !(line[1] === 3000 && line[3] === 3000) && !(line[1] === 2800 && line[3] === 2800),
    )
    broken.push(
      [0, 3000, 1000, 3000],
      [2200, 3000, 4000, 3000],
      [200, 2800, 1000, 2800],
      [2200, 2800, 3800, 2800],
    )
    broken.push([1000, 2800, 1000, 3000], [2200, 2800, 2200, 3000])
    const plan = read(dxf(broken))
    expect(plan.walls).toHaveLength(4)
    const top = plan.walls.find((wall) => wall.start[1] === wall.end[1] && wall.start[1] < 1)!
    expect(top.openings).toEqual([{ kind: 'window', at: 1.5, width: 1.2 }])
    expect(top.thickness).toBeCloseTo(0.2)
    expect([top.start[0], top.end[0]]).toEqual([0.1, 3.9])
  })

  test('the unit is taken from the drawing, or told from its size', () => {
    const metres = ROOM.map((line) => line.map((n) => n / 1000) as Line)
    const centimetres = ROOM.map((line) => line.map((n) => n / 10) as Line)
    for (const text of [
      dxf(metres),
      dxf(centimetres),
      dxf(metres, '0', '0\nSECTION\n2\nHEADER\n9\n$INSUNITS\n70\n6\n0\nENDSEC'),
    ]) {
      const plan = read(text)
      expect([plan.width, plan.height, plan.walls.length]).toEqual([4, 3, 4])
    }
  })

  test('walls on a layer named for them are read, and dimension lines beside them are not', () => {
    const noise: Line[] = [
      [0, -300, 4000, -300],
      [0, -400, 4000, -400],
    ]
    const text =
      dxf(ROOM, 'A-WALL').replace('0\nENDSEC\n0\nEOF\n', '') +
      '\n' +
      dxf(noise, 'DIMENSIONS').replace('0\nSECTION\n2\nENTITIES\n', '')
    expect(read(text).walls).toHaveLength(4)
    // With nothing named, a layer that says what it is still stays out.
    const unnamed =
      dxf(ROOM, 'Layer1').replace('0\nENDSEC\n0\nEOF\n', '') +
      '\n' +
      dxf(noise, 'Размеры').replace('0\nSECTION\n2\nENTITIES\n', '')
    expect(read(unnamed).walls).toHaveLength(4)
  })

  test('what is not a text DXF, or has no walls, says so', () => {
    expect(cadPlan('AC1027 binary rubbish')).toEqual({ problem: 'binary' })
    expect(cadPlan('hello')).toEqual({ problem: 'binary' })
    expect(cadPlan(dxf([]))).toEqual({ problem: 'empty' })
    expect(cadPlan(dxf([[0, 0, 4000, 0]]))).toEqual({ problem: 'noWalls' })
  })

  test("the app's own builders' drawing reads back as the same walls", () => {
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
    for (const id of ['euro2', 'three'] as const) {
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
      const plan = read(siteDxf(sitePlan(graph, bom, DEFAULT_SITE)))
      const drawn = Object.values(graph.nodes).filter((node) => node.type === 'wall')
      const total = (walls: { start: unknown; end: unknown }[]) =>
        walls.reduce((sum, wall) => {
          const [a, b] = [wall.start as [number, number], wall.end as [number, number]]
          return sum + Math.hypot(b[0] - a[0], b[1] - a[1])
        }, 0)
      // As much wall as was drawn, give or take the corners.
      expect(plan.walls.reduce((sum, wall) => sum + lengthOf(wall), 0)).toBeGreaterThan(
        total(drawn) * 0.9,
      )
      expect(plan.walls.reduce((sum, wall) => sum + lengthOf(wall), 0)).toBeLessThan(
        total(drawn) * 1.1,
      )
      expect(plan.width).toBeCloseTo(home.w + 0.25, 0)
      expect(plan.slanted).toBe(0)
      // Wall for wall: each one drawn is read back where it was, cut at the same junctions.
      const key = (a: number[], b: number[]) =>
        [a, b]
          .map((p) => p.map((n) => (Math.round(n * 10) / 10).toFixed(1)).join())
          .sort()
          .join(' ')
      const offset = [
        Math.min(...drawn.flatMap((w) => [(w.start as number[])[0]!, (w.end as number[])[0]!])) -
          0.1,
        Math.min(...drawn.flatMap((w) => [(w.start as number[])[1]!, (w.end as number[])[1]!])) -
          0.1,
      ]
      const moved = (p: number[]) => [p[0]! - offset[0]!, p[1]! - offset[1]!]
      expect(new Set(plan.walls.map((w) => key(w.start, w.end)))).toEqual(
        new Set(drawn.map((w) => key(moved(w.start as number[]), moved(w.end as number[])))),
      )
    }
  })
})
