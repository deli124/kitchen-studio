import { expect, test } from 'bun:test'
import type { SceneNode } from '@kitchen/quote'
import { quoteChanged, quoteReads } from './quote-nodes'

const node = (id: string, type: string, parentId: string | null = null): SceneNode => ({
  id,
  type,
  parentId,
})

const scene = () => ({
  level: node('level', 'level'),
  wall: node('wall', 'wall', 'level'),
  sofa: node('sofa', 'item', 'level'),
  zone: node('zone', 'zone', 'level'),
  run: node('run', 'cabinet', 'level'),
  base: node('base', 'cabinet-module', 'run'),
  upper: node('upper', 'cabinet-module', 'base'),
})

test('a quote reads cabinets, rooms, levels and what is above them, not walls or furniture', () => {
  const ids = quoteReads(scene())
    .map((n) => n.id)
    .sort()
  expect(ids).toEqual(['base', 'level', 'run', 'upper', 'zone'])
})

test("with the builders' work priced, walls and furniture are read too", () => {
  const nodes = scene()
  const ids = quoteReads(nodes, true)
    .map((n) => n.id)
    .sort()
  expect(ids).toEqual(['base', 'level', 'run', 'sofa', 'upper', 'wall', 'zone'])
  expect(
    quoteChanged(quoteReads(nodes, true), quoteReads({ ...nodes, wall: { ...nodes.wall } }, true)),
  ).toBe(true)
})

test("the shop's own sockets and pipes, kept on the level, ask for a new price", () => {
  const nodes = scene()
  const before = quoteReads(nodes)
  expect(
    quoteChanged(
      before,
      quoteReads({ ...nodes, level: { ...nodes.level, metadata: { ksMep: {} } } }),
    ),
  ).toBe(true)
})

test('moving furniture or a wall asks for no new price; touching a cabinet does', () => {
  const nodes = scene()
  const before = quoteReads(nodes)
  expect(
    quoteChanged(before, quoteReads({ ...nodes, sofa: { ...nodes.sofa, name: 'moved' } })),
  ).toBe(false)
  expect(quoteChanged(before, quoteReads({ ...nodes, wall: { ...nodes.wall } }))).toBe(false)
  expect(quoteChanged(before, quoteReads({ ...nodes, base: { ...nodes.base, width: 0.8 } }))).toBe(
    true,
  )
  // Hiding the floor hides its cabinets.
  expect(
    quoteChanged(before, quoteReads({ ...nodes, level: { ...nodes.level, visible: false } })),
  ).toBe(true)
  const { upper: _gone, ...rest } = nodes
  expect(quoteChanged(before, quoteReads(rest))).toBe(true)
})
