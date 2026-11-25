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
  /** The oven at eye level in a tall unit instead of under the hob. */
  ovenTower: z.boolean(),
  /** A second row of cabinets closes the gap between wall units and the ceiling. */
  toCeiling: z.boolean(),
  island: z.boolean(),
  wardrobeDoors: z.enum(['hinged', 'sliding', 'mirror']),
  /**
   * The side run stands under the window, as it does in most flats where the window is at the end
   * of the room: base cabinets and worktop only, nothing hung on that wall.
   */
  legUnderWindow: z.boolean().default(false),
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
  ovenTower: false,
  toCeiling: false,
  island: false,
  wardrobeDoors: 'hinged',
  legUnderWindow: false,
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

type Unit = {
  preset: CabinetPresetId
  width: number
  patch?: Partial<CabinetModuleNode>
  upper: 'cabinet' | 'hood' | null
  /** A strip of board against a wall instead of a cabinet. It copies the cabinet beside it. */
  strip?: true
}

export class LayoutError extends Error {
  constructor(
    readonly code: 'tooNarrow' | 'tooShallow' | 'islandTooNarrow' | 'islandTooShallow',
    /** Smallest length that would work, in mm. */
    readonly needed: number,
  ) {
    super(`${code}: ${needed}`)
  }
}

const round = (n: number) => Math.round(n * 1000) / 1000

/** Widths a workshop has fronts, drawers and jigs for, in millimetres. */
export const STANDARD_WIDTHS = [300, 400, 450, 500, 600, 800] as const
/** The narrowest strip the cabinet model draws. Less than this is taken up by the last cabinet. */
const MIN_STRIP = 50
const MAX_STRIP = 100
/** How much a width is liked. 600 is the everyday cabinet; 300 holds little for its two sides. */
const WIDTH_COST: Record<number, number> = { 300: 300, 400: 60, 450: 40, 500: 20, 600: 0, 800: 30 }
const CABINET_COST = 1000

export type RowEnd =
  /** The row runs into a wall: a strip of board closes what the cabinets leave. */
  | 'wall'
  /** Nothing to close: the row ends with its last cabinet. */
  | 'free'
  /** Both ends are held, as between two corners: the last cabinet takes up the rest. */
  | 'held'

export type RowFill = { widths: number[]; strip: number }

/**
 * Standard cabinets for a gap, as few as will do, and what is left over. Walls are never square, so
 * a row that meets one ends in a strip cut on site rather than in a cabinet made to the millimetre.
 * Lengths are in metres, as everywhere in this file.
 */
export function fillRow(gap: number, end: RowEnd, atLeast = 1): RowFill {
  const total = Math.round(gap * 1000)
  if (total < MIN_FILL * 1000 * atLeast) return { widths: [], strip: 0 }
  const step = 50
  const top = Math.floor(total / step)
  const most = Math.floor(total / STANDARD_WIDTHS[0])
  // best[n][k]: the best-liked n cabinets that add up to k steps, as a cost and the last width.
  const best: ({ cost: number; last: number } | null)[][] = Array.from({ length: most + 1 }, () =>
    Array<{ cost: number; last: number } | null>(top + 1).fill(null),
  )
  best[0]![0] = { cost: 0, last: 0 }
  for (let n = 1; n <= most; n++)
    for (let k = 0; k <= top; k++)
      for (const width of STANDARD_WIDTHS) {
        const before = k - width / step
        const from = before >= 0 ? best[n - 1]![before] : null
        if (!from) continue
        const cost = from.cost + CABINET_COST + WIDTH_COST[width]!
        if (!best[n]![k] || cost < best[n]![k]!.cost) best[n]![k] = { cost, last: width }
      }
  const leftOver = (rest: number) =>
    end === 'free'
      ? // The length was asked for: 50 mm short saves a cabinet, 100 mm short does not.
        rest * 15
      : end === 'held'
        ? rest * 3
        : rest === 0
          ? 0
          : rest < MIN_STRIP
            ? 400
            : rest <= MAX_STRIP
              ? 150
              : 600
  let pick: { n: number; k: number; cost: number } | null = null
  for (let n = atLeast; n <= most; n++)
    for (let k = 0; k <= top; k++) {
      const entry = best[n]![k]
      const rest = total - k * step
      // Every length from 300 mm up is within 150 mm of a sum of standard widths.
      if (!entry || rest >= 150) continue
      const cost = entry.cost + leftOver(rest)
      if (!pick || cost < pick.cost) pick = { n, k, cost }
    }
  if (!pick) return { widths: [round(gap)], strip: 0 }
  const widths: number[] = []
  for (let { n, k } = pick; n > 0; n--) {
    const width = best[n]![k]!.last
    widths.push(width)
    k -= width / step
  }
  widths.sort((a, b) => b - a)
  let rest = total - pick.k * step
  if (end === 'free') rest = 0
  else if (end === 'held' || rest < MIN_STRIP) {
    widths[widths.length - 1]! += rest
    rest = 0
  }
  return { widths: widths.map((width) => width / 1000), strip: rest / 1000 }
}

