// A stepped ceiling with a light cove, the way it is mostly built in Kazakhstan: a band of gypsum
// board hung round the room, its inner edge a step up to the middle of the ceiling, with an LED
// strip on a ledge behind that edge washing the middle with light. Seen from the room the strip is
// hidden; its light is not.
//
// Drawn as plain solids hung from the ceiling, one run along each side of the room, so it shows in
// the editor, in the exported model the pictures are traced from, and on the drawings. Metres, in
// the level's plan coordinates (x, z), heights above the level's floor.

type Point = [number, number]

export type Cove = {
  /** How far the band hangs below the ceiling. */
  drop: number
  /** How wide the band is, from the wall in. */
  width: number
  /** An LED strip in the cove. */
  light: boolean
}

export const DEFAULT_COVE: Cove = { drop: 0.1, width: 0.4, light: true }
export const COVE_LIMITS = { drop: [0.08, 0.4], width: [0.2, 1.2] } as const

/** The ledge the strip lies on: how far it reaches in past the band's edge, and how high it is. */
export const COVE_LEDGE = { reach: 0.08, height: 0.05 }
/** The strip itself, against the band's edge. */
const STRIP = { width: 0.02, height: 0.008 }

/** What a cove's parts carry, so the app finds them again: one cove per room. */
export type CoveTag = Cove & { zoneId: string; part: CovePart }
export type CovePart = 'band' | 'ledge' | 'strip'

export const COVE_TAG = 'ksCove'

/** The tag of a node that is part of a cove, if it is one. */
export function coveTag(node: { type?: unknown; metadata?: unknown }): CoveTag | null {
  if (node.type !== 'block') return null
  const tag = (node.metadata as Record<string, unknown> | null | undefined)?.[COVE_TAG]
  if (!tag || typeof tag !== 'object') return null
  const t = tag as Partial<CoveTag>
  if (typeof t.zoneId !== 'string' || typeof t.drop !== 'number' || typeof t.width !== 'number')
    return null
  return {
    zoneId: t.zoneId,
    drop: t.drop,
    width: t.width,
    light: t.light !== false,
    part: t.part === 'ledge' || t.part === 'strip' ? t.part : 'band',
  }
}

export const clampCove = (cove: Cove): Cove => ({
  drop: Math.min(COVE_LIMITS.drop[1], Math.max(COVE_LIMITS.drop[0], cove.drop)),
  width: Math.min(COVE_LIMITS.width[1], Math.max(COVE_LIMITS.width[0], cove.width)),
  light: cove.light,
})

type Vertex = { id: string; position: [number, number, number] }
export type CoveTopology = {
  vertices: Vertex[]
  edges: { id: string; vertexIds: [string, string] }[]
  faces: { id: string; vertexIds: string[]; materialSlot: string }[]
}

export type CovePiece = { part: CovePart; side: number; topology: CoveTopology }

const area2 = (ring: Point[]) =>
  ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length]!
    return sum + p[0] * q[1] - q[0] * p[1]
  }, 0)

/** Without repeated corners or corners on a straight line. */
function clean(polygon: Point[]): Point[] {
  const ring = polygon.filter((p, i) => {
    const q = polygon[(i + 1) % polygon.length]!
    return Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-4
  })
  return ring.filter((p, i) => {
    const a = ring[(i - 1 + ring.length) % ring.length]!
    const b = ring[(i + 1) % ring.length]!
    const cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])
    return Math.abs(cross) > 1e-6
  })
}

/**
 * The room's outline moved in by `by` on every side, corner for corner (each corner where its two
 * moved sides meet). Null when that turns any side round: the room is too small for it.
 */
