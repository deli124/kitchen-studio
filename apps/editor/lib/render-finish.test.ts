import { expect, test } from 'bun:test'
import { type FinishInput, finishOf } from './render-finish'

const material = (over: Partial<FinishInput> = {}): FinishInput => ({
  name: '',
  roughness: 0.9,
  metalness: 0,
  color: { r: 0.9, g: 0.9, b: 0.9 },
  ...over,
})

test('each kind of part gets its own finish', () => {
  const cases: [path: string, input: FinishInput, kind: string | null][] = [
    ['scene/slab/mesh_3', material({ map: {} }), 'floor'],
    // A floor without a picture is a plain slab: nothing to polish.
    ['scene/slab/mesh_3', material(), null],
    ['cabinet/cabinet-run-countertop', material({ map: {} }), 'worktop'],
    ['cabinet-door-left-0360-hinge/cabinet-door-left-0', material(), 'front'],
    ['cabinet-drawer-slide-0360/cabinet-drawer-front-0-1', material(), 'front'],
    ['cabinet-module/cabinet-side-left', material(), 'carcass'],
    ['cabinet/cabinet-run-plinth', material(), 'carcass'],
    ['level/door/mesh_4', material(), 'door'],
    ['level/wall/mesh_1', material(), null],
    ['level/item/Scene/kettle', material({ name: 'kettle' }), null],
    ['level/item/mirror', material({ name: 'mirror' }), 'mirror'],
    ['level/item/lamp', material({ name: 'lamp' }), 'lamp'],
    ['level/item/wood', material({ name: 'wood' }), 'wood'],
  ]
  for (const [path, input, kind] of cases) expect(finishOf(path, input)?.kind ?? null).toBe(kind)
})

test('a handle on a door is metal, not door', () => {
  const handle = material({ metalness: 0.6, roughness: 0.2, color: { r: 0.78, g: 0.8, b: 0.81 } })
  expect(finishOf('cabinet-door-left-0360/cabinet-door-left-0-handle', handle)).toEqual({
    kind: 'metal',
    metalness: 1,
    roughness: 0.2,
  })
})

test('dark steel keeps some of its own grey, bright metal is polished through', () => {
  const steel = finishOf(
    'x',
    material({ metalness: 0.78, roughness: 0.45, color: { r: 0.12, g: 0.12, b: 0.12 } }),
  )
  expect(steel).toEqual({ kind: 'metal', metalness: 0.6, roughness: 0.35 })
  const chrome = finishOf(
    'x',
    material({ metalness: 1, roughness: 0.4, color: { r: 0.8, g: 0.82, b: 0.84 } }),
  )
  expect(chrome).toEqual({ kind: 'metal', metalness: 1, roughness: 0.25 })
})

test('nothing is ever made rougher than it was drawn smooth', () => {
  const smooth = material({ metalness: 1, roughness: 0.05, color: { r: 0.8, g: 0.8, b: 0.8 } })
  expect(finishOf('x', smooth)?.roughness).toBe(0.05)
})
