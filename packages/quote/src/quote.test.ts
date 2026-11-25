import { describe, expect, test } from 'bun:test'
import { CabinetModuleNode, CabinetNode, getCatalogMaterialById } from '@pascal-app/core'
import { buildCabinetGeometry, cabinetPresetById } from '@pascal-app/nodes/kitchen'
import { Box3 } from 'three'
import { elevations, plan, widthChain } from './drawings'
import { drillPanels, hingeHeights } from './drilling'
import { drawingsDxf, drillingDxf, nestingDxf, partsCsv } from './export'
import { FINISHES, finishesInUse, finishUpdates } from './finishes'
import {
  buildKitchen,
  DEFAULT_BRIEF,
  fillRow,
  type KitchenBrief,
  KitchenBriefSchema,
  LayoutError,
  STANDARD_WIDTHS,
} from './layout'
import { createMemoryScene } from './memory-scene'
import {
  DEFAULT_PROJECT_OPTIONS,
  PriceBookSchema,
  ProjectOptionsSchema,
  retailBook,
  SAMPLE_PRICE_BOOK,
} from './price-book'
import { makeProposal, ProposalSchema, publicProposal, whatsappNumber } from './proposal'
import { buildQuote } from './quote'
import { geometryContext, hingesFor, slideLength, takeoff } from './takeoff'
import { tierOf, tierQuotes, tiersOf } from './tiers'
import type { SceneGraphLike } from './types'

type AnyModule = Parameters<typeof CabinetModuleNode.parse>[0]

function sceneWith(modules: AnyModule[], runPatch: object = {}): SceneGraphLike {
  const scene = createMemoryScene()
  const run = CabinetNode.parse({
    carcassHeight: 0.72,
    boardThickness: 0.016,
    countertopThickness: 0.038,
    ...runPatch,
  })
  scene.createNode(run as never)
  let x = 0
  for (const data of modules) {
    const m = CabinetModuleNode.parse({
      carcassHeight: 0.72,
      boardThickness: 0.016,
      frontThickness: 0.016,
      showPlinth: false,
      withCountertop: false,
      ...(data as object),
    })
    const placed = { ...m, position: [x + m.width / 2, 0.1, 0], parentId: run.id }
    x += m.width
    scene.createNode(placed as never, run.id as never)
  }
  return { nodes: scene.nodes as never }
}

const door = { type: 'door', id: 'd', shelfCount: 1 } as const

describe('takeoff', () => {
  test('a 600 base cabinet with two doors: every board, checked by hand', () => {
    const t = takeoff(sceneWith([{ width: 0.6, stack: [{ ...door, doorType: 'double' }] }]), {
      drawerSystem: 'box',
    })
    const rows = t.parts.map((p) => [p.kind, p.length, p.width, p.thickness, p.qty])
    expect(rows).toEqual([
      ['side', 720, 600, 16, 2],
      ['bottom', 568, 588, 16, 1], // 600 - 2×16
      ['top', 568, 600, 16, 1],
      ['door', 714, 294, 16, 2], // 720 - 2×3 ; (600 - 4×3) / 2
      ['shelf', 568, 568, 16, 1],
      ['back', 716, 596, 4, 1],
    ])
    expect(t.hardware).toMatchObject({
      hinge: 4,
      handle: 2,
      leg: 4,
      shelfSupport: 4,
      fastenerKit: 1,
      drawerSlide: 0,
    })
    expect(t.slabs).toHaveLength(1)
    expect(t.slabs[0]!.thickness).toBe(38)
  })

  test('drawers: three fronts, three boxes of four boards, three slide sets', () => {
    const scene = sceneWith([{ width: 0.5, stack: [{ type: 'drawer', id: 'x', drawerCount: 3 }] }])
    const box = takeoff(scene, { drawerSystem: 'box' })
    const count = (kind: string) =>
      box.parts.filter((p) => p.kind === kind).reduce((n, p) => n + p.qty, 0)
    expect([
      count('drawerFront'),
      count('drawerSide'),
      count('drawerBack'),
      count('drawerBottom'),
    ]).toEqual([3, 6, 6, 3])
    expect(box.hardware.drawerSlide).toBe(3)
    expect(box.hardware.handle).toBe(3)
    const metal = takeoff(scene, { drawerSystem: 'metal' })
    expect(metal.parts.filter((p) => p.kind === 'drawerSide')).toEqual([])
    expect(metal.parts.filter((p) => p.kind === 'drawerBack').reduce((n, p) => n + p.qty, 0)).toBe(
      3,
    )
  })

  test('fridge and dishwasher are appliances, not boxes to build', () => {
    const run = CabinetNode.parse({})
    const t = takeoff(
      sceneWith([
        cabinetPresetById('fridge-single').createPatch(run),
        cabinetPresetById('dishwasher').createPatch(run),
      ]),
      { drawerSystem: 'box' },
    )
    expect(t.parts).toEqual([])
    expect(t.appliances).toMatchObject({ fridge: 1, dishwasher: 1 })
    expect(t.hardware.leg).toBe(0)
  })

  test('a sink cabinet has full-height doors and no second panel over them', () => {
    const t = takeoff(
      sceneWith([
        { ...cabinetPresetById('sink-base').createPatch(), width: 0.6, carcassHeight: 0.72 },
      ]),
      { drawerSystem: 'box' },
    )
    const fronts = t.parts.filter((p) => p.group === 'front')
    expect(fronts.map((p) => [p.kind, p.length, p.qty])).toEqual([['door', 714, 2]])
    expect(t.appliances.sink).toBe(1)
  })

  test('a glass door is one priced leaf, not four frame sticks', () => {
    const t = takeoff(sceneWith([{ width: 0.4, stack: [{ ...door, doorType: 'glass' }] }]), {
      drawerSystem: 'box',
    })
    expect(
      t.parts.filter((p) => p.group === 'front').map((p) => [p.kind, p.length, p.width, p.qty]),
    ).toEqual([['glassDoor', 714, 194, 2]])
    expect(t.hardware.hinge).toBe(4)
  })

  test('front style does not change the ordered size', () => {
    for (const frontStyle of ['slab', 'shaker', 'raised-arch'] as const)
      for (const handleStyle of ['bar', 'knob', 'cutout', 'hole', 'none'] as const) {
        const t = takeoff(
          sceneWith([
            { width: 0.45, frontStyle, handleStyle, stack: [{ ...door, doorType: 'single-left' }] },
          ]),
          { drawerSystem: 'box' },
        )
        expect(
          t.parts.filter((p) => p.kind === 'door').map((p) => [p.length, p.width, p.qty]),
        ).toEqual([[714, 441, 1]])
        expect(t.hardware.handle + t.hardware.knob).toBe(
          handleStyle === 'bar' || handleStyle === 'knob' ? 1 : 0,
        )
        expect(t.warnings).toEqual([])
      }
  })

  test('parts are whole millimetres, and hidden corner fronts are not ordered', () => {
    const graph = buildKitchen(DEFAULT_BRIEF)
    const t = takeoff(graph, { drawerSystem: 'box' })
    for (const p of t.parts) expect([p.length % 1, p.width % 1]).toEqual([0, 0])
    const corner = t.modules.find((m) => graph.nodes[m.id]!.name === 'Corner Filler')!
    expect(t.parts.filter((p) => p.moduleId === corner.id && p.group === 'front')).toEqual([])
    expect(
      t.parts.filter((p) => p.moduleId === corner.id && p.group === 'carcass').length,
    ).toBeGreaterThan(3)
    expect(t.modules.map((m) => m.label).slice(0, 2)).toEqual(['A1', 'B1'])
  })

  test('hidden cabinets are not priced', () => {
    const scene = sceneWith([{ width: 0.6 }])
    for (const n of Object.values(scene.nodes)) if (n.type === 'cabinet') n.visible = false
    expect(takeoff(scene, { drawerSystem: 'box' }).parts).toEqual([])
  })

  test('hinge and slide tables', () => {
    expect([714, 900, 901, 1600, 1601, 2064].map(hingesFor)).toEqual([2, 2, 3, 3, 4, 5])
    expect([565.5, 549, 500, 200].map(slideLength)).toEqual([550, 500, 500, 250])
  })
})

