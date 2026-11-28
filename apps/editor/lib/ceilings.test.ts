import { describe, expect, test } from 'bun:test'
import type { AnyNode } from '@pascal-app/core'
import { BUILT_IN } from './built-in-finishes'
import { ceilingFinishOf, coveOf, laidCeilings, lookUpAt, roomAt, steppedCeiling } from './ceilings'

const square = (x0: number, z0: number, x1: number, z1: number): [number, number][] => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
]

/** Two rooms side by side on one level, each with the ceiling the editor makes for it. */
function flat(): Record<string, AnyNode> {
  const nodes = {
    level_a: { id: 'level_a', type: 'level', parentId: null, height: 2.7, children: [] },
    zone_k: {
      id: 'zone_k',
      type: 'zone',
      parentId: 'level_a',
      name: 'Kitchen',
      polygon: square(0, 0, 4, 3),
    },
    zone_b: {
      id: 'zone_b',
      type: 'zone',
      parentId: 'level_a',
      name: 'Bedroom',
      polygon: square(4, 0, 7, 3),
    },
    ceiling_k: {
      id: 'ceiling_k',
      type: 'ceiling',
      parentId: 'level_a',
      zoneId: 'zone_k',
      polygon: square(0.05, 0.05, 3.95, 2.95),
      height: 2.7,
      holes: [],
      children: [],
    },
    ceiling_b: {
      id: 'ceiling_b',
      type: 'ceiling',
      parentId: 'level_a',
      zoneId: 'zone_b',
      polygon: square(4.05, 0.05, 6.95, 2.95),
      height: 2.7,
      holes: [],
      children: [],
    },
  }
  return nodes as unknown as Record<string, AnyNode>
}

/** The changes made, as the scene would hold them after. */
function applied(nodes: Record<string, AnyNode>, changes: ReturnType<typeof laidCeilings>) {
  const next = { ...nodes }
  for (const id of changes.delete ?? []) delete next[id]
  for (const { id, data } of changes.update ?? []) next[id] = { ...next[id]!, ...data } as AnyNode
  for (const { node } of changes.create ?? []) next[node.id] = node
  return next
}

describe("a room's ceiling", () => {
  test('a click lays the finish on the ceiling of the room it falls in, and only that one', () => {
    const nodes = flat()
    const kitchen = roomAt(nodes, 'level_a', [1, 1])!
    expect(kitchen.id).toBe('zone_k')
    expect(roomAt(nodes, 'level_a', [9, 1])).toBeNull()
    const after = applied(nodes, laidCeilings(nodes, [kitchen], 'library:ks-stretch-gloss'))
    expect(ceilingFinishOf(after, kitchen)).toBe('library:ks-stretch-gloss')
    expect(ceilingFinishOf(after, roomAt(after, 'level_a', [5, 1])!)).toBeNull()
  })

  test('a stepped edge is made, changed and taken away whole', () => {
    let nodes = flat()
    const kitchen = nodes.zone_k as never
    const made = steppedCeiling(nodes, kitchen, { drop: 0.1, width: 0.4, light: true })
    if ('problem' in made) throw new Error(made.problem)
    expect(made.create).toHaveLength(12)
    nodes = applied(nodes, made)
    expect(coveOf(nodes, 'zone_k')).toEqual({ drop: 0.1, width: 0.4, light: true })
    expect(coveOf(nodes, 'zone_b')).toBeNull()
    // The band is gypsum board and the strip glows.
    const slots = Object.values(nodes)
      .filter((n) => n.type === 'block')
      .map((n) => (n as { slots: Record<string, string> }).slots.body)
    expect(new Set(slots)).toEqual(new Set(['library:ks-gypsum-board', 'library:ks-led-strip']))
    // Laid with wood, the band is too; the strip stays a strip.
    nodes = applied(nodes, laidCeilings(nodes, [kitchen], 'library:wood-finewood27'))
    const after = Object.values(nodes)
      .filter((n) => n.type === 'block')
      .map((n) => (n as { slots: Record<string, string> }).slots.body)
    expect(new Set(after)).toEqual(new Set(['library:wood-finewood27', 'library:ks-led-strip']))
    // Changed: the old parts go, the new ones come; no light, no strip.
    const dark = steppedCeiling(nodes, kitchen, { drop: 0.15, width: 0.5, light: false })
    if ('problem' in dark) throw new Error(dark.problem)
    expect(dark.delete).toHaveLength(12)
    nodes = applied(nodes, dark)
    expect(Object.values(nodes).filter((n) => n.type === 'block')).toHaveLength(8)
    expect(coveOf(nodes, 'zone_k')).toEqual({ drop: 0.15, width: 0.5, light: false })
    // And away.
    nodes = applied(nodes, steppedCeiling(nodes, kitchen, null) as never)
    expect(Object.values(nodes).some((n) => n.type === 'block')).toBe(false)
  })

  test('a room too small for the band says so and changes nothing', () => {
    const nodes = flat()
    const result = steppedCeiling(nodes, nodes.zone_b as never, {
      drop: 0.1,
      width: 1.2,
      light: true,
    })
    expect(result).toEqual({ problem: 'tooSmall' })
  })

  test('looking up: from low by one wall, at the ceiling across the room', () => {
    const nodes = flat()
    const view = lookUpAt(nodes, nodes.zone_k as never)
    expect(view.position[1]).toBeLessThan(1.5)
    expect(view.target[1]).toBeCloseTo(2.7, 6)
    expect(view.position[0]).toBeGreaterThan(0)
    expect(view.position[0]).toBeLessThan(view.target[0])
  })

  test('every finish the tabs offer is in the library', async () => {
    const { getCatalogMaterialById } = await import('@pascal-app/core')
    for (const groups of Object.values(BUILT_IN))
      for (const ids of Object.values(groups))
        for (const id of ids as readonly string[])
          expect([id, !!getCatalogMaterialById(id)]).toEqual([id, true])
  })
})
