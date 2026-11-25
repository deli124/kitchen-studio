import type {
  AnyNode,
  AnyNodeId,
  CabinetModuleNode,
  CabinetNode,
  GeometryContext,
} from '@pascal-app/core'
import {
  buildCabinetGeometry,
  type CabinetCompartment,
  isFridgeCompartmentType,
  isHoodCompartmentType,
  stackForCabinet,
} from '@pascal-app/nodes/kitchen'
import { Box3, type Mesh, type Object3D, Vector3 } from 'three'
import {
  ACCESSORIES,
  type Accessory,
  type ApplianceKind,
  type HardwareKind,
  type ModuleInfo,
  type Part,
  type SceneGraphLike,
  type SceneNode,
  type Takeoff,
} from './types'

/**
 * Reads the bill of materials off the same geometry the 3D view draws, so a
 * board that is on screen is a board that is priced.
 */

export type TakeoffOptions = {
  /** `box`: board drawer box on runners. `metal`: bought metal box, only bottom and back are boards. */
  drawerSystem: 'box' | 'metal'
}

const mm = (meters: number) => Math.round(meters * 10_000) / 10

const APPLIANCE_OF: Partial<Record<CabinetCompartment['type'], ApplianceKind>> = {
  oven: 'oven',
  microwave: 'microwave',
  dishwasher: 'dishwasher',
  sink: 'sink',
  'cooktop-gas': 'cooktopGas',
  'cooktop-induction': 'cooktopInduction',
  'pull-out-pantry': 'pullOutPantry',
}

function applianceOf(compartment: CabinetCompartment): ApplianceKind | null {
  if (isFridgeCompartmentType(compartment.type)) return 'fridge'
  if (isHoodCompartmentType(compartment.type)) return 'hood'
  return APPLIANCE_OF[compartment.type] ?? null
}

/** Which side a door hangs on, from its mesh name and what the cabinet says about a single door. */
export function hingeSide(
  name: string,
  stack: readonly { type: string; doorType?: string }[],
): 'left' | 'right' {
  if (/door-right/.test(name)) return 'right'
  if (/door-left/.test(name)) return 'left'
  return stack.some((c) => c.type === 'door' && c.doorType === 'single-right') ? 'right' : 'left'
}

export function geometryContext(graph: SceneGraphLike, node: SceneNode): GeometryContext {
  const nodes = graph.nodes
  const parent = node.parentId ? (nodes[node.parentId] ?? null) : null
  const pick = (ids: string[] | undefined) =>
    (ids ?? []).map((id) => nodes[id]).filter((n): n is SceneNode => !!n && n.visible !== false)
  const siblings = parent
    ? pick(parent.children).filter((n) => n.id !== node.id && n.type === node.type)
    : []
  return {
    resolve: ((id: AnyNodeId) => nodes[id]) as GeometryContext['resolve'],
    children: pick(node.children) as unknown as AnyNode[],
    siblings: siblings as unknown as AnyNode[],
    parent: parent as unknown as AnyNode | null,
  }
}

type Panel = { name: string; slot: string; size: Vector3; position: Vector3 }

function panelsOf(root: Object3D): Panel[] {
  const panels: Panel[] = []
  root.updateMatrixWorld(true)
  root.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    mesh.geometry.computeBoundingBox()
    const size = (mesh.geometry.boundingBox ?? new Box3()).getSize(new Vector3())
    panels.push({
      name: mesh.name,
      slot: String(mesh.userData.slotId ?? mesh.userData.slot ?? ''),
      size,
      position: mesh.getWorldPosition(new Vector3()),
    })
  })
  return panels
}

function disposeOf(root: Object3D) {
  root.traverse((object) => (object as Mesh).geometry?.dispose())
}

/** Hinges per door leaf by height. */
export function hingesFor(heightMm: number): number {
  if (heightMm <= 900) return 2
  if (heightMm <= 1600) return 3
  if (heightMm <= 2000) return 4
  return 5
}