const stripUnit = (width: number): Unit => ({
  preset: 'base-door',
  width,
  upper: 'cabinet',
  strip: true,
})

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

const OVEN_TOWER: Unit = {
  preset: 'oven-tower',
  width: 0.6,
  upper: null,
  patch: {
    stack: [
      { id: 'drawers', type: 'drawer', drawerCount: 2, height: 0.62 },
      { id: 'oven', type: 'oven', height: 0.6 },
      { id: 'door', type: 'door', doorType: 'double', shelfCount: 2 },
    ],
  },
}

/**
 * `end` says what the row meets where it does not meet a corner: with a corner at its right end the
 * strip stands at the left wall, beside the fridge, and otherwise at the right wall.
 */
function mainUnits(brief: KitchenBrief, length: number, corner: boolean, end: RowEnd): Unit[] {
  const fridge: Unit[] = brief.fridge ? [{ preset: 'fridge-single', width: 0.6, upper: null }] : []
  const tower: Unit[] = brief.oven && brief.ovenTower ? [OVEN_TOWER] : []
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
    patch:
      brief.oven && !brief.ovenTower
        ? {
            name: 'Oven and Hob Base', // The hob takes 80 mm of the carcass; the oven fills the rest so no slot is left open.
            stack: [{ id: 'oven', type: 'oven', height: round(CARCASS - 0.08) }, hobStack.at(-1)!],
          }
        : undefined,
  }
  const fixed = [...fridge, ...tower, sink, ...dishwasher, hob]
  const used = fixed.reduce((sum, u) => sum + u.width, 0)
  // A prep cabinet between sink and hob is not optional.
  if (length - used < MIN_FILL - 1e-9) throw new LayoutError('tooNarrow', 0)
  const gap = round(length - used)
  // The unit next to a corner must be a plain cabinet, so there are two prep cabinets when both
  // fit, and otherwise the only one goes to the corner side.
  // Without a corner the same holds from 700 mm: one cabinet would leave the hob against the wall.
  const two = gap >= (corner ? MIN_FILL * 2 : 0.7) - 1e-9
  const { widths, strip } = fillRow(gap, end, two ? 2 : 1)
  const fills = widths.map(baseUnit)
  const atWall = strip > 0 ? [stripUnit(strip)] : []
  if (corner && fills.length === 1)
    return [...atWall, ...fridge, ...tower, sink, ...dishwasher, hob, ...fills]
  const between = Math.max(1, Math.ceil(fills.length / 2))
  return [
    ...(corner ? atWall : []),
    ...fridge,
    ...tower,
    sink,
    ...dishwasher,
    ...fills.slice(0, between),
    hob,
    ...fills.slice(between),
    ...(corner ? [] : atWall),
  ]
}

export type MemoryScene = ReturnType<typeof createMemoryScene>

/**
 * Four walls, floor, ceiling, a door opposite the furniture and a window: on the left, or with
 * `windowAtLeg` on the right, above the side run, with its sill clear of the worktop.
 */
