// The part of a panorama that is plain arithmetic: which way each of the six views looks, and how
// six flat pictures become one picture of every direction. No canvas and no 3D library, so it can
// be tested by itself.

export type Vec3 = [number, number, number]

/** One square view: its pixels (RGBA, top row first) and the three directions that frame it. */
export type PanoramaView = { data: Uint8ClampedArray; right: Vec3; up: Vec3; ahead: Vec3 }

/** How wide each of a panorama's six views is, in degrees: a quarter turn and a margin to mix in. */
export const PANORAMA_VIEW_ANGLE = 100

/** Front, right, back, left, up, down: how far each view is turned and tilted from the first. */
export const PANORAMA_VIEWS: [turn: number, tilt: number][] = [
  [0, 0],
  [-Math.PI / 2, 0],
  [Math.PI, 0],
  [Math.PI / 2, 0],
  [0, Math.PI / 2],
  [0, -Math.PI / 2],
]

/**
 * Where a camera turned `turn` about the vertical and then tilted `tilt` upward has its right, its
 * up and its ahead. The same turn-then-tilt as a three.js camera with rotation order YXZ.
 */
export function viewBasis(turn: number, tilt: number): { right: Vec3; up: Vec3; ahead: Vec3 } {
  const [st, ct] = [Math.sin(turn), Math.cos(turn)]
  const [sp, cp] = [Math.sin(tilt), Math.cos(tilt)]
  return {
    right: [ct, 0, -st],
    up: [sp * st, cp, sp * ct],
    ahead: [-cp * st, sp, -cp * ct],
  }
}

/**
 * Six square views from one spot, each a little over a quarter turn wide (`reach` is the tangent
 * of half that angle), joined into one picture of the whole turn: `width` wide, half as high, the
 * first view in its middle, right of it what is to the right.
 */
export function joinViews(
  views: PanoramaView[],
  side: number,
  width: number,
  reach: number,
): Uint8ClampedArray<ArrayBuffer> {
  const height = width / 2
  const out = new Uint8ClampedArray(width * height * 4)
  const [front] = views
  const basis = views.map((v) => [...v.right, ...v.up, ...v.ahead])
  const [rx, ry, rz] = front!.right
  const [fx, fy, fz] = front!.ahead
  const turns = new Float64Array(width * 2)
  for (let x = 0; x < width; x++) {
    const turn = ((x + 0.5) / width) * 2 * Math.PI - Math.PI
    turns[x * 2] = Math.sin(turn)
    turns[x * 2 + 1] = Math.cos(turn)
  }
  const last = side - 1
  for (let y = 0; y < height; y++) {
    const rise = Math.PI / 2 - ((y + 0.5) / height) * Math.PI
    const level = Math.cos(rise)
    const dy = Math.sin(rise)
    for (let x = 0; x < width; x++) {
      const s = turns[x * 2]! * level
      const c = turns[x * 2 + 1]! * level
      // Level directions are spread between the first view's right and ahead; up is straight up.
      const dx = s * rx + c * fx
      const dz = s * rz + c * fz
      const dh = dy + s * ry + c * fy
      let red = 0
      let green = 0
      let blue = 0
      let total = 0
      for (let i = 0; i < 6; i++) {
        const b = basis[i]!
        const along = dx * b[6]! + dh * b[7]! + dz * b[8]!
        if (along <= 1e-6) continue
        const u = (dx * b[0]! + dh * b[1]! + dz * b[2]!) / along
        const v = (dx * b[3]! + dh * b[4]! + dz * b[5]!) / along
        // Each view sees a little past its quarter turn. Where two overlap they are mixed, each
        // counting for less towards its own edge, so no line shows where one ends.
        const inside = reach - Math.max(Math.abs(u), Math.abs(v))
        if (inside <= 0) continue
        const weight = inside * inside
        const px = Math.min(last, Math.max(0, ((u / reach + 1) / 2) * side - 0.5))
        const py = Math.min(last, Math.max(0, ((1 - v / reach) / 2) * side - 0.5))
        const x0 = Math.floor(px)
        const y0 = Math.floor(py)
        const x1 = Math.min(last, x0 + 1)
        const y1 = Math.min(last, y0 + 1)
        const ax = px - x0
        const ay = py - y0
        const data = views[i]!.data
        const p00 = (y0 * side + x0) * 4
        const p10 = (y0 * side + x1) * 4
        const p01 = (y1 * side + x0) * 4
        const p11 = (y1 * side + x1) * 4
        const w00 = (1 - ax) * (1 - ay) * weight
        const w10 = ax * (1 - ay) * weight
        const w01 = (1 - ax) * ay * weight
        const w11 = ax * ay * weight
        red += data[p00]! * w00 + data[p10]! * w10 + data[p01]! * w01 + data[p11]! * w11
        green +=
          data[p00 + 1]! * w00 + data[p10 + 1]! * w10 + data[p01 + 1]! * w01 + data[p11 + 1]! * w11
        blue +=
          data[p00 + 2]! * w00 + data[p10 + 2]! * w10 + data[p01 + 2]! * w01 + data[p11 + 2]! * w11
        total += weight
      }
      const o = (y * width + x) * 4
      out[o] = red / total
      out[o + 1] = green / total
      out[o + 2] = blue / total
      out[o + 3] = 255
    }
  }
  return out
}
