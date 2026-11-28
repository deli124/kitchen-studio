import { plumbingPlan } from './plumbing'
import { BORDER_WIDTH, type SitePlan } from './site'
import { floorTilings, type TilingOptions } from './tiling'
import { wiringPlan } from './wiring'
import {
  ceilingWork,
  isTileFinish,
  type SurfacePrice,
  WORK_KEYS,
  WORK_UNITS,
  type WorkKey,
} from './work-keys'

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
/** A few more than the layout counts, for the ones that break. */
const SPARE = 1.03

export type SurfaceLine = {
  ref: string
  on: 'floor' | 'wall'
  name: string
  unit: SurfacePrice['unit']
  qty: number
  price: number
}

type RoomWall = { finish: string | null; tiled: boolean; area: number; skirting: number }
type RoomSurfaces = { floor: string | null; wet: boolean; area: number; walls: RoomWall[] }

/**
 * Each room's floor and its four walls, with what they are finished with and how much of it there
 * is. A wall is measured to the finished ceiling with its doors and windows taken out. A wall
 * nobody chose a finish for goes with the floor: tiled in a room with a tiled floor, painted in any
 * other.
 */
function roomSurfaces(site: SitePlan, prices: readonly SurfacePrice[]): RoomSurfaces[] {
  const tiled = (finish: string | null) =>
    isTileFinish(finish) || prices.some((p) => p.tile && p.ref === finish)
  const centre = (corners: [number, number][]): [number, number] => [
    corners.reduce((sum, p) => sum + p[0], 0) / corners.length,
    corners.reduce((sum, p) => sum + p[1], 0) / corners.length,
  ]
  return site.rooms.flatMap((room) => {
    if (room.max[0] <= room.min[0] || room.max[1] <= room.min[1]) return []
    const wet = tiled(room.floorFinish)
    const walls = room.walls.map((wall): RoomWall => {
      const other = wall.axis === 0 ? 1 : 0
      // An opening belongs to a wall when it stands in it: on its line, between its ends.
      const mine = site.floor.openings.filter((opening) => {
        const at = centre(opening.corners)
        return (
          Math.abs(at[wall.axis] - wall.at) < 250 &&
          at[other] > wall.from - 250 &&
          at[other] < wall.to + 250
        )
      })
      const doors = mine.filter((o) => o.kind === 'door')
      const holes =
        doors.reduce((sum, o) => sum + (o.width / 1000) * DOOR_HEIGHT, 0) +
        mine
          .filter((o) => o.kind === 'window')
          .reduce((sum, o) => sum + (o.width / 1000) * WINDOW_HEIGHT, 0)
      const length = (wall.to - wall.from) / 1000
      return {
        finish: wall.finish,
        tiled: wall.finish ? tiled(wall.finish) : wet,
        area: Math.max(0, length * (room.finished / 1000) - holes),
        skirting: Math.max(0, length - doors.reduce((sum, o) => sum + o.width / 1000, 0)),
      }
    })
    return [{ floor: room.floorFinish, wet, area: room.area, walls }]
  })
}

/**
 * The quantities of each kind of work, and what they come to. Every wall is tiled or painted as it
 * is finished in the design; a tiled wall has no skirting, a painted one has it between its doors.
 * `prices` tell which of the suppliers' and the shop's own surfaces are tiles.
 */
