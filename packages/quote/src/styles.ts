import { finishUpdates } from './finishes'
import { inPolygon } from './rooms'
import type { SceneGraphLike, SceneNode } from './types'
import { isTileFinish } from './work-keys'

// A look for the whole home in one choice: what the cabinets' fronts, the worktops and the handles
// are finished with, what lies on the floors and what colour the walls are. Only finishes change;
// nothing is moved, and the price list's materials are a separate choice.

export const STYLE_IDS = ['white', 'warm', 'sage', 'dark'] as const
export type StyleId = (typeof STYLE_IDS)[number]
export type HomeStyle = {
  frontLower: string
  frontUpper: string
  worktop: string
  handle: string
  /** Rooms one lives in, and rooms with water in them. */
  floor: string
  wetFloor: string
  wall: string
}

const ref = (id: string) => `library:${id}`
export const HOME_STYLES: Record<StyleId, HomeStyle> = {
  // White fronts on a pale floor: the look most kitchens are sold in.
  white: {
    frontLower: ref('preset-white'),
    frontUpper: ref('preset-white'),
    worktop: ref('wood-woodfine22'),
    handle: ref('metal-steel'),
    floor: ref('wood-floorplank1'),
    wetFloor: ref('flooring-lightceramic24'),
    wall: ref('preset-softwhite'),
  },
  // Wood below, cream above, brass in the hand.
  warm: {
    frontLower: ref('wood-woodfine1'),
    frontUpper: ref('preset-cream'),
    worktop: ref('preset-softwhite'),
    handle: ref('metal-brass'),
    floor: ref('wood-hungarianparquet10'),
    wetFloor: ref('flooring-ceramic53'),
    wall: ref('preset-cream'),
  },
  // Sage green under a wooden top.
  sage: {
    frontLower: ref('preset-sage'),
    frontUpper: ref('preset-softwhite'),
    worktop: ref('wood-finewood27'),
    handle: ref('metal-bronze'),
    floor: ref('wood-woodparquet121'),
    wetFloor: ref('flooring-terrazzo19'),
    wall: ref('preset-softwhite'),
  },
  // Charcoal and stone on a dark floor.
  dark: {
    frontLower: ref('preset-charcoal'),
    frontUpper: ref('preset-midgrey'),
    worktop: ref('flooring-terrazzo19'),
    handle: ref('metal-black'),
    floor: ref('wood-woodplank48'),
    wetFloor: ref('flooring-darkceramic22'),
    wall: ref('preset-greige'),
  },
}

export type StyleUpdate = { id: string; data: Record<string, unknown> }

/**
 * The edits that give a home this look. A room that is tiled now stays a tiled room, in the look's
 * own tile, and keeps its walls; every other room gets the look's floor and wall colour. A floor
 * laid with a supplier's or the shop's own product is somebody's choice and is left alone.
 */
export function styleUpdates(graph: SceneGraphLike, style: HomeStyle): StyleUpdate[] {
  const byId = new Map<string, Record<string, unknown>>()
  const merge = (id: string, data: Record<string, unknown>) => {
    const before = byId.get(id) ?? {}
    byId.set(id, { ...before, ...data })
  }
  // Each of these edits carries the cabinet's other finishes as they are now. Only what the edit
  // itself changes is taken from it, or the handles' edit would put back the fronts' old colour.
  for (const target of ['frontLower', 'frontUpper', 'worktop', 'handle'] as const)
    for (const update of finishUpdates(graph, target, style[target])) {
      const now = (graph.nodes[update.id]?.slots as Record<string, string> | undefined) ?? {}
      const changed = Object.fromEntries(
        Object.entries(update.data.slots).filter(([slot, finish]) => now[slot] !== finish),
      )
      const so = (byId.get(update.id)?.slots as Record<string, string> | undefined) ?? now
      merge(update.id, { slots: { ...so, ...changed } })
    }
  const nodes = Object.values(graph.nodes)
  const slabs = nodes.filter((node) => node.type === 'slab' && Array.isArray(node.polygon))
  for (const zone of nodes) {
    if (zone.type !== 'zone' || !Array.isArray(zone.polygon)) continue
    const polygon = zone.polygon as [number, number][]
    const middle: [number, number] = [
      polygon.reduce((sum, p) => sum + p[0], 0) / polygon.length,
      polygon.reduce((sum, p) => sum + p[1], 0) / polygon.length,
    ]
    const floor = (zone.floor as { finish?: unknown } | undefined) ?? {}
    const under = slabs.find((slab) => inPolygon(middle, slab.polygon as [number, number][]))
    const laid =
      (typeof floor.finish === 'string' && floor.finish) ||
      (under?.slots as { surface?: string } | undefined)?.surface ||
      null
    if (laid?.startsWith('library:market-')) continue
    const wet = isTileFinish(laid)
    merge(zone.id, {
      floor: { ...floor, finish: wet ? style.wetFloor : style.floor },
      ...(wet ? {} : { wallMaterial: style.wall }),
    })
  }
  return [...byId].map(([id, data]) => ({ id, data }))
}

/** The same home in this look. The scene handed in is not changed. */
export function applyStyle(graph: SceneGraphLike, style: HomeStyle): SceneGraphLike {
  const nodes: Record<string, SceneNode> = { ...graph.nodes }
  for (const { id, data } of styleUpdates(graph, style))
    nodes[id] = { ...nodes[id]!, ...data } as SceneNode
  return { ...graph, nodes }
}
