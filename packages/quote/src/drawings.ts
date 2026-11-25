import type { CabinetModuleNode, CabinetNode } from '@pascal-app/core'
import { buildCabinetGeometry } from '@pascal-app/nodes/kitchen'
import { Box3, type Mesh, type Vector3 } from 'three'
import { geometryContext, hingeSide } from './takeoff'
import type { SceneGraphLike, SceneNode, Takeoff } from './types'

/** Everything in millimetres, y up, as seen from the front of the cabinets. */
export type DrawRect = {
  x: number
  y: number
  w: number
  h: number
  kind: 'carcass' | 'front' | 'appliance' | 'worktop' | 'plinth' | 'wall'
}
export type DrawModule = {
  label: string
  appliance: boolean
  x: number
  y: number
  w: number
  h: number
  upper: boolean
  rects: DrawRect[]
  hinge: { x: number; y: number; w: number; h: number; side: 'left' | 'right' }[]
}
export type Elevation = {
  name: string
  room?: string
  width: number
  height: number
  modules: DrawModule[]
  extra: DrawRect[]
}
export type PlanShape = {
  label: string
  corners: [number, number][]
  front: [[number, number], [number, number]]
  upper: boolean
}
type Point = [number, number]
export type Plan = {
  modules: PlanShape[]
  walls: { corners: Point[] }[]
  openings: { kind: 'door' | 'window'; corners: Point[]; width: number }[]
  /** The space between the walls, when they make a rectangle around the furniture. */
  room: { min: Point; max: Point } | null
  min: Point
  max: Point
}

export function middle(points: Point[]): Point {
  return [
    points.reduce((sum, p) => sum + p[0], 0) / points.length,
    points.reduce((sum, p) => sum + p[1], 0) / points.length,
  ]
}

/** A strip of wall from `from` to `to` metres along it. */
function strip(wall: SceneNode, from: number, to: number): Point[] {
  const [ax, az] = wall.start as Point
  const [bx, bz] = wall.end as Point
  const length = Math.hypot(bx - ax, bz - az) || 1
  const dx = (bx - ax) / length
  const dz = (bz - az) / length
  const half = Number(wall.thickness ?? 0.1) / 2
  const at = (along: number, across: number): Point => [
    mm(ax + dx * along - dz * across),
    mm(az + dz * along + dx * across),
  ]
  return [at(from, -half), at(to, -half), at(to, half), at(from, half)]
}

type Frame = { x: number; y: number; z: number; angle: number }

function frameOf(nodes: SceneGraphLike['nodes'], node: SceneNode): Frame {
  const chain: SceneNode[] = []
  for (
    let n: SceneNode | undefined = node;
    n && (n.type === 'cabinet' || n.type === 'cabinet-module');
    n = n.parentId ? nodes[n.parentId] : undefined
  )
    chain.unshift(n)
  let frame: Frame = { x: 0, y: 0, z: 0, angle: 0 }
  for (const n of chain) {
    const [px, py, pz] = (n.position as [number, number, number] | undefined) ?? [0, 0, 0]
    const cos = Math.cos(frame.angle)
    const sin = Math.sin(frame.angle)
    frame = {
      x: frame.x + px * cos + pz * sin,
      y: frame.y + py,
      z: frame.z - px * sin + pz * cos,
      angle: frame.angle + Number(n.rotation ?? 0),
    }
  }
  return frame
}

const mm = (m: number) => Math.round(m * 10_000) / 10

type Box = { name: string; slot: string; min: Vector3; max: Vector3 }
function boxes(graph: SceneGraphLike, node: SceneNode): Box[] {
  const group = buildCabinetGeometry(
    node as unknown as CabinetModuleNode,
    geometryContext(graph, node),
  )
  group.updateMatrixWorld(true)
  const found: Box[] = []
  group.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    const box = new Box3().setFromObject(mesh)
    found.push({
      name: mesh.name,
      slot: String(mesh.userData.slotId ?? ''),
      min: box.min,
      max: box.max,
    })
    mesh.geometry.dispose()
  })
  return found
}

