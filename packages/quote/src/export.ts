import { type Elevation, middle, type Plan, widthChain } from './drawings'
import type { Quote } from './quote'
import { BORDER_WIDTH, type SitePlan } from './site'
import type { RoomTiling } from './tiling'
import type { BoardGroup, DrillPanel, NestedSheet, PartKind } from './types'
import type { Wiring } from './wiring'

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
/** DXF text is plain ASCII, so what a point is, is written as a letter with its height. */
const ELECTRIC_CODE = { socket: 'S', socketDouble: '2S', power: 'P', switch: 'SW' } as const

/**
 * The builders' plan for a CAD program: walls and openings, the rooms with their sizes and ceiling
 * heights, every ceiling light as a circle, every socket and switch as a square with its height.
 * Layers: WALL, OPENING, ROOM, CEILING, LIGHT, ELECTRIC, DIMENSION, TEXT, and TILE for the joints of
 * the floors that are laid piece by piece, and PANEL and WIRING for the circuits, each line named by
 * its circuit with its breaker and cable. Millimetres.
 */
export function siteDxf(
  site: SitePlan,
  tilings: readonly RoomTiling[] = [],
  wiring?: Wiring,
): string {
  const { line, rect, circle, text, end } = dxf()
  const { floor } = site
  const at = ([px, py]: [number, number]): [number, number] => [
    px - floor.min[0],
    floor.max[1] - py,
  ]
  const path = (layer: string, points: [number, number][]) => {
    for (const [i, point] of points.entries())
      line(layer, ...at(point), ...at(points[(i + 1) % points.length]!))
  }
  for (const wall of floor.walls) path('WALL', wall.corners)
  for (const opening of floor.openings) path('OPENING', opening.corners)
  for (const m of floor.modules) if (!m.upper) path('CARCASS', m.corners)
  for (const laid of tilings) for (const tile of laid.tiling.tiles) path('TILE', tile.corners)
  if (wiring?.panel) {
    const [px, py] = at(wiring.panel.at)
    rect('PANEL', px - 150, py - 100, 300, 200)
    for (const circuit of wiring.circuits) {
      for (let i = 1; i < circuit.path.length; i++)
        line('WIRING', ...at(circuit.path[i - 1]!), ...at(circuit.path[i]!))
      const [tx, ty] = at(circuit.path[Math.min(circuit.path.length - 1, 2)]!)
      text(
        tx + 60,
        ty + 60,
        70,
        `${circuit.id} ${circuit.breaker}A 3x${circuit.cable} ${circuit.length}m`,
      )
    }
  }
  for (const [i, room] of site.rooms.entries()) {
    const [x0, y1] = at(room.min)
    const [x1, y0] = at(room.max)
    rect('ROOM', x0, y0, x1 - x0, y1 - y0)
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2]
    text(cx - 300, cy + 60, 90, `R${i + 1} ${Math.round(x1 - x0)}x${Math.round(y1 - y0)}`)
    text(
      cx - 300,
      cy - 80,
      70,
      `${room.area} m2  H=${Math.round(room.band ? room.band.at : room.finished)}`,
    )
    // The room's two sizes as dimension lines just inside its walls.
    line('DIMENSION', x0, y0 + 150, x1, y0 + 150)
    line('DIMENSION', x0 + 150, y0, x0 + 150, y1)
    if (room.border) {
      const band = room.band?.width ?? BORDER_WIDTH
      rect('CEILING', x0 + band, y0 + band, x1 - x0 - band * 2, y1 - y0 - band * 2)
      text(cx - 300, cy - 200, 70, `H=${Math.round(room.band?.middle ?? room.height)}`)
      if (room.band?.light) text(cx - 300, cy - 320, 60, 'LED')
    }
    for (const light of room.lights) {
      const [lx, ly] = at(light)
      circle('LIGHT', lx, ly, 45)
      line('LIGHT', lx - 70, ly, lx + 70, ly)
      line('LIGHT', lx, ly - 70, lx, ly + 70)
    }
  }
  for (const point of site.points) {
    const [px, py] = at(point.at)
    rect('ELECTRIC', px - 40, py - 40, 80, 80)
    text(px + 55, py - 20, 45, `${ELECTRIC_CODE[point.kind]} h${point.height}`)
  }
  return end()
}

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
