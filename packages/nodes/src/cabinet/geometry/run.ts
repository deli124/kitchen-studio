import type { CabinetModuleNode, CabinetNode, GeometryContext } from '@pascal-app/core'
import type { ColorPreset, RenderShading } from '@pascal-app/viewer'
import { Group, Mesh } from 'three'
import { getCabinetCountertopLayout } from '../countertop-layout'
import { getRunSpans } from '../run-layout'
import { buildFrontGeometry } from './fronts'
import { addBox, getCabinetSlotMaterials, mirrorMaterial } from './shared'
import { cutSinkIntoCountertop } from './sink'

export function getRunModules(ctx?: GeometryContext): CabinetModuleNode[] {
  return (ctx?.children ?? []).filter(
    (child): child is CabinetModuleNode => child.type === 'cabinet-module',
  )
}

export function buildCabinetRunGeometry(
  node: CabinetNode,
  ctx: GeometryContext | undefined,
  shading: RenderShading,
  textures: boolean,
  colorPreset: ColorPreset,
  sceneTheme: string | undefined,
): Group | null {
  const modules = getRunModules(ctx)
  if (modules.length === 0) return null

  const group = new Group()
  const materials = getCabinetSlotMaterials(node, ctx, shading, textures, colorPreset, sceneTheme)
  const plinth = node.showPlinth ? node.plinthHeight : 0
  // Toe-kicks follow the floor footprint, regardless of countertop or tall-unit height.
  const floorSpans = getRunSpans(
    modules.map((module) => ({
      ...module,
      cabinetType: 'base' as const,
      carcassHeight: 1,
      position: [module.position[0], 0, module.position[2]] as [number, number, number],
    })),
  )
  for (const span of floorSpans) {
    const toeKickDepth = node.showPlinth
      ? Math.min(node.toeKickDepth, span.depth - node.boardThickness * 2)
      : 0
    const plinthDepth = Math.max(
      node.boardThickness,
      span.depth - toeKickDepth + (node.slidingDoors ? node.depth - span.depth : 0),
    )
    if (node.showPlinth && plinth > 0) {
      addBox(
        group,
        [span.width, plinth, plinthDepth],
        [span.centerX, plinth / 2, span.minZ + plinthDepth / 2],
        materials.plinth,
        'cabinet-run-plinth',
        'plinth',
      )
    }
  }
  for (const layout of getCabinetCountertopLayout(node, ctx)) {
    const { span, backOverhang, countertop: slab, bar, sinkCuts } = layout
    const { leftOverhang, rightOverhang, exposedLeft, exposedRight } = layout.ends

    // Finished decorative back panel (island backs are visible) — floor to
    // countertop plane, flush against the carcass back face.
    if (node.withFinishedBack) {
      addBox(
        group,
        [span.width, span.topY, node.boardThickness],
        [span.centerX, span.topY / 2, span.minZ - node.boardThickness / 2],
        materials.front,
        'cabinet-run-back-panel',
        'front',
      )
    }

    if (node.withFinishedEnds) {
      for (const side of ['left', 'right'] as const) {
        const exposed = side === 'left' ? exposedLeft : exposedRight
        if (!exposed) continue
        const endPanel = new Mesh(
          buildFrontGeometry({ ...node, handleStyle: 'none' }, span.depth, span.topY, false, null),
          materials.front,
        )
        endPanel.name = `cabinet-run-finished-end-${side}`
        endPanel.position.set(
          side === 'left'
            ? span.minX - node.frontThickness / 2
            : span.maxX + node.frontThickness / 2,
          span.topY / 2,
          span.centerZ,
        )
        endPanel.rotation.y = side === 'left' ? -Math.PI / 2 : Math.PI / 2
        endPanel.castShadow = true
        endPanel.receiveShadow = true
        endPanel.userData.slotId = 'front'
        group.add(endPanel)
      }
    }

    if (bar) {
      addBox(
        group,
        bar.support.size,
        bar.support.position,
        materials.front,
        'cabinet-run-bar-support',
        'front',
      )
      addBox(
        group,
        bar.slab.size,
        bar.slab.position,
        materials.countertop,
        'cabinet-run-bar-slab',
        'countertop',
      )
    }

    // Waterfall ends: the slab material drops to the floor on exposed run
    // ends (skipped where a neighbor abuts or a side bar occupies the end).
    if (node.withWaterfall && span.hasCountertop && node.countertopThickness > 0) {
      const slabDepth = span.depth + node.countertopOverhang + backOverhang
      const slabCenterZ = span.centerZ + (node.countertopOverhang - backOverhang) / 2
      for (const side of ['left', 'right'] as const) {
        if (side === 'left' ? !exposedLeft : !exposedRight) continue
        const sign = side === 'left' ? -1 : 1
        const outerX = side === 'left' ? span.minX - leftOverhang : span.maxX + rightOverhang
        // Outer face flush with the slab edge; the slab covers the panel top.
        addBox(
          group,
          [node.countertopThickness, span.topY, slabDepth],
          [outerX - sign * (node.countertopThickness / 2), span.topY / 2, slabCenterZ],
          materials.countertop,
          `cabinet-run-waterfall-${side}`,
          'countertop',
        )
      }
    }

    if (slab) {
      const countertop = addBox(
        group,
        slab.size,
        slab.position,
        materials.countertop,
        'cabinet-run-countertop',
        'countertop',
      )

      if (sinkCuts.length > 0) {
        group.remove(countertop)
        let cut: Mesh = countertop
        for (const sinkCut of sinkCuts) {
          const next = cutSinkIntoCountertop(
            cut,
            sinkCut.bowls,
            sinkCut.x,
            sinkCut.z,
            node.countertopThickness,
          )
          cut.geometry.dispose()
          cut = next
        }
        group.add(cut)
      }
    }
  }

  if (node.slidingDoors) addSlidingDoors(group, node, modules, materials)

  return group
}

