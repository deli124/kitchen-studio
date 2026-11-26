import { z } from 'zod'
import type { SceneGraphLike } from './types'

// Kept free of the drawing and pricing code: the customer's page and the server's routes use it.
// What a walk through the rooms needs besides the pictures: where the rooms and the doors are, so
// each picture knows which doorway leads to which room and a small map can show where one stands.

const metres = z.number().finite().min(-500).max(500)
const point = z.tuple([metres, metres])

export const TourPlanSchema = z
  .object({
    /** Room outlines, x and z in metres. */
    rooms: z
      .array(z.object({ name: z.string().max(80), polygon: z.array(point).min(3).max(60) }))
      .max(40),
    /** The middle of every doorway. */
    doors: z.array(point).max(80),
  })
  .strict()
export type TourPlan = z.infer<typeof TourPlanSchema>

/** One full turn of a room: which room, where it was taken, and which way its middle looks. */
export const TourSceneSchema = z
  .object({
    name: z.string().trim().max(80),
    x: metres,
    z: metres,
    /** The camera's turn about the vertical when the picture was taken, in radians. */
    heading: z.number().finite().min(-100).max(100),
  })
  .strict()
export type TourScene = z.infer<typeof TourSceneSchema>

const cm = (value: number) => Math.round(value * 100) / 100

export function tourPlan(graph: SceneGraphLike): TourPlan {
  // The same rooms, in the same order, as `roomZones` gives; written out here to keep this file
  // free of the pricing code that one lives beside.
  const zones = Object.values(graph.nodes).filter(
    (n) => n.type === 'zone' && n.visible !== false && Array.isArray(n.polygon),
  )
  // Two rooms of one name are told apart by a number, as everywhere else they are listed.
  const total = new Map<string, number>()
  for (const zone of zones) total.set(String(zone.name), (total.get(String(zone.name)) ?? 0) + 1)
  const seen = new Map<string, number>()
  const rooms = zones
    .map((zone) => {
      const name = String(zone.name)
      const n = (seen.get(name) ?? 0) + 1
      seen.set(name, n)
      return {
        name: (total.get(name)! > 1 ? `${name} ${n}` : name).slice(0, 80),
        polygon: ((zone.polygon as [number, number][] | undefined) ?? []).map(
          ([x, z]): [number, number] => [cm(x), cm(z)],
        ),
      }
    })
    .filter((room) => room.polygon.length >= 3 && room.polygon.length <= 60)
    .slice(0, 40)
  const doors = Object.values(graph.nodes)
    .flatMap((node): [number, number][] => {
      const wall = node.parentId ? graph.nodes[node.parentId] : undefined
      if (node.type !== 'door' || wall?.type !== 'wall') return []
      const [ax, az] = wall.start as [number, number]
      const [bx, bz] = wall.end as [number, number]
      const length = Math.hypot(bx - ax, bz - az) || 1
      const along = Number((node.position as number[] | undefined)?.[0] ?? 0)
      return [[cm(ax + ((bx - ax) / length) * along), cm(az + ((bz - az) / length) * along)]]
    })
    .slice(0, 80)
  return { rooms, doors }
}

const inside = (at: [number, number], polygon: [number, number][]) => {
  let within = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i]!
    const [xj, zj] = polygon[j]!
    if (zi > at[1] !== zj > at[1] && at[0] < ((xj - xi) * (at[1] - zi)) / (zj - zi) + xi)
      within = !within
  }
  return within
}

const toEdge = (at: [number, number], polygon: [number, number][]) => {
  let best = Number.POSITIVE_INFINITY
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, az] = polygon[j]!
    const [bx, bz] = polygon[i]!
    const length = (bx - ax) ** 2 + (bz - az) ** 2
    const t =
      length === 0
        ? 0
        : Math.min(1, Math.max(0, ((at[0] - ax) * (bx - ax) + (at[1] - az) * (bz - az)) / length))
    best = Math.min(best, Math.hypot(at[0] - ax - t * (bx - ax), at[1] - az - t * (bz - az)))
  }
  return best
}

/** The room a point is in, or -1. */
export const roomAt = (tour: TourPlan, at: [number, number]) =>
  tour.rooms.findIndex((room) => inside(at, room.polygon))

/**
 * From one picture, the doorways that lead to the room of another: each door that stands on the
 * edge of both rooms, with the picture it leads to. A door is given once, to the nearest picture
 * beyond it.
 */
export function tourLinks(
  tour: TourPlan,
  scenes: TourScene[],
  from: number,
): { to: number; door: [number, number] }[] {
  const here = scenes[from]
  if (!here) return []
  const room = roomAt(tour, [here.x, here.z])
  if (room < 0) return []
  const near = (door: [number, number], index: number) =>
    toEdge(door, tour.rooms[index]!.polygon) < 0.4
  const links: { to: number; door: [number, number] }[] = []
  for (const door of tour.doors) {
    if (!near(door, room)) continue
    let best = -1
    let distance = Number.POSITIVE_INFINITY
    for (const [index, scene] of scenes.entries()) {
      if (index === from) continue
      const other = roomAt(tour, [scene.x, scene.z])
      if (other < 0 || other === room || !near(door, other)) continue
      const far = Math.hypot(scene.x - door[0], scene.z - door[1])
      if (far < distance) {
        distance = far
        best = index
      }
    }
    if (best >= 0) links.push({ to: best, door })
  }
  return links
}
