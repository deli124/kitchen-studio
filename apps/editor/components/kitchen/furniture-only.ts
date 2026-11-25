import type { Mesh, Object3D } from 'three'

/**
 * Pascal's export keeps the plot of land under the building, and leaving the plot out would leave
 * the building out with it. Takes every big flat plate off the model instead.
 */
export async function furnitureOnly(model: Blob): Promise<Blob> {
  const [{ Box3, Vector3 }, { GLTFLoader }, { GLTFExporter }] = await Promise.all([
    import('three'),
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/exporters/GLTFExporter.js'),
  ])
  const url = URL.createObjectURL(model)
  try {
    const { scene } = await new GLTFLoader().loadAsync(url)
    scene.updateMatrixWorld(true)
    const plates: Object3D[] = []
    let kept = 0
    scene.traverse((object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      const size = new Box3().setFromObject(mesh).getSize(new Vector3())
      if (size.y < 0.06 && size.x * size.z > 4) plates.push(mesh)
      else kept++
    })
    for (const plate of plates) plate.removeFromParent()
    if (kept === 0) throw new Error('nothing to show')
    const binary = (await new GLTFExporter().parseAsync(scene, {
      binary: true,
      maxTextureSize: 1024,
    })) as ArrayBuffer
    return new Blob([binary], { type: 'model/gltf-binary' })
  } finally {
    URL.revokeObjectURL(url)
  }
}
