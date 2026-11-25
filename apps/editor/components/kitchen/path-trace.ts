import type { SceneGraphLike } from '@kitchen/quote'
import {
  DataUtils,
  FloatType,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
  type Texture,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import { denoise as denoisePicture } from './denoise'
import { interiorView } from './interior-camera'

export type PathTraceJob = {
  /** Ends after the current pass; the picture stays. */
  stop: () => void
  done: Promise<void>
  /** Cleans the finished picture with the AI denoiser. False where that cannot run. */
  clean: () => Promise<boolean>
  dispose: () => void
}

type Options = {
  canvas: HTMLCanvasElement
  model: Blob
  graph: SceneGraphLike
  /** Which room to stand in, when there are several. */
  room?: number
  width: number
  height: number
  samples: number
  onSample: (sample: number) => void
}

function readFloats(renderer: WebGLRenderer, target: WebGLRenderTarget): Float32Array {
  const pixels = new Float32Array(target.width * target.height * 4)
  if (target.texture.type === FloatType) {
    renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels)
    return pixels
  }
  const halves = new Uint16Array(pixels.length)
  renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, halves)
  for (let i = 0; i < pixels.length; i++) pixels[i] = DataUtils.fromHalfFloat(halves[i]!)
  return pixels
}

/**
 * Photoreal still of the kitchen. three-gpu-pathtracer (MIT) runs on the
 * viewer's own GPU; the model comes from Pascal's GLB export.
 */
