/**
 * A host's say in where floor furniture may go while it is placed or moved: a slide onto a nearby
 * wall, a reason the spatial grid does not know about (it cuts into a wall), conflicts it may
 * overlook (curtains hanging behind a sofa), and a report of each
 * verdict so the host can show distances and say why a spot is refused. The placement coordinator
 * asks it on every pointer move; with no advisor set, placement behaves as before.
 */
export type FloorFootprint = {
  itemId: string
  levelId: string
  /** Level-local plan centre and Y turn, as the item node stores them. */
  x: number
  z: number
  rotationY: number
  /** Width and depth in metres, scaled. */
  width: number
  depth: number
}

export type FloorPlacementVerdict = {
  placeable: boolean
  /** Why it was refused: the advisor's own reason, 'overlap' (another piece), or a surface's. */
  reason: string | null
}

export type FloorPlacementAdvisor = {
  /** Plan offset [dx, dz] to apply after the grid and alignment snaps, or null. */
  snap?: (footprint: FloorFootprint) => [number, number] | null
  /** Whether the spatial grid's conflicts with these nodes may be overlooked (soft things on a wall). */
  allow?: (footprint: FloorFootprint, conflictIds: readonly string[]) => boolean
  /** A reason this footprint may not go here, or null. */
  block?: (footprint: FloorFootprint) => string | null
  /** Each verdict while carrying; null once the item is down or the carry is cancelled. */
  report?: (footprint: FloorFootprint | null, verdict: FloorPlacementVerdict | null) => void
}

let current: FloorPlacementAdvisor | null = null

/** Returns the function that removes it again. */
export function setFloorPlacementAdvisor(advisor: FloorPlacementAdvisor): () => void {
  current = advisor
  return () => {
    if (current === advisor) current = null
  }
}

export function getFloorPlacementAdvisor(): FloorPlacementAdvisor | null {
  return current
}
