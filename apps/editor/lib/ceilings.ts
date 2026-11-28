import {
  COVE_TAG,
  type Cove,
  type CoveTag,
  clampCove,
  covePieces,
  coveTag,
} from '@kitchen/quote/ceiling-cove'
import {
  type AnyNode,
  type AnyNodeId,
  BlockNode,
  type CeilingNode,
  resolveCeilingHeight,
  type ZoneNode,
} from '@pascal-app/core'

// A room's ceiling as the shop finishes it: what it is laid with, and a stepped one with a lit
// cove. The rooms' ceilings are the editor's own (made with the room, rebuilt with its walls); a
// finish is their `surface` slot, which a rebuild keeps. The step is blocks hung under the
// ceiling, tagged with the room they belong to, so they are found again to change or take away.

type Nodes = Record<string, AnyNode>
type Point = [number, number]

export type NodeChanges = {
  create?: { node: AnyNode; parentId?: AnyNodeId }[]
  update?: { id: AnyNodeId; data: Partial<AnyNode> }[]
  delete?: AnyNodeId[]
}

/** The rooms of a level, in the order they were made. */
export const roomsOf = (nodes: Nodes, levelId: string): ZoneNode[] =>
  Object.values(nodes).filter(
    (n): n is ZoneNode => n.type === 'zone' && n.parentId === levelId && n.visible !== false,
  )

function inside(point: Point, ring: Point[]): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!
    const [xj, zj] = ring[j]!
    if (
      zi > point[1] !== zj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - zi)) / (zj - zi) + xi
    )
      hit = !hit
  }
  return hit
}

const centre = (ring: Point[]): Point => [
  ring.reduce((sum, p) => sum + p[0], 0) / ring.length,
  ring.reduce((sum, p) => sum + p[1], 0) / ring.length,
]

/** The room a point of the floor plan is in, on that level. */
export function roomAt(nodes: Nodes, levelId: string, point: Point): ZoneNode | null {
  return roomsOf(nodes, levelId).find((zone) => inside(point, zone.polygon as Point[])) ?? null
}

/**
 * The ceilings over a room: the ones the editor made for it, else any whose outline holds the
 * room's middle (a ceiling drawn by hand).
 */
export function ceilingsOf(nodes: Nodes, zone: ZoneNode): CeilingNode[] {
  const ceilings = Object.values(nodes).filter(
    (n): n is CeilingNode => n.type === 'ceiling' && n.parentId === zone.parentId,
  )
  const own = ceilings.filter((c) => c.zoneId === zone.id)
  if (own.length) return own
  const middle = centre(zone.polygon as Point[])
  return ceilings.filter((c) => inside(middle, c.polygon as Point[]))
}

/** The cove parts that belong to a room. */
const coveParts = (nodes: Nodes, zoneId: string) =>
  Object.values(nodes).filter((n) => coveTag(n)?.zoneId === zoneId)

/** The step a room's ceiling has, or null. */
export function coveOf(nodes: Nodes, zoneId: string): Cove | null {
  for (const node of coveParts(nodes, zoneId)) {
    const tag = coveTag(node)
    if (tag) return { drop: tag.drop, width: tag.width, light: tag.light }
  }
  return null
}

/** What a room's ceiling is laid with, as a material ref; null when nothing was chosen. */
export function ceilingFinishOf(nodes: Nodes, zone: ZoneNode): string | null {
  for (const ceiling of ceilingsOf(nodes, zone)) {
    const ref = ceiling.slots?.surface ?? ceiling.materialPreset
    if (typeof ref === 'string' && ref) return ref
  }
  return null
}

/**
 * The band is gypsum board, painted as the ceiling is: a stretch film is pulled inside the band,
 * so then the band is plain painted board.
 */
const bandFinish = (ceilingRef: string | null) =>
  !ceilingRef || /stretch/.test(ceilingRef) ? 'library:ks-gypsum-board' : ceilingRef

