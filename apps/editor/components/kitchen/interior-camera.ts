import { inPolygon, isUpper, roomsOf, type SceneGraphLike, type SceneNode } from '@kitchen/quote'

export type InteriorView = {
  /** More than one room: seen from above, as a whole. */
  home: boolean
  position: [number, number, number]
  target: [number, number, number]
  /** Good places to stand, the best one first; `position` is the first of them. */
  spots: [number, number, number][]
  /** Where to stand to see the whole room round: as near its middle as the furniture leaves free. */
  middle: [number, number, number]
  room: { minX: number; maxX: number; minZ: number; maxZ: number; height: number }
  /** All rooms together. */
  whole: { minX: number; maxX: number; minZ: number; maxZ: number }
}

type Point = [number, number]

/** Where the strips of light under wall units hang: their middle, turn and length. */
export function ledStrips(
  graph: SceneGraphLike,
): { position: [number, number, number]; angle: number; length: number; depth: number }[] {
  return Object.values(graph.nodes)
    .filter(
      (n) =>
        n.type === 'cabinet-module' &&
        isUpper(graph.nodes, n) &&
        (n.metadata as { accessories?: string[] } | null)?.accessories?.includes('ledLight'),
    )
    .map((node) => {
      let y = 0
      let angle = 0
      for (
        let n: SceneNode | undefined = node;
        n && (n.type === 'cabinet' || n.type === 'cabinet-module');
        n = n.parentId ? graph.nodes[n.parentId] : undefined
      ) {
        y += (n.position as number[] | undefined)?.[1] ?? 0
        angle += Number(n.rotation ?? 0)
      }
      const [x, z] = toWorld(graph.nodes, node, [0, 0])
      return {
        position: [x, y - 0.01, z],
        angle,
        length: Number(node.width ?? 0.6) * 0.9,
        depth: Number(node.depth ?? 0.32),
      }
    })
}

/** World x/z of a point given in a node's own frame (cabinet parents only move and turn in plan). */
function toWorld(nodes: SceneGraphLike['nodes'], node: SceneNode, local: Point): Point {
  let [x, z] = local
  for (let n: SceneNode | undefined = node; n; n = n.parentId ? nodes[n.parentId] : undefined) {
    if (n.type !== 'cabinet' && n.type !== 'cabinet-module') break
    const angle = Number(n.rotation ?? 0)
    const p = (n.position as number[] | undefined) ?? [0, 0, 0]
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    ;[x, z] = [x * cos + z * sin + p[0]!, -x * sin + z * cos + p[2]!]
  }
  return [x, z]
}

/** Half of the picture's horizontal field of view (62° vertical at 16:9), a little inside the edge. */
const HALF_VIEW = 0.75

const MAX_SPOTS = 4

type Corners = [Point, Point, Point, Point]

function footprint(nodes: SceneGraphLike['nodes'], node: SceneNode): Corners {
  const w = Number(node.width ?? 0.6) / 2
  const d = Number(node.depth ?? 0.6) / 2
  return [
    toWorld(nodes, node, [-w, -d]),
    toWorld(nodes, node, [w, -d]),
    toWorld(nodes, node, [w, d]),
    toWorld(nodes, node, [-w, d]),
  ]
}

function middle(corners: Corners): Point {
  return [(corners[0][0] + corners[2][0]) / 2, (corners[0][1] + corners[2][1]) / 2]
}

function distanceToBox(p: Point, corners: Corners): number {
  const xs = corners.map((c) => c[0])
  const zs = corners.map((c) => c[1])
  return Math.hypot(
    Math.max(Math.min(...xs) - p[0], 0, p[0] - Math.max(...xs)),
    Math.max(Math.min(...zs) - p[1], 0, p[1] - Math.max(...zs)),
  )
}

function crosses(a: Point, b: Point, corners: Corners): boolean {
  const side = (p: Point, q: Point, r: Point) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  return corners.some((c, i) => {
    const d = corners[(i + 1) % 4]!
    return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
  })
}

