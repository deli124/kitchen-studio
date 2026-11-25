import { nestParts } from './nesting'
import type { PriceBook, ProjectOptions } from './price-book'
import { roomsOf } from './rooms'
import { takeoff } from './takeoff'
import {
  ACCESSORIES,
  type NestingResult,
  type Part,
  type SceneGraphLike,
  type Takeoff,
  type TakeoffWarning,
} from './types'

export type QuoteGroup = 'boards' | 'fronts' | 'worktop' | 'hardware' | 'services'

export type QuoteLine = {
  key: string
  group: QuoteGroup
  qty: number
  unit: 'sheet' | 'm2' | 'm' | 'pcs' | 'set' | 'percent'
  /** Shop cost of the whole line, before margin. */
  cost: number
  /** What the customer sees for the whole line. */
  price: number
  /** Priced material, when the line names one. */
  materialId?: string
  thickness?: number
}

export type Quote = {
  takeoff: Takeoff
  lines: QuoteLine[]
  nests: { group: 'carcass' | 'back'; thickness: number; nest: NestingResult }[]
  cost: number
  goods: number
  services: number
  subtotal: number
  discount: number
  vat: number
  total: number
  warnings: (TakeoffWarning | QuoteWarning)[]
  /** A quote with an error must not be sent to a customer. */
  hasErrors: boolean
}

export type QuoteWarning = { code: 'noSheetPrice' | 'samplePrices' | 'empty'; detail: string }

const ERRORS = new Set(['oversize', 'noSheetPrice', 'unknownMesh', 'empty'])
/** Rounds money. Cleans float noise first, so 7999.49999999 and 7999.5 come out the same. */
const whole = (n: number) => Math.round(Number(n.toFixed(4)))
const round2 = (n: number) => Math.round(n * 100) / 100
/** Guards against 10.1 + 0.2 style noise before rounding up. */
const ceilTo = (n: number, step: number) => Math.ceil(Number((n / step).toFixed(6))) * step

const m2 = (p: Part) => (p.length * p.width * p.qty) / 1e6
const edgeMeters = (p: Part) => ((p.edgeLong * p.length + p.edgeShort * p.width) * p.qty) / 1000
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)