const LED = 'library:ks-led-strip'

/** Lays a finish on the ceilings of these rooms, and on the band of any stepped one. */
export function laidCeilings(nodes: Nodes, zones: ZoneNode[], ref: string): NodeChanges {
  const update: NonNullable<NodeChanges['update']> = []
  for (const zone of zones) {
    for (const ceiling of ceilingsOf(nodes, zone))
      update.push({
        id: ceiling.id as AnyNodeId,
        data: { slots: { ...ceiling.slots, surface: ref } } as Partial<AnyNode>,
      })
    for (const part of coveParts(nodes, zone.id)) {
      if (coveTag(part)?.part === 'strip') continue
      const block = part as BlockNode
      update.push({
        id: block.id as AnyNodeId,
        data: { slots: { ...block.slots, body: bandFinish(ref) } } as Partial<AnyNode>,
      })
    }
  }
  return { update }
}

export type CoveProblem = 'noCeiling' | 'tooSmall'

/**
 * Gives a room a stepped ceiling made so (or takes it away, for null): what was there goes, and
 * the new one is built under the room's largest ceiling, at that ceiling's height.
 */
export function steppedCeiling(
  nodes: Nodes,
  zone: ZoneNode,
  cove: Cove | null,
): NodeChanges | { problem: CoveProblem } {
  const old = coveParts(nodes, zone.id).map((n) => n.id as AnyNodeId)
  if (!cove) return { delete: old }
  const ceiling = ceilingsOf(nodes, zone)
    .map((c) => ({ c, size: Math.abs(ringArea(c.polygon as Point[])) }))
    .sort((a, b) => b.size - a.size)[0]?.c
  if (!ceiling || (ceiling.polygon?.length ?? 0) < 3) return { problem: 'noCeiling' }
  const made = clampCove(cove)
  const pieces = covePieces(
    ceiling.polygon as Point[],
    resolveCeilingHeight(ceiling, nodes as never),
    made,
  )
  if (!pieces) return { problem: 'tooSmall' }
  const body = bandFinish(ceilingFinishOf(nodes, zone))
  const create = pieces.map((piece) => {
    const tag: CoveTag = { zoneId: zone.id, ...made, part: piece.part }
    return {
      node: BlockNode.parse({
        name: `${zone.name || 'Room'} · ${piece.part}`,
        parentId: zone.parentId,
        position: [0, 0, 0],
        topology: piece.topology,
        slots: { body: piece.part === 'strip' ? LED : body },
        metadata: { [COVE_TAG]: tag },
      }) as AnyNode,
      parentId: zone.parentId as AnyNodeId,
    }
  })
  return { delete: old, create }
}

function ringArea(ring: Point[]): number {
  return (
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length]!
      return sum + p[0] * q[1] - q[0] * p[1]
    }, 0) / 2
  )
}

/**
 * Where to stand to see a room's ceiling: low by one wall, looking up across the room at the
 * ceiling over its far half. In the level's plan coordinates, heights above its floor.
 */
export function lookUpAt(
  nodes: Nodes,
  zone: ZoneNode,
): { position: [number, number, number]; target: [number, number, number] } {
  const ring = zone.polygon as Point[]
  const xs = ring.map((p) => p[0])
  const zs = ring.map((p) => p[1])
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2]
  const ceiling = ceilingsOf(nodes, zone)[0]
  const height = ceiling ? resolveCeilingHeight(ceiling, nodes as never) : 2.7
  const alongX = x1 - x0 >= z1 - z0
  const reach = (alongX ? x1 - x0 : z1 - z0) / 2
  const step = (k: number): Point => (alongX ? [cx + reach * k, cz] : [cx, cz + reach * k])
  const [px, pz] = step(-0.8)
  const [tx, tz] = step(0.25)
  return { position: [px, 1.0, pz], target: [tx, height, tz] }
}
