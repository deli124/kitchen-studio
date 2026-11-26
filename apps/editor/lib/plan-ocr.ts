// Reads the words printed on a plan's picture in the browser, for nothing: PaddleOCR's mobile
// models (a text detector and a Cyrillic line reader, Apache-2.0) run by onnxruntime-web's WASM.
// Nothing here touches the page: given the runtime, the models and the picture's pixels, it gives
// the lines of text and where they stand, so the benchmark runs the very same code in a script.
// Model files, sources and checksums: public/ocr/README.md.

/** The few parts of onnxruntime this uses. */
export type OrtTensor = { data: ArrayLike<number>; dims: readonly number[] }
type OrtSession = {
  inputNames: readonly string[]
  outputNames: readonly string[]
  run(feeds: Record<string, OrtTensor>): Promise<Record<string, OrtTensor>>
}
export type Ort = {
  InferenceSession: { create(model: Uint8Array, options?: object): Promise<OrtSession> }
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => OrtTensor
}
/** A picture as RGBA bytes, row by row from the top left. */
export type Pixels = { width: number; height: number; data: ArrayLike<number> }
/** A line of text: where it stands is in parts of the picture's width and height. */
export type ReadWord = { text: string; x: number; y: number; w: number; h: number; score: number }

// Measured on the benchmark's plans (the half worked with): see HANDOFF.md, round 35.
/** The picture is enlarged this much before the detector sees it, but not past `DET_SIDE`. */
const DET_SCALE = 3
const DET_SIDE = 2560
/** A pixel is text above this; a box is kept when its pixels average this. */
const DET_THRESH = 0.3
const BOX_THRESH = 0.5
/** How far a box is grown past the text the detector marks, as in PaddleOCR's own reader. */
const UNCLIP = 1.5
const LINE = 48
const MAX_RATIO = 30
const BATCH = 8
/** A line read less surely than this is noise: a hatch, a corner of furniture. */
const LINE_SCORE = 0.3
/** A box this many times taller than wide is a line turned on its side. */
const TALL = 1.5
/** A bare number with a separator this likely between two digits gets it: faint points are lost. */
const POINT = 0.04

export type PlanOcr = { ort: Ort; det: OrtSession; rec: OrtSession; chars: string[] }

export async function createPlanOcr(
  ort: Ort,
  det: Uint8Array,
  rec: Uint8Array,
  dict: string,
  options: object = {},
): Promise<PlanOcr> {
  const lines = dict.split('\n')
  if (lines.at(-1) === '') lines.pop()
  return {
    ort,
    det: await ort.InferenceSession.create(det, options),
    rec: await ort.InferenceSession.create(rec, options),
    // Index 0 is the reader's "nothing here"; the last is a space.
    chars: ['', ...lines, ' '],
  }
}

/**
 * A region of the picture resampled to `dw` x `dh`, written planar BGR into `out` at `offset`, as
 * (v / 255 - mean) / std. Shrinking averages several samples. `turn` 1: the text in the region
 * runs upwards, -1: downwards; it comes out level.
 */
function resample(
  img: Pixels,
  [sx, sy, sw, sh]: [number, number, number, number],
  dw: number,
  dh: number,
  out: Float32Array,
  offset: number,
  stride: number,
  mean: readonly number[],
  std: readonly number[],
  turn = 0,
) {
  const { data, width: w, height: h } = img
  const at = (x: number, y: number, c: number) =>
    data[((y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)) * 4 + c]!
  const sample = (x: number, y: number, c: number) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    const a = at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx
    const b = at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx
    return a * (1 - fy) + b * fy
  }
  // The picture point of output point (u, v): origin + u * U + v * V.
  let [ox, oy, ux, uy, vx, vy] = [sx, sy, sw / dw, 0, 0, sh / dh]
  if (turn === 1) [ox, oy, ux, uy, vx, vy] = [sx, sy + sh, 0, -sh / dw, sw / dh, 0]
  if (turn === -1) [ox, oy, ux, uy, vx, vy] = [sx + sw, sy, 0, sh / dw, -sw / dh, 0]
  const nx = Math.max(1, Math.ceil(Math.hypot(ux, uy)))
  const ny = Math.max(1, Math.ceil(Math.hypot(vx, vy)))
  const n = nx * ny
  const plane = dw * dh
  const planeOut = stride === dw ? plane : stride * dh
  for (let y = 0; y < dh; y++)
    for (let x = 0; x < dw; x++) {
      let r = 0
      let g = 0
      let b = 0
      for (let j = 0; j < ny; j++) {
        const v = y + (j + 0.5) / ny
        for (let i = 0; i < nx; i++) {
          const u = x + (i + 0.5) / nx
          const px = ox + u * ux + v * vx - 0.5
          const py = oy + u * uy + v * vy - 0.5
          r += sample(px, py, 0)
          g += sample(px, py, 1)
          b += sample(px, py, 2)
        }
      }
      const o = offset + y * stride + x
      out[o] = (b / n / 255 - mean[0]!) / std[0]!
      out[o + planeOut] = (g / n / 255 - mean[1]!) / std[1]!
      out[o + 2 * planeOut] = (r / n / 255 - mean[2]!) / std[2]!
    }
}

