/**
 * Curtains and cabinets in the same place: for every flat the app plans itself, furnished, and for
 * the same flats drawn as walls only and furnished by the automatic design, the curtains whose
 * footprint on the floor runs into a cabinet's (a tall unit, a wall unit, a wardrobe, the row of
 * a kitchen). A curtain hangs from floor to ceiling, so touching in plan is going through it.
 *
 *   cd packages/quote && bun ../../scripts/curtain-clash.ts
 */
import { readFileSync } from 'node:fs'
import type { AssetInput } from '@pascal-app/core'
import { demoDrawing } from '../e2e/demo-drawing.mjs'
import { autoDesign, drawnRooms } from '../packages/quote/src/auto-design'
import { cadPlan } from '../packages/quote/src/dxf-plan'
import { siteDxf } from '../packages/quote/src/export'
import { buildHome } from '../packages/quote/src/home'
import { HOME_IDS, HOME_PLANS, type RoomKind } from '../packages/quote/src/home-plans'
import { DEFAULT_PROJECT_OPTIONS, SAMPLE_PRICE_BOOK } from '../packages/quote/src/price-book'
import { buildQuote } from '../packages/quote/src/quote'
import { planScene } from '../packages/quote/src/room-finder'
import { DEFAULT_SITE, sitePlan } from '../packages/quote/src/site'

const list = JSON.parse(
  readFileSync(
    new URL('../packages/editor/src/components/ui/item-catalog/ks-items.json', import.meta.url),
    'utf8',
  ),
) as AssetInput[]
const assets = Object.fromEntries(list.map((asset) => [asset.id, asset]))
const names = new Proxy({}, { get: (_t, key) => String(key) }) as Record<RoomKind, string>

type Node = {
  id: string
  type: string
  name?: string
  parentId?: string | null
  position?: number[]
  rotation?: number | number[]
  scale?: number[]
  width?: number
  depth?: number
  asset?: { id: string; dimensions: number[] }
}
type Box = { x0: number; x1: number; z0: number; z1: number }

/** Where a point of a node's own frame is on the floor: cabinets nest, each turned about Y. */
function frame(
  nodes: Record<string, Node>,
  node: Node,
): (x: number, z: number) => [number, number] {
  const [px = 0, , pz = 0] = node.position ?? []
  const turn = typeof node.rotation === 'number' ? node.rotation : (node.rotation?.[1] ?? 0)
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const local = (x: number, z: number): [number, number] => [px + x * c + z * s, pz - x * s + z * c]
  const parent = node.parentId ? nodes[node.parentId] : undefined
  if (!parent || (parent.type !== 'cabinet' && parent.type !== 'cabinet-module')) return local
  const up = frame(nodes, parent)
  return (x, z) => up(...local(x, z))
}

function box(nodes: Record<string, Node>, node: Node, w: number, d: number): Box {
  const parent = node.parentId ? nodes[node.parentId] : undefined
  const place =
    parent && (parent.type === 'cabinet' || parent.type === 'cabinet-module')
      ? frame(nodes, parent)
      : (x: number, z: number): [number, number] => [x, z]
  const [px = 0, , pz = 0] = node.position ?? []
  const turn = typeof node.rotation === 'number' ? node.rotation : (node.rotation?.[1] ?? 0)
  const [c, s] = [Math.cos(turn), Math.sin(turn)]
  const corners = [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([x, z]) => place(px + x! * c + z! * s, pz - x! * s + z! * c))
  return {
    x0: Math.min(...corners.map((p) => p[0])),
    x1: Math.max(...corners.map((p) => p[0])),
    z0: Math.min(...corners.map((p) => p[1])),
    z1: Math.max(...corners.map((p) => p[1])),
  }
}

const meet = (a: Box, b: Box, t = 0.01) =>
  a.x0 < b.x1 - t && a.x1 > b.x0 + t && a.z0 < b.z1 - t && a.z1 > b.z0 + t

/** Curtains, and how many of them run into a cabinet. */
function clashes(graph: { nodes: Record<string, unknown> }) {
  const nodes = graph.nodes as Record<string, Node>
  const all = Object.values(nodes)
  const cabinets = all
    .filter((n) => n.type === 'cabinet-module' && n.width && n.depth)
    .map((n) => ({ n, b: box(nodes, n, n.width!, n.depth!) }))
  const curtains = all.filter((n) => n.type === 'item' && n.asset?.id.startsWith('ks-curtains'))
  let hit = 0
  for (const curtain of curtains) {
    const [w = 0, , d = 0] = curtain.asset!.dimensions
    const b = box(nodes, curtain, w * (curtain.scale?.[0] ?? 1), d * (curtain.scale?.[2] ?? 1))
    if (cabinets.some((c) => meet(b, c.b))) hit++
  }
  return { curtains: curtains.length, hit }
}

const brief = (id: (typeof HOME_IDS)[number], furniture: boolean) => {
  const home = HOME_PLANS[id]
  return {
    plan: id,
    width: home.w * 1000,
    depth: home.d * 1000,
    ceiling: 2700,
    mirror: false,
    furniture,
    frontStyle: 'slab' as const,
    handle: 'bar' as const,
    wardrobeDoors: 'hinged' as const,
  }
}
const designed = (scene: ReturnType<typeof planScene>) => {
  const rooms = drawnRooms(scene)
  return autoDesign(
    scene,
    Object.fromEntries(rooms.map((room) => [room.id, room.state === 'ready' ? room.kind : null])),
    assets,
    names,
  ).graph
}

let curtains = 0
let hit = 0
const line = (name: string, graph: { nodes: Record<string, unknown> }) => {
  const found = clashes(graph)
  curtains += found.curtains
  hit += found.hit
  console.log(`${name}\t${found.curtains}\t${found.hit}`)
}
console.log('flat\tcurtains\tinto a cabinet')
for (const id of HOME_IDS) {
  line(`${id} (planned)`, buildHome(brief(id, true), assets, names))
  const walls = buildHome(brief(id, false), assets, names)
  const bom = buildQuote(walls, SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS).takeoff
  const plan = cadPlan(siteDxf(sitePlan(walls, bom, DEFAULT_SITE)))
  if (!('problem' in plan)) line(`${id} (drawn, automatic)`, designed(planScene(plan.walls)))
}
const demo = cadPlan(demoDrawing())
if (!('problem' in demo)) line('demo drawing (automatic)', designed(planScene(demo.walls)))
console.log(`total\t${curtains}\t${hit}`)
