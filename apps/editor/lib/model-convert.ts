import type { Object3D } from 'three'

// Models as other programs save them, turned into the one kind the app keeps (GLB): read in the
// browser, brought to metres, stood on the floor at the origin, and written out again. Nothing of
// this needs the server.

export const MODEL_KINDS = ['glb', 'gltf', 'obj', 'fbx', 'dae', '3ds', 'stl'] as const
export type ModelKind = (typeof MODEL_KINDS)[number]
/** What other programs keep to themselves: these have to be saved as something else first. */
export const CLOSED_KINDS = /\.(skp|max|dwg|blend|c4d|3dm|rvt)$/i

export const modelKind = (name: string): ModelKind | null => {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  return (MODEL_KINDS as readonly string[]).includes(ext ?? '') ? (ext as ModelKind) : null
}

/** Of several files picked together, the one that is the model; the rest are what it draws on. */
export function mainModel(names: string[]): number {
  const order: ModelKind[] = ['glb', 'gltf', 'fbx', 'obj', 'dae', '3ds', 'stl']
  for (const kind of order) {
    const found = names.findIndex((name) => modelKind(name) === kind)
    if (found >= 0) return found
  }
  return -1
}

/**
 * What one unit of a model is, in metres. A file seldom says: of metres, centimetres and
 * millimetres the answer is the one that brings the thing nearest to the size of an ordinary piece
 * of furniture, with centimetres favoured for FBX, which is written in them more often than not.
 * The person sees the sizes and may correct them, so a wrong guess costs a moment, not a wrong
 * model.
 */
export function unitScale(largest: number, kind: ModelKind): number {
  if (!(largest > 0)) return 1
  if (kind === 'glb' || kind === 'gltf') return 1
  const far = (unit: number) =>
    Math.abs(Math.log((largest * unit) / 0.9)) * (kind === 'fbx' && unit === 0.01 ? 0.5 : 1)
  const sensible = [1, 0.01, 0.001].filter((unit) => largest * unit >= 0.05 && largest * unit <= 6)
  // Nothing makes it furniture: inches too, and whatever comes nearest.
  const units = sensible.length > 0 ? sensible : [1, 0.01, 0.001, 0.0254]
  return [...units].sort((a, b) => far(a) - far(b))[0]!
}

export type ReadModel = {
  /** In metres, on the floor, its middle over the origin. */
  object: Object3D
  /** Width, height and depth in millimetres. */
  size: [number, number, number]
}

/**
 * Reads a model with whatever was picked beside it (an OBJ's materials, pictures a model draws
 * on). `turns` stands it up: quarter turns about the axis from left to right, for a model made in
 * a program where up is another way. Null when it cannot be read.
 */
