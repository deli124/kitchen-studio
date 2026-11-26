// How a floor is laid with tiles or boards: where every piece lies, which are cut, and how many
// have to be bought. Plain geometry in millimetres, seen from above; nothing here knows about the
// scene, so it can be tested by itself.

import type { SitePlan } from './site'
import { isTileFinish, type SurfacePrice } from './work-keys'

type Point = [number, number]

export const TILE_PATTERNS = ['straight', 'brick', 'third', 'diagonal'] as const
/** Straight rows; each row half a piece along; a third along; or turned 45°. */
export type TilePattern = (typeof TILE_PATTERNS)[number]
export const TILE_STARTS = ['corner', 'centre'] as const
/** From a whole piece in a corner, or from the middle so the cuts at both walls match. */
export type TileStart = (typeof TILE_STARTS)[number]

export type TilingOptions = {
  /** One piece, along the room's first side and across it. */
  width: number
  height: number
  pattern: TilePattern
  /** The joint between pieces. */
  joint: number
  start: TileStart
}
export const DEFAULT_TILING: TilingOptions = {
  width: 600,
  height: 600,
  pattern: 'straight',
  joint: 2,
  start: 'corner',
}

export type LaidTile = { corners: Point[]; whole: boolean }
export type Tiling = {
  tiles: LaidTile[]
  whole: number
  cut: number
  /**
   * Pieces to buy for this floor: every whole one, and for the cut ones as few as they can be cut
   * from. Two pieces cut straight across the same way come out of one when together they are no
   * longer than it; a piece cut on two sides, or at an angle, takes one for itself.
   */
  pieces: number
}

const areaOf = (points: Point[]) =>
  Math.abs(
    points.reduce((sum, [x, y], i) => {
      const [nx, ny] = points[(i + 1) % points.length]!
      return sum + x * ny - nx * y
    }, 0),
  ) / 2

/** What is left of a convex shape inside a rectangle. */
function clip(shape: Point[], min: Point, max: Point): Point[] {
  const edges: [(p: Point) => boolean, (a: Point, b: Point) => Point][] = [
    [(p) => p[0] >= min[0], (a, b) => cross(a, b, 0, min[0])],
    [(p) => p[0] <= max[0], (a, b) => cross(a, b, 0, max[0])],
    [(p) => p[1] >= min[1], (a, b) => cross(a, b, 1, min[1])],
    [(p) => p[1] <= max[1], (a, b) => cross(a, b, 1, max[1])],
  ]
  let out = shape
  for (const [inside, meet] of edges) {
    const from = out
    out = []
    for (let i = 0; i < from.length; i++) {
      const a = from[i]!
      const b = from[(i + 1) % from.length]!
      if (inside(a)) out.push(a)
      if (inside(a) !== inside(b)) out.push(meet(a, b))
    }
    if (out.length === 0) return []
  }
  return out
}
function cross(a: Point, b: Point, axis: 0 | 1, at: number): Point {
  const other = axis === 0 ? 1 : 0
  const t = (at - a[axis]) / (b[axis] - a[axis])
  const point: Point = [0, 0]
  point[axis] = at
  point[other] = a[other] + (b[other] - a[other]) * t
  return point
}

