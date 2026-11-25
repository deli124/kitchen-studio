import type { AnyNodeId, CabinetModuleNode, CabinetNode } from '@pascal-app/core'
import { createSceneApi, useScene } from '@pascal-app/core'
import { applyCabinetModuleInsertion, cabinetModuleForRunInsertion } from './insertion'
import { cabinetModulePanelContext } from './panel-context'
import { cabinetModuleSupportsPresets } from './panel-visibility'
import { type CabinetPresetId, cabinetPresetById } from './presets'
import { moduleMaxX, moduleMinX, planRunModuleInsertion, runWallConstraints } from './run-layout'
import {
  addWallChildAbove,
  applyCabinetModuleFrontPatch,
  backAlignZ,
  bumpCabinetRunLayoutRevision,
  type CabinetRunStylePatch,
  cabinetCeilingGap,
  cabinetModulesForRun,
  cornerPinnedEndsForRun,
  runModuleBaseY,
  syncCornerRunsFromRunSources,
  syncCornerRunsFromSourceModule,
  syncCornerStyleGroupFromRun,
  wallChildOf,
} from './run-ops'
import {
  bumpRunLayoutRevisionViaStore,
  type CabinetEditableNode,
  reflowRunModules,
} from './run-panel'
import { CabinetModuleNode as ModuleSchema } from './schema'
import {
  backAnchoredModuleZ,
  type CabinetCompartment,
  clampCabinetCarcassHeightForStack,
  isHoodCompartmentType,
  minCabinetCarcassHeightForStack,
} from './stack'
import { MIN_PRACTICAL_TOP_CABINET_HEIGHT } from './validation'

/**
 * Edits of one cabinet, shared by the panels that offer them. Each returns false, and changes
 * nothing, when the row has no room for the edit.
 */

type CabinetNodes = Record<string, CabinetEditableNode | undefined>

const cabinetOf = (id: AnyNodeId) =>
  useScene.getState().nodes[id] as CabinetEditableNode | undefined

function contextOf(node: CabinetModuleNode) {
  const { nodes } = useScene.getState()
  const context = cabinetModulePanelContext(node, nodes)
  return context && { ...context, modules: cabinetModulesForRun(context.parentRun, nodes) }
}

export function updateCabinet(id: AnyNodeId, patch: Partial<CabinetEditableNode>): boolean {
  const scene = useScene.getState()
  const before = cabinetOf(id)
  if (!before) return false
  const next = { ...patch }
  const context = before.type === 'cabinet-module' ? contextOf(before) : null
  if (before.type === 'cabinet-module') {
    if (typeof next.carcassHeight === 'number')
      next.carcassHeight = clampCabinetCarcassHeightForStack(before, next.carcassHeight, next.stack)
    const front: CabinetRunStylePatch = {}
    if ('frontStyle' in next) front.frontStyle = next.frontStyle
    if ('frontOverlay' in next) front.frontOverlay = next.frontOverlay
    if ('handleStyle' in next) front.handleStyle = next.handleStyle
    if ('handlePosition' in next) front.handlePosition = next.handlePosition
    if (Object.keys(front).length > 0)
      applyCabinetModuleFrontPatch({
        module: before,
        patch: front,
        sceneApi: createSceneApi(useScene),
      })
  }
  if (context && typeof next.frontGap === 'number') {
    const { frontGap } = next
    scene.updateNode(context.parentRun.id as AnyNodeId, { frontGap })
    for (const module of context.modules) {
      scene.updateNode(module.id as AnyNodeId, { frontGap })
      const wallChild = wallChildOf(module, scene.nodes as CabinetNodes)
      if (wallChild) scene.updateNode(wallChild.id as AnyNodeId, { frontGap })
    }
    bumpRunLayoutRevisionViaStore(scene, context.parentRun)
    syncCornerStyleGroupFromRun({
      run: context.parentRun,
      patch: { frontGap },
      sceneApi: createSceneApi(useScene),
    })
    return true
  }
  if (context?.reflowModule && typeof next.width === 'number')
    return reflowRunModules({
      modules: context.modules,
      parentRun: context.parentRun,
      patch: next as Partial<CabinetModuleNode>,
      scene,
      selected: context.reflowModule,
    })
  if (context && before.type === 'cabinet-module' && typeof next.depth === 'number') {
    const position = next.position as CabinetModuleNode['position'] | undefined
    next.position = [
      position?.[0] ?? before.position[0],
      position?.[1] ?? before.position[1],
      backAnchoredModuleZ(before.position[2], before.depth, next.depth),
    ]
  }
  scene.updateNode(id, next)
  const live = cabinetOf(id)
  if (live?.type === 'cabinet-module' && live.parentId) {
    scene.markDirty(live.parentId as AnyNodeId)
    const parent = cabinetOf(live.parentId as AnyNodeId)
    const affectsRunLayout =
      'stack' in next ||
      'carcassHeight' in next ||
      'cabinetType' in next ||
      'position' in next ||
      'depth' in next ||
      'width' in next
    if (parent?.type === 'cabinet' && affectsRunLayout) {
      bumpRunLayoutRevisionViaStore(scene, parent)
      syncCornerRunsFromSourceModule({
        module: live,
        previousModule: before.type === 'cabinet-module' ? before : undefined,
        run: parent,
        sceneApi: createSceneApi(useScene),
      })
    }
  }
  // Keep a nested wall cabinet's back flush with its base when the base depth changes.
  if ('depth' in next && live?.type === 'cabinet-module') {
    const wallChild = wallChildOf(live, scene.nodes as CabinetNodes)
    if (wallChild) {
      scene.updateNode(wallChild.id as AnyNodeId, {
        position: [
          wallChild.position[0],
          wallChild.position[1],
          backAlignZ(live.depth, wallChild.depth),
        ],
      })
      scene.markDirty(live.id as AnyNodeId)
    }
  }
  return true
}

