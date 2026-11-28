import { z } from 'zod'
import { DEFAULT_TILING, TILE_PATTERNS, TILE_STARTS } from './tiling'

const money = z.number().finite().min(0).max(1e9)
const percent = z.number().finite().min(0).max(100)
const names = z.object({
  ru: z.string().max(120),
  kk: z.string().max(120),
  zh: z.string().max(120),
  en: z.string().max(120),
})

/** What a printed contract needs to know about the shop. */
export const ContractSchema = z.object({
  /** Business identification number (БИН/ИИН). */
  bin: z.string().max(20),
  /** Who signs, and on what grounds. */
  signer: z.string().max(160),
  bank: z.string().max(300),
  city: z.string().max(60),
  prepayPercent: percent,
  /** Working days from the prepayment. */
  days: z.number().int().min(1).max(365),
  warrantyMonths: z.number().int().min(0).max(120),
  extra: z.string().max(3000),
})
const DEFAULT_CONTRACT: z.infer<typeof ContractSchema> = {
  bin: '',
  signer: '',
  bank: '',
  city: '',
  prepayPercent: 70,
  days: 30,
  warrantyMonths: 12,
  extra: '',
}

/** Sample figures only, like the rest of the sample prices: for one unit, labour and plain materials. */
const SAMPLE_WORKS = {
  floorLaminate: 6_500,
  floorTile: 9_000,
  skirting: 1_500,
  wallPaint: 4_500,
  wallTile: 9_500,
  ceiling: 5_500,
  ceilingStretch: 4_500,
  ceilingWood: 14_000,
  ceilingBand: 6_000,
  ceilingLed: 3_500,
  electricPoint: 4_500,
  light: 2_500,
  cable15: 900,
  cable25: 1_200,
  cable6: 2_300,
  breaker: 4_500,
  rcd: 15_000,
  panel: 45_000,
  pipeCold: 2_200,
  pipeHot: 2_800,
  pipeDrain: 3_000,
  waterPoint: 7_000,
  drainPoint: 8_000,
  doorInstall: 18_000,
}

export const PriceBookSchema = z.object({
  /** True until somebody at the shop saves real prices. Printed on the quote as a warning. */
  isSample: z.boolean(),
  currency: z.enum(['KZT', 'RUB', 'UZS', 'KGS', 'USD', 'CNY']),
  company: z.object({
    name: z.string().max(120),
    phone: z.string().max(60),
    address: z.string().max(200),
  }),
  sheet: z.object({
    length: z.number().min(500).max(6000),
    width: z.number().min(300).max(3000),
    kerf: z.number().min(0).max(10),
    trim: z.number().min(0).max(50),
    grain: z.boolean(),
  }),
  carcassSheets: z
    .array(z.object({ thickness: z.number(), price: money }))
    .min(1)
    .max(10),
  backSheetPrice: money,
  fronts: z
    .array(z.object({ id: z.string(), names, perM2: money }))
    .min(1)
    .max(40),
  glassDoorPerM2: money,
  worktops: z
    .array(z.object({ id: z.string(), names, perM: money, maxDepth: z.number() }))
    .min(1)
    .max(40),
  edgeThinPerM: money,
  edgeWastePercent: percent,
  plinthPerM: money,
  hardware: z.object({
    hinge: money,
    drawerSlide: money,
    metalDrawer: money,
    handle: money,
    knob: money,
    leg: money,
    wallHanger: money,
    shelfSupport: money,
    fastenerKit: money,
    pullOutPantry: money,
    hangingRail: money.default(2_500),
    lift: money.default(12_000),
    slidingDoor: money.default(45_000),
    slidingTrackPerM: money.default(9_000),
    slidingMirrorPerM2: money.default(18_000),
  }),
  accessories: z
    .object({
      cornerCarousel: money.default(60_000),
      bottleRack: money.default(25_000),
      wasteBin: money.default(15_000),
      cutleryTray: money.default(5_000),
      wireBasket: money.default(14_000),
      ledLight: money.default(8_000),
    })
    .default({
      cornerCarousel: 60_000,
      bottleRack: 25_000,
      wasteBin: 15_000,
      cutleryTray: 5_000,
      wireBasket: 14_000,
      ledLight: 8_000,
    }),
  services: z.object({
    cuttingPerSheet: money,
    assemblyPerModule: money,
    sinkCutout: money,
    hobCutout: money,
    worktopJoint: money,
    installPercent: percent,
    delivery: money,
  }),
  /**
   * Builders' work, a price for one unit of each, labour and the plain materials it needs. Sold as
   * entered: no margin is added.
   */
  works: z
    .object({
      floorLaminate: money.default(6_500),
      floorTile: money.default(9_000),
      skirting: money.default(1_500),
      wallPaint: money.default(4_500),
      wallTile: money.default(9_500),
      ceiling: money.default(5_500),
      /** A stretch ceiling's film, fixed; and wood panels on battens. */
      ceilingStretch: money.default(4_500),
      ceilingWood: money.default(14_000),
      ceilingBand: money.default(6_000),
      /** The LED strip in a stepped ceiling's cove, with its driver, by the metre. */
      ceilingLed: money.default(3_500),
      electricPoint: money.default(4_500),
      light: money.default(2_500),
      /** Cable by the metre with its conduit, laid: 3×1.5, 3×2.5 and 3×6 mm². */
      cable15: money.default(900),
      cable25: money.default(1_200),
      cable6: money.default(2_300),
      breaker: money.default(4_500),
      rcd: money.default(15_000),
      panel: money.default(45_000),
      /** Pipe by the metre, laid with its fittings: cold, hot (both PPR) and the drain (PVC). */
      pipeCold: money.default(2_200),
      pipeHot: money.default(2_800),
      pipeDrain: money.default(3_000),
      /** An outlet for cold or hot water, and a drain connection. */
      waterPoint: money.default(7_000),
      drainPoint: money.default(8_000),
      doorInstall: money.default(18_000),
    })
    .default(() => ({ ...SAMPLE_WORKS })),
  /** What the shop actually fits, by line: "hinge" → "Blum CLIP top". */
  brands: z.record(z.string().regex(/^[A-Za-z0-9]{1,40}$/), z.string().max(80)).default({}),
  contract: ContractSchema.default(() => ({ ...DEFAULT_CONTRACT })),
  marginPercent: z.number().finite().min(0).max(500),
  /** 0 hides the VAT row. Prices are entered before VAT. */
  vatPercent: percent,
  /** The grand total is rounded up to a multiple of this. */
  roundTo: z.number().min(1).max(100_000),
  validDays: z.number().int().min(1).max(365),
})
export type PriceBook = z.infer<typeof PriceBookSchema>

