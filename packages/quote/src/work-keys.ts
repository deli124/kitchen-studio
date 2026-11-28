// The kinds of builders' work the app counts and prices. Kept apart from the counting itself, so a
// page that only lists the rates carries none of the drawing code.

export const WORK_KEYS = [
  'floorLaminate',
  'floorTile',
  'skirting',
  'wallPaint',
  'wallTile',
  'ceiling',
  'ceilingStretch',
  'ceilingWood',
  'ceilingBand',
  'ceilingLed',
  'electricPoint',
  'light',
  'cable15',
  'cable25',
  'cable6',
  'breaker',
  'rcd',
  'panel',
  'pipeCold',
  'pipeHot',
  'pipeDrain',
  'waterPoint',
  'drainPoint',
  'doorInstall',
] as const
export type WorkKey = (typeof WORK_KEYS)[number]

export const WORK_UNITS: Record<WorkKey, 'm2' | 'm' | 'pcs'> = {
  floorLaminate: 'm2',
  floorTile: 'm2',
  skirting: 'm',
  wallPaint: 'm2',
  wallTile: 'm2',
  ceiling: 'm2',
  ceilingStretch: 'm2',
  ceilingWood: 'm2',
  ceilingBand: 'm',
  ceilingLed: 'm',
  electricPoint: 'pcs',
  light: 'pcs',
  cable15: 'm',
  cable25: 'm',
  cable6: 'm',
  breaker: 'pcs',
  rcd: 'pcs',
  panel: 'pcs',
  pipeCold: 'm',
  pipeHot: 'm',
  pipeDrain: 'm',
  waterPoint: 'pcs',
  drainPoint: 'pcs',
  doorInstall: 'pcs',
}

/** Something bought to be laid or stuck on, as a supplier or the shop itself prices it. */
export type SurfacePrice = {
  /** What a floor or a wall names it by once it is laid with it. */
  ref: string
  name: string
  /** `m2` by area, `pcs` by the piece, `m` by the running metre of a roll `width` wide. */
  unit: 'm2' | 'm' | 'pcs'
  price: number
  /** One piece, or the roll's width and a length of it, in millimetres. */
  width: number
  height: number
  /** A tile: laid by a tiler, whatever it is called. */
  tile?: boolean
}

/** Tile, stone or concrete underfoot: a wet room's floor, and its walls are tiled too. */
export const isTileFinish = (finish: string | null) =>
  !!finish && /flooring-|tile|ceramic|stone|marble|granite|terrazzo|concrete/i.test(finish)

/**
 * The work a ceiling's finish takes: a stretch film, wood panels, or (anything else, or nothing
 * chosen) gypsum board or the slab filled and painted.
 */
export const ceilingWork = (finish: string | null): 'ceiling' | 'ceilingStretch' | 'ceilingWood' =>
  !finish
    ? 'ceiling'
    : /stretch/.test(finish)
      ? 'ceilingStretch'
      : /(^|:)wood-/.test(finish)
        ? 'ceilingWood'
        : 'ceiling'