/** The next shorter standard runner for a drawer that is this deep inside. */
export function slideLength(depthMm: number): number {
  return Math.max(250, Math.floor(depthMm / 50) * 50)
}

const ROMAN_PREFIX: Record<ModuleInfo['role'], string> = {
  base: 'B',
  wall: 'W',
  tall: 'T',
  filler: 'F',
  appliance: 'A',
}

export function takeoff(graph: SceneGraphLike, options: TakeoffOptions): Takeoff {
  const result: Takeoff = {
    modules: [],
    doors: [],
    rails: 0,
    lifts: 0,
    sliding: [],
    accessories: {},
    parts: [],
    hardware: {
      hinge: 0,
      drawerSlide: 0,
      handle: 0,
      knob: 0,
      leg: 0,
      wallHanger: 0,
      shelfSupport: 0,
      fastenerKit: 0,
    } satisfies Record<HardwareKind, number>,
    appliances: {
      oven: 0,
      microwave: 0,
      dishwasher: 0,
      sink: 0,
      cooktopGas: 0,
      cooktopInduction: 0,
      fridge: 0,
      hood: 0,
      pullOutPantry: 0,
    } satisfies Record<ApplianceKind, number>,
    slabs: [],
    plinths: [],
    worktopJoints: 0,
    warnings: [],
  }
  const counters: Record<string, number> = {}

  const nodes = Object.values(graph.nodes).filter((node) => isShown(graph, node))
  const order = (n: SceneNode) => planOrder(graph, n)
  for (const node of nodes
    .filter((n) => n.type === 'cabinet-module')
    .sort((a, b) => compare(order(a), order(b))))
    readModule(graph, node, options, result, counters)
  for (const node of nodes.filter((n) => n.type === 'cabinet')) readRun(graph, node, result)
  return result
}

function isShown(graph: SceneGraphLike, node: SceneNode): boolean {
  for (let n: SceneNode | undefined = node; n; n = n.parentId ? graph.nodes[n.parentId] : undefined)
    if (n.visible === false) return false
  return true
}

/** Main run, then its legs, then wall units; left to right inside each. */
function planOrder(graph: SceneGraphLike, node: SceneNode): [number, string, number] {
  const parent = node.parentId ? graph.nodes[node.parentId] : undefined
  const x = (node.position as number[] | undefined)?.[0] ?? 0
  if (parent?.type === 'cabinet-module') {
    const below = planOrder(graph, parent)
    return [10 + below[0], below[1], below[2]]
  }
  const grandparent = parent?.parentId ? graph.nodes[parent.parentId]?.type : undefined
  const leg = grandparent === 'cabinet' ? 1 : 0
  const wall = parent?.runTier === 'wall' ? 20 : 0
  return [wall + leg, parent?.id ?? '', x]
}

function compare(a: [number, string, number], b: [number, string, number]) {
  return a[0] - b[0] || a[1].localeCompare(b[1]) || a[2] - b[2]
}