type Box = { x0: number; y0: number; x1: number; y1: number }

/** The detector's map as boxes: connected parts above the threshold, scored, and grown. */
export function boxesOf(prob: ArrayLike<number>, w: number, h: number): Box[] {
  const seen = new Uint8Array(w * h)
  const boxes: Box[] = []
  const stack: number[] = []
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || prob[start]! <= DET_THRESH) continue
    seen[start] = 1
    stack.push(start)
    let [x0, y0, x1, y1, sum, count] = [w, h, -1, -1, 0, 0]
    while (stack.length > 0) {
      const p = stack.pop()!
      const x = p % w
      const y = (p - x) / w
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
      sum += prob[p]!
      count++
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue
          const q = ny * w + nx
          if (!seen[q] && prob[q]! > DET_THRESH) {
            seen[q] = 1
            stack.push(q)
          }
        }
    }
    const bw = x1 - x0 + 1
    const bh = y1 - y0 + 1
    if (Math.min(bw, bh) < 3 || sum / count < BOX_THRESH) continue
    const d = (bw * bh * UNCLIP) / (2 * (bw + bh))
    boxes.push({
      x0: Math.max(0, x0 - d),
      y0: Math.max(0, y0 - d),
      x1: Math.min(w, x1 + 1 + d),
      y1: Math.min(h, y1 + 1 + d),
    })
  }
  return boxes
}

type Line = { text: string; score: number; point: { at: number; p: number } | null }

/** The reader's output for each line: the likeliest character at each step, repeats and blanks dropped. */
export function decodeLines(
  chars: string[],
  data: ArrayLike<number>,
  steps: number,
  classes: number,
  lines: number,
): Line[] {
  const out: Line[] = []
  const separators = [chars.indexOf(','), chars.indexOf('.')].filter((k) => k > 0)
  for (let b = 0; b < lines; b++) {
    let text = ''
    let last = 0
    let sure = 0
    let kept = 0
    const at: number[] = []
    const separator = new Float32Array(steps)
    for (let s = 0; s < steps; s++) {
      const base = (b * steps + s) * classes
      let best = 0
      let bestP = data[base]!
      for (let k = 1; k < classes; k++)
        if (data[base + k]! > bestP) {
          bestP = data[base + k]!
          best = k
        }
      for (const k of separators) separator[s] = separator[s]! + data[base + k]!
      if (best !== 0 && best !== last) {
        text += chars[best] ?? ''
        at.push(s)
        sure += bestP
        kept++
      }
      last = best
    }
    // Where a decimal separator most likely is between two digits of a bare number.
    let point: Line['point'] = null
    if (/^\d{2,4}$/.test(text))
      for (let i = 1; i < text.length; i++)
        for (let s = at[i - 1]!; s <= at[i]!; s++)
          if (!point || separator[s]! > point.p) point = { at: i, p: separator[s]! }
    out.push({ text, score: kept ? sure / kept : 0, point })
  }
  return out
}

type Region = { x: number; y: number; w: number; h: number; turn: number }

async function recognize(ocr: PlanOcr, img: Pixels, regions: Region[]): Promise<Line[]> {
  const { ort, rec } = ocr
  const ratio = (r: Region) => (r.turn ? r.h / r.w : r.w / r.h)
  const order = regions.map((_, i) => i).sort((a, b) => ratio(regions[a]!) - ratio(regions[b]!))
  const results: Line[] = new Array(regions.length)
  for (let s = 0; s < order.length; s += BATCH) {
    const batch = order.slice(s, s + BATCH)
    const widths = batch.map((i) =>
      Math.max(8, Math.min(Math.ceil(LINE * ratio(regions[i]!)), LINE * MAX_RATIO)),
    )
    const width = Math.max(Math.ceil((LINE * 320) / 48), ...widths)
    // What a line leaves of the batch's width stays 0: mid grey to the reader.
    const input = new Float32Array(batch.length * 3 * LINE * width)
    batch.forEach((i, k) => {
      const r = regions[i]!
      resample(
        img,
        [r.x, r.y, r.w, r.h],
        widths[k]!,
        LINE,
        input,
        k * 3 * LINE * width,
        width,
        [0.5, 0.5, 0.5],
        [0.5, 0.5, 0.5],
        r.turn,
      )
    })
    const out = await rec.run({
      [rec.inputNames[0]!]: new ort.Tensor('float32', input, [batch.length, 3, LINE, width]),
    })
    const tensor = out[rec.outputNames[0]!]!
    const [, steps, classes] = tensor.dims as [number, number, number]
    decodeLines(ocr.chars, tensor.data, steps, classes, batch.length).forEach((line, k) => {
      results[batch[k]!] = line
    })
  }
  return results
}

