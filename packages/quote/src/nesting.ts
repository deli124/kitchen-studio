import type { NestedSheet, NestingResult, Part, PlacedPart, SheetSpec } from './types'

/**
 * Sheet nesting for a panel saw. Every layout can be cut edge to edge.
 *
 * Adapted from the WoodworkingShop cut optimizer (MIT, (c) 2026 Ryair, see
 * THIRD_PARTY_NOTICES.md): it keeps its Best Short Side Fit scoring, saw-kerf
 * clearance and "retry older sheets before opening a new one" rule. It differs
 * in two ways: free space is split guillotine-style instead of into overlapping
 * maximal rectangles, and a part that does not fit is reported, not skipped.
 */

export type NestingOptions = {
  sheet: SheetSpec
  kerf: number
  /** Unusable border trimmed off each side of a sheet. */
  trim: number
  /** The board has a visible grain, so parts may not be turned. */
  grain: boolean
}

type Rect = { partId: string; label: string; length: number; width: number }
type Free = { x: number; y: number; w: number; h: number }
type OpenSheet = { placed: PlacedPart[]; free: Free[] }
type Candidate = { free: number; w: number; h: number; rotated: boolean; score: number }

const SORTS: ((a: Rect, b: Rect) => number)[] = [
  (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width) || area(b) - area(a),
  (a, b) => area(b) - area(a),
  (a, b) => b.length - a.length || b.width - a.width,
  (a, b) => b.width - a.width || b.length - a.length,
]
const SPLITS = ['shorterLeftover', 'longerLeftover'] as const
/** `fit` turns parts freely; `upright` turns a part only when it does not fit otherwise. */
const TURNS = ['fit', 'upright'] as const

function area(r: Rect) {
  return r.length * r.width
}

export function nestParts(parts: Part[], options: NestingOptions): NestingResult {
  const rects: Rect[] = []
  for (const part of parts) {
    for (let i = 0; i < part.qty; i++) {
      rects.push({
        partId: part.id,
        label: part.moduleLabel,
        length: part.length,
        width: part.width,
      })
    }
  }
  // Try every order and split rule; keep the fewest sheets, then the emptiest last sheet.
  let best: { result: NestingResult; rank: number[] } | null = null
  for (const sort of SORTS) {
    for (const split of SPLITS) {
      for (const turn of TURNS) {
        const result = pack([...rects].sort(sort), options, split, turn)
        const rank = [result.sheets.length, result.sheets.at(-1)?.yield ?? 0]
        if (
          !best ||
          rank[0]! < best.rank[0]! ||
          (rank[0] === best.rank[0] && rank[1]! < best.rank[1]!)
        )
          best = { result, rank }
      }
    }
  }
  return best?.result ?? { sheets: [], unplaced: [], yield: 0 }
}

function pack(
  queue: Rect[],
  options: NestingOptions,
  split: (typeof SPLITS)[number],
  turn: (typeof TURNS)[number],
): NestingResult {
  const { sheet, kerf, trim, grain } = options
  const usable: Free = { x: trim, y: trim, w: sheet.width - trim * 2, h: sheet.length - trim * 2 }
  const open: OpenSheet[] = []
  const unplaced: NestingResult['unplaced'] = []

  for (const rect of queue) {
    let target = -1
    let candidate: Candidate | null = null
    for (let i = 0; i < open.length && !candidate; i++) {
      candidate = bestFit(open[i]!.free, rect, !grain, turn)
      if (candidate) target = i
    }
    if (!candidate) {
      const fresh: OpenSheet = { placed: [], free: [{ ...usable }] }
      candidate = bestFit(fresh.free, rect, !grain, turn)
      if (!candidate) {
        unplaced.push(rect)
        continue
      }
      open.push(fresh)
      target = open.length - 1
    }
    const page = open[target]!
    const [free] = page.free.splice(candidate.free, 1)
    page.placed.push({
      partId: rect.partId,
      label: rect.label,
      x: free!.x,
      y: free!.y,
      w: candidate.w,
      h: candidate.h,
      rotated: candidate.rotated,
    })
    page.free.push(...guillotine(free!, candidate.w, candidate.h, kerf, split))
  }

  const sheetArea = sheet.length * sheet.width
  const sheets: NestedSheet[] = open.map((page) => ({
    spec: sheet,
    placed: page.placed,
    yield: page.placed.reduce((sum, p) => sum + p.w * p.h, 0) / sheetArea,
  }))
  const used = sheets.reduce((sum, s) => sum + s.yield, 0)
  return { sheets, unplaced, yield: sheets.length ? used / sheets.length : 0 }
}

function bestFit(
  free: Free[],
  rect: Rect,
  canRotate: boolean,
  turn: (typeof TURNS)[number],
): Candidate | null {
  let best: Candidate | null = null
  for (let i = 0; i < free.length; i++) {
    const f = free[i]!
    const options = [{ w: rect.width, h: rect.length, rotated: false }]
    if (canRotate) options.push({ w: rect.length, h: rect.width, rotated: true })
    for (const o of options) {
      if (o.w > f.w || o.h > f.h) continue
      const dx = f.w - o.w
      const dy = f.h - o.h
      const score =
        Math.min(dx, dy) * 1e6 + Math.max(dx, dy) + (turn === 'upright' && o.rotated ? 1e12 : 0)
      if (!best || score < best.score) best = { free: i, ...o, score }
    }
  }
  return best
}

/** One edge-to-edge cut, then one more: two free rectangles that never overlap. */
function guillotine(
  f: Free,
  w: number,
  h: number,
  kerf: number,
  rule: (typeof SPLITS)[number],
): Free[] {
  const dx = f.w - w - kerf
  const dy = f.h - h - kerf
  const across = rule === 'shorterLeftover' ? dx <= dy : dx > dy
  const right: Free = { x: f.x + w + kerf, y: f.y, w: dx, h: across ? h : f.h }
  const above: Free = { x: f.x, y: f.y + h + kerf, w: across ? f.w : w, h: dy }
  return [right, above].filter((r) => r.w > 0 && r.h > 0)
}