export async function readModel(files: File[], turns = 0): Promise<ReadModel | null> {
  const at = mainModel(files.map((file) => file.name))
  const file = files[at]
  const kind = file ? modelKind(file.name) : null
  if (!file || !kind) return null
  const THREE = await import('three')
  // What the model asks for by name is found among the files picked, whatever folder it names.
  const addresses = new Map<string, string>()
  const address = (other: File) => {
    const key = other.name.toLowerCase()
    if (!addresses.has(key)) addresses.set(key, URL.createObjectURL(other))
    return addresses.get(key)!
  }
  const manager = new THREE.LoadingManager()
  manager.setURLModifier((asked) => {
    const name = decodeURIComponent(asked.split(/[\\/]/).pop() ?? '').toLowerCase()
    const found = files.find((other) => other.name.toLowerCase() === name)
    return found ? address(found) : asked
  })
  const settled = new Promise<void>((done) => {
    let started = false
    manager.onStart = () => {
      started = true
    }
    manager.onLoad = () => done()
    manager.onError = () => {}
    // A model with nothing to fetch never starts the manager; one with a missing picture never
    // finishes it. Either way the model itself is not kept waiting long.
    setTimeout(() => !started && done(), 300)
    setTimeout(done, 8000)
  })
  try {
    let object: Object3D
    if (kind === 'obj') {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js')
      const loader = new OBJLoader(manager)
      const sheet = files.find((other) => /\.mtl$/i.test(other.name))
      if (sheet) {
        const { MTLLoader } = await import('three/addons/loaders/MTLLoader.js')
        const materials = new MTLLoader(manager).parse(await sheet.text(), '')
        materials.preload()
        loader.setMaterials(materials)
      }
      object = loader.parse(await file.text())
    } else if (kind === 'fbx') {
      const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js')
      object = new FBXLoader(manager).parse(await file.arrayBuffer(), '')
    } else if (kind === 'dae') {
      const { ColladaLoader } = await import('three/addons/loaders/ColladaLoader.js')
      const read = new ColladaLoader(manager).parse(await file.text(), '')
      if (!read?.scene) return null
      object = read.scene
    } else if (kind === '3ds') {
      const { TDSLoader } = await import('three/addons/loaders/TDSLoader.js')
      object = new TDSLoader(manager).parse(await file.arrayBuffer(), '')
    } else if (kind === 'stl') {
      const { STLLoader } = await import('three/addons/loaders/STLLoader.js')
      const geometry = new STLLoader().parse(await file.arrayBuffer())
      geometry.computeVertexNormals()
      object = new THREE.Mesh(
        geometry,
        new THREE.MeshStandardMaterial({ color: '#c9c4bb', roughness: 0.7 }),
      )
    } else {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
      const data = kind === 'glb' ? await file.arrayBuffer() : await file.text()
      object = (await new GLTFLoader(manager).parseAsync(data, '')).scene
    }
    await settled
    // Cameras and lamps saved with a model are not the model.
    const extra: Object3D[] = []
    object.traverse((part) => {
      const one = part as Object3D & { isCamera?: boolean; isLight?: boolean }
      if (one.isCamera || one.isLight) extra.push(part)
    })
    for (const part of extra) part.removeFromParent()
    const turned = new THREE.Group()
    turned.add(object)
    turned.rotation.x = (-Math.PI / 2) * (((turns % 4) + 4) % 4)
    const whole = new THREE.Group()
    whole.add(turned)
    whole.updateMatrixWorld(true)
    const raw = new THREE.Box3().setFromObject(whole)
    const extent = raw.getSize(new THREE.Vector3())
    const largest = Math.max(extent.x, extent.y, extent.z)
    if (!(largest > 0) || !Number.isFinite(largest)) return null
    const unit = unitScale(largest, kind)
    turned.scale.setScalar(unit)
    const centre = raw.getCenter(new THREE.Vector3())
    turned.position.set(-centre.x * unit, -raw.min.y * unit, -centre.z * unit)
    whole.updateMatrixWorld(true)
    return {
      object: whole,
      size: [extent.x, extent.y, extent.z].map((m) =>
        Math.min(6000, Math.max(10, Math.round(m * unit * 1000))),
      ) as [number, number, number],
    }
  } catch (cause) {
    console.error('[model]', cause)
    return null
  } finally {
    setTimeout(() => {
      for (const made of addresses.values()) URL.revokeObjectURL(made)
    }, 30_000)
  }
}

/**
 * The model as a GLB, at the sizes given in millimetres: `measured` is what it is, `wanted` what
 * the person says it should be, each way on its own.
 */
export async function modelGlb(
  read: ReadModel,
  wanted: [number, number, number] = read.size,
): Promise<Blob> {
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
  const [w, h, d] = read.size
  read.object.scale.set(wanted[0] / w, wanted[1] / h, wanted[2] / d)
  read.object.updateMatrixWorld(true)
  const data = (await new GLTFExporter().parseAsync(read.object, {
    binary: true,
    onlyVisible: true,
  })) as ArrayBuffer
  read.object.scale.set(1, 1, 1)
  return new Blob([data], { type: 'model/gltf-binary' })
}
