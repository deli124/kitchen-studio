import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import {
  COVE_LEDGE,
  COVE_TAG,
  type Cove,
  coveLength,
  covePieces,
  coveStrips,
  coveTag,
  insetRing,
} from './ceiling-cove'
import { siteDxf } from './export'
import { buildHome } from './home'
import { HOME_PLANS, type RoomKind } from './home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { DEFAULT_SITE, sitePlan } from './site'
import type { SceneGraphLike, SceneNode } from './types'
import { ceilingWork, renovation } from './works'

type Point = [number, number]
const room: Point[] = [
  [0, 0],
  [4, 0],
  [4, 3],
  [0, 3],
]
const lShape: Point[] = [
  [0, 0],
  [6, 0],
  [6, 3],
  [3, 3],
  [3, 5],
  [0, 5],
]
const cove: Cove = { drop: 0.12, width: 0.4, light: true }

const plan = (ring: Point[]) =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length]!
      return sum + p[0] * q[1] - q[0] * p[1]
    }, 0) / 2,
  )

describe('a stepped ceiling', () => {
  test('the band runs round the room the width asked, both ways round', () => {
    const inner = insetRing(room, 0.4)!
    expect(plan(inner)).toBeCloseTo(3.2 * 2.2, 6)
    // Drawn the other way round, the same band.
    expect(plan(insetRing([...room].reverse(), 0.4)!)).toBeCloseTo(3.2 * 2.2, 6)
    // An L-shaped room keeps its inner corner: six corners still.
    const l = insetRing(lShape, 0.4)!
    expect(l).toHaveLength(6)
    expect(plan(l)).toBeCloseTo(5.2 * 2.2 + 2.2 * 2, 6)
  })

  test('band, ledge and strip on every side, hung from the ceiling down by the drop', () => {
    const pieces = covePieces(room, 2.7, cove)!
    expect(pieces.filter((p) => p.part === 'band')).toHaveLength(4)
    expect(pieces.filter((p) => p.part === 'ledge')).toHaveLength(4)
    expect(pieces.filter((p) => p.part === 'strip')).toHaveLength(4)
    const ys = (part: string) =>
      pieces
        .filter((p) => p.part === part)
        .flatMap((p) => p.topology.vertices.map((v) => v.position[1]))
    expect(Math.min(...ys('band'))).toBeCloseTo(2.58, 6)
    expect(Math.max(...ys('band'))).toBeCloseTo(2.7, 6)
    expect(Math.max(...ys('ledge'))).toBeCloseTo(2.58 + COVE_LEDGE.height, 6)
    // The strip lies on the ledge, out of sight from below.
    expect(Math.min(...ys('strip'))).toBeCloseTo(2.58 + COVE_LEDGE.height, 6)
    // The bands together are the room less its middle.
    const bands = pieces
      .filter((p) => p.part === 'band')
      .reduce(
        (sum, p) =>
          sum +
          plan(p.topology.vertices.slice(0, 4).map((v) => [v.position[0], v.position[2]] as Point)),
        0,
      )
    expect(bands).toBeCloseTo(12 - 3.2 * 2.2, 6)
    // Every solid is a whole box: six faces, each going round on its own edges.
    for (const piece of pieces) {
      expect(piece.topology.faces).toHaveLength(6)
      expect(piece.topology.edges).toHaveLength(12)
    }
    expect(covePieces(room, 2.7, { ...cove, light: false })!.some((p) => p.part === 'strip')).toBe(
      false,
    )
  })

  test('a room too small for the band has none', () => {
    const closet: Point[] = [
      [0, 0],
      [1, 0],
      [1, 1.2],
      [0, 1.2],
    ]
    expect(covePieces(closet, 2.7, cove)).toBeNull()
    expect(covePieces(lShape, 2.7, cove)!.filter((p) => p.part === 'band')).toHaveLength(6)
  })

  test('the strips are found again to light a picture', () => {
    const nodes = Object.fromEntries(
      covePieces(room, 2.7, cove)!.map((piece, i) => [
        `block_${i}`,
        {
          type: 'block',
          topology: piece.topology,
          metadata: { [COVE_TAG]: { zoneId: 'zone_a', ...cove, part: piece.part } },
        },
      ]),
    )
    const strips = coveStrips(nodes)
    expect(strips).toHaveLength(4)
    const total = strips.reduce((sum, s) => sum + s.length, 0)
    expect(total).toBeCloseTo(coveLength(room, 0.4), 6)
    for (const strip of strips) {
      expect(strip.position[1]).toBeGreaterThan(2.58 + COVE_LEDGE.height)
      expect(strip.ceiling).toBeCloseTo(2.7, 6)
      // In towards the room: from the strip, half a metre on is nearer the middle (2, 1.5).
      const [x, , z] = strip.position
      const before = Math.hypot(x - 2, z - 1.5)
      const after = Math.hypot(x + strip.inward[0] * 0.5 - 2, z + strip.inward[1] * 0.5 - 1.5)
      expect(after).toBeLessThan(before)
    }
    expect(coveTag({ type: 'item', metadata: { [COVE_TAG]: {} } })).toBeNull()
    // Drawn the other way round, the strips still face the room.
    const reversed = Object.fromEntries(
      covePieces([...room].reverse(), 2.7, cove)!.map((piece, i) => [
        `block_${i}`,
        {
          type: 'block',
          topology: piece.topology,
          metadata: { [COVE_TAG]: { zoneId: 'zone_b', ...cove, part: piece.part } },
        },
      ]),
    )
    for (const strip of coveStrips(reversed)) {
      const [x, , z] = strip.position
      expect(
        Math.hypot(x + strip.inward[0] * 0.5 - 2, z + strip.inward[1] * 0.5 - 1.5),
      ).toBeLessThan(Math.hypot(x - 2, z - 1.5))
    }
  })
})

