import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  CabinetModuleNode,
  CabinetNode,
  CeilingNode,
  DoorNode,
  LevelNode,
  type SceneApi,
  SiteNode,
  SlabNode,
  WallNode,
  WindowNode,
  ZoneNode,
} from '@pascal-app/core'
import {
  addCornerRun,
  addWallChildAbove,
  type CabinetPresetId,
  cabinetModulesForRun,
  cabinetPresetById,
  wallChildOf,
} from '@pascal-app/nodes/kitchen'
import { z } from 'zod'
import { createMemoryScene } from './memory-scene'
import type { SceneGraphLike } from './types'

/** Sizes in millimetres, measured between finished walls. */
export const KitchenBriefSchema = z.object({
  shape: z.enum(['I', 'L', 'U', 'wardrobe']),
  roomWidth: z.number().int().min(1800).max(8000),
  roomDepth: z.number().int().min(1800).max(8000),
  /** L and U shapes: how far the side run goes, measured from the corner of the room. */
  legLength: z.number().int().min(1100).max(8000),
  ceiling: z.number().int().min(2200).max(4000),
  fridge: z.boolean(),
  dishwasher: z.boolean(),
  oven: z.boolean(),
  hob: z.enum(['induction', 'gas']),
  uppers: z.boolean(),
  hood: z.boolean(),
  frontStyle: z.enum(['slab', 'shaker', 'raised-arch']),
  handle: z.enum(['bar', 'knob', 'cutout', 'none']),
})
export type KitchenBrief = z.infer<typeof KitchenBriefSchema>

export const DEFAULT_BRIEF: KitchenBrief = {
  shape: 'L',
  roomWidth: 3600,
  roomDepth: 3000,
  legLength: 2300,
  ceiling: 2700,
  fridge: true,
  dishwasher: true,
  oven: true,
  hob: 'induction',
  uppers: true,
  hood: true,
  frontStyle: 'slab',
  handle: 'bar',
}

const BOARD = 0.016
const FRONT = 0.016
const WALL = 0.1
const DEPTH = 0.6
const CARCASS = 0.72
const PLINTH = 0.1
const WORKTOP = 0.038
const CORNER = 0.6
const LEG_FIRST = 0.5
/** Wall units hang this far above the floor. */
const UPPER_HEIGHT = 0.72
const MIN_FILL = 0.3
const MAX_FILL = 0.6

type Unit = {
  preset: CabinetPresetId
  width: number
  patch?: Partial<CabinetModuleNode>
  upper: 'cabinet' | 'hood' | null
}

