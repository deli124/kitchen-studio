import { hingesFor } from './takeoff'
import type { DoorLeaf, DrillPanel, Hole, Takeoff } from './types'

/**
 * Holes for 35 mm concealed hinges in the common 45/9.5 pattern with system-32 plates.
 * Door: cup 35×13 mm, its centre 22.5 mm from the hinge edge, two screws 45 mm apart and
 * 9.5 mm further in. Cabinet side: two 5 mm holes 32 mm apart, 37 mm from the front edge.
 */
const CUP = { diameter: 35, depth: 13, fromEdge: 22.5 }
const SCREW = { diameter: 3, depth: 10, half: 22.5, inward: 9.5 }
const PLATE = { diameter: 5, depth: 12, half: 16, fromFront: 37 }
const END = 100

/** Heights of the hinge centres, measured from the bottom of the door. */
export function hingeHeights(doorHeight: number): number[] {
  const count = hingesFor(doorHeight)
  const end = doorHeight < END * 2 + 64 ? Math.max(40, Math.round(doorHeight / 5)) : END
  const step = (doorHeight - end * 2) / (count - 1)
  return Array.from({ length: count }, (_, i) => Math.round(end + step * i))
}

function doorHoles(leaf: DoorLeaf): Hole[] {
  const x = (fromHinge: number) => (leaf.hinge === 'left' ? fromHinge : leaf.width - fromHinge)
  return hingeHeights(leaf.height).flatMap((y) => [
    { x: x(CUP.fromEdge), y, diameter: CUP.diameter, depth: CUP.depth },
    {
      x: x(CUP.fromEdge + SCREW.inward),
      y: y - SCREW.half,
      diameter: SCREW.diameter,
      depth: SCREW.depth,
    },
    {
      x: x(CUP.fromEdge + SCREW.inward),
      y: y + SCREW.half,
      diameter: SCREW.diameter,
      depth: SCREW.depth,
    },
  ])
}

/** Seen from the back of the door and from inside the cabinet, bottom left is 0,0. */
export function drillPanels(takeoff: Takeoff): DrillPanel[] {
  const panels: DrillPanel[] = []
  for (const module of takeoff.modules) {
    const leaves = takeoff.doors.filter((door) => door.moduleId === module.id)
    if (leaves.length === 0) continue
    for (const leaf of leaves) {
      panels.push({
        moduleLabel: module.label,
        kind: 'door',
        hinge: leaf.hinge,
        width: leaf.width,
        height: leaf.height,
        // Cups are drilled from behind, so the picture is mirrored.
        holes: doorHoles({ ...leaf, hinge: leaf.hinge === 'left' ? 'right' : 'left' }),
        overlay: leaf.overlay,
      })
    }
    for (const side of ['left', 'right'] as const) {
      const hung = leaves.filter((leaf) => leaf.hinge === side && leaf.overlay)
      if (hung.length === 0) continue
      // Inside face: for the left side the front edge is on the right of the picture.
      const x = side === 'left' ? module.depth - PLATE.fromFront : PLATE.fromFront
      panels.push({
        moduleLabel: module.label,
        kind: 'side',
        hinge: side,
        width: module.depth,
        height: hung[0]!.sideHeight,
        overlay: true,
        holes: hung.flatMap((leaf) =>
          hingeHeights(leaf.height).flatMap((y) =>
            [-PLATE.half, PLATE.half].map((dy) => ({
              x,
              y: leaf.bottom + y + dy,
              diameter: PLATE.diameter,
              depth: PLATE.depth,
            })),
          ),
        ),
      })
    }
  }
  return panels
}