/** Doors slide past each other by this much, so no gap shows when they are shut. */
export const SLIDING_OVERLAP = 0.03
const SLIDING_FRAME = 0.03
const SLIDING_PANEL = 0.01
const SLIDING_TRACK = 0.04

function addSlidingDoors(
  group: Group,
  node: CabinetNode,
  modules: CabinetModuleNode[],
  materials: ReturnType<typeof getCabinetSlotMaterials>,
) {
  const { count, fill } = node.slidingDoors!
  const left = Math.min(...modules.map((m) => m.position[0] - m.width / 2))
  const right = Math.max(...modules.map((m) => m.position[0] + m.width / 2))
  const bottom = Math.min(...modules.map((m) => m.position[1]))
  const top = Math.max(...modules.map((m) => m.position[1] + m.carcassHeight))
  const front = node.depth / 2
  // The outer sides, the top and the bottom run forward past the sections to the doors.
  const board = node.boardThickness
  const back = Math.max(...modules.map((m) => m.position[2] + m.depth / 2))
  for (const [end, x] of [
    ['left', left + board / 2],
    ['right', right - board / 2],
  ] as const)
    addBox(
      group,
      [board, top - bottom, front - back],
      [x, (bottom + top) / 2, (front + back) / 2],
      materials.carcass,
      `cabinet-sliding-cheek-${end}`,
      'carcass',
    )
  for (const [end, y] of [
    ['bottom', bottom + board / 2],
    ['top', top - board / 2],
  ] as const)
    addBox(
      group,
      [right - left - board * 2, board, front - back],
      [(left + right) / 2, y, (front + back) / 2],
      materials.carcass,
      `cabinet-sliding-strip-${end}`,
      'carcass',
    )
  const width = right - left - board * 2
  const center = (left + right) / 2
  for (const [end, y] of [
    ['top', top - board - SLIDING_TRACK / 2],
    ['bottom', bottom + board + 0.005],
  ] as const)
    addBox(
      group,
      [width, end === 'top' ? SLIDING_TRACK : 0.01, 0.08],
      [center, y, front - 0.045],
      materials.hardware,
      `cabinet-sliding-track-${end}`,
      'hardware',
    )
  const doorWidth = (width + (count - 1) * SLIDING_OVERLAP) / count
  const low = bottom + board + 0.012
  const doorHeight = top - board - SLIDING_TRACK / 2 - low
  const open = node.operationState ?? 0
  for (let i = 0; i < count; i++) {
    const closed = left + board + doorWidth / 2 + i * (doorWidth - SLIDING_OVERLAP)
    // Every second door stands on the back track and slides behind its neighbour.
    const shift = i % 2 === 1 ? -(doorWidth - SLIDING_OVERLAP) * open : 0
    const x = closed + shift
    const z = front - (i % 2 === 0 ? 0.02 : 0.06)
    const name = `cabinet-sliding-door-${i}`
    const y = low + doorHeight / 2
    addBox(
      group,
      [doorWidth - SLIDING_FRAME * 2, doorHeight - SLIDING_FRAME * 2, SLIDING_PANEL],
      [x, y, z],
      fill === 'mirror' ? mirrorMaterial : materials.front,
      `${name}-${fill}`,
      fill === 'mirror' ? 'hardware' : 'front',
    )
    for (const side of [-1, 1]) {
      addBox(
        group,
        [SLIDING_FRAME, doorHeight, 0.026],
        [x + (side * (doorWidth - SLIDING_FRAME)) / 2, y, z],
        materials.hardware,
        `${name}-profile-${side < 0 ? 'left' : 'right'}`,
        'hardware',
      )
      addBox(
        group,
        [doorWidth - SLIDING_FRAME * 2, SLIDING_FRAME, 0.02],
        [x, y + (side * (doorHeight - SLIDING_FRAME)) / 2, z],
        materials.hardware,
        `${name}-profile-${side < 0 ? 'bottom' : 'top'}`,
        'hardware',
      )
    }
  }
}
