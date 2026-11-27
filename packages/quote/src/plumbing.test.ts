import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { buildHome } from './home'
import { HOME_PLANS, type RoomKind } from './home-plans'
import { plumbingPlan } from './plumbing'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from './price-book'
import { buildQuote } from './quote'
import { DEFAULT_SITE, MEP_KEY, type MepEdits, sitePlan } from './site'
import type { SceneGraphLike } from './types'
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
const takeoff = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
const levelId = Object.values(graph.nodes).find((n) => n.type === 'level')!.id
/** The same design with the shop's edits on its level, as the editor stores them. */
const edited = (edits: MepEdits): SceneGraphLike => ({
  ...graph,
  nodes: {
    ...graph.nodes,
    [levelId]: { ...graph.nodes[levelId]!, metadata: { [MEP_KEY]: edits } },
  },
})
const works = {
  ...DEFAULT_PROJECT_OPTIONS,
  works: { ...DEFAULT_PROJECT_OPTIONS.works, enabled: true },
}
const total = (g: SceneGraphLike) => buildQuote(g, SAMPLE_PRICE_BOOK, works).total

describe('water points and pipes', () => {
  const site = sitePlan(graph, takeoff, DEFAULT_SITE)
  test('the kitchen sink and dishwasher, the basin, the bath and the toilet take water', () => {
    const fixtures = site.water.map((t) => t.fixture).sort()
    expect(fixtures).toContain('sink')
    expect(fixtures).toContain('basin')
    expect(fixtures).toContain('toilet')
    expect(fixtures).toContain('dishwasher')
    expect(fixtures.some((f) => f === 'bathtub' || f === 'shower')).toBe(true)
    expect(new Set(site.water.map((t) => t.key)).size).toBe(site.water.length)
  })
  test('the riser stands in the room with the most taps, and every kind of pipe starts there', () => {
    const plumbing = plumbingPlan(site)
    expect(plumbing.riser).not.toBeNull()
    expect(['bath', 'wc', 'kitchenLiving', 'kitchen']).toContain(plumbing.riser!.room)
    for (const kind of ['cold', 'hot', 'drain'] as const) {
      expect(plumbing.pipe[kind]).toBeGreaterThan(0)
      for (const run of plumbing.runs.filter((r) => r.kind === kind))
        expect(run.path[0]).toEqual(plumbing.riser!.at)
    }
    // A toilet takes no hot water: fewer hot outlets than cold.
    expect(
      plumbing.runs.filter((r) => r.kind === 'hot').reduce((n, r) => n + r.points, 0),
    ).toBeLessThan(plumbing.runs.filter((r) => r.kind === 'cold').reduce((n, r) => n + r.points, 0))
  })
  test('pipes and points are priced with the renovation, and only with it', () => {
    const lines = buildQuote(graph, SAMPLE_PRICE_BOOK, works).lines.map((l) => l.key)
    for (const key of ['w_pipeCold', 'w_pipeHot', 'w_pipeDrain', 'w_waterPoint', 'w_drainPoint'])
      expect(lines).toContain(key)
    expect(
      buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).lines.some((l) =>
        l.key.startsWith('w_pipe'),
      ),
    ).toBe(false)
  })
})

describe("the shop's own edits", () => {
  const site = sitePlan(graph, takeoff, DEFAULT_SITE)
  const socket = site.points.find((p) => p.kind === 'socketDouble' && p.use === 'general')!
  test('every worked-out point has a key of its own', () => {
    const keys = [...site.points.map((p) => p.key), ...site.rooms.flatMap((r) => r.lightKeys ?? [])]
    expect(keys.every(Boolean)).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
  })
  test('a moved point stands where it was put, a removed one is gone, an added one counts', () => {
    const changed = sitePlan(
      edited({
        moved: { [socket.key!]: [1, 1] },
        removed: [site.points.find((p) => p.kind === 'switch')!.key!],
        added: [
          { key: 'm1', kind: 'socket', at: [2, 2] },
          { key: 'm2', kind: 'light', at: [2, 2] },
        ],
      }),
      takeoff,
      DEFAULT_SITE,
    )
    expect(changed.points.find((p) => p.key === socket.key)!.at).toEqual([1000, 1000])
    expect(changed.counts.switch).toBe(site.counts.switch - 1)
    expect(changed.counts.socket).toBe(site.counts.socket + 1)
    expect(changed.lights).toBe(site.lights + 1)
  })
  test('the panel and the riser go where they are put', () => {
    const changed = sitePlan(edited({ panel: [1.2, 0.3], riser: [3, 4] }), takeoff, DEFAULT_SITE)
    expect(wiringPlan(changed).panel!.at).toEqual([1200, 300])
    expect(plumbingPlan(changed).riser!.at).toEqual([3000, 4000])
  })
  test('with the renovation on, an edit changes the total', () => {
    const before = total(graph)
    expect(
      total(edited({ added: [{ key: 'm1', kind: 'socketDouble', at: [2, 2] }] })),
    ).toBeGreaterThan(before)
    expect(total(edited({ riser: [0.3, 0.3] }))).not.toBe(before)
  })
})