export class LayoutError extends Error {
  constructor(
    readonly code: 'tooNarrow' | 'tooShallow',
    /** Smallest length that would work, in mm. */
    readonly needed: number,
  ) {
    super(`${code}: ${needed}`)
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000

/**
 * Splits a gap into cabinets between 300 and 600 mm on a 10 mm grid. The last one takes the odd
 * millimetres, so the row always ends exactly at the wall.
 */
export function fillWidths(gap: number): number[] {
  if (gap < MIN_FILL - 1e-9) return []
  const count = Math.ceil(round(gap) / MAX_FILL)
  const width = Math.floor(round(gap / count) * 100 + 1e-6) / 100
  const widths = Array(count).fill(round(width)) as number[]
  let rest = round(gap - width * count)
  for (let i = 0; i < count && rest >= 0.01 - 1e-9; i++) {
    widths[i] = round(widths[i]! + 0.01)
    rest = round(rest - 0.01)
  }
  widths[count - 1] = round(widths[count - 1]! + rest)
  return widths
}

const doorStack = (width: number): Partial<CabinetModuleNode> => ({
  stack: [
    { id: 'door', type: 'door', doorType: width > 0.5 ? 'double' : 'single-left', shelfCount: 1 },
  ],
})

function baseUnit(width: number, index: number): Unit {
  return index % 2 === 0
    ? { preset: 'drawer-base', width, upper: 'cabinet' }
    : { preset: 'base-door', width, patch: doorStack(width), upper: 'cabinet' }
}

function mainUnits(brief: KitchenBrief, length: number, corner: boolean): Unit[] {
  const fridge: Unit[] = brief.fridge ? [{ preset: 'fridge-single', width: 0.6, upper: null }] : []
  const sink: Unit = { preset: 'sink-base', width: 0.6, upper: 'cabinet' }
  const dishwasher: Unit[] = brief.dishwasher
    ? [{ preset: 'dishwasher', width: 0.6, upper: 'cabinet' }]
    : []
  const cooktop = brief.hob === 'gas' ? 'cooktop-gas' : 'cooktop-induction'
  const hobStack = cabinetPresetById(cooktop).createPatch().stack ?? []
  const hob: Unit = {
    preset: cooktop,
    width: 0.6,
    upper: brief.hood ? 'hood' : 'cabinet',
    patch: brief.oven
      ? {
          name: 'Oven and Hob Base', // The hob takes 80 mm of the carcass; the oven fills the rest so no slot is left open.
          stack: [{ id: 'oven', type: 'oven', height: round(CARCASS - 0.08) }, hobStack.at(-1)!],
        }
      : undefined,
  }
  const fixed = [...fridge, sink, ...dishwasher, hob]
  const used = fixed.reduce((sum, u) => sum + u.width, 0)
  // A prep cabinet between sink and hob is not optional.
  if (length - used < MIN_FILL - 1e-9) throw new LayoutError('tooNarrow', 0)
  const widths = fillWidths(round(length - used))
  // The unit next to a corner must be a plain cabinet, so a lone prep cabinet is split in two
  // when it can be, and otherwise goes to the corner side.
  if (corner && widths.length === 1 && widths[0]! >= MIN_FILL * 2 - 1e-9) {
    const halfWidth = Math.floor((widths[0]! / 2) * 100 + 1e-6) / 100
    widths.splice(0, 1, halfWidth, round(widths[0]! - halfWidth))
  }
  const fills = widths.map(baseUnit)
  if (corner && fills.length === 1) return [...fridge, sink, ...dishwasher, hob, ...fills]
  const between = Math.max(1, Math.ceil(fills.length / 2))
  return [...fridge, sink, ...dishwasher, ...fills.slice(0, between), hob, ...fills.slice(between)]
}

export type MemoryScene = ReturnType<typeof createMemoryScene>

/** Four walls, floor, ceiling, a door opposite the furniture and a window on the left. */
function addRoom(scene: MemoryScene, W: number, D: number, height: number, name: string) {
  const add = <T extends { id: string }>(node: T, parent?: string): T => {
    scene.createNode(node as unknown as AnyNode, parent as AnyNodeId | undefined)
    return node
  }

  // A tight site keeps the opening camera close to the kitchen.
  const margin = 1
  const site = add(
    SiteNode.parse({
      name: 'Site',
      polygon: {
        type: 'polygon',
        points: [
          [-margin, -margin],
          [W + margin, -margin],
          [W + margin, D + margin],
          [-margin, D + margin],
        ],
      },
    }),
  )
  const building = add(BuildingNode.parse({ name: 'Kitchen' }), site.id)
  const level = add(LevelNode.parse({ level: 0, height }), building.id)
  const half = WALL / 2
  const corners: [number, number][] = [
    [-half, -half],
    [W + half, -half],
    [W + half, D + half],
    [-half, D + half],
  ]
  const walls = corners.map((start, i) =>
    add(WallNode.parse({ start, end: corners[(i + 1) % 4]!, thickness: WALL, height }), level.id),
  )
  const inside: [number, number][] = [
    [0, 0],
    [W, 0],
    [W, D],
    [0, D],
  ]
  add(SlabNode.parse({ polygon: inside }), level.id)
  add(CeilingNode.parse({ polygon: inside, height }), level.id)
  // Named here so the editor shows "Kitchen" in the user's language instead of "Room 1".
  add(ZoneNode.parse({ name, polygon: inside }), level.id)
  // Wall-local x runs along the wall from its start.
  add(
    DoorNode.parse({
      position: [Math.min(1, W / 2), 1.05, 0],
      wallId: walls[2]!.id,
      width: 0.9,
      height: 2.1,
    }),
    walls[2]!.id,
  )
  add(
    WindowNode.parse({
      position: [D / 2, 1.5, 0],
      wallId: walls[3]!.id,
      width: Math.min(1.5, D * 0.5),
      height: 1.4,
    }),
    walls[3]!.id,
  )

  return { level: level.id, add }
}

/** Builds a furnished kitchen from measurements. Throws LayoutError when it cannot fit. */
export function buildKitchen(input: KitchenBrief): SceneGraphLike {
  const brief = KitchenBriefSchema.parse(input)
  if (brief.shape === 'wardrobe') return buildWardrobe(brief)
  const scene = createMemoryScene()
  const { level } = addRoom(
    scene,
    brief.roomWidth / 1000,
    brief.roomDepth / 1000,
    brief.ceiling / 1000,
    'Kitchen',
  )
  addKitchen(scene, level, brief)
  return {
    nodes: scene.nodes as unknown as SceneGraphLike['nodes'],
    rootNodeIds: scene.rootNodeIds,
  }
}

/**
 * The cabinets alone, along the wall z = 0 from x = 0, with the side run at the right end. Checks
 * everything before it adds the first node, so a kitchen that does not fit leaves nothing behind.
 */
export function addKitchen(scene: MemoryScene, level: string, brief: KitchenBrief) {
  const W = brief.roomWidth / 1000
  const D = brief.roomDepth / 1000
  const isL = brief.shape === 'L' || brief.shape === 'U'
  const isU = brief.shape === 'U'
  const mainLength = isU ? W - CORNER * 2 : isL ? W - CORNER : W
  // In a U the fridge stands at the end of the left side, and both corners need a plain cabinet.
  const fixed =
    0.6 * (2 + Number(brief.fridge && !isU) + Number(brief.dishwasher)) + MIN_FILL * (isU ? 2 : 1)
  if (mainLength < fixed - 1e-9)
    throw new LayoutError('tooNarrow', Math.ceil((fixed + CORNER * (isU ? 2 : isL ? 1 : 0)) * 1000))
  const legMin = CORNER + LEG_FIRST + (isU && brief.fridge ? 0.6 : 0)
  const legLength = Math.min(brief.legLength / 1000, D)
  if (isL && legLength < legMin) throw new LayoutError('tooShallow', Math.ceil(legMin * 1000))

  const units = isU ? uUnits(brief, mainLength) : mainUnits(brief, mainLength, isL)
  const run = CabinetNode.parse({
    name: 'Kitchen run',
    runTier: 'base',
    position: [0, 0, DEPTH / 2],
    depth: DEPTH,
    carcassHeight: CARCASS,
    plinthHeight: PLINTH,
    boardThickness: BOARD,
    frontThickness: FRONT,
    frontStyle: brief.frontStyle,
    handleStyle: brief.handle,
    countertopThickness: WORKTOP,
  })
  scene.createNode(run as unknown as AnyNode, level as AnyNodeId)
  const modules = placeUnits(scene.api, run, units, isU ? CORNER : 0)

  if (isL) addLeg(scene.api, run, modules.at(-1)!, 'right', legLength, false)
  if (isU) addLeg(scene.api, run, modules[0]!, 'left', legLength, brief.fridge)
  if (brief.uppers || brief.hood) addUppers(scene.api, brief, modules)
  if (!brief.uppers) removeUppers(scene.api)
  finish(scene.api, brief)
}

const unitByModule = new WeakMap<CabinetModuleNode, Unit>()

/** `direction` -1 lays units towards negative x, for the left leg of a U. */
function placeUnits(
  api: SceneApi,
  run: CabinetNode,
  units: Unit[],
  startX: number,
  direction: 1 | -1 = 1,
): CabinetModuleNode[] {
  let x = startX
  return units.map((unit) => {
    const patch = { ...cabinetPresetById(unit.preset).createPatch(run), ...unit.patch }
    const module = CabinetModuleNode.parse({
      ...patch,
      width: unit.width,
      depth: DEPTH,
      // Not rounded to millimetres: a half-millimetre gap would split the worktop in two.
      position: [Math.round((x + (direction * unit.width) / 2) * 1e6) / 1e6, run.plinthHeight, 0],
      parentId: run.id,
    })
    x += direction * unit.width
    api.upsert(module as AnyNode, run.id as AnyNodeId)
    unitByModule.set(module, unit)
    return module
  })
}

function addLeg(
  api: SceneApi,
  run: CabinetNode,
  corner: CabinetModuleNode,
  side: 'left' | 'right',
  length: number,
  fridge: boolean,
) {
  const firstId = addCornerRun({ module: corner, run, sceneApi: api, side })
  const first = firstId ? api.get<CabinetModuleNode>(firstId) : undefined
  const leg = first?.parentId ? api.get<CabinetNode>(first.parentId as AnyNodeId) : undefined
  if (!first || !leg) throw new LayoutError('tooNarrow', 0)
  // Pascal copies the neighbour's doors and drawers into the first leg cabinet; make it a plain one.
  api.update(
    first.id as AnyNodeId,
    { name: 'Base Cabinet', ...doorStack(first.width) } as Partial<AnyNode>,
  )
  const direction = side === 'right' ? 1 : -1
  const end = first.position[0] + (direction * first.width) / 2
  const room = round(length - CORNER - first.width - (fridge ? 0.6 : 0))
  const units: Unit[] = fillWidths(room).map((width, i) => ({
    ...baseUnit(width, i + 1),
    upper: 'cabinet',
  }))
  if (fridge) units.push({ preset: 'fridge-single', width: 0.6, upper: null })
  for (const module of placeUnits(api, leg, units, round(end), direction)) {
    api.update(module.id as AnyNodeId, { metadata: first.metadata } as Partial<AnyNode>)
    if (unitByModule.get(module)?.upper)
      addWallChildAbove({ kind: 'cabinet', module, run: leg, sceneApi: api })
  }
  widenCornerUpper(api, first, direction)
}

/**
 * Pascal hangs the first wall unit of the leg tight against the corner, which leaves a hole
 * between it and the next one. Stretch it to the end of the cabinet below.
 */
function widenCornerUpper(api: SceneApi, first: CabinetModuleNode, direction: 1 | -1) {
  const upper = wallChildOf(first, api.nodes())
  if (!upper) return
  const near = upper.position[0] - (direction * upper.width) / 2
  const far = (direction * first.width) / 2
  const width = round((far - near) * direction)
  if (width <= upper.width + 1e-6) return
  api.update(
    upper.id as AnyNodeId,
    {
      width,
      position: [(near + far) / 2, upper.position[1], upper.position[2]],
      ...doorStack(width),
    } as Partial<AnyNode>,
  )
}

/** Between two corners: plain cabinet, sink, dishwasher, the rest, hob, plain cabinet. */
function uUnits(brief: KitchenBrief, length: number): Unit[] {
  const units = mainUnits({ ...brief, fridge: false }, round(length - MIN_FILL), true)
  const last = units.at(-1)!
  if (last.preset !== 'base-door' && last.preset !== 'drawer-base')
    throw new LayoutError('tooNarrow', 0)
  return [
    { preset: 'base-door', width: MIN_FILL, patch: doorStack(MIN_FILL), upper: 'cabinet' },
    ...units,
  ]
}

const WARDROBE_HEIGHT = 2.4
const WARDROBE_PLINTH = 0.08
const WARDROBE_MAX = 0.9

/** Doors, shelves and drawers along one wall, floor to 2480 mm or as high as the ceiling allows. */
function buildWardrobe(brief: KitchenBrief): SceneGraphLike {
  const W = brief.roomWidth / 1000
  const D = brief.roomDepth / 1000
  const scene = createMemoryScene()
  const { level } = addRoom(scene, W, D, brief.ceiling / 1000, 'Bedroom')
  addWardrobe(scene, level, W, brief)
  return {
    nodes: scene.nodes as unknown as SceneGraphLike['nodes'],
    rootNodeIds: scene.rootNodeIds,
  }
}

/** Wardrobe sections along the wall z = 0 from x = 0. */
export function addWardrobe(
  scene: MemoryScene,
  level: string,
  W: number,
  brief: Pick<KitchenBrief, 'ceiling' | 'frontStyle' | 'handle'>,
  depth = DEPTH,
) {
  const height = Math.min(WARDROBE_HEIGHT, round(brief.ceiling / 1000 - WARDROBE_PLINTH - 0.04))
  const run = CabinetNode.parse({
    name: 'Wardrobe',
    runTier: 'tall',
    position: [0, 0, depth / 2],
    depth,
    carcassHeight: height,
    plinthHeight: WARDROBE_PLINTH,
    toeKickDepth: 0.02,
    withCountertop: false,
    countertopThickness: 0,
    boardThickness: BOARD,
    frontThickness: FRONT,
    frontStyle: brief.frontStyle,
    handleStyle: brief.handle,
  })
  scene.createNode(run as unknown as AnyNode, level as AnyNodeId)
  const count = Math.ceil(W / WARDROBE_MAX)
  const width = Math.floor((W / count) * 1000) / 1000
  let x = 0
  for (let i = 0; i < count; i++) {
    const own = i === count - 1 ? round(W - width * (count - 1)) : width
    const module = CabinetModuleNode.parse({
      name: 'Wardrobe section',
      cabinetType: 'tall',
      width: own,
      depth,
      carcassHeight: height,
      plinthHeight: WARDROBE_PLINTH,
      showPlinth: false,
      withCountertop: false,
      countertopThickness: 0,
      boardThickness: BOARD,
      frontThickness: FRONT,
      frontStyle: brief.frontStyle,
      handleStyle: brief.handle,
      handlePosition: 'auto',
      position: [Math.round((x + own / 2) * 1e6) / 1e6, WARDROBE_PLINTH, 0],
      parentId: run.id,
      stack: wardrobeStack(i, own),
      // Sections with drawers below hang clothes above; the others are shelves.
      metadata: { wardrobeRail: i % 2 === 0 },
    })
    x += own
    scene.createNode(module as unknown as AnyNode, run.id as AnyNodeId)
  }
}

/** Low drawers along the wall z = 0 from x = 0: under a television, or a chest of drawers. */
export function addDrawers(
  scene: MemoryScene,
  level: string,
  width: number,
  options: { depth: number; height: number; plinth: number; rows: number; name: string } & Pick<
    KitchenBrief,
    'frontStyle' | 'handle'
  >,
) {
  const run = CabinetNode.parse({
    name: options.name,
    runTier: 'base',
    position: [0, 0, options.depth / 2],
    depth: options.depth,
    carcassHeight: options.height,
    plinthHeight: options.plinth,
    boardThickness: BOARD,
    frontThickness: FRONT,
    frontStyle: options.frontStyle,
    handleStyle: options.handle,
    countertopThickness: BOARD,
  })
  scene.createNode(run as unknown as AnyNode, level as AnyNodeId)
  const widths = fillWidths(width)
  let x = 0
  for (const own of widths) {
    const preset = cabinetPresetById('drawer-base').createPatch(run)
    const module = CabinetModuleNode.parse({
      ...preset,
      width: own,
      depth: options.depth,
      carcassHeight: options.height,
      position: [Math.round((x + own / 2) * 1e6) / 1e6, options.plinth, 0],
      parentId: run.id,
      frontStyle: options.frontStyle,
      handleStyle: options.handle,
      stack: [{ id: 'drawers', type: 'drawer', drawerCount: options.rows }],
    })
    x += own
    scene.createNode(module as unknown as AnyNode, run.id as AnyNodeId)
  }
}

/** A washbasin cabinet along the wall z = 0 from x = 0. */
export function addVanity(
  scene: MemoryScene,
  level: string,
  width: number,
  style: Pick<KitchenBrief, 'frontStyle' | 'handle'>,
) {
  const depth = 0.5
  const run = CabinetNode.parse({
    name: 'Vanity',
    runTier: 'base',
    position: [0, 0, depth / 2],
    depth,
    carcassHeight: 0.6,
    plinthHeight: 0.18,
    boardThickness: BOARD,
    frontThickness: FRONT,
    frontStyle: style.frontStyle,
    handleStyle: style.handle,
    countertopThickness: 0.02,
  })
  scene.createNode(run as unknown as AnyNode, level as AnyNodeId)
  const module = CabinetModuleNode.parse({
    ...cabinetPresetById('sink-base').createPatch(run),
    width,
    depth,
    carcassHeight: 0.6,
    position: [width / 2, 0.18, 0],
    parentId: run.id,
    frontStyle: style.frontStyle,
    handleStyle: style.handle,
  })
  scene.createNode(module as unknown as AnyNode, run.id as AnyNodeId)
}

function wardrobeStack(index: number, width: number): CabinetModuleNode['stack'] {
  const doorType = width > 0.6 ? 'double' : index % 2 === 0 ? 'single-left' : 'single-right'
  return index % 2 === 0
    ? [
        { id: 'drawers', type: 'drawer', drawerCount: 2, height: 0.44 },
        { id: 'hanging', type: 'door', doorType, shelfCount: 1 },
      ]
    : [{ id: 'shelves', type: 'door', doorType, shelfCount: 6 }]
}

function addUppers(api: SceneApi, brief: KitchenBrief, modules: CabinetModuleNode[]) {
  for (const module of modules) {
    const unit = unitByModule.get(module)
    if (!unit?.upper) continue
    if (unit.upper === 'cabinet' && !brief.uppers) continue
    const run = api.get<CabinetNode>(module.parentId as AnyNodeId)
    if (run) addWallChildAbove({ kind: unit.upper, module, run, sceneApi: api })
  }
}

function isHood(module: CabinetModuleNode) {
  return (module.stack ?? []).some(
    (c) => c.type === 'hood-pyramid' || c.type === 'hood-curved-glass',
  )
}

function removeUppers(api: SceneApi) {
  const nodes = Object.values(api.nodes()) as AnyNode[]
  for (const node of nodes) {
    if (!api.get(node.id as AnyNodeId)) continue
    if (node.type === 'cabinet' && node.runTier === 'wall') api.delete(node.id as AnyNodeId)
    else if (node.type === 'cabinet-module' && !isHood(node)) {
      const parent = node.parentId ? api.get(node.parentId as AnyNodeId) : undefined
      if (parent?.type === 'cabinet-module') api.delete(node.id as AnyNodeId)
    }
  }
}

/** One board, one front and one handle for the whole kitchen, including what Pascal added itself. */
function finish(api: SceneApi, brief: KitchenBrief) {
  for (const node of Object.values(api.nodes()) as AnyNode[]) {
    if (node.type !== 'cabinet' && node.type !== 'cabinet-module') continue
    const parent = node.parentId ? api.get(node.parentId as AnyNodeId) : undefined
    const onWall =
      (node.type === 'cabinet' && node.runTier === 'wall') ||
      parent?.type === 'cabinet-module' ||
      (parent?.type === 'cabinet' && parent.runTier === 'wall')
    const patch: Partial<CabinetModuleNode> = {
      boardThickness: BOARD,
      frontThickness: FRONT,
      frontStyle: brief.frontStyle,
      handleStyle: brief.handle,
    }
    if (onWall && !(node.type === 'cabinet-module' && isHood(node)))
      patch.carcassHeight = UPPER_HEIGHT
    api.update(node.id as AnyNodeId, patch as Partial<AnyNode>)
  }
}

export { cabinetModulesForRun }