/** Lays the floor between `min` and `max`. Null when there would be more pieces than can be drawn. */
export function layTiles(min: Point, max: Point, options: TilingOptions): Tiling | null {
  const { width, height, joint, pattern, start } = options
  const roomW = max[0] - min[0]
  const roomD = max[1] - min[1]
  if (!(width >= 10 && height >= 10 && roomW > 0 && roomD > 0)) return null
  const px = width + joint
  const py = height + joint
  if ((roomW * roomD) / (px * py) > 6000) return null
  const turned = pattern === 'diagonal'
  // Where the first piece's corner is: in the room's corner, or set out from the middle. From the
  // middle either a piece or a joint is centred, whichever leaves the wider cut at the walls.
  const centred = (room: number, size: number, pitch: number) => {
    const edge = (cut: number) => (cut < 1 ? pitch : cut)
    const onPiece = ((((room - size) / 2) % pitch) + pitch) % pitch
    const onJoint = (((room / 2) % pitch) + pitch) % pitch
    return edge(onJoint) >= edge(onPiece) ? room / 2 : (room - size) / 2
  }
  const origin: Point =
    start === 'corner'
      ? [min[0], min[1]]
      : turned
        ? [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2 - ((width + height) * Math.SQRT1_2) / 2]
        : [min[0] + centred(roomW, width, px), min[1] + centred(roomD, height, py)]
  const shift = (row: number) =>
    pattern === 'brick'
      ? (((row % 2) + 2) % 2) * (px / 2)
      : pattern === 'third'
        ? (((row % 3) + 3) % 3) * (px / 3)
        : 0
  // A piece by its column and row: its four corners on the floor.
  const piece = (col: number, row: number): Point[] => {
    const x = col * px + (turned ? 0 : shift(row))
    const y = row * py
    const local: Point[] = [
      [x, y],
      [x + width, y],
      [x + width, y + height],
      [x, y + height],
    ]
    return local.map(
      ([lx, ly]): Point =>
        turned
          ? [origin[0] + (lx - ly) * Math.SQRT1_2, origin[1] + (lx + ly) * Math.SQRT1_2]
          : [origin[0] + lx, origin[1] + ly],
    )
  }
  const reach = Math.ceil((roomW + roomD) / Math.min(px, py)) + 3
  const full = width * height
  const tiles: LaidTile[] = []
  /** Lengths of the pieces cut straight across, by the side they are cut along. */
  const strips: { along: number[]; across: number[] } = { along: [], across: [] }
  let alone = 0
  for (let row = -reach; row <= reach; row++)
    for (let col = -reach; col <= reach; col++) {
      const corners = piece(col, row)
      if (
        corners.every((p) => p[0] <= min[0]) ||
        corners.every((p) => p[0] >= max[0]) ||
        corners.every((p) => p[1] <= min[1]) ||
        corners.every((p) => p[1] >= max[1])
      )
        continue
      const kept = clip(corners, min, max)
      const area = kept.length < 3 ? 0 : areaOf(kept)
      // A sliver thinner than the joint is grout, not a piece.
      if (area < Math.max(width, height) * Math.max(1, joint)) continue
      const whole = area > full - 1
      tiles.push({ corners: whole ? corners : kept, whole })
      if (whole) continue
      if (turned) {
        alone++
        continue
      }
      const w = Math.max(...kept.map((p) => p[0])) - Math.min(...kept.map((p) => p[0]))
      const h = Math.max(...kept.map((p) => p[1])) - Math.min(...kept.map((p) => p[1]))
      if (h > height - 1) strips.along.push(w)
      else if (w > width - 1) strips.across.push(h)
      else alone++
    }
  const whole = tiles.filter((tile) => tile.whole).length
  return {
    tiles,
    whole,
    cut: tiles.length - whole,
    pieces: whole + alone + pairs(strips.along, width) + pairs(strips.across, height),
  }
}

/** How many pieces these strips can be cut from: two to a piece where both fit in its length. */
function pairs(lengths: number[], full: number): number {
  const left = [...lengths].sort((a, b) => b - a)
  let count = 0
  while (left.length > 0) {
    const first = left.shift()!
    count++
    const mate = left.findIndex((other) => first + other <= full + 0.5)
    if (mate >= 0) left.splice(mate, 1)
  }
  return count
}

/** One room's floor as it is laid: with what, in pieces of what size, and how. */
export type RoomTiling = {
  /** The room's place in the site plan's rooms. */
  room: number
  name: string
  ref: string
  /** The product's own name, when the floor is laid with one that has a size of its own. */
  product: string | null
  width: number
  height: number
  tiling: Tiling
}

/**
 * The floors that are laid piece by piece: with a supplier's or the shop's own tile or board, in
 * its own size, or with one of the app's tiles in the size the project names. A floor of anything
 * else, and one of pieces too small to draw, is left out.
 */
export function floorTilings(
  site: SitePlan,
  options: TilingOptions,
  prices: readonly SurfacePrice[] = [],
): RoomTiling[] {
  return site.rooms.flatMap((room, index): RoomTiling[] => {
    const ref = room.floorFinish
    if (!ref) return []
    const product = prices.find((price) => price.ref === ref)
    if (!product && !isTileFinish(ref)) return []
    const width = product?.width ?? options.width
    const height = product?.height ?? options.height
    const tiling = layTiles(room.min, room.max, { ...options, width, height })
    return tiling
      ? [
          {
            room: index,
            name: room.name,
            ref,
            product: product?.name ?? null,
            width,
            height,
            tiling,
          },
        ]
      : []
  })
}