describe('quote arithmetic', () => {
  const scene = sceneWith([{ width: 0.6, stack: [{ ...door, doorType: 'double' }] }])

  test('every line is quantity × price, and the total adds up', () => {
    const book = {
      ...SAMPLE_PRICE_BOOK,
      isSample: false,
      marginPercent: 0,
      vatPercent: 0,
      roundTo: 1,
    }
    const q = buildQuote(scene, book, DEFAULT_PROJECT_OPTIONS)
    const line = (key: string) => q.lines.find((l) => l.key === key)
    // Boards: one 16 mm sheet, one HDF sheet.
    expect(line('carcassSheet')).toMatchObject({ qty: 1, cost: 25_000, thickness: 16 })
    expect(line('backSheet')).toMatchObject({ qty: 1, cost: 8_000 })
    // Edge: 2 sides × 720 + bottom, top, shelf × 568 = 3144 mm, +10 %.
    expect(line('edge')).toMatchObject({ qty: 3.46, cost: Math.round(3.144 * 1.1 * 150) })
    // Fronts: 2 × 0.714 × 0.294 m² of the first material.
    expect(line('front')).toMatchObject({
      cost: Math.round(2 * 0.714 * 0.294 * 9_000),
      materialId: 'ldsp',
    })
    expect(line('hinge')).toMatchObject({ qty: 4, cost: 2_400 })
    expect(line('cutting')).toMatchObject({ qty: 2, cost: 8_000 })
    const goods = q.lines.filter((l) => l.group !== 'services').reduce((s, l) => s + l.price, 0)
    expect(line('install')?.price).toBe(Math.round(goods * 0.1))
    expect(q.total).toBe(q.lines.reduce((s, l) => s + l.price, 0))
    expect(q.hasErrors).toBe(false)
    expect(q.warnings).toEqual([])
  })

  test('margin, discount, VAT and rounding', () => {
    const book = { ...SAMPLE_PRICE_BOOK, marginPercent: 50, vatPercent: 16, roundTo: 100 }
    const q = buildQuote(scene, book, {
      ...DEFAULT_PROJECT_OPTIONS,
      discountPercent: 10,
      install: false,
      delivery: false,
    })
    expect(q.subtotal).toBe(q.lines.reduce((s, l) => s + l.price, 0))
    for (const l of q.lines) expect(Math.abs(l.price - l.cost * 1.5)).toBeLessThanOrEqual(1)
    expect(q.discount).toBe(Math.round(q.subtotal * 0.1))
    const gross = (q.subtotal - q.discount) * 1.16
    expect(q.total).toBe(Math.ceil(gross / 100) * 100)
    expect(q.total - gross).toBeLessThan(100)
    expect(q.vat).toBe(Math.round((q.total * 16) / 116))
  })

  test('a board thickness without a price blocks the quote', () => {
    const q = buildQuote(
      sceneWith([{ width: 0.6, boardThickness: 0.022 }]),
      SAMPLE_PRICE_BOOK,
      DEFAULT_PROJECT_OPTIONS,
    )
    expect(q.warnings.map((w) => w.code)).toContain('noSheetPrice')
    expect(q.hasErrors).toBe(true)
  })

  test('a board longer than the sheet blocks the quote', () => {
    const book = {
      ...SAMPLE_PRICE_BOOK,
      sheet: { ...SAMPLE_PRICE_BOOK.sheet, length: 700, width: 650 },
    }
    const q = buildQuote(scene, book, DEFAULT_PROJECT_OPTIONS)
    expect(q.warnings.map((w) => w.code)).toContain('oversize')
    expect(q.hasErrors).toBe(true)
  })

  test('an empty room has no price', () => {
    const q = buildQuote({ nodes: {} }, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    expect(q.total).toBe(0)
    expect(q.hasErrors).toBe(true)
  })

  test('sample price book is valid', () => {
    expect(PriceBookSchema.parse(SAMPLE_PRICE_BOOK)).toEqual(SAMPLE_PRICE_BOOK)
  })
})

describe('layout', () => {
  test('a row is filled with standard widths and always adds up to the gap', () => {
    const standard = new Set(STANDARD_WIDTHS.map((mm) => mm / 1000))
    for (let mm = 300; mm <= 6000; mm += 7) {
      const gap = mm / 1000
      const wall = fillRow(gap, 'wall')
      expect(wall.widths.reduce((a, b) => a + b, 0) + wall.strip).toBeCloseTo(gap, 6)
      // A strip is wide enough to cut and narrow enough to pass for one.
      if (wall.strip > 0) {
        expect(wall.strip).toBeGreaterThanOrEqual(0.05)
        expect(wall.strip).toBeLessThan(0.15)
        for (const w of wall.widths) expect(standard.has(w)).toBe(true)
      }
      // At most one cabinet is made to measure, and only by under 50 mm.
      const odd = wall.widths.filter((w) => !standard.has(w))
      expect(odd.length).toBeLessThanOrEqual(1)
      for (const w of odd) expect(standard.has(Math.floor(w * 20 + 1e-6) / 20)).toBe(true)

      const free = fillRow(gap, 'free')
      expect(free.strip).toBe(0)
      for (const w of free.widths) expect(standard.has(w)).toBe(true)
      const length = free.widths.reduce((a, b) => a + b, 0)
      expect(length).toBeLessThanOrEqual(gap + 1e-9)
      expect(gap - length).toBeLessThan(0.15)

      const held = fillRow(gap, 'held')
      expect(held.strip).toBe(0)
      expect(held.widths.reduce((a, b) => a + b, 0)).toBeCloseTo(gap, 6)
    }
  })

  test('a row uses as few cabinets as will do, and wide ones before narrow ones', () => {
    expect(fillRow(1.4, 'wall')).toEqual({ widths: [0.8, 0.6], strip: 0 })
    expect(fillRow(1.2, 'wall')).toEqual({ widths: [0.6, 0.6], strip: 0 })
    expect(fillRow(1.26, 'wall')).toEqual({ widths: [0.6, 0.6], strip: 0.06 })
    expect(fillRow(1.24, 'wall')).toEqual({ widths: [0.6, 0.64], strip: 0 })
    expect(fillRow(0.6, 'wall', 2)).toEqual({ widths: [0.3, 0.3], strip: 0 })
    expect(fillRow(0.29, 'wall')).toEqual({ widths: [], strip: 0 })
  })

  test('every shape and option builds, fits the wall, has one sink and one hob, and prices without errors', () => {
    const bool = [false, true]
    let built = 0
    for (const shape of ['I', 'L'] as const)
      for (const roomWidth of [3000, 3470, 4200, 5133])
        for (const fridge of bool)
          for (const dishwasher of bool)
            for (const uppers of bool)
              for (const hood of bool) {
                const brief: KitchenBrief = {
                  ...DEFAULT_BRIEF,
                  shape,
                  roomWidth,
                  fridge,
                  dishwasher,
                  uppers,
                  hood,
                  oven: hood,
                }
                let scene: SceneGraphLike
                try {
                  scene = buildKitchen(brief)
                } catch (error) {
                  expect(error).toBeInstanceOf(LayoutError)
                  expect((error as LayoutError).needed).toBeGreaterThan(roomWidth)
                  continue
                }
                built++
                const q = buildQuote(scene, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
                const long = q.takeoff.slabs.filter((s) => s.length > 4100).length
                expect(q.warnings.map((w) => w.code)).toEqual([
                  ...Array(long).fill('worktopTooLong'),
                  'samplePrices',
                ])
                expect(q.hasErrors).toBe(false)
                const a = q.takeoff.appliances
                expect([
                  a.sink,
                  a.cooktopInduction,
                  a.oven,
                  a.fridge,
                  a.dishwasher,
                  a.hood,
                ]).toEqual([1, 1, Number(hood), Number(fridge), Number(dishwasher), Number(hood)])
                const hasUppers = q.takeoff.modules.some((m) => m.role === 'wall')
                expect(hasUppers).toBe(uppers)
                const plinths = q.takeoff.plinths.map((p) => p.length).sort((x, y) => y - x)
                const main = shape === 'L' ? roomWidth - 600 : roomWidth
                if (!plinths.some((p) => Math.abs(p - main) < 1)) console.log(brief, plinths)
                expect(plinths.some((p) => Math.abs(p - main) < 1)).toBe(true)
                expect(q.takeoff.worktopJoints).toBe(Number(shape === 'L') + long)
                expect(
                  new Set(
                    q.takeoff.parts.filter((p) => p.group === 'carcass').map((p) => p.thickness),
                  ),
                ).toEqual(new Set([16]))
              }
    expect(built).toBeGreaterThan(90)
  })

  test('a row that meets a wall ends in a strip of board, below and above', () => {
    const q = buildQuote(
      buildKitchen({ ...DEFAULT_BRIEF, shape: 'I', roomWidth: 3470 }),
      SAMPLE_PRICE_BOOK,
      DEFAULT_PROJECT_OPTIONS,
    )
    expect(q.hasErrors).toBe(false)
    const strips = q.takeoff.modules.filter((m) => m.role === 'filler')
    expect(strips.map((m) => m.width)).toEqual([70, 70])
    expect(strips.every((m) => !m.hasCarcass)).toBe(true)
    // Cut from the front material, with no legs, hangers or fixings of their own.
    expect(q.takeoff.parts.filter((p) => p.kind === 'filler').map((p) => p.width)).toEqual([70, 70])
    expect(q.takeoff.hardware.fastenerKit).toBe(
      q.takeoff.modules.filter((m) => m.hasCarcass).length,
    )
    // The worktop and the plinth still run to the wall.
    expect(q.takeoff.plinths.map((p) => Math.round(p.length))).toEqual([3470])
    expect(q.takeoff.slabs.map((s) => Math.round(s.length))).toEqual([2870])
    const widths = q.takeoff.modules.filter((m) => m.role === 'base').map((m) => m.width)
    for (const width of widths) expect(STANDARD_WIDTHS).toContain(width as never)

    // To the ceiling, the strip above grows with its neighbours.
    const tall = buildQuote(
      buildKitchen({ ...DEFAULT_BRIEF, shape: 'I', roomWidth: 3470, toCeiling: true }),
      SAMPLE_PRICE_BOOK,
      DEFAULT_PROJECT_OPTIONS,
    )
    expect(tall.takeoff.modules.filter((m) => m.role === 'filler').map((m) => m.height)).toEqual([
      720, 1310,
    ])
  })

  test('refuses a wall that is too short and says what it needs', () => {
    expect(() => buildKitchen({ ...DEFAULT_BRIEF, shape: 'I', roomWidth: 2000 })).toThrow(
      LayoutError,
    )
    expect(KitchenBriefSchema.safeParse({ ...DEFAULT_BRIEF, roomWidth: 100 }).success).toBe(false)
  })
})

describe('U shape', () => {
  test('two corners, one fridge on the left leg, and a full main wall', () => {
    for (const roomWidth of [3600, 4000, 4555])
      for (const fridge of [true, false])
        for (const uppers of [true, false]) {
          const g = buildKitchen({
            ...DEFAULT_BRIEF,
            shape: 'U',
            roomWidth,
            roomDepth: 3200,
            legLength: 2600,
            fridge,
            uppers,
          })
          const q = buildQuote(g, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
          expect(q.hasErrors).toBe(false)
          expect(q.takeoff.worktopJoints).toBe(2)
          expect([
            q.takeoff.appliances.fridge,
            q.takeoff.appliances.sink,
            q.takeoff.appliances.cooktopInduction,
          ]).toEqual([Number(fridge), 1, 1])
          const plinths = q.takeoff.plinths.map((p) => Math.round(p.length))
          expect(plinths).toContain(roomWidth - 1200)
          // The side runs stop short of the far wall, so they end with a standard cabinet: never
          // longer than asked, and less than one narrow cabinet shorter.
          const legs = plinths.filter((p) => p !== roomWidth - 1200)
          expect(legs.length).toBe(2)
          for (const leg of legs) {
            expect(leg).toBeLessThanOrEqual(2600)
            expect(leg).toBeGreaterThan(2450)
          }
          expect(q.takeoff.modules.some((m) => m.role === 'wall')).toBe(uppers)
        }
  })

  test('says how wide the room has to be', () => {
    try {
      buildKitchen({ ...DEFAULT_BRIEF, shape: 'U', roomWidth: 3000 })
      throw new Error('should not fit')
    } catch (error) {
      expect(error).toBeInstanceOf(LayoutError)
      expect((error as LayoutError).needed).toBe(3600)
    }
  })
})

describe('wardrobe', () => {
  test('fills the wall, has rails and drawers, no worktop and no errors', () => {
    for (const roomWidth of [1800, 2400, 3333, 5000])
      for (const ceiling of [2400, 2700]) {
        const g = buildKitchen({ ...DEFAULT_BRIEF, shape: 'wardrobe', roomWidth, ceiling })
        const q = buildQuote(g, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
        expect(q.warnings.map((w) => w.code)).toEqual(['samplePrices'])
        expect(q.takeoff.modules.reduce((s, m) => s + m.width, 0)).toBeCloseTo(roomWidth, 3)
        expect(q.takeoff.modules.every((m) => m.role === 'tall' && m.width <= 900)).toBe(true)
        expect(q.takeoff.slabs).toEqual([])
        expect(q.takeoff.rails).toBeGreaterThan(0.5)
        expect(q.lines.some((l) => l.key === 'hangingRail')).toBe(true)
        // Every door that goes to the workshop is hung on enough hinges.
        for (const d of q.takeoff.doors)
          expect(hingeHeights(d.height).length).toBe(hingesFor(d.height))
      }
  })
})

describe('more cabinet types', () => {
  const price = (g: SceneGraphLike) => buildQuote(g, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
  const line = (g: SceneGraphLike, key: string) => price(g).lines.find((l) => l.key === key)

  test('a sliding wardrobe has a track, leaves that overlap and no hinges', () => {
    for (const roomWidth of [1800, 2400, 3333, 5000])
      for (const wardrobeDoors of ['sliding', 'mirror'] as const) {
        const g = buildKitchen({ ...DEFAULT_BRIEF, shape: 'wardrobe', roomWidth, wardrobeDoors })
        const q = price(g)
        expect(q.warnings.map((w) => w.code)).toEqual(['samplePrices'])
        expect(q.takeoff.doors).toEqual([])
        expect(q.takeoff.hardware.hinge).toBe(0)
        const [system] = q.takeoff.sliding
        expect(q.takeoff.sliding).toHaveLength(1)
        // Leaves cover the opening between the outer sides and overlap by 30 mm.
        const opening = roomWidth - 32
        expect(system!.doors * system!.width - (system!.doors - 1) * 30).toBeCloseTo(opening, -1)
        expect(system!.width).toBeLessThanOrEqual(1030)
        expect(system!.track).toBeCloseTo(opening / 1000, 3)
        expect(q.lines.find((l) => l.key === 'slidingDoor')?.qty).toBe(system!.doors)
        expect(!!q.lines.find((l) => l.key === 'slidingMirror')).toBe(wardrobeDoors === 'mirror')
        expect(!!q.lines.find((l) => l.key === 'slidingPanel')).toBe(wardrobeDoors === 'sliding')
        // Two outer sides, every top and every bottom are cut 600 deep, the rest 500.
        const sides = q.takeoff.parts.filter((p) => p.kind === 'side')
        const outer = sides.filter((p) => p.width === 600).reduce((s, p) => s + p.qty, 0)
        const inner = sides.filter((p) => p.width === 500).reduce((s, p) => s + p.qty, 0)
        expect([outer, inner]).toEqual([2, q.takeoff.modules.length * 2 - 2])
        for (const p of q.takeoff.parts)
          if (p.kind === 'top' || p.kind === 'bottom') expect([588, 600]).toContain(p.width)
      }
  })

  test('a lift door has one leaf, a lift set and no hinges or cup holes', () => {
    const g = sceneWith([{ width: 0.8, stack: [{ ...door, doorType: 'lift' }] }])
    const q = price(g)
    expect(q.takeoff.lifts).toBe(1)
    expect(q.takeoff.hardware.hinge).toBe(0)
    expect(q.takeoff.doors).toEqual([])
    expect(q.takeoff.parts.filter((p) => p.kind === 'door').map((p) => p.qty)).toEqual([1])
    expect(line(g, 'lift')).toMatchObject({ qty: 1, cost: 12_000 })
    expect(q.warnings.map((w) => w.code)).toEqual(['samplePrices'])
  })

  test('accessories are counted, and unknown ones ignored', () => {
    const g = sceneWith([
      { width: 0.6, stack: [door], metadata: { accessories: ['cutleryTray', 'ledLight', 'x'] } },
      { width: 0.6, stack: [door], metadata: { accessories: ['ledLight'] } },
    ])
    expect(line(g, 'ledLight')).toMatchObject({ qty: 2, cost: 16_000 })
    expect(line(g, 'cutleryTray')).toMatchObject({ qty: 1, cost: 5_000 })
    const retail = retailBook(SAMPLE_PRICE_BOOK)
    expect(buildQuote(g, { ...retail, marginPercent: 0 }, DEFAULT_PROJECT_OPTIONS).total).toBe(
      price(g).total,
    )
  })

  test('old price books get prices for the new lines', () => {
    const { accessories, ...old } = SAMPLE_PRICE_BOOK
    const { lift, slidingDoor, slidingTrackPerM, slidingMirrorPerM2, ...hardware } = old.hardware
    const book = PriceBookSchema.parse({ ...old, hardware })
    expect(book.hardware.lift).toBe(lift)
    expect(book.accessories).toEqual(accessories)
  })

  test('cabinets go up to the ceiling, or to a strip when the gap is small', () => {
    for (const shape of ['I', 'L', 'U'] as const)
      for (const ceiling of [2400, 2500, 2700, 3000]) {
        const g = buildKitchen({
          ...DEFAULT_BRIEF,
          shape,
          roomWidth: 4200,
          ceiling,
          ovenTower: true,
          toCeiling: true,
        })
        const q = price(g)
        expect(q.hasErrors).toBe(false)
        expect(q.takeoff.warnings).toEqual([])
        const tops = new Map<string, number>()
        for (const node of Object.values(g.nodes)) {
          if (node.type !== 'cabinet-module') continue
          const module = node as unknown as { position: number[]; carcassHeight: number }
          const finished = node as unknown as { topFinish: string; topFinishHeight: number }
          if (finished.topFinish === 'none') continue
          let y = 0
          for (
            let n = node as typeof node | undefined;
            n;
            n = n.parentId ? g.nodes[n.parentId] : undefined
          )
            y += (n.position as number[] | undefined)?.[1] ?? 0
          tops.set(node.id, y + module.carcassHeight + finished.topFinishHeight)
        }
        expect(tops.size).toBeGreaterThan(2)
        for (const top of tops.values())
          if (ceiling <= 3000) expect(top).toBeCloseTo(ceiling / 1000 - 0.02, 6)
      }
  })

  test('the oven moves to a tall unit and the hob cabinet keeps its doors', () => {
    for (const shape of ['I', 'L', 'U'] as const) {
      const g = buildKitchen({ ...DEFAULT_BRIEF, shape, roomWidth: 4200, ovenTower: true })
      const q = price(g)
      expect(q.takeoff.appliances.oven).toBe(1)
      expect(
        q.takeoff.modules.filter((m) => m.role === 'tall' && m.appliances.includes('oven')),
      ).toHaveLength(1)
      expect(q.hasErrors).toBe(false)
    }
  })

  test('an island stands clear of everything, or says how much room it needs', () => {
    let built = 0
    for (const shape of ['I', 'L', 'U'] as const)
      for (const roomWidth of [3000, 3600, 4200, 5000])
        for (const roomDepth of [3000, 3400, 4500]) {
          const brief = {
            ...DEFAULT_BRIEF,
            shape,
            roomWidth,
            roomDepth,
            dishwasher: false,
            fridge: false,
            island: true,
          }
          let g: SceneGraphLike
          try {
            g = buildKitchen(brief)
          } catch (error) {
            expect(error).toBeInstanceOf(LayoutError)
            const { code, needed } = error as LayoutError
            const bigger =
              code === 'islandTooShallow' || code === 'tooShallow'
                ? { ...brief, roomDepth: needed, legLength: Math.max(brief.legLength, needed) }
                : { ...brief, roomWidth: needed }
            // What it asks for is enough for that complaint.
            try {
              buildKitchen(bigger)
            } catch (next) {
              expect((next as LayoutError).code).not.toBe(code)
            }
            continue
          }
          built++
          const run = Object.values(g.nodes).find(
            (n) => n.type === 'cabinet' && n.name === 'Island',
          )!
          const [x, , z] = run.position as number[]
          const length = (run.children ?? [])
            .map((id) => (g.nodes[id] as unknown as { width: number }).width)
            .reduce((a, b) => a + b, 0)
          const left = x! - length
          const aisles = {
            I: [0.8, 0.8],
            L: [0.8, 1.6],
            U: [1.6, 1.6],
          }[shape]
          expect(left).toBeGreaterThanOrEqual(aisles[0]! - 1e-6)
          expect(roomWidth / 1000 - x!).toBeGreaterThanOrEqual(aisles[1]! - 1e-6)
          expect(z! - 0.3 - 0.6).toBeCloseTo(1, 6)
          const q = price(g)
          expect(q.hasErrors).toBe(false)
          expect(q.takeoff.parts.some((p) => p.kind === 'backPanel')).toBe(true)
          expect(q.warnings.map((w) => w.code)).toContain('worktopTooDeep')
        }
    expect(built).toBeGreaterThan(8)
  })
})

describe('drilling', () => {
  test('cup, screws and plate line up on a 714 mm door', () => {
    const t = takeoff(sceneWith([{ width: 0.6, stack: [{ ...door, doorType: 'double' }] }]), {
      drawerSystem: 'box',
    })
    expect(t.doors).toEqual([
      {
        moduleId: t.modules[0]!.id,
        width: 294,
        height: 714,
        hinge: 'left',
        bottom: 3,
        sideHeight: 720,
        overlay: true,
      },
      {
        moduleId: t.modules[0]!.id,
        width: 294,
        height: 714,
        hinge: 'right',
        bottom: 3,
        sideHeight: 720,
        overlay: true,
      },
    ])
    const panels = drillPanels(t)
    expect(panels.map((p) => `${p.kind} ${p.hinge}`)).toEqual([
      'door left',
      'door right',
      'side left',
      'side right',
    ])
    const [leftDoor, , leftSide] = panels
    // Seen from behind, a left-hung door has its cups on the right.
    expect(leftDoor!.holes.filter((h) => h.diameter === 35).map((h) => [h.x, h.y])).toEqual([
      [294 - 22.5, 100],
      [294 - 22.5, 614],
    ])
    expect(leftDoor!.holes.filter((h) => h.diameter === 3).map((h) => [h.x, h.y])).toEqual([
      [294 - 32, 77.5],
      [294 - 32, 122.5],
      [294 - 32, 591.5],
      [294 - 32, 636.5],
    ])
    expect(leftSide!.holes.map((h) => [h.x, h.y, h.diameter])).toEqual([
      [563, 87, 5],
      [563, 119, 5],
      [563, 601, 5],
      [563, 633, 5],
    ])
  })

  test('a right-hung single door is drilled on the right side of the cabinet', () => {
    const t = takeoff(sceneWith([{ width: 0.4, stack: [{ ...door, doorType: 'single-right' }] }]), {
      drawerSystem: 'box',
    })
    expect(drillPanels(t).map((p) => `${p.kind} ${p.hinge}`)).toEqual(['door right', 'side right'])
  })

  test('every hole is inside its panel, in every layout', () => {
    for (const shape of ['I', 'L', 'U', 'wardrobe'] as const) {
      const q = buildQuote(
        buildKitchen({ ...DEFAULT_BRIEF, shape, roomWidth: 4200 }),
        SAMPLE_PRICE_BOOK,
        DEFAULT_PROJECT_OPTIONS,
      )
      const panels = drillPanels(q.takeoff)
      expect(
        panels
          .filter((p) => p.kind === 'door')
          .reduce((n, p) => n + p.holes.filter((h) => h.diameter === 35).length, 0),
      ).toBe(q.takeoff.hardware.hinge)
      for (const p of panels)
        for (const h of p.holes) {
          expect(h.x - h.diameter / 2).toBeGreaterThan(0)
          expect(h.x + h.diameter / 2).toBeLessThan(p.width)
          expect(h.y - h.diameter / 2).toBeGreaterThan(0)
          expect(h.y + h.diameter / 2).toBeLessThan(p.height)
        }
      expect(drillingDxf(panels).split('\r\nCIRCLE\r\n').length - 1).toBe(
        panels.reduce((n, p) => n + p.holes.length, 0),
      )
    }
  })
})

describe('finishes', () => {
  const graph = buildKitchen(DEFAULT_BRIEF)

  test('lower and upper fronts are painted apart, and other slots are kept', () => {
    const apply = (g: SceneGraphLike, updates: { id: string; data: object }[]): SceneGraphLike => ({
      nodes: {
        ...g.nodes,
        ...Object.fromEntries(updates.map((u) => [u.id, { ...g.nodes[u.id]!, ...u.data }])),
      },
    })
    let g = apply(graph, finishUpdates(graph, 'frontLower', 'library:preset-sage'))
    g = apply(g, finishUpdates(g, 'handle', 'library:metal-brass'))
    g = apply(g, finishUpdates(g, 'worktop', 'library:flooring-statuarettowhite'))
    expect(finishesInUse(g, 'frontLower')).toEqual(['library:preset-sage'])
    expect(finishesInUse(g, 'frontUpper')).toEqual(['library:preset-softwhite'])
    expect(finishesInUse(g, 'worktop')).toEqual(['library:flooring-statuarettowhite'])
    expect(finishesInUse(g, 'handle')).toEqual(['library:metal-brass'])
    // A finish is not a price: the same boards cost the same.
    expect(buildQuote(g, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).total).toBe(
      buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).total,
    )
  })

  test('every finish exists in the editor library', () => {
    for (const finish of FINISHES)
      expect(getCatalogMaterialById(finish.ref.slice('library:'.length)), finish.ref).toBeDefined()
  })
})

describe('what staff see', () => {
  test('selling prices give the same quote, with no purchase price or margin in them', () => {
    for (const marginPercent of [0, 27.5, 35, 180]) {
      const book = { ...SAMPLE_PRICE_BOOK, marginPercent, vatPercent: 16 }
      const retail = retailBook(book)
      expect(retail.marginPercent).toBe(0)
      for (const brief of [DEFAULT_BRIEF, { ...DEFAULT_BRIEF, shape: 'wardrobe' as const }]) {
        const graph = buildKitchen(brief)
        const owner = buildQuote(graph, book, { ...DEFAULT_PROJECT_OPTIONS, discountPercent: 7 })
        const staff = buildQuote(graph, retail, { ...DEFAULT_PROJECT_OPTIONS, discountPercent: 7 })
        expect(staff.lines.map((l) => [l.key, l.qty, l.price])).toEqual(
          owner.lines.map((l) => [l.key, l.qty, l.price]),
        )
        expect([staff.total, staff.vat, staff.discount]).toEqual([
          owner.total,
          owner.vat,
          owner.discount,
        ])
        // What staff would call cost is the selling price.
        expect(staff.cost).toBe(staff.subtotal)
      }
      if (marginPercent > 0) {
        const bought = JSON.stringify([
          book.backSheetPrice,
          book.hardware.hinge,
          book.fronts[0]!.perM2,
        ])
        expect(
          JSON.stringify([retail.backSheetPrice, retail.hardware.hinge, retail.fronts[0]!.perM2]),
        ).not.toBe(bought)
      }
    }
  })
})

describe('old saved projects', () => {
  test('a project saved before orders existed still opens', () => {
    const { order: _order, ...old } = DEFAULT_PROJECT_OPTIONS
    expect(ProjectOptionsSchema.parse(old).order.status).toBe('new')
    const { hangingRail: _rail, ...hardware } = SAMPLE_PRICE_BOOK.hardware
    expect(PriceBookSchema.parse({ ...SAMPLE_PRICE_BOOK, hardware }).hardware.hangingRail).toBe(
      2500,
    )
  })
})

describe('geometry', () => {
  test('the hob lies on the worktop, not inside it', () => {
    for (const hob of ['gas', 'induction'] as const) {
      const graph = buildKitchen({ ...DEFAULT_BRIEF, hob })
      const module = Object.values(graph.nodes).find((n) =>
        JSON.stringify(n.stack ?? '').includes('cooktop'),
      )!
      const group = buildCabinetGeometry(module as never, geometryContext(graph, module))
      group.updateMatrixWorld(true)
      let lowest = Number.POSITIVE_INFINITY
      group.traverse((object) => {
        if (/cooktop.*surface$/.test(object.name))
          lowest = Math.min(lowest, new Box3().setFromObject(object).min.y)
      })
      const run = graph.nodes[module.parentId!]!
      expect(lowest).toBeGreaterThan(0.72 + Number(run.countertopThickness) - 0.003)
      expect(lowest).toBeLessThan(0.72 + Number(run.countertopThickness) + 0.2)
    }
  })
})

describe('drawings', () => {
  test('every cabinet is drawn once, the rows are as long as they are, and nothing hangs in the air', () => {
    for (const [shape, count] of [
      ['I', 1],
      ['L', 2],
      ['U', 3],
      ['wardrobe', 1],
    ] as const) {
      const graph = buildKitchen({ ...DEFAULT_BRIEF, shape, roomWidth: 4200 })
      const t = takeoff(graph, { drawerSystem: 'box' })
      const views = elevations(graph, t)
      expect(views.length).toBe(count)
      expect(views.map((v) => v.name)).toEqual(['A', 'B', 'C'].slice(0, count))
      const drawn = views.flatMap((v) => v.modules.map((m) => m.label)).sort()
      expect(drawn).toEqual(t.modules.map((m) => m.label).sort())
      const main = views.find((v) =>
        v.modules.some((m) => m.label === (shape === 'wardrobe' ? 'T1' : 'A2') || m.label === 'B1'),
      )!
      expect(main).toBeDefined()
      for (const view of views) {
        for (const m of view.modules) {
          expect(m.x).toBeGreaterThanOrEqual(-0.2)
          expect(m.x + m.w).toBeLessThanOrEqual(view.width + 0.2)
          expect(m.y).toBeGreaterThanOrEqual(-0.2)
          // Wall units hang over the worktop; the rest stand on the plinth.
          if (m.upper) expect(m.y).toBeGreaterThan(1200)
          else expect(m.y).toBeLessThan(150)
        }
        for (const upper of [false, true]) {
          const chain = widthChain(view.modules, upper, view.width)
          if (chain.length === 0) continue
          expect(chain[0]!.from).toBe(0)
          expect(chain.at(-1)!.to).toBeCloseTo(view.width, 0)
          for (let i = 1; i < chain.length; i++)
            expect(chain[i]!.from).toBeCloseTo(chain[i - 1]!.to, 0)
        }
      }
      const sides = (list: { side?: string; hinge?: string }[]) =>
        list.map((d) => d.side ?? d.hinge).sort()
      expect(sides(views.flatMap((v) => v.modules.flatMap((m) => m.hinge)))).toEqual(sides(t.doors))
      const p = plan(graph, t)
      expect(p.modules.length).toBe(t.modules.length)
      expect(p.walls.length).toBe(4)
      expect(p.openings.map((o) => o.kind).sort()).toEqual(['door', 'window'])
      expect(p.room!.max[0] - p.room!.min[0]).toBeCloseTo(4200, 0)
      const dxf = drawingsDxf(views, p)
      expect(dxf.endsWith('EOF\r\n')).toBe(true)
      for (const m of t.modules) expect(dxf).toContain(`\r\n${m.label}\r\n`)
      // The furniture is inside the room.
      for (const m of p.modules)
        for (const [x, y] of m.corners) {
          expect(x).toBeGreaterThanOrEqual(-1)
          expect(x).toBeLessThanOrEqual(4201)
          expect(y).toBeGreaterThanOrEqual(-1)
          expect(y).toBeLessThanOrEqual(3001)
        }
    }
  })

  test('an L kitchen: the long side is the wall, the short side is the leg', () => {
    const graph = buildKitchen({ ...DEFAULT_BRIEF, roomWidth: 3600, legLength: 2300 })
    const views = elevations(graph, takeoff(graph, { drawerSystem: 'box' }))
    // Base cabinets on the long wall end at the corner pocket; the wall units go on to its bridge.
    const long = views[0]!
    expect(Math.max(...long.modules.filter((m) => !m.upper).map((m) => m.x + m.w))).toBeCloseTo(
      3000,
      0,
    )
    const short = views[1]!
    expect(short.width).toBeCloseTo(2300, 0)
    expect(long.extra.some((r) => r.kind === 'worktop' && Math.abs(r.h - 38) < 0.2)).toBe(true)
    expect(long.extra.some((r) => r.kind === 'plinth' && Math.abs(r.h - 100) < 0.2)).toBe(true)
  })
})

describe('proposals', () => {
  const graph = buildKitchen(DEFAULT_BRIEF)
  const book = { ...SAMPLE_PRICE_BOOK, isSample: false, marginPercent: 41 }
  const quote = buildQuote(graph, book, DEFAULT_PROJECT_OPTIONS)
  const make = (detail: 'total' | 'groups' | 'lines') =>
    makeProposal({
      quote,
      book,
      options: DEFAULT_PROJECT_OPTIONS,
      graph,
      projectName: 'P',
      detail,
      swatch: () => ({ color: '#ffffff', image: null }),
    })

  test('keeps the promised total and never holds a cost or a margin', () => {
    const p = make('lines')
    expect(p.total).toBe(quote.total)
    expect(p.lines.reduce((s, l) => s + l.price, 0)).toBe(quote.subtotal)
    const text = JSON.stringify(p)
    expect(text).not.toContain('cost')
    expect(text).not.toContain('margin')
    for (const line of quote.lines.filter((l) => l.group !== 'services'))
      expect(text).not.toContain(`:${line.cost},`)
  })

  test('the customer gets only what the shop chose to show', () => {
    expect(publicProposal(make('total'))).toMatchObject({ lines: [], groups: [] })
    expect(publicProposal(make('groups')).lines).toEqual([])
    expect(publicProposal(make('groups')).groups.reduce((s, g) => s + g.price, 0)).toBe(
      quote.subtotal,
    )
    expect(publicProposal(make('lines')).lines.length).toBe(quote.lines.length)
  })

  test('a broken quote cannot be sent, and extra fields are refused', () => {
    const broken = { ...quote, hasErrors: true }
    expect(() =>
      makeProposal({
        quote: broken,
        book,
        options: DEFAULT_PROJECT_OPTIONS,
        graph,
        projectName: 'P',
        detail: 'total',
        swatch: () => ({ color: null, image: null }),
      }),
    ).toThrow()
    expect(ProposalSchema.safeParse({ ...make('total'), cost: 1 }).success).toBe(false)
    expect(
      ProposalSchema.safeParse({
        ...make('total'),
        finishes: [
          {
            target: 'handle',
            names: { ru: 'x', kk: 'x', zh: 'x', en: 'x' },
            color: null,
            image: 'https://evil.example/x.png',
          },
        ],
      }).success,
    ).toBe(false)
  })

  test('phone numbers for WhatsApp', () => {
    expect(
      ['8 701 123 45 67', '+7 (701) 123-45-67', '7011234567', '+998 90 123 45 67', '12', ''].map(
        whatsappNumber,
      ),
    ).toEqual(['77011234567', '77011234567', '77011234567', '998901234567', null, null])
  })
})

describe('files', () => {
  const q = buildQuote(buildKitchen(DEFAULT_BRIEF), SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)

  test('the parts list has one row per part', () => {
    const csv = partsCsv(
      q,
      ['a', 'b'],
      (k) => k,
      (g) => g,
    )
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    expect(csv.trim().split('\r\n')).toHaveLength(q.takeoff.parts.length + 1)
  })

  test('the drawing has four lines per sheet and per part', () => {
    const dxf = nestingDxf(q)
    const sheets = q.nests.flatMap((n) => n.nest.sheets)
    const placed = sheets.reduce((n, s) => n + s.placed.length, 0)
    expect(dxf.split('\r\nLINE\r\n').length - 1).toBe((sheets.length + placed) * 4)
    expect(dxf.endsWith('EOF\r\n')).toBe(true)
  })
})

describe('tiers', () => {
  const graph = buildKitchen({ ...DEFAULT_BRIEF })

  test('three tiers come from the price list, cheapest to dearest', () => {
    const tiers = tiersOf(SAMPLE_PRICE_BOOK)
    expect(tiers.map((tier) => tier.id)).toEqual(['economy', 'standard', 'premium'])
    expect(tiers.map((tier) => tier.frontId)).toEqual(['ldsp', 'mdf-film', 'mdf-paint'])
    expect(tiers.map((tier) => tier.worktopId)).toEqual(['laminate', 'laminate', 'quartz'])
    const totals = tierQuotes(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).map(
      ({ quote }) => quote.total,
    )
    expect(totals[0]!).toBeLessThan(totals[1]!)
    expect(totals[1]!).toBeLessThan(totals[2]!)
  })

  test('a tier is the same quote as choosing its materials by hand', () => {
    const current = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    for (const { tier, quote } of tierQuotes(
      graph,
      SAMPLE_PRICE_BOOK,
      DEFAULT_PROJECT_OPTIONS,
      current,
    )) {
      const { id: _id, ...choice } = tier
      const byHand = buildQuote(graph, SAMPLE_PRICE_BOOK, { ...DEFAULT_PROJECT_OPTIONS, ...choice })
      expect(quote.total).toBe(byHand.total)
      expect(quote.lines).toEqual(byHand.lines)
    }
    // The sample project starts on the cheapest front and worktop with board drawers.
    expect(tierOf(SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)).toBe('economy')
    expect(tierOf(SAMPLE_PRICE_BOOK, { ...DEFAULT_PROJECT_OPTIONS, frontId: 'mdf-paint' })).toBe(
      null,
    )
  })
})

describe('what a quote is made of', () => {
  test('a straight kitchen keeps a cabinet between the hob and the wall when there is room', () => {
    // 3200 mm: fridge, sink, dishwasher and hob leave 800 mm, which is two cabinets of 400.
    const quote = buildQuote(
      buildKitchen({ ...DEFAULT_BRIEF, shape: 'I', roomWidth: 3200 }),
      SAMPLE_PRICE_BOOK,
      DEFAULT_PROJECT_OPTIONS,
    )
    // What stands on the floor, left to right: the hood hangs, and is not as deep.
    const base = quote.takeoff.modules.filter((m) => m.role !== 'wall' && m.depth >= 500)
    const hob = base.findIndex((m) => m.appliances.includes('cooktopInduction'))
    expect(hob).toBeGreaterThan(0)
    expect(hob).toBeLessThan(base.length - 1)
  })
})

describe('side run under the window', () => {
  const walls = (graph: SceneGraphLike) =>
    Object.values(graph.nodes).filter((n) => n.type === 'wall') as unknown as {
      id: string
      start: [number, number]
      end: [number, number]
    }[]
  const build = (legUnderWindow: boolean, extra: Partial<KitchenBrief> = {}) => {
    const graph = buildKitchen({
      ...DEFAULT_BRIEF,
      windowWall: legUnderWindow ? 'leg' : 'left',
      ...extra,
    })
    return { graph, quote: buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS) }
  }

  test('the window moves to the wall of the side run, and nothing hangs there', () => {
    const usual = build(false)
    const under = build(true)
    expect(under.quote.hasErrors).toBe(false)
    // The same cabinets on the floor and the same worktop.
    const floor = (q: typeof usual.quote) =>
      q.takeoff.modules.filter((m) => m.role !== 'wall' && m.depth >= 500).map((m) => m.width)
    expect(floor(under.quote)).toEqual(floor(usual.quote))
    const tops = (q: typeof usual.quote) => q.takeoff.slabs.map((slab) => slab.length)
    expect(tops(under.quote)).toEqual(tops(usual.quote))
    // Fewer wall units: the two over the side run are gone, with the piece Pascal added.
    const hung = (q: typeof usual.quote) => q.takeoff.modules.filter((m) => m.role === 'wall')
    expect(hung(under.quote).length).toBeLessThan(hung(usual.quote).length - 1)
    expect(under.quote.total).toBeLessThan(usual.quote.total)
    // The window is in the wall the side run stands against: the one at x = room width.
    const window = Object.values(under.graph.nodes).find((n) => n.type === 'window')!
    const wall = walls(under.graph).find((w) => w.id === window.wallId)!
    expect(wall.start[0]).toBeGreaterThan(3)
    expect(wall.end[0]).toBeGreaterThan(3)
    // Its sill is above the worktop.
    const [, centre] = window.position as number[]
    expect(centre! - (window.height as number) / 2).toBeGreaterThan(0.72 + 0.1 + 0.038)
  })

  test('it builds with every other choice too', () => {
    for (const shape of ['L', 'U'] as const)
      for (const toCeiling of [false, true])
        for (const uppers of [false, true]) {
          const { quote } = build(true, {
            shape,
            toCeiling,
            uppers,
            roomWidth: 3900,
            roomDepth: 3200,
            legLength: 3200,
          })
          expect(quote.hasErrors).toBe(false)
          expect(quote.takeoff.warnings.filter((w) => w.code === 'unknownMesh')).toEqual([])
        }
  })
})

describe('a window in the wall the cabinets stand along', () => {
  const xOf = (graph: SceneGraphLike, id: string) => {
    const node = graph.nodes[id]!
    return (node.position as number[])[0]!
  }
  /** What stands on the floor along the main wall, as [left, right, module] in millimetres. */
  const floor = (graph: SceneGraphLike) => {
    const quote = buildQuote(graph, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS)
    const run = Object.values(graph.nodes).find((n) => n.name === 'Kitchen run')!
    return {
      quote,
      row: quote.takeoff.modules
        .filter((m) => graph.nodes[m.id]!.parentId === run.id)
        .map((m) => {
          const x = Math.round(xOf(graph, m.id) * 1000)
          const above = (graph.nodes[m.id]!.children ?? []).length > 0
          return { from: x - m.width / 2, to: x + m.width / 2, module: m, above }
        }),
    }
  }
  const window = { windowWall: 'main', windowFrom: 1300, windowWidth: 1200 } as const
  const behind = (r: { from: number; to: number }) => r.from < 2500 - 1 && r.to > 1300 + 1

  test('nothing hangs in front of it, and the hob stands clear of it', () => {
    const graph = buildKitchen({ ...DEFAULT_BRIEF, shape: 'I', roomWidth: 4200, ...window })
    const { quote, row } = floor(graph)
    expect(quote.hasErrors).toBe(false)
    expect(row.filter(behind).length).toBeGreaterThan(1)
    for (const r of row.filter(behind)) expect(r.above).toBe(false)
    // Elsewhere the wall units are still there.
    expect(row.some((r) => !behind(r) && r.above)).toBe(true)
    const hob = row.find((r) => r.module.appliances.includes('cooktopInduction'))!
    expect(behind(hob)).toBe(false)
    expect(quote.takeoff.appliances.hood).toBe(1)
    // The window itself is as wide as it was asked for.
    const node = Object.values(graph.nodes).find((n) => n.type === 'window')!
    expect(node.width).toBeCloseTo(1.2, 6)
  })

  test('tall units move out of its way: to the far end, or to the side run', () => {
    // Straight: the window is at the left end, where the fridge would stand.
    const straight = floor(
      buildKitchen({
        ...DEFAULT_BRIEF,
        shape: 'I',
        roomWidth: 4200,
        windowWall: 'main',
        windowFrom: 200,
        windowWidth: 1000,
      }),
    )
    const fridge = straight.row.find((r) => r.module.appliances.includes('fridge'))!
    expect(fridge.from).toBeGreaterThan(1200 - 1)
    // With a corner at the far end the fridge goes to the end of the side run instead.
    const graph = buildKitchen({
      ...DEFAULT_BRIEF,
      roomWidth: 3600,
      roomDepth: 3200,
      legLength: 3200,
      windowWall: 'main',
      windowFrom: 200,
      windowWidth: 1000,
    })
    const corner = floor(graph)
    expect(corner.quote.hasErrors).toBe(false)
    expect(corner.quote.takeoff.appliances.fridge).toBe(1)
    expect(corner.row.some((r) => r.module.appliances.includes('fridge'))).toBe(false)
    // A window as wide as the wall leaves a fridge nowhere to go in a straight kitchen.
    expect(() =>
      buildKitchen({
        ...DEFAULT_BRIEF,
        shape: 'I',
        roomWidth: 3600,
        windowWall: 'main',
        windowFrom: 0,
        windowWidth: 3600,
      }),
    ).toThrow(LayoutError)
    expect(() =>
      buildKitchen({ ...DEFAULT_BRIEF, windowWall: 'main', windowFrom: 3000, windowWidth: 1200 }),
    ).toThrow(LayoutError)
  })

  test('the left end can be kept free, and the door can be in the left wall', () => {
    const { quote, row } = floor(
      buildKitchen({ ...DEFAULT_BRIEF, shape: 'I', roomWidth: 4200, mainStart: 900 }),
    )
    expect(quote.hasErrors).toBe(false)
    expect(Math.min(...row.map((r) => r.from))).toBe(900)
    expect(Math.max(...row.map((r) => r.to))).toBe(4200)
    // Next to a corner the row still meets the corner, and gives way at its free end.
    const bent = floor(buildKitchen({ ...DEFAULT_BRIEF, roomWidth: 4270, mainStart: 900 }))
    expect(bent.quote.hasErrors).toBe(false)
    expect(Math.min(...bent.row.map((r) => r.from))).toBeGreaterThanOrEqual(900)
    expect(Math.max(...bent.row.map((r) => r.to))).toBe(4270 - 600)
    expect(bent.quote.takeoff.modules.some((m) => m.role === 'filler')).toBe(false)

    const graph = buildKitchen({ ...DEFAULT_BRIEF, doorWall: 'left' })
    const door = Object.values(graph.nodes).find((n) => n.type === 'door')!
    const wall = graph.nodes[door.wallId as string] as unknown as { start: number[]; end: number[] }
    // The left wall: both ends at x = -half a wall.
    expect(wall.start[0]).toBeLessThan(0)
    expect(wall.end[0]).toBeLessThan(0)
  })
})