/** A raised view over the near walls, for opening a project. */
export function overviewPose(view: InteriorView): {
  bounds: { min: [number, number, number]; max: [number, number, number] }
  pose: { position: [number, number, number]; target: [number, number, number] }
} {
  const { room, position, target } = view
  if (view.home) {
    const { whole } = view
    const w = whole.maxX - whole.minX
    const d = whole.maxZ - whole.minZ
    const x = (whole.minX + whole.maxX) / 2
    const z = (whole.minZ + whole.maxZ) / 2
    const reach = Math.max(w, d * 1.25) * 1.12
    return {
      bounds: { min: [whole.minX, 0, whole.minZ], max: [whole.maxX, room.height, whole.maxZ] },
      pose: {
        position: [x + reach * 0.12, room.height + reach * 0.78, z + reach * 0.74],
        target: [x, 0.4, z + d * 0.04],
      },
    }
  }
  const dx = position[0] - target[0]
  const dz = position[2] - target[2]
  const length = Math.hypot(dx, dz) || 1
  const reach = Math.max(room.maxX - room.minX, room.maxZ - room.minZ) * 1.15 + 1.4
  return {
    bounds: { min: [room.minX, 0, room.minZ], max: [room.maxX, room.height, room.maxZ] },
    pose: {
      position: [
        target[0] + (dx / length) * reach,
        room.height + 0.7,
        target[2] + (dz / length) * reach,
      ],
      target: [
        (target[0] + (room.minX + room.maxX) / 2) / 2,
        0.9,
        (target[2] + (room.minZ + room.maxZ) / 2) / 2,
      ],
    },
  }
}

/** The rooms a picture can be taken in, the one with the most cabinets first. */
export function roomChoices(graph: SceneGraphLike): { index: number; name: string }[] {
  const { names, byModule } = roomsOf(graph)
  const count = (index: number) => [...byModule.values()].filter((i) => i === index).length
  return names
    .map((name, index) => ({ index, name }))
    .sort((a, b) => count(b.index) - count(a.index))
}

function itemFootprint(node: SceneNode): Corners {
  const [w, , d] = ((node.asset as { dimensions?: number[] } | undefined)?.dimensions ?? [
    0, 0, 0,
  ]) as [number, number, number]
  const [x, , z] = node.position as [number, number, number]
  const turn = Number((node.rotation as number[] | undefined)?.[1] ?? 0)
  const at = (lx: number, lz: number): Point => [
    x + lx * Math.cos(turn) + lz * Math.sin(turn),
    z - lx * Math.sin(turn) + lz * Math.cos(turn),
  ]
  return [at(-w / 2, -d / 2), at(w / 2, -d / 2), at(w / 2, d / 2), at(-w / 2, d / 2)]
}

/**
 * Stands by a wall where most furniture is in view and nothing tall is in the way, at eye height. In
 * a home that is one room: the given one, or the one with the most cabinets.
 */
