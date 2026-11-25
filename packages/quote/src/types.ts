/** All lengths in this package are millimetres unless a name says otherwise. */

export type Lang = 'ru' | 'kk' | 'zh' | 'en'

export type SceneGraphLike = { nodes: Record<string, SceneNode>; rootNodeIds?: string[] }

export type SceneNode = {
  id: string
  type: string
  parentId: string | null
  children?: string[]
  visible?: boolean
  name?: string
  [key: string]: unknown
}

/** What a board is made of. `front` is bought by area, the others are cut from sheets. */
export type BoardGroup = 'carcass' | 'drawer' | 'back' | 'front'

export type PartKind =
  | 'side'
  | 'bottom'
  | 'top'
  | 'shelf'
  | 'deck'
  | 'back'
  | 'drawerSide'
  | 'drawerBack'
  | 'drawerBottom'
  | 'door'
  | 'glassDoor'
  | 'drawerFront'
  | 'filler'
  | 'endPanel'
  | 'backPanel'

export type Part = {
  id: string
  moduleId: string
  moduleLabel: string
  kind: PartKind
  group: BoardGroup
  /** Along the grain. */
  length: number
  width: number
  thickness: number
  qty: number
  /** Number of banded edges along the length / along the width. */
  edgeLong: number
  edgeShort: number
}

export type ModuleRole = 'base' | 'wall' | 'tall' | 'filler' | 'appliance'

export type ModuleInfo = {
  id: string
  label: string
  role: ModuleRole
  width: number
  depth: number
  height: number
  hasCarcass: boolean
  appliances: ApplianceKind[]
  /** The room it stands in, when the project has more than one. */
  room?: string
}

export type ApplianceKind =
  | 'oven'
  | 'microwave'
  | 'dishwasher'
  | 'sink'
  | 'cooktopGas'
  | 'cooktopInduction'
  | 'fridge'
  | 'hood'
  | 'pullOutPantry'

/** Fitted inside a cabinet, priced by the piece. Written into the module's metadata. */
export const ACCESSORIES = [
  'cornerCarousel',
  'bottleRack',
  'wasteBin',
  'cutleryTray',
  'wireBasket',
  'ledLight',
] as const
export type Accessory = (typeof ACCESSORIES)[number]

export type HardwareKind =
  | 'hinge'
  | 'drawerSlide'
  | 'handle'
  | 'knob'
  | 'leg'
  | 'wallHanger'
  | 'shelfSupport'
  | 'fastenerKit'

export type Slab = {
  /** The cabinet or the row it lies on. */
  runId: string
  kind: 'worktop' | 'bar' | 'waterfall'
  length: number
  depth: number
  thickness: number
}

export type Plinth = { runId: string; length: number; height: number }

/** One hinged door, for drilling. Heights are measured from the bottom of the cabinet side. */
export type DoorLeaf = {
  moduleId: string
  width: number
  height: number
  hinge: 'left' | 'right'
  bottom: number
  sideHeight: number
  /** False for inset doors, whose side holes depend on the hinge model. */
  overlay: boolean
}

export type Hole = { x: number; y: number; diameter: number; depth: number }

export type DrillPanel = {
  moduleLabel: string
  kind: 'door' | 'side'
  hinge: 'left' | 'right'
  width: number
  height: number
  overlay: boolean
  holes: Hole[]
}

export type Takeoff = {
  doors: DoorLeaf[]
  /** Metres of hanging rail in wardrobes. */
  rails: number
  /** Doors on lifts instead of hinges. */
  lifts: number
  /** Sliding door systems: one entry for every run that has them. */
  sliding: {
    /** The row the doors run along. */
    runId: string
    doors: number
    width: number
    height: number
    fill: 'panel' | 'mirror'
    track: number
  }[]
  /** Extras a shop fits inside cabinets. */
  accessories: Partial<Record<Accessory, number>>
  modules: ModuleInfo[]
  parts: Part[]
  hardware: Record<HardwareKind, number>
  appliances: Record<ApplianceKind, number>
  slabs: Slab[]
  plinths: Plinth[]
  /** Inside corners where two worktops meet. */
  worktopJoints: number
  warnings: TakeoffWarning[]
}

export type TakeoffWarning = {
  code: 'unknownMesh' | 'oversize' | 'worktopTooDeep' | 'worktopTooLong'
  detail: string
}

export type SheetSpec = { length: number; width: number }

export type PlacedPart = {
  partId: string
  label: string
  x: number
  y: number
  /** Extent along x (sheet width) and y (sheet length) after rotation. */
  w: number
  h: number
  rotated: boolean
}

export type NestedSheet = { spec: SheetSpec; placed: PlacedPart[]; yield: number }

export type NestingResult = {
  sheets: NestedSheet[]
  /** Parts that do not fit the sheet at all. Never dropped silently. */
  unplaced: { partId: string; label: string; length: number; width: number }[]
  yield: number
}