/** Sample figures only: round numbers that exercise the engine, not market prices. */
export const SAMPLE_PRICE_BOOK: PriceBook = {
  isSample: true,
  currency: 'KZT',
  company: { name: '', phone: '', address: '' },
  sheet: { length: 2750, width: 1830, kerf: 4, trim: 10, grain: false },
  carcassSheets: [
    { thickness: 16, price: 25_000 },
    { thickness: 18, price: 28_000 },
  ],
  backSheetPrice: 8_000,
  fronts: [
    {
      id: 'ldsp',
      names: {
        ru: 'ЛДСП 16 мм',
        kk: 'ЛДСП 16 мм',
        zh: '双饰面刨花板 16 mm',
        en: 'Melamine board 16 mm',
      },
      perM2: 9_000,
    },
    {
      id: 'mdf-film',
      names: {
        ru: 'МДФ в плёнке',
        kk: 'Пленкамен қапталған МДФ',
        zh: '吸塑中纤板',
        en: 'Foil-wrapped MDF',
      },
      perM2: 22_000,
    },
    {
      id: 'mdf-paint',
      names: { ru: 'МДФ крашеный', kk: 'Боялған МДФ', zh: '烤漆中纤板', en: 'Painted MDF' },
      perM2: 40_000,
    },
  ],
  glassDoorPerM2: 45_000,
  worktops: [
    {
      id: 'laminate',
      names: {
        ru: 'ЛДСП с пластиком 38 мм',
        kk: 'Пластик жабынды ЛДСП 38 мм',
        zh: '防火板台面 38 mm',
        en: 'Laminate worktop 38 mm',
      },
      perM: 15_000,
      maxDepth: 600,
    },
    {
      id: 'quartz',
      names: {
        ru: 'Кварцевый агломерат',
        kk: 'Кварц агломераты',
        zh: '石英石台面',
        en: 'Quartz worktop',
      },
      perM: 90_000,
      maxDepth: 650,
    },
  ],
  edgeThinPerM: 150,
  edgeWastePercent: 10,
  plinthPerM: 2_000,
  hardware: {
    hinge: 600,
    drawerSlide: 3_500,
    metalDrawer: 14_000,
    handle: 1_500,
    knob: 900,
    leg: 200,
    wallHanger: 400,
    shelfSupport: 25,
    fastenerKit: 700,
    pullOutPantry: 60_000,
    hangingRail: 2_500,
    lift: 12_000,
    slidingDoor: 45_000,
    slidingTrackPerM: 9_000,
    slidingMirrorPerM2: 18_000,
  },
  accessories: {
    cornerCarousel: 60_000,
    bottleRack: 25_000,
    wasteBin: 15_000,
    cutleryTray: 5_000,
    wireBasket: 14_000,
    ledLight: 8_000,
  },
  services: {
    cuttingPerSheet: 4_000,
    assemblyPerModule: 3_000,
    sinkCutout: 5_000,
    hobCutout: 5_000,
    worktopJoint: 8_000,
    installPercent: 10,
    delivery: 15_000,
  },
  brands: {},
  contract: DEFAULT_CONTRACT,
  marginPercent: 35,
  vatPercent: 0,
  roundTo: 100,
  works: { ...SAMPLE_WORKS },
  validDays: 14,
}