export async function startPathTrace(options: Options): Promise<PathTraceJob> {
  const view = interiorView(options.graph, options.room)
  if (!view) throw new Error('no-room')
  const THREE = await import('three')
  const [{ GLTFLoader }, { DenoiseMaterial, WebGLPathTracer }, { FullScreenQuad }] =
    await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three-gpu-pathtracer'),
      import('three/examples/jsm/postprocessing/Pass.js'),
    ])
  const renderer: WebGLRenderer = new THREE.WebGLRenderer({
    canvas: options.canvas,
    antialias: false,
    preserveDrawingBuffer: true,
  })
  const url = URL.createObjectURL(options.model)
  let stopped = false
  let disposed = false
  const cleanups: (() => void)[] = [() => URL.revokeObjectURL(url), () => renderer.dispose()]
  const cleanup = () => {
    for (const run of cleanups.splice(0)) run()
  }
  try {
    renderer.setSize(options.width, options.height, false)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.35
    const { scene: model } = await new GLTFLoader().loadAsync(url)
    const scene = new THREE.Scene()
    scene.add(model)
    model.updateMatrixWorld(true)
    const seen = new Set<Material>()
    model.traverse((object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (seen.has(material)) continue
        seen.add(material)
        // Perfect mirrors and perfect black make fireflies and noise.
        const standard = material as MeshStandardMaterial
        if (standard.isMeshStandardMaterial) standard.roughness = Math.max(0.08, standard.roughness)
      }
    })
    cleanups.push(() =>
      model.traverse((object) => {
        const mesh = object as Mesh
        if (!mesh.isMesh) return
        mesh.geometry.dispose()
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose()
      }),
    )

    const { room } = view
    const width = room.maxX - room.minX
    const depth = room.maxZ - room.minZ
    const lamp = new THREE.RectAreaLight(
      0xfff4e6,
      9,
      Math.max(0.8, width * 0.4),
      Math.max(0.6, depth * 0.3),
    )
    lamp.position.set((room.minX + room.maxX) / 2, room.height - 0.08, (room.minZ + room.maxZ) / 2)
    lamp.rotation.x = -Math.PI / 2
    scene.add(lamp)
    const sky = new THREE.DataTexture(
      new Float32Array([0.75, 0.85, 1, 1]),
      1,
      1,
      THREE.RGBAFormat,
      THREE.FloatType,
    )
    sky.mapping = THREE.EquirectangularReflectionMapping
    sky.needsUpdate = true
    scene.environment = sky
    scene.background = new THREE.Color(0xdfe8f2)
    cleanups.push(() => sky.dispose())

    const camera = new THREE.PerspectiveCamera(62, options.width / options.height, 0.05, 60)
    camera.position.set(...view.position)
    camera.lookAt(...view.target)
    camera.updateMatrixWorld()

    const tracer = new WebGLPathTracer(renderer)
    cleanups.push(() => tracer.dispose())
    tracer.renderScale = 1
    tracer.tiles.set(2, 2)
    tracer.bounces = 5
    tracer.filterGlossyFactor = 0.4
    tracer.renderDelay = 0
    tracer.fadeDuration = 0
    tracer.minSamples = 1
    // While it runs every pass is shown through a quick edge-preserving filter.
    const denoise = new DenoiseMaterial({ sigma: 3, kSigma: 1, threshold: 0.06 })
    const quad = new FullScreenQuad(denoise)
    const draw = (target: { texture: Texture }, to: WebGLRenderer, strength = 3) => {
      denoise.map = target.texture
      denoise.sigma = strength
      const autoClear = to.autoClear
      to.autoClear = false
      quad.render(to)
      to.autoClear = autoClear
    }
    tracer.renderToCanvasCallback = (target: { texture: Texture }, to: WebGLRenderer) =>
      draw(target, to)
    cleanups.push(() => {
      quad.dispose()
      denoise.dispose()
    })
    tracer.setScene(scene, camera)

    /** Base colour and direction of what each pixel sees, drawn the ordinary way. */
    const surfaces = () => {
      const target = new THREE.WebGLRenderTarget(options.width, options.height, {
        type: THREE.HalfFloatType,
        samples: 4,
      })
      const originals = new Map<Mesh, Material | Material[]>()
      const made: Material[] = []
      const each = (make: (material: MeshStandardMaterial) => Material) =>
        model.traverse((object) => {
          const mesh = object as Mesh
          if (!mesh.isMesh) return
          const original = originals.get(mesh) ?? mesh.material
          originals.set(mesh, original)
          const next = (material: Material) => {
            made.push(make(material as MeshStandardMaterial))
            return made.at(-1)!
          }
          mesh.material = Array.isArray(original) ? original.map(next) : next(original)
        })
      const picture = (background: number) => {
        scene.background = new THREE.Color().setRGB(background, background, background)
        renderer.setRenderTarget(target)
        renderer.clear()
        renderer.render(scene, camera)
        return readFloats(renderer, target)
      }
      const before = { background: scene.background, toneMapping: renderer.toneMapping }
      renderer.toneMapping = THREE.NoToneMapping
      try {
        each(({ map, color, side, transparent, opacity, alphaTest }) =>
          transparent && opacity < 0.6
            ? new THREE.MeshBasicMaterial({ side, color: 0xffffff })
            : new THREE.MeshBasicMaterial({ map, color, side, alphaTest }),
        )
        const albedo = picture(0.8)
        each(
          ({ side, normalMap, normalScale }) =>
            new THREE.MeshNormalMaterial({
              side,
              normalMap,
              ...(normalScale ? { normalScale } : {}),
            }),
        )
        return { albedo, normal: picture(0.5) }
      } finally {
        for (const [mesh, material] of originals) mesh.material = material
        for (const material of made) material.dispose()
        scene.background = before.background
        renderer.toneMapping = before.toneMapping
        renderer.setRenderTarget(null)
        target.dispose()
      }
    }

    const done = new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (stopped) return finish()
        try {
          tracer.renderSample()
        } catch (error) {
          cleanup()
          return reject(error)
        }
        const sample = Math.floor(tracer.samples)
        options.onSample(sample)
        if (sample >= options.samples) return finish()
        requestAnimationFrame(tick)
      }
      const finish = () => {
        // The picture stays on the canvas; only GPU scene data is released.
        resolve()
      }
      requestAnimationFrame(tick)
    })
    return {
      done,
      stop: () => {
        stopped = true
      },
      clean: async () => {
        const { width, height } = options
        const picture = { width, height, color: readFloats(renderer, tracer.target), ...surfaces() }
        // One stray bright sample would become a blot.
        for (let i = 0; i < picture.color.length; i++) {
          const value = picture.color[i]!
          picture.color[i] = value > 0 ? Math.min(value, 24) : 0
        }
        const pixels = await denoisePicture(picture)
        if (!pixels || disposed) return false
        for (let i = 3; i < pixels.length; i += 4) pixels[i] = 1
        const texture = new THREE.DataTexture(
          pixels,
          width,
          height,
          THREE.RGBAFormat,
          THREE.FloatType,
        )
        texture.needsUpdate = true
        // Sigma this small blends nothing in, so the picture gets its tone mapping and no blur.
        draw({ texture }, renderer, 0.05)
        texture.dispose()
        return true
      },
      dispose: () => {
        stopped = true
        disposed = true
        void done.catch(() => {}).then(cleanup)
      },
    }
  } catch (error) {
    cleanup()
    throw error
  }
}
