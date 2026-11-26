import { describe, expect, test } from 'bun:test'
import { buildKitchen, DEFAULT_BRIEF } from './layout'
import {
  DEFAULT_PROJECT_OPTIONS,
  PriceBookSchema,
  ProjectOptionsSchema,
  SAMPLE_PRICE_BOOK,
} from './price-book'
import { makeProposal, ProposalSchema, publicProposal } from './proposal'
import { buildQuote } from './quote'
import { DEFAULT_SITE, sitePlan } from './site'
import { DEFAULT_TILING } from './tiling'
import { TourSceneSchema, tourPlan } from './tour'
import { renovation } from './works'

// What was saved by an earlier version must still open in this one. Each test takes today's data,
// removes what later versions added, and reads it back: nothing may be lost and nothing may throw.

const without = <T extends object>(value: T, ...keys: string[]) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)))

describe('data saved by earlier versions', () => {
  test('a project saved before rooms, site drawings and builders work existed', () => {
    const old = without(DEFAULT_PROJECT_OPTIONS, 'rooms', 'site', 'works', 'order', 'budget')
    const read = ProjectOptionsSchema.parse(old)
    expect(read.rooms).toEqual({})
    expect(read.site).toEqual({ ...DEFAULT_SITE, tile: DEFAULT_TILING })
    expect(read.budget).toBe(0)
    // A ceiling saved before floors were set out keeps its own figures and gains the tile's.
    const ceiling = { ceilingDrop: 250, border: true, lightSpacing: 900 }
    expect(ProjectOptionsSchema.parse({ ...old, site: ceiling }).site).toEqual({
      ...ceiling,
      tile: DEFAULT_TILING,
    })
    expect(read.works).toEqual({ enabled: false })
    expect(read.order.status).toBe('new')
    // And it prices exactly as today's default does.
    const graph = buildKitchen(DEFAULT_BRIEF)
    expect(buildQuote(graph, SAMPLE_PRICE_BOOK, read).total).toBe(
      buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).total,
    )
  })

  test('a price list saved before builders work and brands were in it', () => {
    const old = without(SAMPLE_PRICE_BOOK, 'works', 'brands', 'contract')
    const read = PriceBookSchema.parse(old)
    expect(read.works).toEqual(SAMPLE_PRICE_BOOK.works)
    expect(read.brands).toEqual({})
    const graph = buildKitchen(DEFAULT_BRIEF)
    expect(buildQuote(graph, read, DEFAULT_PROJECT_OPTIONS).total).toBe(
      buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).total,
    )
    // A rate the shop had changed stays changed; the rest are filled in.
    const partly = PriceBookSchema.parse({
      ...old,
      works: { wallPaint: 1 },
    })
    expect(partly.works.wallPaint).toBe(1)
    expect(partly.works.floorTile).toBe(SAMPLE_PRICE_BOOK.works.floorTile)
  })

  test('a proposal frozen before price tiers and the walk-through plan', () => {
    const graph = buildKitchen(DEFAULT_BRIEF)
    const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    const today = makeProposal({
      quote,
      book: SAMPLE_PRICE_BOOK,
      options: DEFAULT_PROJECT_OPTIONS,
      graph,
      projectName: 'Kitchen',
      detail: 'lines',
      swatch: () => ({ color: null, image: null }),
    })
    const read = ProposalSchema.parse(without(today, 'tiers', 'plan'))
    expect(read.tiers).toEqual([])
    expect(read.plan).toEqual({ rooms: [], doors: [] })
    expect(read.total).toBe(today.total)
    expect(publicProposal(read).lines).toHaveLength(today.lines.length)
    // What nobody defined is still refused: a proposal is a promise, not a place for extras.
    expect(ProposalSchema.safeParse({ ...today, surprise: 1 }).success).toBe(false)
  })

  test('a scene with kinds of thing this version does not know', () => {
    const graph = buildKitchen(DEFAULT_BRIEF)
    const strange = {
      ...graph,
      nodes: {
        zone_first: { id: 'zone_first', type: 'zone', parentId: null, name: 'No outline' },
        ...graph.nodes,
        thing_1: { id: 'thing_1', type: 'hologram', parentId: null, position: [1, 2, 3] },
        // Before the real room, so anything that goes through the rooms meets it first.
        zone_bare: { id: 'zone_bare', type: 'zone', parentId: null, name: 'Bare' },
      },
    } as typeof graph
    const quote = buildQuote(strange, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    expect(quote.total).toBe(buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).total)
    const site = sitePlan(strange, quote.takeoff, DEFAULT_SITE)
    expect(site.rooms.length).toBeGreaterThan(0)
    expect(() => renovation(site, SAMPLE_PRICE_BOOK.works)).not.toThrow()
    // A room with no outline has no place on the plan and is left off it.
    expect(tourPlan(strange).rooms.some((room) => room.name === 'Bare')).toBe(false)
  })

  test('a panorama note is only what it says it is', () => {
    const scene = { name: 'Hall', x: 1.5, z: 2, heading: 0.3 }
    expect(TourSceneSchema.parse(scene)).toEqual(scene)
    for (const wrong of [
      { ...scene, x: 1e9 },
      { ...scene, heading: Number.NaN },
      { ...scene, path: '../../etc/passwd' },
      { name: 'Hall' },
    ])
      expect(TourSceneSchema.safeParse(wrong).success).toBe(false)
  })
})
