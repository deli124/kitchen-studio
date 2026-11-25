// The kinds of builders' work the app counts and prices. Kept apart from the counting itself, so a
// page that only lists the rates carries none of the drawing code.

export const WORK_KEYS = [
  'floorLaminate',
  'floorTile',
  'skirting',
  'wallPaint',
  'wallTile',
  'ceiling',
  'ceilingBand',
  'electricPoint',
  'light',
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
  ceilingBand: 'm',
  electricPoint: 'pcs',
  light: 'pcs',
  doorInstall: 'pcs',
}