function readModule(
  graph: SceneGraphLike,
  raw: SceneNode,
  options: TakeoffOptions,
  out: Takeoff,
  counters: Record<string, number>,
) {
  const node = raw as unknown as CabinetModuleNode
  const isFiller = node.moduleKind === 'wall-filler' || node.moduleKind === 'corner-filler'
  const stack = isFiller ? [] : stackForCabinet(node)
  const appliances = stack.map(applianceOf).filter((a): a is ApplianceKind => a !== null)
  for (const appliance of appliances) out.appliances[appliance]++

  // Dishwashers, fridges and hoods stand on their own; the model draws a box round them only for looks.
  const standsAlone =
    stack.length > 0 &&
    stack.every(
      (c) =>
        c.type === 'dishwasher' || isFridgeCompartmentType(c.type) || isHoodCompartmentType(c.type),
    )
  const parent = raw.parentId ? graph.nodes[raw.parentId] : undefined
  const run = parent?.type === 'cabinet' ? (parent as unknown as CabinetNode) : null
  const hangs = parent?.type === 'cabinet-module' || run?.runTier === 'wall'
  const role: ModuleInfo['role'] = standsAlone
    ? 'appliance'
    : node.moduleKind === 'wall-filler'
      ? 'filler'
      : hangs
        ? 'wall'
        : node.cabinetType === 'tall' || run?.runTier === 'tall'
          ? 'tall'
          : 'base'
  const number = (counters[role] ?? 0) + 1
  counters[role] = number
  const label = `${ROMAN_PREFIX[role]}${number}`
  const topFinish = node.topFinish === 'none' ? 0 : node.topFinishHeight
  out.modules.push({
    id: raw.id,
    label,
    role,
    width: mm(node.width),
    depth: mm(node.depth),
    height: mm(node.carcassHeight + topFinish),
    hasCarcass: !standsAlone && role !== 'filler',
    appliances,
  })
  if (standsAlone) return

  const group = buildCabinetGeometry(node, geometryContext(graph, raw))
  const panels = panelsOf(group)
  disposeOf(group)

  const found: Omit<Part, 'id' | 'moduleId' | 'moduleLabel' | 'qty'>[] = []
  const backs: { w: number; h: number; t: number; top: boolean }[] = []
  const glassFrames: { key: string; w: number; rail: number; stile: number; t: number }[] = []
  const glassStiles = new Map<string, { height: number; center: number }>()
  let shelves = 0
  let drawers = 0

  const cornerRole = (
    run?.metadata as { cabinetCornerDerivedRun?: { role?: string } } | null | undefined
  )?.cabinetCornerDerivedRun?.role
  // The corner pocket of a leg sits behind the neighbouring cabinet: nobody sees its front.
  const hiddenFront =
    node.moduleKind === 'corner-filler' && (cornerRole === 'base-leg' || cornerRole === 'wall-leg')

  const side = panels.find(
    (p) => p.slot === 'carcass' && /side-(left|right)$/.test(p.name) && !/top-cabinet/.test(p.name),
  )
  const sideBottom = side ? side.position.y - side.size.y / 2 : 0
  const addDoor = (name: string, width: number, height: number, centerY: number) => {
    if (!side) return
    out.doors.push({
      moduleId: raw.id,
      width: Math.floor(width + 0.05),
      height: Math.floor(height + 0.05),
      hinge: hingeSide(name, stack),
      bottom: Math.round(mm(centerY - sideBottom) - height / 2),
      sideHeight: mm(side.size.y),
      overlay: node.frontOverlay !== 'inset',
    })
  }

  for (const { name, slot, size, position } of panels) {
    const x = mm(size.x)
    const y = mm(size.y)
    const z = mm(size.z)
    if (slot === 'carcass') {
      if (/drawer-side/.test(name)) {
        if (options.drawerSystem === 'box')
          found.push({
            kind: 'drawerSide',
            group: 'drawer',
            length: slideLength(z),
            width: y,
            thickness: 16,
            edgeLong: 1,
            edgeShort: 0,
          })
      } else if (/drawer-back/.test(name)) {
        // The inside back and the hidden inner front of the box are the same board.
        found.push({
          kind: 'drawerBack',
          group: 'drawer',
          length: x,
          width: y,
          thickness: 16,
          edgeLong: 1,
          edgeShort: 0,
        })
      } else if (/drawer-bottom/.test(name)) {
        found.push({
          kind: 'drawerBottom',
          group: 'back',
          length: slideLength(z),
          width: x,
          thickness: 4,
          edgeLong: 0,
          edgeShort: 0,
        })
      } else if (/-back(-\d+)?$/.test(name))
        backs.push({ w: x, h: y, t: z, top: /top-cabinet/.test(name) })
      else if (/side-(left|right)$/.test(name))
        found.push({
          kind: 'side',
          group: 'carcass',
          length: y,
          width: z,
          thickness: x,
          edgeLong: 1,
          edgeShort: 0,
        })
      else if (/shelf/.test(name)) {
        shelves++
        found.push({
          kind: 'shelf',
          group: 'carcass',
          length: x,
          width: z,
          thickness: y,
          edgeLong: 1,
          edgeShort: 0,
        })
      } else if (/deck/.test(name))
        found.push({
          kind: 'deck',
          group: 'carcass',
          length: x,
          width: z,
          thickness: y,
          edgeLong: 1,
          edgeShort: 0,
        })
      else if (/bottom$/.test(name))
        found.push({
          kind: 'bottom',
          group: 'carcass',
          length: x,
          width: z,
          thickness: y,
          edgeLong: 1,
          edgeShort: 0,
        })
      else if (/top-trim$/.test(name))
        found.push({
          kind: 'filler',
          group: 'front',
          length: x,
          width: y,
          thickness: mm(node.frontThickness),
          edgeLong: 2,
          edgeShort: 2,
        })
      else if (/top$/.test(name))
        found.push({
          kind: 'top',
          group: 'carcass',
          length: x,
          width: z,
          thickness: y,
          edgeLong: 1,
          edgeShort: 0,
        })
      else out.warnings.push({ code: 'unknownMesh', detail: `${label}: ${name} ${x}×${y}×${z}` })
    } else if (slot === 'front' && hiddenFront) {
      // Not ordered.
    } else if (slot === 'front') {
      const flat = [x, y, z].sort((a, b) => b - a)
      if (/drawer-front/.test(name)) {
        drawers++
        found.push({
          kind: 'drawerFront',
          group: 'front',
          length: x,
          width: y,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
      } else if (/filler/.test(name)) {
        found.push({
          kind: 'filler',
          group: 'front',
          length: y,
          width: x,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
      } else if (/false-front/.test(name)) {
        found.push({
          kind: 'filler',
          group: 'front',
          length: x,
          width: y,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
      } else if (/pantry.*front/.test(name)) {
        found.push({
          kind: 'door',
          group: 'front',
          length: y,
          width: x,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
      } else if (/-frame-/.test(name)) {
        if (/-frame-top$/.test(name))
          glassFrames.push({ key: name.replace(/-frame-top$/, ''), w: x, rail: y, stile: 0, t: z })
        if (/-frame-left$/.test(name))
          glassStiles.set(name.replace(/-frame-left$/, ''), { height: y, center: position.y })
      } else if (/door/.test(name) && /-frame$/.test(name)) {
        found.push({
          kind: 'glassDoor',
          group: 'front',
          length: y,
          width: x,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
        out.hardware.hinge += hingesFor(y)
        addDoor(name, x, y, position.y)
      } else if (/door/.test(name) && !/handle/.test(name)) {
        found.push({
          kind: 'door',
          group: 'front',
          length: y,
          width: x,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
        if (/door-lift/.test(name)) {
          out.lifts++
          continue
        }
        out.hardware.hinge += hingesFor(y)
        // The top cabinet has sides of its own; its doors are not drilled here.
        if (position.y - size.y / 2 < sideBottom + (side?.size.y ?? 0))
          addDoor(name, x, y, position.y)
      } else if (flat[1]! > 60)
        out.warnings.push({ code: 'unknownMesh', detail: `${label}: ${name} ${x}×${y}×${z}` })
    } else if (slot === 'plinth') out.plinths.push({ runId: raw.id, length: x, height: y })
    else if (slot === 'countertop') {
      if (isBoardTop(y, node.boardThickness)) found.push(boardTop(x, z, y))
      else
        out.slabs.push({
          runId: raw.id,
          kind: 'worktop',
          length: Math.max(x, z),
          depth: Math.min(x, z),
          thickness: y,
        })
    } else if (slot === 'hardware') {
      if (/standoff|stem|runner|slide/.test(name)) continue
      if (/handle/.test(name)) {
        if (node.handleStyle === 'knob') out.hardware.knob++
        else if (node.handleStyle === 'bar') out.hardware.handle++
      }
    }
  }

  for (const frame of glassFrames) {
    const stile = glassStiles.get(frame.key)
    const height = Math.round(((stile?.height ?? 0) + frame.rail * 2) * 10) / 10
    addDoor(frame.key, frame.w, height, stile?.center ?? 0)
    found.push({
      kind: 'glassDoor',
      group: 'front',
      length: height,
      width: frame.w,
      thickness: frame.t,
      edgeLong: 2,
      edgeShort: 2,
    })
    out.hardware.hinge += hingesFor(height)
  }

  // One overlaid back per carcass (and one per top cabinet), 2 mm in from every edge.
  const mainBacks = backs.filter((b) => !b.top)
  if (mainBacks.length > 0)
    found.push({
      kind: 'back',
      group: 'back',
      length: mm(node.carcassHeight) - 4,
      width: mm(node.width) - 4,
      thickness: 4,
      edgeLong: 0,
      edgeShort: 0,
    })
  if (backs.some((b) => b.top))
    found.push({
      kind: 'back',
      group: 'back',
      length: mm(node.topFinishHeight) - 4,
      width: mm(node.width) - 4,
      thickness: 4,
      edgeLong: 0,
      edgeShort: 0,
    })

  // Behind sliding doors the outer sides, the tops and the bottoms are cut to the full depth of the
  // run; the model draws their front strips as part of the run.
  if (run?.slidingDoors) {
    const ends = slidingEnds(graph, raw)
    const strip = mm(run.depth - node.depth)
    const outer = { side: Number(ends.left) + Number(ends.right), top: 1, bottom: 1 }
    for (const kind of ['side', 'top', 'bottom'] as const) {
      let left = outer[kind]
      for (const part of found)
        if (part.kind === kind && left > 0) {
          part.width += strip
          left--
        }
    }
  }

  // A drawer box needs a front and a back; the model only draws the back.
  if (options.drawerSystem === 'box')
    found.push(...found.filter((p) => p.kind === 'drawerBack').map((p) => ({ ...p })))

  for (const part of merge(found.map(wholeMillimetres))) {
    out.parts.push({
      ...part,
      id: `${label}-${out.parts.length + 1}`,
      moduleId: raw.id,
      moduleLabel: label,
    })
  }

  for (const accessory of (node.metadata as { accessories?: Accessory[] } | null)?.accessories ??
    [])
    if (ACCESSORIES.includes(accessory))
      out.accessories[accessory] = (out.accessories[accessory] ?? 0) + 1
  if ((node.metadata as { wardrobeRail?: boolean } | null)?.wardrobeRail)
    out.rails += Math.max(0, mm(node.width) - mm(node.boardThickness) * 2) / 1000
  if (role !== 'filler') {
    out.hardware.fastenerKit++
    out.hardware.shelfSupport += shelves * 4
    out.hardware.drawerSlide += drawers
    if (role === 'wall') out.hardware.wallHanger += 2
    else out.hardware.leg += node.width > 0.9 ? 6 : 4
  }
}

/** Whether a section stands at the left or right end of its run. */
function slidingEnds(graph: SceneGraphLike, module: SceneNode) {
  const at = (n: SceneNode) => (n.position as number[])[0]!
  const xs = (graph.nodes[module.parentId!]!.children ?? [])
    .map((id) => graph.nodes[id])
    .filter((n): n is SceneNode => n?.type === 'cabinet-module')
    .map(at)
  return { left: at(module) === Math.min(...xs), right: at(module) === Math.max(...xs) }
}

/** Saws are set in whole millimetres; a part is never rounded up past its space. */
function wholeMillimetres<T extends { length: number; width: number }>(part: T): T {
  return { ...part, length: Math.floor(part.length + 0.05), width: Math.floor(part.width + 0.05) }
}

function merge<T extends Omit<Part, 'id' | 'moduleId' | 'moduleLabel' | 'qty'>>(
  parts: T[],
): (T & { qty: number })[] {
  const merged = new Map<string, T & { qty: number }>()
  for (const part of parts) {
    const key = [
      part.kind,
      part.group,
      part.length,
      part.width,
      part.thickness,
      part.edgeLong,
      part.edgeShort,
    ].join('|')
    const existing = merged.get(key)
    if (existing) existing.qty++
    else merged.set(key, { ...part, qty: 1 })
  }
  return [...merged.values()]
}

const STANDARD_WORKTOP_LENGTH = 4100

/**
 * A chest of drawers or a television unit is topped with the board it is made of, not with a
 * kitchen worktop: its top is cut from the same sheets and edged all round.
 */
const isBoardTop = (thicknessMm: number, boardThickness: number) =>
  thicknessMm <= mm(boardThickness) + 0.5

function boardTop(
  x: number,
  z: number,
  thickness: number,
): Omit<Part, 'id' | 'moduleId' | 'moduleLabel' | 'qty'> {
  return {
    kind: 'top',
    group: 'carcass',
    length: Math.max(x, z),
    width: Math.min(x, z),
    thickness,
    edgeLong: 2,
    edgeShort: 2,
  }
}

function readRun(graph: SceneGraphLike, raw: SceneNode, out: Takeoff) {
  const node = raw as unknown as CabinetNode
  const group = buildCabinetGeometry(node, geometryContext(graph, raw))
  const panels = panelsOf(group)
  disposeOf(group)
  const extra: Omit<Part, 'id' | 'moduleId' | 'moduleLabel' | 'qty'>[] = []
  // Sliding doors are ordered as a system, by the size of one leaf with its frame.
  const leaves = panels.filter((p) => /^cabinet-sliding-door-\d+-profile-left$/.test(p.name))
  if (node.slidingDoors && leaves.length > 0) {
    const fillOf = panels.find((p) => /^cabinet-sliding-door-0-(panel|mirror)$/.test(p.name))!
    out.sliding.push({
      runId: raw.id,
      doors: leaves.length,
      width: Math.round(mm(fillOf.size.x) + mm(leaves[0]!.size.x) * 2),
      height: Math.round(mm(leaves[0]!.size.y)),
      fill: node.slidingDoors.fill,
      track: mm(panels.find((p) => p.name === 'cabinet-sliding-track-top')!.size.x) / 1000,
    })
  }
  for (const { name, slot, size } of panels) {
    const x = mm(size.x)
    const y = mm(size.y)
    const z = mm(size.z)
    if (/^cabinet-sliding-/.test(name)) continue
    if (slot === 'countertop') {
      const kind = /waterfall/.test(name) ? 'waterfall' : /bar-slab/.test(name) ? 'bar' : 'worktop'
      const slab =
        kind === 'waterfall'
          ? { length: y, depth: z, thickness: x }
          : { length: Math.max(x, z), depth: Math.min(x, z), thickness: y }
      if (kind === 'worktop' && isBoardTop(slab.thickness, node.boardThickness)) {
        extra.push(boardTop(x, z, y))
        continue
      }
      out.slabs.push({ runId: raw.id, kind, ...slab })
      if (slab.length > STANDARD_WORKTOP_LENGTH) {
        out.worktopJoints += Math.ceil(slab.length / STANDARD_WORKTOP_LENGTH) - 1
        out.warnings.push({ code: 'worktopTooLong', detail: `${slab.length} mm` })
      }
    } else if (slot === 'plinth') out.plinths.push({ runId: raw.id, length: x, height: y })
    else if (slot === 'front') {
      if (/back-panel/.test(name))
        extra.push({
          kind: 'backPanel',
          group: 'front',
          length: x,
          width: y,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
      else
        extra.push({
          kind: 'endPanel',
          group: 'front',
          length: y,
          width: x,
          thickness: z,
          edgeLong: 2,
          edgeShort: 2,
        })
    }
  }
  for (const part of merge(extra.map(wholeMillimetres)))
    out.parts.push({ ...part, id: `R-${out.parts.length + 1}`, moduleId: raw.id, moduleLabel: 'R' })
  // The leg of an L: its worktop meets the source run's.
  const derived = (node.metadata as { cabinetCornerDerivedRun?: { role?: string } } | null)
    ?.cabinetCornerDerivedRun
  if (derived?.role === 'base-leg' && panels.some((p) => p.name === 'cabinet-run-countertop'))
    out.worktopJoints++
}
