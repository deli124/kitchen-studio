import { describe, expect, test } from 'bun:test'
import { CLOSED_KINDS, mainModel, modelKind, unitScale } from './model-convert'

describe('models from other programs', () => {
  test('the kinds that can be read are told by their endings, whatever the case', () => {
    expect(
      ['Chair.FBX', 'sofa.obj', 'a.b.glb', 'x.gltf', 'k.dae', 'm.3ds', 'p.stl'].map(modelKind),
    ).toEqual(['fbx', 'obj', 'glb', 'gltf', 'dae', '3ds', 'stl'])
    expect(['photo.jpg', 'sofa.mtl', 'noending', 'chair.skp'].map(modelKind)).toEqual([
      null,
      null,
      null,
      null,
    ])
    expect(['a.skp', 'b.MAX', 'c.dwg'].every((name) => CLOSED_KINDS.test(name))).toBe(true)
    expect(CLOSED_KINDS.test('a.obj')).toBe(false)
  })

  test('of files picked together the model is found among its materials and pictures', () => {
    expect(mainModel(['wood.jpg', 'sofa.mtl', 'sofa.obj'])).toBe(2)
    expect(mainModel(['sofa.obj', 'sofa.fbx'])).toBe(1)
    expect(mainModel(['wood.jpg', 'sofa.mtl'])).toBe(-1)
  })

  test('a model is brought to metres by the unit that makes it the size of furniture', () => {
    // A sofa 2.2 m long, as an OBJ in metres, centimetres and millimetres.
    expect(unitScale(2.2, 'obj')).toBe(1)
    expect(unitScale(220, 'obj')).toBe(0.01)
    expect(unitScale(2200, 'obj')).toBe(0.001)
    // 400 and 500 are a small table in millimetres far more often than a hall in centimetres.
    expect(unitScale(400, 'stl')).toBe(0.001)
    expect(unitScale(500, 'obj')).toBe(0.001)
    // A chair 90 high and a vase 30 high are centimetres; a chair 0.9 high is metres.
    expect(unitScale(90, 'obj')).toBe(0.01)
    expect(unitScale(30, '3ds')).toBe(0.01)
    expect(unitScale(0.9, 'dae')).toBe(1)
    // FBX is centimetres wherever that makes sense, and not where it does not.
    expect(unitScale(220, 'fbx')).toBe(0.01)
    // The same 300 is three metres of FBX and thirty centimetres of anything else.
    expect(unitScale(300, 'fbx')).toBe(0.01)
    expect(unitScale(300, 'obj')).toBe(0.001)
    expect(unitScale(2200, 'fbx')).toBe(0.001)
    expect(unitScale(2.2, 'fbx')).toBe(1)
    // glTF is metres by its own rules.
    expect(unitScale(2200, 'glb')).toBe(1)
    // Nothing fits: nearest to furniture, and never nothing.
    expect(unitScale(1e7, 'obj')).toBe(0.001)
    expect(unitScale(0, 'obj')).toBe(1)
  })
})