export function insetRing(polygon: Point[], by: number): Point[] | null {
  const ring = clean(polygon)
  if (ring.length < 3) return null
  // Inwards is to the left of the way round when the ring turns that way.
  const sense = area2(ring) > 0 ? 1 : -1
  const n = ring.length
  const normals = ring.map((p, i) => {
    const q = ring[(i + 1) % n]!
    const length = Math.hypot(q[0] - p[0], q[1] - p[1])
    return [(-(q[1] - p[1]) / length) * sense, ((q[0] - p[0]) / length) * sense] as Point
  })
  const moved = ring.map((p, i) => {
    const a = normals[(i - 1 + n) % n]!
    const b = normals[i]!
    const k = 1 + a[0] * b[0] + a[1] * b[1]
    if (k < 1e-3) return null
    return [p[0] + (by * (a[0] + b[0])) / k, p[1] + (by * (a[1] + b[1])) / k] as Point
  })
  if (moved.some((p) => !p)) return null
  const out = moved as Point[]
  for (let i = 0; i < n; i++) {
    const p = ring[i]!
    const q = ring[(i + 1) % n]!
    const a = out[i]!
    const b = out[(i + 1) % n]!
    const along = (b[0] - a[0]) * (q[0] - p[0]) + (b[1] - a[1]) * (q[1] - p[1])
    if (along <= 1e-6) return null
  }
  return out
}

/** A solid four corners round in plan, from `y0` up to `y1`: as a box is, so it draws as one. */
function prism(corners: Point[], y0: number, y1: number): CoveTopology {
  // A box's floor goes round one way; a quad that goes round the other is turned to match.
  const quad = area2(corners) > 0 ? corners : [...corners].reverse()
  const vertices: Vertex[] = [
    ...quad.map((p, i) => ({
      id: `v${i}`,
      position: [p[0], y0, p[1]] as [number, number, number],
    })),
    ...quad.map((p, i) => ({
      id: `v${i + 4}`,
      position: [p[0], y1, p[1]] as [number, number, number],
    })),
  ]
  const pairs: [string, string][] = [
    ['v0', 'v1'],
    ['v1', 'v2'],
    ['v2', 'v3'],
    ['v3', 'v0'],
    ['v4', 'v5'],
    ['v5', 'v6'],
    ['v6', 'v7'],
    ['v7', 'v4'],
    ['v0', 'v4'],
    ['v1', 'v5'],
    ['v2', 'v6'],
    ['v3', 'v7'],
  ]
  const face = (id: string, ...ids: string[]) => ({ id, vertexIds: ids, materialSlot: 'body' })
  return {
    vertices,
    edges: pairs.map((vertexIds, i) => ({ id: `e${i}`, vertexIds })),
    faces: [
      face('f-bottom', 'v0', 'v1', 'v2', 'v3'),
      face('f-top', 'v4', 'v7', 'v6', 'v5'),
      face('f-front', 'v0', 'v4', 'v5', 'v1'),
      face('f-right', 'v1', 'v5', 'v6', 'v2'),
      face('f-back', 'v2', 'v6', 'v7', 'v3'),
      face('f-left', 'v3', 'v7', 'v4', 'v0'),
    ],
  }
}

/**
 * The solids of a cove under a ceiling `height` above the floor whose outline is `polygon`: for
 * each side the band, the ledge along its edge, and (with the light on) the strip on the ledge.
 * Null when the room is too small for a band that wide.
 */
export function covePieces(polygon: Point[], height: number, cove: Cove): CovePiece[] | null {
  const { drop, width, light } = clampCove(cove)
  const ring = clean(polygon)
  const edge = insetRing(ring, width)
  const ledge = insetRing(ring, width + COVE_LEDGE.reach)
  const stripIn = insetRing(ring, width + STRIP.width)
  if (!edge || !ledge || !stripIn) return null
  // The middle left must still be a ceiling: at least as wide as the band on each side.
  if (!insetRing(ring, width * 2 + COVE_LEDGE.reach)) return null
  const bottom = height - drop
  const ledgeTop = bottom + COVE_LEDGE.height
  const pieces: CovePiece[] = []
  const n = ring.length
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    pieces.push({
      part: 'band',
      side: i,
      topology: prism([ring[i]!, ring[j]!, edge[j]!, edge[i]!], bottom, height),
    })
    pieces.push({
      part: 'ledge',
      side: i,
      topology: prism([edge[i]!, edge[j]!, ledge[j]!, ledge[i]!], bottom, ledgeTop),
    })
    if (light)
      pieces.push({
        part: 'strip',
        side: i,
        topology: prism(
          [edge[i]!, edge[j]!, stripIn[j]!, stripIn[i]!],
          ledgeTop,
          ledgeTop + STRIP.height,
        ),
      })
  }
  return pieces
}