// Latin and Greek letters drawn like Cyrillic ones: in a word with Cyrillic in it they are Cyrillic.
const LOOKALIKE: Record<string, string> = {
  A: 'А',
  B: 'В',
  C: 'С',
  E: 'Е',
  H: 'Н',
  K: 'К',
  M: 'М',
  O: 'О',
  P: 'Р',
  T: 'Т',
  X: 'Х',
  Y: 'У',
  a: 'а',
  c: 'с',
  e: 'е',
  o: 'о',
  p: 'р',
  x: 'х',
  y: 'у',
  k: 'к',
  i: 'і',
  λ: 'л',
  Λ: 'Л',
  ο: 'о',
  Ο: 'О',
  α: 'а',
  ε: 'е',
  κ: 'к',
  Κ: 'К',
  ρ: 'р',
  Ρ: 'Р',
  τ: 'т',
  Τ: 'Т',
  χ: 'х',
  Χ: 'Х',
  π: 'п',
  Π: 'П',
  ν: 'v',
  μ: 'м',
}
const CYRILLIC = /[Ѐ-ӿ]/
const GREEK = /[Ͱ-Ͽ]/

/** A line as a person would write it: look-alike Latin and Greek letters in a Russian word made Cyrillic. */
export function cleanLine(text: string): string {
  return text
    .split(/(\s+)/)
    .map((word) =>
      CYRILLIC.test(word) || GREEK.test(word)
        ? [...word].map((ch) => LOOKALIKE[ch] ?? ch).join('')
        : word,
    )
    .join('')
}

/** Every line of text on the picture. */
export async function readPlanWords(ocr: PlanOcr, img: Pixels): Promise<ReadWord[]> {
  const { ort, det } = ocr
  const scale = Math.min(DET_SCALE, DET_SIDE / Math.max(img.width, img.height))
  const dw = Math.max(32, Math.round((img.width * scale) / 32) * 32)
  const dh = Math.max(32, Math.round((img.height * scale) / 32) * 32)
  const input = new Float32Array(3 * dw * dh)
  // In BGR, with the mean and spread the detector was trained with.
  resample(
    img,
    [0, 0, img.width, img.height],
    dw,
    dh,
    input,
    0,
    dw,
    [0.485, 0.456, 0.406],
    [0.229, 0.224, 0.225],
  )
  const found = await det.run({
    [det.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, dh, dw]),
  })
  const [sx, sy] = [img.width / dw, img.height / dh]
  const regions: Region[] = boxesOf(found[det.outputNames[0]!]!.data, dw, dh).map((b) => {
    const r = { x: b.x0 * sx, y: b.y0 * sy, w: (b.x1 - b.x0) * sx, h: (b.y1 - b.y0) * sy, turn: 0 }
    return { ...r, turn: r.h > TALL * r.w ? 1 : 0 }
  })
  const read = await recognize(ocr, img, regions)
  // A line on its side is read both ways round; the surer reading is kept.
  const tall = regions.flatMap((r, i) => (r.turn ? [i] : []))
  if (tall.length > 0) {
    const other = await recognize(
      ocr,
      img,
      tall.map((i) => ({ ...regions[i]!, turn: -1 })),
    )
    tall.forEach((i, k) => {
      if (other[k]!.score > read[i]!.score) read[i] = other[k]!
    })
  }
  const words: ReadWord[] = []
  regions.forEach((region, i) => {
    const line = read[i]!
    if (!line.text.trim() || line.score < LINE_SCORE) return
    let text = line.text
    if (line.point && line.point.p >= POINT)
      text = `${text.slice(0, line.point.at)},${text.slice(line.point.at)}`
    const x = Math.max(0, region.x)
    const y = Math.max(0, region.y)
    const four = (n: number) => Math.round(n * 10000) / 10000
    words.push({
      text: cleanLine(text.trim()),
      x: four(x / img.width),
      y: four(y / img.height),
      w: four((Math.min(img.width, region.x + region.w) - x) / img.width),
      h: four((Math.min(img.height, region.y + region.h) - y) / img.height),
      score: Math.round(line.score * 1000) / 1000,
    })
  })
  return words
}
