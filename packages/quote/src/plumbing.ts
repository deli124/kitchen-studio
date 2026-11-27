import type { SitePlan, WaterPoint } from './site'
import { WATER_NEEDS } from './site'
import { chain, span } from './wiring'

// The water pipes behind the taps: cold, hot and the drain, each from the riser to the room's taps,
// one run a room. Hot water is taken to start at the riser too, where a heater or the flat's hot
// supply is. Measured along the walls' two directions with a rise or fall to each point and an
// allowance, as the cables are; a sketch for the plumber, who lays them on site.

type Point = [number, number]
export type PipeKind = 'cold' | 'hot' | 'drain'
export const PIPE_KINDS: readonly PipeKind[] = ['cold', 'hot', 'drain']

export type PipeRun = {
  /** C1, H1, D1…: written on the drawing. */
  id: string
  kind: PipeKind
  room: string
  points: number
  /** Metres, with the rises and falls and an allowance. */
  length: number
  /** From the riser through its points. Millimetres, as the plan. */
  path: Point[]
}
export type Plumbing = {
  riser: SitePlan['riser']
  runs: PipeRun[]
  /** Metres by kind. */
  pipe: Record<PipeKind, number>
  /** Outlets for cold and hot water (a mixer counts twice), and drains. */
  supply: number
  drains: number
}

const LETTER: Record<PipeKind, string> = { cold: 'C', hot: 'H', drain: 'D' }
/** Pipes run low along the walls; each point is reached by a rise or a fall of about this much. */
const RISE = 400
const ALLOWANCE = 1.1

export function plumbingPlan(site: SitePlan): Plumbing {
  const riser = site.riser
  const pipe: Record<PipeKind, number> = { cold: 0, hot: 0, drain: 0 }
  const runs: PipeRun[] = []
  let supply = 0
  let drains = 0
  for (const point of site.water) {
    const needs = WATER_NEEDS[point.fixture]
    supply += Number(needs.cold) + Number(needs.hot)
    drains += Number(needs.drain)
  }
  if (!riser) return { riser, runs, pipe, supply, drains }
  for (const kind of PIPE_KINDS) {
    const byRoom = new Map<string, WaterPoint[]>()
    for (const point of site.water)
      if (WATER_NEEDS[point.fixture][kind])
        byRoom.set(point.room, [...(byRoom.get(point.room) ?? []), point])
    let n = 0
    for (const [room, points] of [...byRoom.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const ordered = chain(riser.at, points)
      let here = riser.at
      let mm = 0
      const path: Point[] = [riser.at]
      for (const point of ordered) {
        mm += span(here, point.at) + RISE
        // Along one wall direction, then the other: how a pipe is laid, not straight across.
        path.push([point.at[0], here[1]], point.at)
        here = point.at
      }
      const length = Math.ceil((mm / 1000) * ALLOWANCE)
      pipe[kind] += length
      n++
      runs.push({ id: `${LETTER[kind]}${n}`, kind, room, points: points.length, length, path })
    }
  }
  return { riser, runs, pipe, supply, drains }
}
