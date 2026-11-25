import { BORDER_WIDTH, type SitePlan } from './site'
import { WORK_KEYS, WORK_UNITS, type WorkKey } from './work-keys'

export * from './work-keys'

// What the builders have to do in the rooms as they are drawn: floors, walls, ceilings, wiring and
// doors, each counted off the plan. A change to the plan changes the count, and so the price.

export type WorkRates = Record<WorkKey, number>
export type WorkLine = { key: WorkKey; unit: 'm2' | 'm' | 'pcs'; qty: number; price: number }

/** A door is cut out of the wall as this high; a window as that high. Metres. */
const DOOR_HEIGHT = 2.05
const WINDOW_HEIGHT = 1.4
/** Cut tiles and boards that cannot be used. */
const WASTE = 1.07

/** Tile, stone or concrete underfoot: a wet room's floor, and its walls are tiled too. */
export const isTileFinish = (finish: string | null) =>
  !!finish && /flooring-|tile|ceramic|stone|marble|granite|terrazzo|concrete/i.test(finish)

/**
 * The quantities of each kind of work, and what they come to. Walls are measured to the finished
 * ceiling with doors and windows taken out; a room with a tiled floor has tiled walls and no
 * skirting, any other is painted and has skirting between its doors.
 */
export function renovation(site: SitePlan, rates: WorkRates): WorkLine[] {
  const qty: Record<WorkKey, number> = Object.fromEntries(
    WORK_KEYS.map((key) => [key, 0]),
  ) as Record<WorkKey, number>
  const centre = (corners: [number, number][]): [number, number] => [
    corners.reduce((sum, p) => sum + p[0], 0) / corners.length,
    corners.reduce((sum, p) => sum + p[1], 0) / corners.length,
  ]
  for (const room of site.rooms) {
    const w = (room.max[0] - room.min[0]) / 1000
    const d = (room.max[1] - room.min[1]) / 1000
    if (w <= 0 || d <= 0) continue
    const wet = isTileFinish(room.floorFinish)
    const perimeter = 2 * (w + d)
    // An opening belongs to a room when it stands in one of the walls round it.
    const mine = site.floor.openings.filter((opening) => {
      const [x, y] = centre(opening.corners)
      const within =
        x > room.min[0] - 250 &&
        x < room.max[0] + 250 &&
        y > room.min[1] - 250 &&
        y < room.max[1] + 250
      const inside =
        x > room.min[0] + 250 &&
        x < room.max[0] - 250 &&
        y > room.min[1] + 250 &&
        y < room.max[1] - 250
      return within && !inside
    })
    const doors = mine.filter((o) => o.kind === 'door')
    const holes =
      doors.reduce((sum, o) => sum + (o.width / 1000) * DOOR_HEIGHT, 0) +
      mine
        .filter((o) => o.kind === 'window')
        .reduce((sum, o) => sum + (o.width / 1000) * WINDOW_HEIGHT, 0)
    const walls = Math.max(0, perimeter * (room.finished / 1000) - holes)
    qty[wet ? 'floorTile' : 'floorLaminate'] += room.area * WASTE
    qty[wet ? 'wallTile' : 'wallPaint'] += wet ? walls * WASTE : walls
    if (!wet)
      qty.skirting += Math.max(0, perimeter - doors.reduce((sum, o) => sum + o.width / 1000, 0))
    qty.ceiling += room.area
    if (room.border) qty.ceilingBand += Math.max(0, perimeter - (4 * BORDER_WIDTH) / 1000)
  }
  qty.electricPoint =
    site.counts.socket + site.counts.socketDouble + site.counts.power + site.counts.switch
  qty.light = site.lights
  qty.doorInstall = site.floor.openings.filter((o) => o.kind === 'door').length
  return WORK_KEYS.filter((key) => qty[key] > 0).map((key) => {
    const amount = WORK_UNITS[key] === 'pcs' ? qty[key] : Math.round(qty[key] * 10) / 10
    return { key, unit: WORK_UNITS[key], qty: amount, price: Math.round(amount * rates[key]) }
  })
}