describe('on the drawings and in the price', () => {
  const names = new Proxy({}, { get: (_t, key) => String(key) }) as Record<RoomKind, string>
  const assets = Object.fromEntries(
    (
      JSON.parse(
        readFileSync(
          new URL('../../editor/src/components/ui/item-catalog/ks-items.json', import.meta.url),
          'utf8',
        ),
      ) as { id: string }[]
    ).map((asset) => [asset.id, asset]),
  )
  const flat = () => {
    const home = HOME_PLANS.euro2
    const graph = buildHome(
      {
        plan: 'euro2',
        width: home.w * 1000,
        depth: home.d * 1000,
        ceiling: 2700,
        mirror: false,
        furniture: false,
        frontStyle: 'slab',
        handle: 'bar',
        wardrobeDoors: 'hinged',
      },
      assets as never,
      names,
    )
    return graph
  }
  /** The flat with the first room's ceiling laid with `finish` and stepped as `with`. */
  const finished = (graph: SceneGraphLike, finish: string, with_: Cove | null) => {
    const zone = Object.values(graph.nodes).find((n) => n.type === 'zone')!
    const ring = zone.polygon as Point[]
    const nodes: Record<string, SceneNode> = {
      ...graph.nodes,
      ceiling_a: {
        id: 'ceiling_a',
        type: 'ceiling',
        parentId: zone.parentId,
        zoneId: zone.id,
        polygon: ring,
        height: 2.7,
        slots: { surface: finish },
      } as SceneNode,
    }
    for (const [i, piece] of (with_ ? covePieces(ring, 2.7, with_)! : []).entries())
      nodes[`block_${i}`] = {
        id: `block_${i}`,
        type: 'block',
        parentId: zone.parentId,
        topology: piece.topology,
        metadata: { [COVE_TAG]: { zoneId: zone.id, ...with_!, part: piece.part } },
      } as SceneNode
    return { graph: { ...graph, nodes }, zone }
  }

  test('the room has its band, its heights and its finish; the others are as they were', () => {
    const plain = flat()
    const { graph, zone } = finished(plain, 'library:ks-stretch-gloss', cove)
    const bom = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
    const site = sitePlan(graph, bom, DEFAULT_SITE)
    const stepped = site.rooms.find((r) => r.id === zone.id)!
    expect(stepped.border).toBe(true)
    expect(stepped.ceilingFinish).toBe('library:ks-stretch-gloss')
    expect(stepped.band).toEqual({ width: 400, at: 2600 - 120, middle: 2600, light: true })
    // The lights keep clear of the band.
    for (const [x, y] of stepped.lights) {
      expect(x).toBeGreaterThan(stepped.min[0] + 400)
      expect(y).toBeGreaterThan(stepped.min[1] + 400)
    }
    for (const other of site.rooms.filter((r) => r.id !== zone.id)) {
      expect(other.border).toBe(false)
      expect(other.band).toBeUndefined()
    }
    expect(siteDxf(site)).toContain('LED')
  })

  test('priced by the finish, the band by its length and the strip along the step', () => {
    const plain = flat()
    const bom = buildQuote(plain, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
    const before = renovation(sitePlan(plain, bom, DEFAULT_SITE), SAMPLE_PRICE_BOOK.works)
    const { graph, zone } = finished(plain, 'library:ks-stretch-gloss', cove)
    const site = sitePlan(graph, bom, DEFAULT_SITE)
    const after = renovation(site, SAMPLE_PRICE_BOOK.works)
    const of = (lines: typeof after, key: string) => lines.find((l) => l.key === key)?.qty ?? 0
    const room = site.rooms.find((r) => r.id === zone.id)!
    const [w, d] = [(room.max[0] - room.min[0]) / 1000, (room.max[1] - room.min[1]) / 1000]
    expect(of(after, 'ceilingStretch')).toBeCloseTo(room.area, 1)
    expect(of(after, 'ceiling')).toBeCloseTo(of(before, 'ceiling') - room.area, 1)
    expect(of(after, 'ceilingBand')).toBeCloseTo(2 * (w + d) - 1.6, 1)
    expect(of(after, 'ceilingLed')).toBeCloseTo(2 * (w + d) - 3.2, 1)
    expect(of(before, 'ceilingBand')).toBe(0)
    // No strip, no strip to pay for.
    const dark = sitePlan(
      finished(plain, 'library:preset-white', { ...cove, light: false }).graph,
      bom,
      DEFAULT_SITE,
    )
    expect(of(renovation(dark, SAMPLE_PRICE_BOOK.works), 'ceilingLed')).toBe(0)
  })

  test('the work a finish takes', () => {
    expect(ceilingWork(null)).toBe('ceiling')
    expect(ceilingWork('library:preset-white')).toBe('ceiling')
    expect(ceilingWork('library:ks-gypsum-board')).toBe('ceiling')
    expect(ceilingWork('library:ks-stretch-matte')).toBe('ceilingStretch')
    expect(ceilingWork('library:wood-finewood27')).toBe('ceilingWood')
  })
})
