import { describe, expect, test } from 'bun:test'
import { type AnyNodeId, type CabinetModuleNode, useScene } from '@pascal-app/core'
import {
  addCabinetBeside,
  applyCabinetPreset,
  setCabinetAbove,
  setCabinetStack,
  setCabinetToCeiling,
  updateCabinet,
} from '@pascal-app/nodes'
import { buildKitchen, DEFAULT_BRIEF, type KitchenBrief } from './layout'
import { takeoff } from './takeoff'

const kitchens = new Map<string, ReturnType<typeof buildKitchen>>()
/** The same kitchen with the same ids every time. */
const load = (brief: Partial<KitchenBrief>) => {
  const key = JSON.stringify(brief)
  const graph = kitchens.get(key) ?? buildKitchen({ ...DEFAULT_BRIEF, ...brief })
  kitchens.set(key, graph)
  const { nodes, rootNodeIds } = structuredClone(graph)
  useScene.setState({ nodes: nodes as never, rootNodeIds: rootNodeIds as never })
}
const nodes = () => useScene.getState().nodes
const modules = () =>
  Object.values(nodes()).filter((n): n is CabinetModuleNode => n.type === 'cabinet-module')
const named = (name: RegExp) => modules().find((m) => name.test(m.name ?? ''))!

type Box = { id: string; x0: number; x1: number; z0: number; z1: number; y0: number; y1: number }
/** Every cabinet in the room, as a box on the floor plan. */
function boxes(): Box[] {
  return modules().map((module) => {
    let [x, y, z] = [0, 0, 0]
    let turn = 0
    const chain: { position: [number, number, number]; rotation: number }[] = []
    for (
      let n: (typeof chain)[number] & { type: string; parentId?: string | null } = module as never;
      n?.type?.startsWith('cabinet');
      n = nodes()[n.parentId as AnyNodeId] as never
    )
      chain.push(n)
    for (const { position, rotation } of chain) {
      const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)]
      ;[x, z] = [x * cos + z * sin + position[0], -x * sin + z * cos + position[2]]
      y += position[1]
      turn += rotation
    }
    const side = Math.abs(Math.sin(turn)) > 0.5
    const w = (side ? module.depth : module.width) / 2
    const d = (side ? module.width : module.depth) / 2
    return {
      id: module.id,
      x0: x - w,
      x1: x + w,
      z0: z - d,
      z1: z + d,
      y0: y,
      y1: y + module.carcassHeight,
    }
  })
}
const E = 1e-4
function expectTidy(W: number) {
  const all = boxes()
  for (const box of all) {
    expect(box.x0).toBeGreaterThan(-E)
    expect(box.x1).toBeLessThan(W + E)
    expect(box.z0).toBeGreaterThan(-E)
  }
  // Wall units stand in one plane a layer; two that share space would be built into each other.
  const isFiller = (id: string) =>
    (nodes()[id as AnyNodeId] as CabinetModuleNode).moduleKind !== 'standard'
  for (const [i, a] of all.entries())
    for (const b of all.slice(i + 1)) {
      if (isFiller(a.id) || isFiller(b.id)) continue
      const overlap =
        Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.002 &&
        Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.002 &&
        Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.002
      if (overlap) throw new Error(`${a.id} ${JSON.stringify(a)} in ${b.id} ${JSON.stringify(b)}`)
    }
}
/** Holes between neighbouring wall units of the leg: what the customer would see. */
function upperGaps() {
  const legs = boxes()
    .filter((b) => b.y0 > 1.2 && b.x1 - b.x0 < 0.34)
    .sort((a, b) => a.z0 - b.z0)
  const right = Math.max(...legs.map((b) => b.x1))
  const row = legs.filter((b) => Math.abs(b.x1 - right) < 0.01)
  return row.slice(1).map((b, i) => Math.round((b.z0 - row[i]!.z1) * 1000))
}
const sig = () =>
  takeoff({ nodes: nodes() as never }, { drawerSystem: 'box' }).warnings.map((w) => w.code)