/** One elevation per wall of furniture: modules that face the same way with their backs in one plane. */
export function elevations(graph: SceneGraphLike, takeoff: Takeoff): Elevation[] {
  const labels = new Map(takeoff.modules.map((m) => [m.id, m.label]))
  const rooms = new Map(takeoff.modules.map((m) => [m.id, m.room]))
  type Placed = { node: SceneNode; frame: Frame; along: number; back: number; angle: number }
  const placed: Placed[] = []
  for (const node of Object.values(graph.nodes)) {
    if (node.type !== 'cabinet-module' || !labels.has(node.id)) continue
    const frame = frameOf(graph.nodes, node)
    const quarter =
      Math.round((((frame.angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 12)) %
      24
    const angle = (quarter * Math.PI) / 12
    const along = frame.x * Math.cos(angle) - frame.z * Math.sin(angle)
    const out = frame.x * Math.sin(angle) + frame.z * Math.cos(angle)
    placed.push({ node, frame, along, back: out - Number(node.depth ?? 0.6) / 2, angle })
  }
  const groups: Placed[][] = []
  for (const item of placed) {
    const group = groups.find(
      (g) =>
        g[0]!.angle === item.angle &&
        Math.abs(g[0]!.back - item.back) < 0.08 &&
        rooms.get(g[0]!.node.id) === rooms.get(item.node.id),
    )
    if (group) group.push(item)
    else groups.push([item])
  }

  return (
    groups
      .map((group) => {
        const left = Math.min(...group.map((p) => p.along - Number(p.node.width ?? 0.6) / 2))
        const modules: DrawModule[] = group
          .map(({ node, frame, along }) => {
            const module = node as unknown as CabinetModuleNode
            const parent = node.parentId ? graph.nodes[node.parentId] : undefined
            const upper = parent?.type === 'cabinet-module' || parent?.runTier === 'wall'
            const all = boxes(graph, node)
            const toRect = (b: Box, kind: DrawRect['kind']): DrawRect => ({
              x: mm(along + b.min.x - left),
              y: mm(frame.y + b.min.y),
              w: mm(b.max.x - b.min.x),
              h: mm(b.max.y - b.min.y),
              kind,
            })
            const carcass = all.filter((b) => b.slot === 'carcass')
            const union = (list: Box[]): Box | null =>
              list.length === 0
                ? null
                : list.reduce((a, b) => ({
                    ...a,
                    min: a.min.clone().min(b.min),
                    max: a.max.clone().max(b.max),
                  }))
            const body = union(carcass.filter((b) => !/drawer/.test(b.name))) ?? union(all)
            const fronts = all.filter(
              (b) =>
                b.slot === 'front' && /front|door|filler/.test(b.name) && !/handle/.test(b.name),
            )
            const appliance = union(all.filter((b) => b.slot === 'appliance'))
            const rects: DrawRect[] = []
            if (body && carcass.length > 0) rects.push(toRect(body, 'carcass'))
            // A hood is a canopy and a chimney, not one box.
            else
              for (const b of all) {
                const r = toRect(b, 'appliance')
                if (r.w > 60 && r.h > 25) rects.push(r)
              }
            if (appliance && body && carcass.length > 0) {
              // Hobs and taps stick out above the cabinet; the drawing shows what is in it.
              const inside: Box = {
                ...appliance,
                min: appliance.min.clone().max(body.min),
                max: appliance.max.clone().min(body.max),
              }
              if (inside.max.y - inside.min.y > 0.05) rects.push(toRect(inside, 'appliance'))
            }
            for (const front of fronts)
              if (front.max.y - front.min.y > 0.05) rects.push(toRect(front, 'front'))
            const hinge = fronts
              .filter((b) => /door/.test(b.name) && !/drawer/.test(b.name))
              .map((b) => {
                const r = toRect(b, 'front')
                return {
                  x: r.x,
                  y: r.y,
                  w: r.w,
                  h: r.h,
                  side: hingeSide(b.name, module.stack ?? []),
                }
              })
            const height = body ? mm(body.max.y - body.min.y) : mm(module.carcassHeight)
            return {
              label: labels.get(node.id) ?? '',
              appliance: carcass.length === 0,
              x: mm(along - module.width / 2 - left),
              y: body ? mm(frame.y + body.min.y) : mm(frame.y),
              w: mm(module.width),
              h: height,
              upper,
              rects,
              hinge,
            }
          })
          .sort((a, b) => a.x - b.x)

        // Plinths and worktops belong to runs; take those whose run stands in this elevation.
        const extra: DrawRect[] = []
        const runs = new Set(
          group
            .map((p) => p.node.parentId)
            .filter((id) => id && graph.nodes[id]?.type === 'cabinet'),
        )
        for (const id of runs) {
          const run = graph.nodes[id!]!
          if ((run as unknown as CabinetNode).runTier === 'wall') continue
          const frame = frameOf(graph.nodes, run)
          const angle = group[0]!.angle
          const along = frame.x * Math.cos(angle) - frame.z * Math.sin(angle)
          for (const b of boxes(graph, run)) {
            const kind = b.slot === 'countertop' ? 'worktop' : b.slot === 'plinth' ? 'plinth' : null
            if (!kind) continue
            extra.push({
              x: mm(along + b.min.x - left),
              y: mm(frame.y + b.min.y),
              w: mm(b.max.x - b.min.x),
              h: mm(b.max.y - b.min.y),
              kind,
            })
          }
        }
        const width = Math.max(...modules.map((m) => m.x + m.w))
        const height = Math.max(...modules.map((m) => m.y + m.h), ...extra.map((r) => r.y + r.h))
        return {
          name: '',
          room: takeoff.modules.find((m) => m.id === group[0]!.node.id)?.room,
          width,
          height,
          modules,
          extra,
        }
      })
      .filter((e) => e.modules.some((m) => !m.upper) || e.modules.length > 1)
      .sort((a, b) => (a.room ?? '').localeCompare(b.room ?? '') || b.width - a.width)
      // A to Z, then A1, B1 …
      .map((e, i) => ({
        ...e,
        name: `${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`,
      }))
  )
}

/** Seen from above. x to the right, y towards the viewer, as on the screen. */
export function plan(graph: SceneGraphLike, takeoff: Takeoff): Plan {
  const labels = new Map(takeoff.modules.map((m) => [m.id, m.label]))
  const modules: PlanShape[] = []
  for (const node of Object.values(graph.nodes)) {
    if (node.type !== 'cabinet-module' || !labels.has(node.id)) continue
    const frame = frameOf(graph.nodes, node)
    const w = Number(node.width ?? 0.6) / 2
    const d = Number(node.depth ?? 0.6) / 2
    const at = (lx: number, lz: number): [number, number] => [
      mm(frame.x + lx * Math.cos(frame.angle) + lz * Math.sin(frame.angle)),
      mm(frame.z - lx * Math.sin(frame.angle) + lz * Math.cos(frame.angle)),
    ]
    const parent = node.parentId ? graph.nodes[node.parentId] : undefined
    modules.push({
      label: labels.get(node.id) ?? '',
      corners: [at(-w, -d), at(w, -d), at(w, d), at(-w, d)],
      front: [at(-w, d), at(w, d)],
      upper: parent?.type === 'cabinet-module' || parent?.runTier === 'wall',
    })
  }
  const wallNodes = Object.values(graph.nodes).filter((n) => n.type === 'wall')
  const walls = wallNodes.map((wall) => {
    const [ax, az] = wall.start as Point
    const [bx, bz] = wall.end as Point
    const half = Number(wall.thickness ?? 0.1) / 2
    // Half a thickness longer at both ends, so corners close.
    return { corners: strip(wall, -half, Math.hypot(bx - ax, bz - az) + half) }
  })
  const openings = Object.values(graph.nodes).flatMap((node) => {
    const wall = node.parentId ? graph.nodes[node.parentId] : undefined
    if ((node.type !== 'door' && node.type !== 'window') || wall?.type !== 'wall') return []
    const along = (node.position as number[])[0]!
    const half = Number(node.width) / 2
    return [
      {
        kind: node.type as 'door' | 'window',
        corners: strip(wall, along - half, along + half),
        width: mm(half * 2),
      },
    ]
  })
  const inner =
    wallNodes.length === 4
      ? wallNodes.map((wall) => ({ wall, half: mm(Number(wall.thickness ?? 0.1)) / 2 }))
      : []
  const ends = inner.flatMap(({ wall }) => [wall.start as Point, wall.end as Point])
  const box = (axis: 0 | 1) =>
    [mm(Math.min(...ends.map((p) => p[axis]))), mm(Math.max(...ends.map((p) => p[axis])))] as const
  const room =
    inner.length === 4 &&
    ends.every((p) =>
      [0, 1].every((axis) => box(axis as 0 | 1).some((v) => Math.abs(v - mm(p[axis]!)) < 1)),
    )
      ? {
          min: [box(0)[0] + inner[0]!.half, box(1)[0] + inner[0]!.half] as Point,
          max: [box(0)[1] - inner[0]!.half, box(1)[1] - inner[0]!.half] as Point,
        }
      : null
  const points = [...modules.flatMap((m) => m.corners), ...walls.flatMap((w) => w.corners)]
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return points.length === 0
    ? { modules, walls, openings, room, min: [0, 0], max: [0, 0] }
    : {
        modules,
        walls,
        openings,
        room,
        min: [Math.min(...xs), Math.min(...ys)],
        max: [Math.max(...xs), Math.max(...ys)],
      }
}

/** The widths to write under a row: cabinets, and the gaps between them. */
export function widthChain(
  modules: DrawModule[],
  upper: boolean,
  total: number,
): { from: number; to: number }[] {
  const row = modules.filter((m) => m.upper === upper).sort((a, b) => a.x - b.x)
  const chain: { from: number; to: number }[] = []
  let at = 0
  for (const m of row) {
    if (m.x - at > 3) chain.push({ from: at, to: m.x })
    if (m.x + m.w - Math.max(at, m.x) > 3) chain.push({ from: Math.max(at, m.x), to: m.x + m.w })
    at = Math.max(at, m.x + m.w)
  }
  if (row.length > 0 && total - at > 3) chain.push({ from: at, to: total })
  return chain
}