/** How long the strip is: round the band's inner edge. */
export function coveLength(polygon: Point[], width: number): number {
  const edge = insetRing(polygon, width)
  if (!edge) return 0
  return edge.reduce((sum, p, i) => {
    const q = edge[(i + 1) % edge.length]!
    return sum + Math.hypot(q[0] - p[0], q[1] - p[1])
  }, 0)
}

/**
 * Where a cove's strips are, for a traced picture to light: the middle of each run, the way it
 * runs, which way is in towards the room, its length, and the ceiling's height over it. The strip's
 * light goes up and in, over the ledge, onto the middle of the ceiling.
 */
export function coveStrips(
  nodes: Record<string, { type?: unknown; metadata?: unknown; topology?: unknown }>,
): {
  position: [number, number, number]
  along: Point
  inward: Point
  length: number
  ceiling: number
}[] {
  const corners = (node: { topology?: unknown }) =>
    ((node.topology as CoveTopology | undefined)?.vertices ?? []).map((v) => v.position)
  const key = (p: number[]) => `${Math.round(p[0]! * 1000)} ${Math.round(p[2]! * 1000)}`
  // The band's inner corners are the strip's outer ones: that tells the strip's two sides apart.
  const bands = new Map<string, { keys: Set<string>; top: number }>()
  for (const node of Object.values(nodes)) {
    const tag = coveTag(node)
    if (tag?.part !== 'band') continue
    const band = bands.get(tag.zoneId) ?? { keys: new Set<string>(), top: -Infinity }
    for (const p of corners(node)) {
      band.keys.add(key(p))
      band.top = Math.max(band.top, p[1]!)
    }
    bands.set(tag.zoneId, band)
  }
  const strips: ReturnType<typeof coveStrips> = []
  for (const node of Object.values(nodes)) {
    const tag = coveTag(node)
    if (tag?.part !== 'strip') continue
    const band = bands.get(tag.zoneId)
    const under = corners(node).slice(0, 4)
    if (!band || under.length < 4) continue
    const top = Math.max(...corners(node).map((p) => p[1]!))
    // The underside goes round two corners on one long side, then two on the other.
    const [a, b, c, d] = under as number[][] as [number[], number[], number[], number[]]
    const [outer, inner] =
      band.keys.has(key(a)) && band.keys.has(key(b))
        ? [
            [a, b],
            [d, c],
          ]
        : [
            [d, c],
            [a, b],
          ]
    const along: Point = [outer[1]![0]! - outer[0]![0]!, outer[1]![2]! - outer[0]![2]!]
    const length = Math.hypot(along[0], along[1])
    if (length < 0.05) continue
    const mid = (p: number[], q: number[]): Point => [(p[0]! + q[0]!) / 2, (p[2]! + q[2]!) / 2]
    const o = mid(outer[0]!, outer[1]!)
    const i = mid(inner[0]!, inner[1]!)
    const across = Math.hypot(i[0] - o[0], i[1] - o[1]) || 1
    strips.push({
      position: [(o[0] + i[0]) / 2, top, (o[1] + i[1]) / 2],
      along: [along[0] / length, along[1] / length],
      inward: [(i[0] - o[0]) / across, (i[1] - o[1]) / across],
      length,
      ceiling: band.top,
    })
  }
  return strips
}