export function interiorView(graph: SceneGraphLike, roomIndex?: number): InteriorView | null {
  const rooms = roomChoices(graph)
  const home = rooms.length > 1
  const index = roomIndex ?? rooms[0]?.index
  const zone = home
    ? Object.values(graph.nodes).filter((n) => n.type === 'zone' && n.visible !== false)[index ?? 0]
    : undefined
  const within = (point: Point) => !zone || inPolygon(point, zone.polygon as Point[])
  const everything = Object.values(graph.nodes)
  const all = zone
    ? everything.filter((n) =>
        n.type === 'cabinet-module'
          ? within(toWorld(graph.nodes, n, [0, 0]))
          : n.type === 'zone'
            ? n.id === zone.id
            : n.type === 'slab'
              ? false
              : n.type === 'item'
                ? within([(n.position as number[])[0]!, (n.position as number[])[2]!])
                : true,
      )
    : everything
  // What lies on the floor or hangs on the wall is nothing to bump into.
  const items = all.filter(
    (n) =>
      n.type === 'item' &&
      Number((n.asset as { dimensions?: number[] } | undefined)?.dimensions?.[1] ?? 0) > 0.3 &&
      Math.min(...(n.asset as { dimensions: number[] }).dimensions.filter((_, i) => i !== 1)) >
        0.15,
  )
  const cabinets = [
    ...all.filter((n) => n.type === 'cabinet-module').map((n) => toWorld(graph.nodes, n, [0, 0])),
    ...(home
      ? items.map((n): Point => [(n.position as number[])[0]!, (n.position as number[])[2]!])
      : []),
  ]
  if (cabinets.length === 0) return null
  const outline = all
    .filter((n) => n.type === 'zone' || n.type === 'slab')
    .flatMap((n) => (n.polygon as Point[] | undefined) ?? [])
  const points =
    outline.length >= 3
      ? outline
      : all.filter((n) => n.type === 'wall').flatMap((n) => [n.start as Point, n.end as Point])
  if (points.length < 3) return null
  const xs = points.map((p) => p[0])
  const zs = points.map((p) => p[1])
  const room = {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minZ: Math.min(...zs),
    maxZ: Math.max(...zs),
    height: Number(all.find((n) => n.type === 'level')?.height ?? 2.7),
  }
  const zones = everything
    .filter((n) => n.type === 'zone' && n.visible !== false)
    .flatMap((n) => n.polygon as Point[])
  const extent = zones.length >= 3 ? zones : points
  const whole = {
    minX: Math.min(...extent.map((p) => p[0])),
    maxX: Math.max(...extent.map((p) => p[0])),
    minZ: Math.min(...extent.map((p) => p[1])),
    maxZ: Math.max(...extent.map((p) => p[1])),
  }
  const center: Point = [
    cabinets.reduce((s, p) => s + p[0], 0) / cabinets.length,
    cabinets.reduce((s, p) => s + p[1], 0) / cabinets.length,
  ]
  const boxes = [
    ...all
      .filter((n) => n.type === 'cabinet-module')
      .map((n) => ({ node: n, corners: footprint(graph.nodes, n) })),
    ...items.map((n) => ({ node: n, corners: itemFootprint(n) })),
  ]
  // Wall units hang right at eye height, so they hide what is behind them as a tall unit does.
  const blockers = boxes.filter(
    ({ node }) => Number(node.carcassHeight ?? 0) > 1.4 || isUpper(graph.nodes, node),
  )
  const inset = 0.3
  const along = (a: number, b: number) => [
    a + inset,
    (a * 3 + b) / 4,
    (a + b) / 2,
    (a + b * 3) / 4,
    b - inset,
  ]
  const spots: Point[] = [
    ...along(room.minX, room.maxX).flatMap((x): Point[] => [
      [x, room.minZ + inset],
      [x, room.maxZ - inset],
    ]),
    ...along(room.minZ, room.maxZ).flatMap((z): Point[] => [
      [room.minX + inset, z],
      [room.maxX - inset, z],
    ]),
  ]
  const score = (spot: Point) => {
    // Never inside or pressed against furniture.
    const clear = Math.min(...boxes.map(({ corners }) => distanceToBox(spot, corners)))
    if (clear < 0.35) return -100 + clear
    const forward = Math.atan2(center[0] - spot[0], center[1] - spot[1])
    const seen = boxes.filter(({ node, corners }) => {
      const at = middle(corners)
      const angle = Math.atan2(at[0] - spot[0], at[1] - spot[1]) - forward
      if (Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) > HALF_VIEW) return false
      return !blockers.some((b) => b.node !== node && crosses(spot, at, b.corners))
    }).length
    const inFace = blockers.some(({ corners }) => {
      const at = middle(corners)
      const angle = Math.atan2(at[0] - spot[0], at[1] - spot[1]) - forward
      return (
        distanceToBox(spot, corners) < 1.1 &&
        Math.abs(Math.atan2(Math.sin(angle), Math.cos(angle))) < HALF_VIEW + 0.35
      )
    })
    return (
      (inFace ? -0.5 : 0) +
      seen / boxes.length +
      0.06 * Math.hypot(center[0] - spot[0], center[1] - spot[1])
    )
  }
  const ranked = spots
    .map((spot) => ({ spot, score: score(spot) }))
    .sort((a, b) => b.score - a.score || spots.indexOf(a.spot) - spots.indexOf(b.spot))
  const picked: Point[] = []
  for (const { spot, score: value } of ranked)
    if (
      picked.length === 0 ||
      (picked.length < MAX_SPOTS &&
        value > 0.2 &&
        picked.every((p) => Math.hypot(p[0] - spot[0], p[1] - spot[1]) > 1))
    )
      picked.push(spot)
  const standing = picked.map(([x, z]): [number, number, number] => [
    x,
    Math.min(1.6, room.height - 0.4),
    z,
  ])
  // For a full turn: the free place nearest the middle, well clear of furniture and walls.
  const heart: Point = [(room.minX + room.maxX) / 2, (room.minZ + room.maxZ) / 2]
  let free: Point = heart
  let nearest = Number.POSITIVE_INFINITY
  for (const clearance of [0.5, 0.3, 0.12]) {
    for (let x = room.minX + 0.5; x <= room.maxX - 0.5; x += 0.2)
      for (let z = room.minZ + 0.5; z <= room.maxZ - 0.5; z += 0.2) {
        const at: Point = [x, z]
        if (!within(at)) continue
        if (boxes.some(({ corners }) => distanceToBox(at, corners) < clearance)) continue
        const far = Math.hypot(x - heart[0], z - heart[1])
        if (far < nearest) {
          nearest = far
          free = at
        }
      }
    if (nearest < Number.POSITIVE_INFINITY) break
  }
  return {
    home,
    whole,
    middle: [free[0], Math.min(1.5, room.height - 0.5), free[1]],
    position: standing[0]!,
    spots: standing,
    target: [center[0], 1.05, center[1]],
    room,
  }
}
