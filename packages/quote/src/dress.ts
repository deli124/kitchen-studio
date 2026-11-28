import { type AnyNode, type AnyNodeId, type AssetInput, ItemNode } from '@pascal-app/core'
import type { createMemoryScene } from './memory-scene'
import { planPosition } from './rooms'
import type { SceneGraphLike, SceneNode } from './types'

// The small things that make a furnished room look lived in: a kettle and a board on the worktop,
// fruit and a vase on the table, a lamp over it, something on the chest. All of it stands on what
// is already there and takes no floor, so nothing else has to move for it.

type Scene = ReturnType<typeof createMemoryScene>
const round = (n: number) => Math.round(n * 1000) / 1000

/** What goes on the free stretches of a kitchen worktop, one group to a cabinet. */
const ON_WORKTOP: [id: string, across: number, back: number, up?: number][][] = [
  [['cc0-vintage-electric-kettle', 0, -0.1]],
  [
    ['cc0-wooden-cutting-board', 0, -0.02],
    ['cc0-lemon', 0.08, 0, 0.04],
  ],
  [
    ['cc0-wooden-bowl-01', 0, -0.06],
    ['cc0-food-apple-01', -0.04, -0.07, 0.03],
    ['cc0-food-pears-asian-01', 0.05, -0.04, 0.02],
  ],
  [
    ['cc0-metal-jug', -0.1, -0.12],
    ['cc0-potted-plant-04', 0.12, -0.1],
  ],
]
/** Cabinets with nothing set into their top. */
const PLAIN = new Set(['Base Cabinet', 'Drawer Base', 'Dishwasher'])
const FURNITURE_RUNS = new Set(['Chest of drawers', 'TV unit', 'Vanity', 'Wardrobe'])

export function dress(
  scene: Scene,
  level: string,
  assets: Record<string, AssetInput>,
  ceiling: number,
) {
  const nodes = scene.nodes as unknown as SceneGraphLike['nodes']
  const put = (id: string, x: number, y: number, z: number, turn = 0) => {
    const asset = assets[id]
    if (!asset) return
    scene.createNode(
      ItemNode.parse({
        name: asset.name,
        position: [round(x), round(y), round(z)],
        rotation: [0, turn, 0],
        asset,
      }) as unknown as AnyNode,
      level as AnyNodeId,
    )
  }
  // Taken first: what is added below must not be dressed in its turn.
  const before = Object.values(nodes)
  /** The cabinets of every kitchen run with a clear top, in the order the runs were made. */
  const clear: { module: SceneNode; top: number; turn: number }[] = []
  for (const node of before) {
    if (node.type === 'item') {
      const asset = node.asset as { id?: string; dimensions?: number[] } | undefined
      const [x = 0, y = 0, z = 0] = (node.position as number[] | undefined) ?? []
      const turn = Number((node.rotation as number[] | undefined)?.[1] ?? 0)
      const top = y + (asset?.dimensions?.[1] ?? 0)
      const on = (id: string, across: number, back: number, up = 0) =>
        put(
          id,
          x + across * Math.cos(turn) + back * Math.sin(turn),
          top + up,
          z - across * Math.sin(turn) + back * Math.cos(turn),
          turn,
        )
      const id = asset?.id ?? ''
      if (id.startsWith('ks-dining-table')) {
        const small = id.endsWith('-90')
        on('cc0-ceramic-vase-02', small ? 0 : 0.28, 0.04)
        if (!small) {
          on('cc0-wooden-bowl-01', -0.24, -0.02)
          on('cc0-food-apple-01', -0.28, -0.03, 0.03)
          on('cc0-lemon', -0.19, 0.02, 0.03)
        }
        // A lamp hangs over the middle of the table.
        put('cc0-modern-ceiling-lamp-01', x, ceiling, z, turn)
      } else if (id.startsWith('ks-bed')) {
        // The bedroom's lamp hangs over the bed, where nobody walks into it.
        put('cc0-modern-ceiling-lamp-01', x, ceiling, z, turn)
      } else if (id.startsWith('ks-coffee-table')) {
        // The modern ones as the old: a vase and a plant on the coffee table, a photo on the desk.
        on('cc0-ceramic-vase-01', 0.16, -0.12)
        on('cc0-potted-plant-04', -0.2, 0.14)
      } else if (id.startsWith('ks-desk')) on('cc0-standing-picture-frame-01', 0.42, -0.16)
      else if (id.startsWith('ks-bench')) on('cc0-wicker-basket-01', 0.22, 0)
      continue
    }
    if (node.type !== 'cabinet' || node.runTier !== 'base') continue
    const run = node
    const name = String(run.name ?? '')
    const top =
      Number((run.position as number[] | undefined)?.[1] ?? 0) +
      Number(run.plinthHeight ?? 0) +
      Number(run.carcassHeight ?? 0) +
      (run.withCountertop === false ? 0 : Number(run.countertopThickness ?? 0))
    const turn = Number(run.rotation ?? 0)
    const modules = ((run.children as string[] | undefined) ?? [])
      .map((id) => nodes[id])
      .filter((module): module is SceneNode => module?.type === 'cabinet-module')
    /** On a cabinet of the run: across it, and back from the middle of its depth. */
    const onModule = (module: SceneNode, id: string, across: number, back: number, up = 0) => {
      const [mx = 0, my = 0, mz = 0] = (module.position as number[] | undefined) ?? []
      const [x, z] = planPosition(nodes, { ...module, position: [mx + across, my, mz + back] })
      put(id, x, top + up, z, turn)
    }
    if (name === 'Chest of drawers' && modules[0]) {
      onModule(modules[0], 'cc0-ceramic-vase-03', -0.3, 0)
      onModule(modules[0], 'cc0-standing-picture-frame-01', 0.05, -0.05)
      onModule(modules[0], 'cc0-mantel-clock-01', 0.32, 0)
      continue
    }
    const [only] = modules
    const wide = Number(only?.width ?? run.width ?? 0)
    if (name === 'TV unit' && only && wide >= 1.7) {
      // Clear of the screen, towards the front edge at either end.
      onModule(only, 'cc0-potted-plant-04', -(wide / 2 - 0.13), 0.08)
      onModule(only, 'cc0-ceramic-vase-03', wide / 2 - 0.1, 0.08)
      continue
    }
    if (name === 'Vanity' && only && wide >= 0.8) {
      onModule(only, 'cc0-potted-plant-04', wide / 2 - 0.13, -0.1)
      continue
    }
    if (FURNITURE_RUNS.has(name) || run.withCountertop === false) continue
    for (const module of modules)
      if (PLAIN.has(String(module.name)) && Number(module.width ?? 0) >= 0.4)
        clear.push({ module, top, turn })
  }
  // One of each over the whole kitchen, spread along it rather than crowded at one end.
  const step = Math.max(1, Math.floor(clear.length / ON_WORKTOP.length))
  for (const [index, group] of ON_WORKTOP.entries()) {
    const spot = clear[index * step]
    if (!spot) break
    const [mx = 0, my = 0, mz = 0] = (spot.module.position as number[] | undefined) ?? []
    for (const [id, across, back, up = 0] of group) {
      const [x, z] = planPosition(nodes, { ...spot.module, position: [mx + across, my, mz + back] })
      put(id, x, spot.top + up, z, spot.turn)
    }
  }
}