describe('editing a kitchen that fills the wall', () => {
  test('a narrower cabinet leaves the corner, the leg and the wall units where they are', () => {
    load({})
    const before = boxes()
    expectTidy(3.6)
    expect(upperGaps().every((gap) => Math.abs(gap) <= 1)).toBe(true)
    const hob = named(/Hob/)
    expect(updateCabinet(hob.id as AnyNodeId, { width: 0.5 })).toBe(true)
    expect(named(/Hob/).width).toBeCloseTo(0.5, 6)
    expectTidy(3.6)
    expect(upperGaps().every((gap) => Math.abs(gap) <= 1)).toBe(true)
    const right = (all: Box[]) => Math.max(...all.map((b) => b.x1))
    expect(right(boxes())).toBeCloseTo(right(before), 4)
    expect(updateCabinet(hob.id as AnyNodeId, { width: 0.6 })).toBe(true)
    expectTidy(3.6)
    expect(upperGaps().every((gap) => Math.abs(gap) <= 1)).toBe(true)
    expect(sig()).toEqual([])
  })

  test('a kitchen survives every edit the panel offers, on every base cabinet', () => {
    for (const brief of [
      { shape: 'I', roomWidth: 4200 },
      { shape: 'L', roomWidth: 4200 },
      { shape: 'U', roomWidth: 4200, dishwasher: false },
    ] as const) {
      load(brief)
      const ids = modules()
        .filter(
          (m) =>
            m.moduleKind === 'standard' && nodes()[m.parentId as AnyNodeId]?.type === 'cabinet',
        )
        .map((m) => m.id as AnyNodeId)
      expect(ids.length).toBeGreaterThan(5)
      for (const id of ids) {
        const edits: [string, () => unknown][] = [
          [
            'wider',
            () => updateCabinet(id, { width: (nodes()[id] as CabinetModuleNode).width + 0.05 }),
          ],
          ['narrower', () => updateCabinet(id, { width: 0.3 })],
          [
            'drawers',
            () => applyCabinetPreset(id, 'drawer-base', (nodes()[id] as CabinetModuleNode).width),
          ],
          [
            'lift',
            () => setCabinetStack(id, [{ id: 'a', type: 'door', doorType: 'lift', shelfCount: 0 }]),
          ],
          ['hood', () => setCabinetAbove(id, 'hood')],
          ['cabinet above', () => setCabinetAbove(id, 'cabinet')],
          ['beside', () => addCabinetBeside(id, 'right', 'base-door')],
          ['before', () => addCabinetBeside(id, 'left', 'drawer-base')],
        ]
        for (const [name, run] of edits) {
          load(brief)
          run()
          try {
            expectTidy(4.2)
          } catch (error) {
            throw new Error(
              `${brief.shape} ${name} on ${(nodes()[id] as CabinetModuleNode)?.name}: ${error}`,
            )
          }
          expect(sig().filter((code) => code === 'unknownMesh')).toEqual([])
        }
      }
    }
  })

  test('a full row makes room for one more cabinet by splitting a wide one', () => {
    load({ shape: 'I', roomWidth: 4200 })
    const total = () =>
      modules()
        .filter((m) => nodes()[m.parentId as AnyNodeId]?.type === 'cabinet')
        .reduce((sum, m) => sum + m.width, 0)
    const before = total()
    const count = modules().length
    const wide = modules().find((m) => m.name === 'Drawer Base' && m.width >= 0.6)!
    const added = addCabinetBeside(wide.id as AnyNodeId, 'right', 'base-door')
    expect(added).not.toBeNull()
    expect(modules()).toHaveLength(count + 1)
    expect(total()).toBeCloseTo(before, 6)
    expect((nodes()[added!] as CabinetModuleNode).width).toBeCloseTo(0.3, 6)
    expectTidy(4.2)
  })

  test('wall units reach the ceiling one by one, and back', () => {
    load({ ceiling: 2700 })
    const upper = modules().find((m) => /^Wall Cabinet/.test(m.name ?? ''))!
    expect(setCabinetToCeiling(upper.id as AnyNodeId, true)).toBe(true)
    const after = nodes()[upper.id as AnyNodeId] as CabinetModuleNode
    expect(after.topFinish).toBe('top-cabinet')
    const box = boxes().find((b) => b.id === upper.id)!
    expect(box.y1 + after.topFinishHeight).toBeCloseTo(2.68, 4)
    setCabinetToCeiling(upper.id as AnyNodeId, false)
    expect((nodes()[upper.id as AnyNodeId] as CabinetModuleNode).topFinish).toBe('none')
  })
})