/**
 * The same shop with the margin folded into every price. Totals stay the same, and the purchase
 * prices and the margin are no longer in it.
 */
export function retailBook(book: PriceBook): PriceBook {
  const k = 1 + book.marginPercent / 100
  const up = (price: number) => price * k
  const { installPercent, delivery, ...made } = book.services
  const scale = <T extends Record<string, number>>(prices: T): T =>
    Object.fromEntries(Object.entries(prices).map(([key, value]) => [key, up(value)])) as T
  return {
    ...book,
    carcassSheets: book.carcassSheets.map((s) => ({ ...s, price: up(s.price) })),
    backSheetPrice: up(book.backSheetPrice),
    fronts: book.fronts.map((f) => ({ ...f, perM2: up(f.perM2) })),
    glassDoorPerM2: up(book.glassDoorPerM2),
    worktops: book.worktops.map((w) => ({ ...w, perM: up(w.perM) })),
    edgeThinPerM: up(book.edgeThinPerM),
    plinthPerM: up(book.plinthPerM),
    hardware: scale(book.hardware),
    accessories: scale(book.accessories),
    // Installation and delivery are sold as entered.
    services: { ...scale(made), installPercent, delivery },
    marginPercent: 0,
  }
}

export const ORDER_STATUSES = [
  'new',
  'measured',
  'quoted',
  'accepted',
  'deposit',
  'production',
  'install',
  'done',
  'lost',
] as const
export type OrderStatus = (typeof ORDER_STATUSES)[number]

export const PAYMENT_METHODS = ['cash', 'kaspi', 'card', 'bank'] as const
export const PaymentSchema = z.object({
  id: z.string().regex(/^[a-z0-9]{1,20}$/),
  date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/),
  amount: money,
  method: z.enum(PAYMENT_METHODS).nullable(),
  note: z.string().max(200),
})
export type Payment = z.infer<typeof PaymentSchema>

export const ProjectOptionsSchema = z.object({
  frontId: z.string().max(60).nullable(),
  worktopId: z.string().max(60).nullable(),
  drawerSystem: z.enum(['box', 'metal']),
  install: z.boolean(),
  delivery: z.boolean(),
  discountPercent: percent,
  customer: z.object({
    name: z.string().max(120),
    phone: z.string().max(60),
    address: z.string().max(200),
  }),
  note: z.string().max(1000),
  order: z
    .object({
      status: z.enum(ORDER_STATUSES),
      /** Copied from the last quote so the board can add up money without computing every kitchen. */
      total: money,
      currency: z.string().max(3),
      paid: money,
      due: z.string().max(10),
      /** When there are any, `paid` is their sum. */
      payments: z.array(PaymentSchema).max(60).default([]),
    })
    .default({ status: 'new', total: 0, currency: 'KZT', paid: 0, due: '', payments: [] }),
  /**
   * Rooms made of something else than the rest of the home, by the id of the room's zone. A choice
   * left out or null follows the project's own.
   */
  rooms: z
    .record(
      z.string().max(80),
      z.object({
        frontId: z.string().max(60).nullable().optional(),
        worktopId: z.string().max(60).nullable().optional(),
      }),
    )
    .default({}),
  /** Whether the builders' work in the rooms is part of the price. */
  works: z.object({ enabled: z.boolean() }).default({ enabled: false }),
  /** The ceiling and its lights, for the builders' drawings. */
  site: z
    .object({
      ceilingDrop: z.number().int().min(0).max(600),
      border: z.boolean(),
      lightSpacing: z.number().int().min(600).max(3000),
      /** How tiled floors are set out: the app's own tiles in this size, any tile in this pattern. */
      tile: z
        .object({
          width: z.number().int().min(50).max(3000),
          height: z.number().int().min(50).max(3000),
          pattern: z.enum(TILE_PATTERNS),
          joint: z.number().min(0).max(20),
          start: z.enum(TILE_STARTS),
        })
        .default(DEFAULT_TILING),
    })
    .default({ ceilingDrop: 100, border: false, lightSpacing: 1200, tile: DEFAULT_TILING }),
  /** What a finished kitchen really took, by quote line, to check the estimate against. */
  actual: z.record(z.string().max(40), z.number().finite().min(0).max(1e9)).default({}),
  /** What the customer means to spend, for the quote to be held against. 0: nothing was said. */
  budget: money.default(0),
})
export type ProjectOptions = z.infer<typeof ProjectOptionsSchema>

export const DEFAULT_PROJECT_OPTIONS: ProjectOptions = {
  frontId: null,
  worktopId: null,
  drawerSystem: 'box',
  install: true,
  delivery: true,
  discountPercent: 0,
  customer: { name: '', phone: '', address: '' },
  note: '',
  order: { status: 'new', total: 0, currency: 'KZT', paid: 0, due: '', payments: [] },
  rooms: {},
  works: { enabled: false },
  site: { ceilingDrop: 100, border: false, lightSpacing: 1200, tile: DEFAULT_TILING },
  actual: {},
  budget: 0,
}