/** `bom` is for a caller that has already taken the boards off this graph with these drawers. */
export function buildQuote(
  graph: SceneGraphLike,
  book: PriceBook,
  options: ProjectOptions,
  bom: Takeoff = takeoff(graph, { drawerSystem: options.drawerSystem }),
): Quote {
  const front = book.fronts.find((f) => f.id === options.frontId) ?? book.fronts[0]!
  const worktop = book.worktops.find((w) => w.id === options.worktopId) ?? book.worktops[0]!
  const warnings: Quote['warnings'] = [...bom.warnings]
  const lines: QuoteLine[] = []
  const margin = 1 + book.marginPercent / 100
  const add = (
    group: QuoteGroup,
    key: string,
    unit: QuoteLine['unit'],
    qty: number,
    cost: number,
    extra?: Pick<QuoteLine, 'materialId' | 'thickness'>,
  ) => {
    if (qty <= 0) return
    lines.push({
      group,
      key,
      unit,
      qty: round2(qty),
      cost: whole(cost),
      price: whole(cost * margin),
      ...extra,
    })
  }

  // Boards: whole sheets, because that is what the shop has to buy.
  const nests: Quote['nests'] = []
  const sheetParts = bom.parts.filter((p) => p.group === 'carcass' || p.group === 'drawer')
  const thicknesses = [...new Set(sheetParts.map((p) => p.thickness))].sort((a, b) => a - b)
  let sheets = 0
  for (const thickness of thicknesses) {
    const nest = nestParts(
      sheetParts.filter((p) => p.thickness === thickness),
      { sheet: book.sheet, kerf: book.sheet.kerf, trim: book.sheet.trim, grain: book.sheet.grain },
    )
    nests.push({ group: 'carcass', thickness, nest })
    reportOversize(nest, thickness, warnings)
    const spec = book.carcassSheets.find((s) => s.thickness === thickness)
    if (!spec) warnings.push({ code: 'noSheetPrice', detail: `${thickness} mm` })
    sheets += nest.sheets.length
    add(
      'boards',
      'carcassSheet',
      'sheet',
      nest.sheets.length,
      nest.sheets.length * (spec?.price ?? 0),
      { thickness },
    )
  }
  const backs = bom.parts.filter((p) => p.group === 'back')
  if (backs.length > 0) {
    const nest = nestParts(backs, {
      sheet: book.sheet,
      kerf: book.sheet.kerf,
      trim: book.sheet.trim,
      grain: false,
    })
    nests.push({ group: 'back', thickness: 4, nest })
    reportOversize(nest, 4, warnings)
    sheets += nest.sheets.length
    add(
      'boards',
      'backSheet',
      'sheet',
      nest.sheets.length,
      nest.sheets.length * book.backSheetPrice,
      { thickness: 4 },
    )
  }
  const edge = sum(sheetParts.map(edgeMeters)) * (1 + book.edgeWastePercent / 100)
  add('boards', 'edge', 'm', edge, edge * book.edgeThinPerM)

  // Fronts are ordered to size, by area.
  const frontArea = sum(
    bom.parts.filter((p) => p.group === 'front' && p.kind !== 'glassDoor').map(m2),
  )
  const glassArea = sum(bom.parts.filter((p) => p.kind === 'glassDoor').map(m2))
  add('fronts', 'front', 'm2', frontArea, frontArea * front.perM2, { materialId: front.id })
  add('fronts', 'glassDoor', 'm2', glassArea, glassArea * book.glassDoorPerM2)

  const worktopMeters = sum(bom.slabs.map((s) => s.length)) / 1000
  add('worktop', 'worktop', 'm', worktopMeters, worktopMeters * worktop.perM, {
    materialId: worktop.id,
  })
  for (const slab of bom.slabs)
    if (slab.depth > worktop.maxDepth + 25)
      warnings.push({ code: 'worktopTooDeep', detail: `${slab.depth} > ${worktop.maxDepth} mm` })
  const plinth = sum(bom.plinths.map((p) => p.length)) / 1000
  add('worktop', 'plinth', 'm', plinth, plinth * book.plinthPerM)
  add(
    'worktop',
    'sinkCutout',
    'pcs',
    bom.appliances.sink,
    bom.appliances.sink * book.services.sinkCutout,
  )
  const hobs = bom.appliances.cooktopGas + bom.appliances.cooktopInduction
  add('worktop', 'hobCutout', 'pcs', hobs, hobs * book.services.hobCutout)
  add(
    'worktop',
    'worktopJoint',
    'pcs',
    bom.worktopJoints,
    bom.worktopJoints * book.services.worktopJoint,
  )

  const hw = bom.hardware
  const drawerPrice =
    options.drawerSystem === 'metal' ? book.hardware.metalDrawer : book.hardware.drawerSlide
  add('hardware', 'hinge', 'pcs', hw.hinge, hw.hinge * book.hardware.hinge)
  add(
    'hardware',
    options.drawerSystem === 'metal' ? 'metalDrawer' : 'drawerSlide',
    'set',
    hw.drawerSlide,
    hw.drawerSlide * drawerPrice,
  )
  add('hardware', 'handle', 'pcs', hw.handle, hw.handle * book.hardware.handle)
  add('hardware', 'knob', 'pcs', hw.knob, hw.knob * book.hardware.knob)
  add('hardware', 'leg', 'pcs', hw.leg, hw.leg * book.hardware.leg)
  add('hardware', 'wallHanger', 'pcs', hw.wallHanger, hw.wallHanger * book.hardware.wallHanger)
  add(
    'hardware',
    'shelfSupport',
    'pcs',
    hw.shelfSupport,
    hw.shelfSupport * book.hardware.shelfSupport,
  )
  add('hardware', 'fastenerKit', 'set', hw.fastenerKit, hw.fastenerKit * book.hardware.fastenerKit)

  add(
    'hardware',
    'pullOutPantry',
    'set',
    bom.appliances.pullOutPantry,
    bom.appliances.pullOutPantry * book.hardware.pullOutPantry,
  )

  add('hardware', 'hangingRail', 'm', bom.rails, bom.rails * book.hardware.hangingRail)
  add('hardware', 'lift', 'pcs', bom.lifts, bom.lifts * book.hardware.lift)
  const slidingDoors = sum(bom.sliding.map((s) => s.doors))
  const track = sum(bom.sliding.map((s) => s.track))
  add('fronts', 'slidingDoor', 'pcs', slidingDoors, slidingDoors * book.hardware.slidingDoor)
  add('fronts', 'slidingTrack', 'm', track, track * book.hardware.slidingTrackPerM)
  const leafArea = (fill: 'panel' | 'mirror') =>
    sum(bom.sliding.filter((s) => s.fill === fill).map((s) => (s.doors * s.width * s.height) / 1e6))
  const mirror = leafArea('mirror')
  add('fronts', 'slidingMirror', 'm2', mirror, mirror * book.hardware.slidingMirrorPerM2)
  const panel = leafArea('panel')
  add('fronts', 'slidingPanel', 'm2', panel, panel * front.perM2, { materialId: front.id })
  for (const accessory of ACCESSORIES) {
    const count = bom.accessories[accessory] ?? 0
    add('hardware', accessory, 'pcs', count, count * book.accessories[accessory])
  }

  const rooms = roomsOf(graph)
  if (rooms.names.length > 1)
    for (const module of bom.modules) {
      const index = rooms.byModule.get(module.id)
      if (index !== undefined) module.room = rooms.names[index]
    }
  const boxes = bom.modules.filter((m) => m.hasCarcass).length
  add('services', 'cutting', 'sheet', sheets, sheets * book.services.cuttingPerSheet)
  add('services', 'assembly', 'pcs', boxes, boxes * book.services.assemblyPerModule)

  const goodsLines = lines.filter((l) => l.group !== 'services')
  const goods = sum(goodsLines.map((l) => l.price))
  // Installation and delivery are sold as entered: the margin is already in the goods.
  if (options.install && boxes > 0) {
    const price = Math.round((goods * book.services.installPercent) / 100)
    if (price > 0)
      lines.push({
        group: 'services',
        key: 'install',
        unit: 'percent',
        qty: book.services.installPercent,
        cost: price,
        price,
      })
  }
  if (options.delivery && boxes > 0 && book.services.delivery > 0)
    lines.push({
      group: 'services',
      key: 'delivery',
      unit: 'pcs',
      qty: 1,
      cost: book.services.delivery,
      price: book.services.delivery,
    })

  if (lines.length === 0) warnings.push({ code: 'empty', detail: '' })
  if (book.isSample) warnings.push({ code: 'samplePrices', detail: '' })

  const subtotal = sum(lines.map((l) => l.price))
  const discount = Math.round((subtotal * options.discountPercent) / 100)
  const net = subtotal - discount
  const gross = net * (1 + book.vatPercent / 100)
  const total = ceilTo(gross, book.roundTo)
  const vat =
    book.vatPercent > 0 ? Math.round((total * book.vatPercent) / (100 + book.vatPercent)) : 0

  return {
    takeoff: bom,
    lines,
    nests,
    cost: sum(lines.map((l) => l.cost)),
    goods,
    services: subtotal - goods,
    subtotal,
    discount,
    vat,
    total,
    warnings,
    hasErrors: warnings.some((w) => ERRORS.has(w.code)),
  }
}

function reportOversize(nest: NestingResult, thickness: number, warnings: Quote['warnings']) {
  for (const part of nest.unplaced)
    warnings.push({
      code: 'oversize',
      detail: `${part.label}: ${part.length}×${part.width}×${thickness}`,
    })
}