export function renovation(
  site: SitePlan,
  rates: WorkRates,
  prices: readonly SurfacePrice[] = [],
): WorkLine[] {
  const qty: Record<WorkKey, number> = Object.fromEntries(
    WORK_KEYS.map((key) => [key, 0]),
  ) as Record<WorkKey, number>
  for (const room of roomSurfaces(site, prices)) {
    qty[room.wet ? 'floorTile' : 'floorLaminate'] += room.area * WASTE
    for (const wall of room.walls) {
      qty[wall.tiled ? 'wallTile' : 'wallPaint'] += wall.tiled ? wall.area * WASTE : wall.area
      if (!wall.tiled) qty.skirting += wall.skirting
    }
  }
  for (const room of site.rooms) {
    const w = (room.max[0] - room.min[0]) / 1000
    const d = (room.max[1] - room.min[1]) / 1000
    if (w <= 0 || d <= 0) continue
    qty[ceilingWork(room.ceilingFinish)] += room.area
    if (room.border) {
      // The band measured along its middle; the strip along its inner edge, where the step is.
      const band = (room.band?.width ?? BORDER_WIDTH) / 1000
      qty.ceilingBand += Math.max(0, 2 * (w + d) - 4 * band)
      if (room.band?.light) qty.ceilingLed += Math.max(0, 2 * (w + d) - 8 * band)
    }
  }
  qty.electricPoint =
    site.counts.socket + site.counts.socketDouble + site.counts.power + site.counts.switch
  qty.light = site.lights
  // The wiring behind them: cable by its size, a breaker to a circuit, and the panel they sit in.
  const wiring = wiringPlan(site)
  qty.cable15 = wiring.cable['1.5']
  qty.cable25 = wiring.cable['2.5']
  qty.cable6 = wiring.cable['6']
  qty.breaker = wiring.breakers
  qty.rcd = wiring.rcds
  qty.panel = wiring.circuits.length > 0 ? 1 : 0
  // The water behind the taps: pipe by kind, an outlet for each cold or hot, a drain for each drain.
  const plumbing = plumbingPlan(site)
  qty.pipeCold = plumbing.pipe.cold
  qty.pipeHot = plumbing.pipe.hot
  qty.pipeDrain = plumbing.pipe.drain
  qty.waterPoint = plumbing.supply
  qty.drainPoint = plumbing.drains
  qty.doorInstall = site.floor.openings.filter((o) => o.kind === 'door').length
  return WORK_KEYS.filter((key) => qty[key] > 0).map((key) => {
    const amount = WORK_UNITS[key] === 'pcs' ? qty[key] : Math.round(qty[key] * 10) / 10
    return { key, unit: WORK_UNITS[key], qty: amount, price: Math.round(amount * rates[key]) }
  })
}

/**
 * What has to be bought for the floors and walls that are laid with something that has a price: a
 * supplier's tile, or the shop's own. One line for each thing on the floors and one for each on the
 * walls, with the same allowance for cutting as the work itself. What has no price is left out:
 * its cost is in the rate for the work.
 */
export function surfaceLines(
  site: SitePlan,
  prices: readonly SurfacePrice[],
  tiling?: TilingOptions,
): SurfaceLine[] {
  if (prices.length === 0) return []
  // Sold by the piece and laid piece by piece: the count is taken off the layout, not off the area.
  const counted = new Map<string, number>()
  const laidOut = tiling ? floorTilings(site, tiling, prices) : []
  for (const floor of laidOut)
    counted.set(floor.ref, (counted.get(floor.ref) ?? 0) + floor.tiling.pieces)
  const allLaidOut = (ref: string) =>
    site.rooms.every(
      (room, index) => room.floorFinish !== ref || laidOut.some((floor) => floor.room === index),
    )
  const area = new Map<string, number>()
  const lay = (on: SurfaceLine['on'], ref: string | null, m2: number) => {
    if (ref && m2 > 0) area.set(`${on} ${ref}`, (area.get(`${on} ${ref}`) ?? 0) + m2)
  }
  for (const room of roomSurfaces(site, prices)) {
    lay('floor', room.floor, room.area)
    for (const wall of room.walls) lay('wall', wall.finish, wall.area)
  }
  return [...area].flatMap(([key, m2]): SurfaceLine[] => {
    const [on, ref] = key.split(' ') as [SurfaceLine['on'], string]
    const product = prices.find((p) => p.ref === ref)
    if (!product || product.price <= 0) return []
    const needed = m2 * WASTE
    const qty =
      product.unit === 'pcs'
        ? on === 'floor' && counted.has(ref) && allLaidOut(ref)
          ? Math.ceil(counted.get(ref)! * SPARE)
          : Math.ceil(needed / ((product.width * product.height) / 1e6))
        : product.unit === 'm'
          ? Math.ceil((needed / (product.width / 1000)) * 10) / 10
          : Math.ceil(needed * 10) / 10
    return [
      {
        ref,
        on,
        name: product.name,
        unit: product.unit,
        qty,
        price: Math.round(qty * product.price),
      },
    ]
  })
}
