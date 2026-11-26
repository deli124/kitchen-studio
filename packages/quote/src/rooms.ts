import type { PriceBook, ProjectOptions } from './price-book'
import { buildQuote, type Quote } from './quote'
import type { SceneGraphLike, SceneNode } from './types'

type Point = [number, number]

export function inPolygon([x, z]: Point, polygon: Point[]): boolean {
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[i]!
    const [bx, bz] = polygon[j]!
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside
  }
  return inside
}

/** Where a cabinet stands in the plan: its parents only move and turn it. */
export function planPosition(nodes: SceneGraphLike['nodes'], node: SceneNode): Point {
  let x = 0
  let z = 0
  for (
    let n: SceneNode | undefined = node;
    n && (n.type === 'cabinet' || n.type === 'cabinet-module');
    n = n.parentId ? nodes[n.parentId] : undefined
  ) {
    const angle = Number(n.rotation ?? 0)
    const [px = 0, , pz = 0] = (n.position as number[] | undefined) ?? []
    ;[x, z] = [
      x * Math.cos(angle) + z * Math.sin(angle) + px,
      -x * Math.sin(angle) + z * Math.cos(angle) + pz,
    ]
  }
  return [x, z]
}

/** Which room each cabinet is in, by the room's name in the project. Two rooms of one name are told apart by number. */
/**
 * The rooms of a scene, in the order everything that numbers rooms goes by. One that is hidden, or
 * has no outline to be inside of, is not a room to anybody.
 */
export const roomZones = (graph: SceneGraphLike): SceneNode[] =>
  Object.values(graph.nodes).filter(
    (n) => n.type === 'zone' && n.visible !== false && Array.isArray(n.polygon),
  )

export function roomsOf(graph: SceneGraphLike): {
  /** The zones' ids, in the order of `names`. */
  ids: string[]
  names: string[]
  byModule: Map<string, number>
} {
  const zones = roomZones(graph)
  const seen = new Map<string, number>()
  const total = new Map<string, number>()
  for (const zone of zones) total.set(String(zone.name), (total.get(String(zone.name)) ?? 0) + 1)
  const names = zones.map((zone) => {
    const name = String(zone.name)
    const n = (seen.get(name) ?? 0) + 1
    seen.set(name, n)
    return total.get(name)! > 1 ? `${name} ${n}` : name
  })
  const byModule = new Map<string, number>()
  for (const node of Object.values(graph.nodes)) {
    if (node.type !== 'cabinet-module') continue
    const at = planPosition(graph.nodes, node)
    const index = zones.findIndex((zone) => inPolygon(at, zone.polygon as Point[]))
    if (index >= 0) byModule.set(node.id, index)
  }
  return { ids: zones.map((zone) => zone.id), names, byModule }
}

export type RoomShare = { name: string; cabinets: number; total: number }

/**
 * What each room comes to. Boards are bought for the whole home, so a room's part is its own quote
 * scaled to the total; the parts always add up to it. Empty when there is only one room to show.
 */
export function roomShares(
  graph: SceneGraphLike,
  quote: Quote,
  book: PriceBook,
  options: ProjectOptions,
): RoomShare[] {
  const { names, byModule } = roomsOf(graph)
  const used = [...new Set(byModule.values())].sort((a, b) => a - b)
  if (used.length < 2) return []
  const parts = used.map((index) => {
    const nodes: Record<string, SceneNode> = {}
    for (const [id, node] of Object.entries(graph.nodes)) {
      if (node.type === 'cabinet-module' && byModule.get(id) !== index) continue
      if (node.type === 'cabinet' && !hasModuleIn(graph, id, byModule, index)) continue
      nodes[id] = node
    }
    const own = buildQuote({ nodes }, book, { ...options, delivery: false })
    return {
      name: names[index]!,
      cabinets: own.takeoff.modules.filter((m) => m.hasCarcass).length,
      weight: own.subtotal,
    }
  })
  const weight = parts.reduce((sum, part) => sum + part.weight, 0)
  if (weight <= 0) return []
  let left = quote.total
  return parts.map((part, i) => {
    const total = i === parts.length - 1 ? left : Math.round((quote.total * part.weight) / weight)
    left -= total
    return { name: part.name, cabinets: part.cabinets, total }
  })
}

function hasModuleIn(
  graph: SceneGraphLike,
  runId: string,
  byModule: Map<string, number>,
  index: number,
): boolean {
  return Object.values(graph.nodes).some(
    (n) => n.type === 'cabinet-module' && n.parentId === runId && byModule.get(n.id) === index,
  )
}