/** A tall cabinet has no room for a wall unit above it. */
function removeWallChildForTall(target: CabinetEditableNode, patch: Partial<CabinetModuleNode>) {
  if (target.type !== 'cabinet-module' || patch.cabinetType !== 'tall') return
  const scene = useScene.getState()
  const child = wallChildOf(target, scene.nodes as CabinetNodes)
  if (child) scene.deleteNode(child.id as AnyNodeId)
}

export function setCabinetStack(
  id: AnyNodeId,
  stack: CabinetCompartment[],
  extra: Partial<CabinetModuleNode> = {},
): boolean {
  const node = cabinetOf(id)
  if (!node) return false
  const patch = { ...extra, stack }
  const minimum = minCabinetCarcassHeightForStack({ ...node, stack })
  if ((patch.carcassHeight ?? node.carcassHeight) < minimum) patch.carcassHeight = minimum
  const context = node.type === 'cabinet-module' ? contextOf(node) : null
  if (context?.reflowModule && patch.width) {
    const applied = reflowRunModules({
      modules: context.modules,
      parentRun: context.parentRun,
      patch,
      scene: useScene.getState(),
      selected: context.reflowModule,
    })
    if (applied) removeWallChildForTall(context.reflowModule, patch)
    return applied
  }
  removeWallChildForTall(node, patch)
  return updateCabinet(id, patch)
}

export function applyCabinetPreset(id: AnyNodeId, presetId: CabinetPresetId): boolean {
  const node = cabinetOf(id)
  if (node?.type !== 'cabinet-module' || !cabinetModuleSupportsPresets(node)) return false
  const context = contextOf(node)
  const patch = cabinetPresetById(presetId).createPatch(context?.parentRun)
  const reflowModule = context?.reflowModule
  const next: Partial<CabinetModuleNode> = {
    ...patch,
    position: [
      node.position[0],
      reflowModule ? runModuleBaseY(context.parentRun) : node.position[1],
      typeof patch.depth === 'number'
        ? backAnchoredModuleZ(node.position[2], node.depth, patch.depth)
        : node.position[2],
    ],
  }
  if (!reflowModule) {
    removeWallChildForTall(node, patch)
    return updateCabinet(id, next)
  }
  const applied = reflowRunModules({
    modules: context.modules,
    parentRun: context.parentRun,
    patch: next,
    scene: useScene.getState(),
    selected: reflowModule,
  })
  if (applied) removeWallChildForTall(reflowModule, patch)
  return applied
}

/** A cabinet this far below the ceiling still clears an uneven one. */
const CEILING_CLEARANCE = 0.02

