import { type Elevation, middle, type Plan, widthChain } from './drawings'
import type { Quote } from './quote'
import type { BoardGroup, DrillPanel, NestedSheet, PartKind } from './types'

/** Excel in Russian and Kazakh locales expects `;` and a BOM. */
export function partsCsv(
  quote: Quote,
  header: string[],
  kindName: (kind: PartKind) => string,
  groupName: (group: BoardGroup) => string,
): string {
  const cell = (value: string | number) => {
    const text = String(value)
    return /[";\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
  }
  const rows = quote.takeoff.parts.map((p) =>
    [
      p.moduleLabel,
      kindName(p.kind),
      groupName(p.group),
      p.length,
      p.width,
      p.thickness,
      p.qty,
      p.edgeLong,
      p.edgeShort,
    ]
      .map(cell)
      .join(';'),
  )
  return `﻿${[header.map(cell).join(';'), ...rows].join('\r\n')}\r\n`
}

/** Minimal R12 DXF. Units are mm. */
function dxf() {
  const out: (string | number)[] = [
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1009',
    9,
    '$INSUNITS',
    70,
    4,
    0,
    'ENDSEC',
    0,
    'SECTION',
    2,
    'ENTITIES',
  ]
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) =>
    out.push(0, 'LINE', 8, layer, 10, x1, 20, y1, 30, 0, 11, x2, 21, y2, 31, 0)
  return {
    line,
    rect: (layer: string, x: number, y: number, w: number, h: number) => {
      line(layer, x, y, x + w, y)
      line(layer, x + w, y, x + w, y + h)
      line(layer, x + w, y + h, x, y + h)
      line(layer, x, y + h, x, y)
    },
    circle: (layer: string, x: number, y: number, radius: number) =>
      out.push(0, 'CIRCLE', 8, layer, 10, x, 20, y, 30, 0, 40, radius),
    text: (x: number, y: number, height: number, value: string) =>
      out.push(
        0,
        'TEXT',
        8,
        'TEXT',
        10,
        x,
        20,
        y,
        30,
        0,
        40,
        height,
        1,
        value.replace(/[^\x20-\x7e]/g, '?'),
      ),
    end: () => `${[...out, 0, 'ENDSEC', 0, 'EOF'].join('\r\n')}\r\n`,
  }
}

/** Sheet outlines on layer SHEET, parts on PARTS, sizes on TEXT. */
export function nestingDxf(quote: Quote): string {
  const { rect, text, end } = dxf()
  let x = 0
  for (const { thickness, nest } of quote.nests) {
    for (const [index, sheet] of nest.sheets.entries()) {
      drawSheet(sheet, x, rect, text)
      text(x, -120, 60, `${thickness}mm #${index + 1}  ${(sheet.yield * 100).toFixed(0)}%`)
      x += sheet.spec.width + 300
    }
  }
  return end()
}

/** Hinge drilling: one outline per panel, holes as circles on a layer named after the tool. */
export function drillingDxf(panels: DrillPanel[]): string {
  const { rect, circle, text, end } = dxf()
  let x = 0
  for (const panel of panels) {
    rect('PANEL', x, 0, panel.width, panel.height)
    for (const hole of panel.holes)
      circle(`D${hole.diameter}_Z${hole.depth}`, x + hole.x, hole.y, hole.diameter / 2)
    text(
      x,
      -60,
      30,
      `${panel.moduleLabel} ${panel.kind} ${panel.hinge} ${panel.width}x${panel.height}`,
    )
    x += panel.width + 150
  }
  return end()
}

/** Elevations in a row, the plan after them. Each kind of line has its own layer; widths are written out. */
export function drawingsDxf(views: Elevation[], floor: Plan): string {
  const { line, rect, text, end } = dxf()
  let x = 0
  for (const view of views) {
    for (const r of view.extra) rect(r.kind.toUpperCase(), x + r.x, r.y, r.w, r.h)
    for (const m of view.modules) {
      for (const r of m.rects) rect(r.kind.toUpperCase(), x + r.x, r.y, r.w, r.h)
      text(x + m.x + 20, m.y + m.h / 2, 40, m.label)
    }
    for (const upper of [false, true])
      for (const part of widthChain(view.modules, upper, view.width)) {
        const y = upper ? view.height + 120 : -120
        line('DIMENSION', x + part.from, y, x + part.to, y)
        for (const at of [part.from, part.to]) line('DIMENSION', x + at, y - 25, x + at, y + 25)
        text(x + part.from + 10, y + 15, 35, String(Math.round(part.to - part.from)))
      }
    text(x, view.height + 300, 70, view.name)
    x += view.width + 800
  }
  const at = ([px, py]: [number, number]): [number, number] => [
    x + px - floor.min[0],
    floor.max[1] - py,
  ]
  const path = (layer: string, points: [number, number][]) =>
    points.forEach((point, i) => {
      const next = points[(i + 1) % points.length]!
      line(layer, ...at(point), ...at(next))
    })
  for (const wall of floor.walls) path('WALL', wall.corners)
  for (const opening of floor.openings) path('OPENING', opening.corners)
  for (const m of floor.modules) {
    path(m.upper ? 'UPPER' : 'CARCASS', m.corners)
    const [cx, cy] = at(middle(m.corners))
    if (!m.upper) text(cx - 40, cy, 40, m.label)
  }
  return end()
}

function drawSheet(
  sheet: NestedSheet,
  originX: number,
  rect: (layer: string, x: number, y: number, w: number, h: number) => void,
  text: (x: number, y: number, height: number, value: string) => void,
) {
  rect('SHEET', originX, 0, sheet.spec.width, sheet.spec.length)
  for (const part of sheet.placed) {
    rect('PARTS', originX + part.x, part.y, part.w, part.h)
    const size = Math.max(10, Math.min(40, part.h / 3, part.w / 8))
    text(originX + part.x + 8, part.y + part.h / 2, size, `${part.label} ${part.w}x${part.h}`)
  }
}