function addRoom(
  scene: MemoryScene,
  W: number,
  D: number,
  height: number,
  name: string,
  windowAtLeg = false,
) {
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
  const windowWall = walls[windowAtLeg ? 1 : 3]!
  add(
    WindowNode.parse({
      position: [D / 2, windowAtLeg ? 1.65 : 1.5, 0],
      wallId: windowWall.id,
      width: Math.min(1.5, D * 0.5),
      height: windowAtLeg ? 1.3 : 1.4,
    }),
    windowWall.id,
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
    brief.legUnderWindow && brief.shape !== 'I',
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
  // In a U the tall units stand at the end of the left side, and both corners need a plain cabinet.
  const tall = Number(brief.fridge) + Number(brief.oven && brief.ovenTower)
  const fixed = 0.6 * (2 + (isU ? 0 : tall) + Number(brief.dishwasher)) + MIN_FILL * (isU ? 2 : 1)
  if (mainLength < fixed - 1e-9)
    throw new LayoutError('tooNarrow', Math.ceil((fixed + CORNER * (isU ? 2 : isL ? 1 : 0)) * 1000))
  const legMin = CORNER + LEG_FIRST + (isU ? 0.6 * tall : 0)
  const legLength = Math.min(brief.legLength / 1000, D)
  if (isL && legLength < legMin) throw new LayoutError('tooShallow', Math.ceil(legMin * 1000))

  const island = brief.island ? islandAt(W, D, isL, isU) : null
  const units = isU ? uUnits(brief, mainLength) : mainUnits(brief, mainLength, isL, 'wall')
  // A side run that stops short of the far wall has nothing to close.
  const legEnd: RowEnd = legLength >= D - 1e-6 ? 'wall' : 'free'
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

  if (isL)
    addLeg(scene.api, run, modules.at(-1)!, 'right', legLength, [], legEnd, !brief.legUnderWindow)
  if (isU)
    addLeg(
      scene.api,
      run,
      modules[0]!,
      'left',
      legLength,
      [
        ...(brief.oven && brief.ovenTower ? [OVEN_TOWER] : []),
        ...(brief.fridge
          ? [{ preset: 'fridge-single', width: 0.6, upper: null } satisfies Unit]
          : []),
      ],
      legEnd,
    )
  if (brief.uppers || brief.hood) addUppers(scene.api, brief, modules)
  if (!brief.uppers) removeUppers(scene.api)
  finish(scene.api, brief)
  if (brief.toCeiling) reachCeiling(scene.api, brief.ceiling / 1000)
  if (island) addIsland(scene, level, brief, island)
}

/** Aisles round an island: between it and the cabinets, and on every other side. */
const AISLE = 1
const PASSAGE = 0.8
const ISLAND_MIN = 1.2
const ISLAND_MAX = 2.4
/** Room for knees on the side away from the cabinets. */
const ISLAND_SEATS = 0.3

function islandAt(W: number, D: number, isL: boolean, isU: boolean) {
  const from = isU ? DEPTH + AISLE : PASSAGE
  const to = W - (isL ? DEPTH + AISLE : PASSAGE)
  if (to - from < ISLAND_MIN - 1e-9)
    throw new LayoutError(
      'islandTooNarrow',
      Math.ceil((W - (to - from) + ISLAND_MIN) * 1000 - 1e-6),
    )
  const deep = DEPTH + AISLE + DEPTH + ISLAND_SEATS + PASSAGE
  if (D < deep - 1e-9) throw new LayoutError('islandTooShallow', Math.ceil(deep * 1000 - 1e-6))
  const length = Math.min(ISLAND_MAX, Math.floor((to - from) * 10 + 1e-6) / 10)
  return { x: round((from + to) / 2), z: DEPTH + AISLE + DEPTH / 2, length }
}

/** Drawers and doors towards the cabinets, a finished back and seats towards the room. */
function addIsland(
  scene: MemoryScene,
  level: string,
  brief: KitchenBrief,
  { x, z, length }: { x: number; z: number; length: number },
) {
  const { widths } = fillRow(length, 'free')
  const own = round(widths.reduce((sum, width) => sum + width, 0))
  const run = CabinetNode.parse({
    name: 'Island',
    runTier: 'base',
    // Turned round, so the run starts at its right end.
    position: [round(x + own / 2), 0, z],
    rotation: Math.PI,
    depth: DEPTH,
    carcassHeight: CARCASS,
    plinthHeight: PLINTH,
    boardThickness: BOARD,
    frontThickness: FRONT,
    frontStyle: brief.frontStyle,
    handleStyle: brief.handle,
    countertopThickness: WORKTOP,
    countertopBackOverhang: ISLAND_SEATS,
    withFinishedBack: true,
    withFinishedEnds: true,
  })
  scene.createNode(run as unknown as AnyNode, level as AnyNodeId)
  for (const module of placeUnits(scene.api, run, widths.map(baseUnit), 0))
    scene.api.update(
      module.id as AnyNodeId,
      {
        boardThickness: BOARD,
        frontThickness: FRONT,
        frontStyle: brief.frontStyle,
        handleStyle: brief.handle,
      } as Partial<AnyNode>,
    )
}

/** Below this a gap is closed with a strip of board: no shelf fits behind a door that low. */
const MIN_TOP_CABINET = 0.2
const CEILING_GAP = 0.02

/** Closes the gap above wall and tall units, with cabinets where there is room for them. */
function reachCeiling(api: SceneApi, ceiling: number) {
  for (const node of Object.values(api.nodes()) as AnyNode[]) {
    if (node.type !== 'cabinet-module' || isHood(node)) continue
    const parent = node.parentId ? api.get(node.parentId as AnyNodeId) : undefined
    const hangs =
      parent?.type === 'cabinet-module' || (parent?.type === 'cabinet' && parent.runTier === 'wall')
    if (!hangs && node.cabinetType !== 'tall') continue
    let bottom = 0
    for (let n: AnyNode | undefined = node; n && 'position' in n; ) {
      bottom += (n.position as number[])[1] ?? 0
      n = n.parentId ? (api.get(n.parentId as AnyNodeId) as AnyNode | undefined) : undefined
    }
    const gap = round(ceiling - bottom - node.carcassHeight - CEILING_GAP)
    if (gap < 0.03) continue
    if (node.moduleKind === 'wall-filler') {
      api.update(
        node.id as AnyNodeId,
        { carcassHeight: round(node.carcassHeight + gap) } as Partial<AnyNode>,
      )
      continue
    }
    api.update(
      node.id as AnyNodeId,
      {
        topFinish: gap >= MIN_TOP_CABINET ? 'top-cabinet' : 'trim',
        topFinishHeight: Math.min(1.2, gap),
        topFinishDepth: node.depth,
      } as Partial<AnyNode>,
    )
  }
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
  const placed = units.map((unit) => {
    // Not rounded to millimetres: a half-millimetre gap would split the worktop in two.
    const at = Math.round((x + (direction * unit.width) / 2) * 1e6) / 1e6
    x += direction * unit.width
    if (unit.strip) return { unit, at, module: null }
    const patch = { ...cabinetPresetById(unit.preset).createPatch(run), ...unit.patch }
    const module = CabinetModuleNode.parse({
      ...patch,
      width: unit.width,
      depth: DEPTH,
      position: [at, run.plinthHeight, 0],
      parentId: run.id,
    })
    return { unit, at, module }
  })
  return placed.map(({ unit, at, module }, i) => {
    // A strip is as tall and as deep as the cabinet it stands beside.
    const beside = placed[i - 1]?.module ?? placed[i + 1]?.module
    const own =
      module ??
      CabinetModuleNode.parse({
        ...beside,
        id: undefined,
        children: [],
        name: 'Wall filler',
        moduleKind: 'wall-filler',
        width: unit.width,
        stack: [],
        handleStyle: 'none',
        topFinish: 'none',
        metadata: {},
        position: [at, beside?.position[1] ?? run.plinthHeight, beside?.position[2] ?? 0],
        parentId: run.id,
      })
    api.upsert(own as AnyNode, run.id as AnyNodeId)
    unitByModule.set(own, unit)
    return own
  })
}

/** Hangs what belongs above each unit. Strips go last: theirs copies the wall unit beside them. */
function hangAbove(api: SceneApi, run: CabinetNode, modules: CabinetModuleNode[], uppers: boolean) {
  for (const module of modules) {
    const unit = unitByModule.get(module)
    if (!unit?.upper || unit.strip) continue
    if (unit.upper === 'cabinet' && !uppers) continue
    addWallChildAbove({ kind: unit.upper, module, run, sceneApi: api })
  }
  if (!uppers) return
  modules.forEach((module, i) => {
    if (!unitByModule.get(module)?.strip) return
    const beside = modules[i - 1] ?? modules[i + 1]
    // The live node: the one from `placeUnits` was made before anything hung above it.
    const live = beside && api.get<CabinetModuleNode>(beside.id as AnyNodeId)
    const above = live && wallChildOf(live, api.nodes())
    if (!above || isHood(above)) return
    const strip = CabinetModuleNode.parse({
      ...above,
      id: undefined,
      children: [],
      name: 'Wall filler',
      moduleKind: 'wall-filler',
      width: module.width,
      stack: [],
      handleStyle: 'none',
      topFinish: 'none',
      metadata: {},
      position: [0, above.position[1], above.position[2]],
      parentId: module.id,
    })
    api.upsert(strip as AnyNode, module.id as AnyNodeId)
  })
}

function addLeg(
  api: SceneApi,
  run: CabinetNode,
  corner: CabinetModuleNode,
  side: 'left' | 'right',
  length: number,
  tall: Unit[],
  end: RowEnd,
  /** False under a window: the wall above this run stays bare. */
  uppers = true,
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
  const start = first.position[0] + (direction * first.width) / 2
  const room = round(length - CORNER - first.width - tall.reduce((sum, u) => sum + u.width, 0))
  const fill = fillRow(room, end)
  const units: Unit[] = fill.widths.map((width, i) => ({
    ...baseUnit(width, i + 1),
    upper: 'cabinet',
  }))
  units.push(...tall)
  if (fill.strip > 0) units.push(stripUnit(fill.strip))
  const modules = placeUnits(api, leg, units, round(start), direction)
  for (const module of modules)
    if (module.moduleKind === 'standard')
      api.update(module.id as AnyNodeId, { metadata: first.metadata } as Partial<AnyNode>)
  hangAbove(api, leg, modules, uppers)
  if (uppers) widenCornerUpper(api, first, direction)
  else {
    // Pascal hangs a wall unit over the first cabinet of the run by itself.
    const own = wallChildOf(api.get<CabinetModuleNode>(first.id as AnyNodeId) ?? first, api.nodes())
    if (own) api.delete(own.id as AnyNodeId)
  }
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
  const units = mainUnits(
    { ...brief, fridge: false, oven: brief.oven && !brief.ovenTower },
    round(length - MIN_FILL),
    true,
    'held',
  )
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
/** The two tracks of sliding doors, taken from the depth of the sections. */
const SLIDING_SPACE = 0.1
const SLIDING_MAX = 1

/** Doors, shelves and drawers along one wall, floor to 2480 mm or as high as the ceiling allows. */
function buildWardrobe(brief: KitchenBrief): SceneGraphLike {
  const W = brief.roomWidth / 1000
  const D = brief.roomDepth / 1000
  const scene = createMemoryScene()
  const { level } = addRoom(scene, W, D, brief.ceiling / 1000, 'Bedroom')
  addWardrobe(scene, level, W, brief)
  if (brief.toCeiling) reachCeiling(scene.api, brief.ceiling / 1000)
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
  brief: Pick<KitchenBrief, 'ceiling' | 'frontStyle' | 'handle' | 'wardrobeDoors'>,
  depth = DEPTH,
) {
  const sliding = brief.wardrobeDoors !== 'hinged'
  const inner = sliding ? round(depth - SLIDING_SPACE) : depth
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
    slidingDoors: sliding
      ? {
          count: Math.min(6, Math.max(2, Math.ceil(W / SLIDING_MAX))),
          fill: brief.wardrobeDoors === 'mirror' ? 'mirror' : 'panel',
        }
      : undefined,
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
      depth: inner,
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
      position: [
        Math.round((x + own / 2) * 1e6) / 1e6,
        WARDROBE_PLINTH,
        round((inner - depth) / 2),
      ],
      parentId: run.id,
      stack: sliding ? openStack(i) : wardrobeStack(i, own),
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
  const { widths } = fillRow(width, 'held')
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

/** Behind sliding doors there are no doors of its own. */
function openStack(index: number): CabinetModuleNode['stack'] {
  return index % 2 === 0
    ? [
        { id: 'drawers', type: 'drawer', drawerCount: 2, height: 0.44 },
        { id: 'hanging', type: 'shelf', shelfCount: 1 },
      ]
    : [{ id: 'shelves', type: 'shelf', shelfCount: 6 }]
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
  const run = modules[0] && api.get<CabinetNode>(modules[0].parentId as AnyNodeId)
  if (run) hangAbove(api, run, modules, brief.uppers)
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
    const strip = node.type === 'cabinet-module' && node.moduleKind === 'wall-filler'
    const patch: Partial<CabinetModuleNode> = {
      boardThickness: BOARD,
      frontThickness: FRONT,
      frontStyle: brief.frontStyle,
      handleStyle: strip ? 'none' : brief.handle,
    }
    if (onWall && !(node.type === 'cabinet-module' && isHood(node)))
      patch.carcassHeight = UPPER_HEIGHT
    api.update(node.id as AnyNodeId, patch as Partial<AnyNode>)
  }
}

export { cabinetModulesForRun }