/** Closes the gap above a cabinet with another row, or with a strip where no shelf would fit. */
export function setCabinetToCeiling(id: AnyNodeId, on: boolean): boolean {
  const node = cabinetOf(id)
  if (node?.type !== 'cabinet-module') return false
  if (!on) return updateCabinet(id, { topFinish: 'none' } as Partial<CabinetModuleNode>)
  const gap = cabinetCeilingGap(node, useScene.getState().nodes) - CEILING_CLEARANCE
  if (gap < 0.03) return false
  return updateCabinet(id, {
    topFinish: gap >= MIN_PRACTICAL_TOP_CABINET_HEIGHT ? 'top-cabinet' : 'trim',
    topFinishHeight: gap,
    topFinishDepth: node.depth,
  } as Partial<CabinetModuleNode>)
}

/** What hangs above a base cabinet. */
export function setCabinetAbove(id: AnyNodeId, above: 'none' | 'cabinet' | 'hood'): boolean {
  const node = cabinetOf(id)
  const run = node?.type === 'cabinet-module' ? contextOf(node)?.parentRun : undefined
  if (node?.type !== 'cabinet-module' || !run) return false
  const scene = useScene.getState()
  const current = wallChildOf(node, scene.nodes)
  if (current) scene.deleteNode(current.id as AnyNodeId)
  scene.markDirty(id)
  if (above === 'none') return true
  // Like the wall units already there: as tall, and as close to the ceiling.
  const like = Object.values(useScene.getState().nodes).find(
    (n): n is CabinetModuleNode =>
      n.type === 'cabinet-module' &&
      !isHoodCompartmentType(n.stack?.[0]?.type ?? 'door') &&
      useScene.getState().nodes[n.parentId as AnyNodeId]?.type === 'cabinet-module',
  )
  const added = addWallChildAbove({
    kind: above,
    module: node,
    run,
    sceneApi: createSceneApi(useScene),
  })
  if (!added) return false
  if (above === 'cabinet')
    useScene.getState().updateNode(added, {
      boardThickness: node.boardThickness,
      frontThickness: node.frontThickness,
      frontStyle: node.frontStyle,
      handleStyle: node.handleStyle,
      ...(like && {
        carcassHeight: like.carcassHeight,
        topFinish: like.topFinish,
        topFinishHeight: like.topFinishHeight,
        topFinishDepth: like.topFinishDepth,
      }),
    })
  return true
}

/** What adding a cabinet next to another would do to the row. */
export function planCabinetBeside({
  node,
  run,
  side,
  presetId,
}: {
  node: CabinetModuleNode
  run: CabinetNode
  side: 'left' | 'right'
  presetId: CabinetPresetId
}) {
  const { nodes } = useScene.getState()
  const modules = cabinetModulesForRun(run, nodes)
  const patch = cabinetPresetById(presetId).createPatch(run)
  const module = cabinetModuleForRunInsertion(
    ModuleSchema.parse({
      ...patch,
      parentId: run.id,
      position: [
        side === 'left'
          ? moduleMinX(node) - (patch.width ?? 0.5) / 2
          : moduleMaxX(node) + (patch.width ?? 0.5) / 2,
        runModuleBaseY(run),
        backAnchoredModuleZ(node.position[2], node.depth, patch.depth ?? run.depth),
      ],
    }),
    run,
  )
  const plan = planRunModuleInsertion({
    modules,
    insertion: module,
    wallConstraints: runWallConstraints(run, modules, nodes, { widthGrowth: module.width }),
    fillerIds: new Set(
      modules.filter((entry) => entry.moduleKind === 'corner-filler').map((entry) => entry.id),
    ),
    preserveEnds: cornerPinnedEndsForRun(modules),
    anchorInsertionSide: side === 'left' ? 'right' : 'left',
  })
  return { module, plan }
}

/** Adds a cabinet next to another one. Null when the row has no room for it. */
export function addCabinetBeside(
  id: AnyNodeId,
  side: 'left' | 'right',
  presetId: CabinetPresetId,
): AnyNodeId | null {
  const node = cabinetOf(id)
  if (node?.type !== 'cabinet-module') return null
  const run = node.parentId ? cabinetOf(node.parentId as AnyNodeId) : undefined
  if (run?.type !== 'cabinet') return null
  const { module, plan } = planCabinetBeside({ node, run, side, presetId })
  if (!plan.ok) return null
  const api = createSceneApi(useScene)
  const added = applyCabinetModuleInsertion({ module, plan, run, sceneApi: api })
  if (!added) return null
  syncCornerRunsFromRunSources({ run: api.get<CabinetNode>(run.id) ?? run, sceneApi: api })
  bumpCabinetRunLayoutRevision(api, run)
  return added as AnyNodeId
}
