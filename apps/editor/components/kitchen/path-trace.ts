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
import { interiorView, ledStrips } from './interior-camera'

export type Daylight = 'day' | 'night'

export type RenderStudio = {
  /** Good places to stand in the room. */
  spots: number
  stand: (spot: number) => void
  /** Turns the head, in radians. */
  look: (yaw: number, pitch: number) => void
  /** Walks: metres to the right, up and forward. */
  move: (right: number, up: number, forward: number) => void
  zoom: (degrees: number) => void
  light: (daylight: Daylight) => void
  /** Leaves the finished picture and shows the quick preview again. */
  preview: () => void
  trace: (samples: number, onSample: (sample: number) => void) => Promise<void>
  /**
   * The whole room from where the camera stands, all the way round and from floor to ceiling, as a
   * picture `width` wide and half as high. Its middle is where the camera was looking.
   */
  panorama: (width: number, samples: number, onSample: (sample: number) => void) => Promise<void>
  /** Ends after the current pass; the picture stays. */
  stop: () => void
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
}

const LIGHTS = {
  day: {
    lamp: { color: 0xfff4e6, intensity: 9 },
    sky: [0.75, 0.85, 1],
    background: 0xdfe8f2,
    exposure: 1.35,
  },
  night: {
    lamp: { color: 0xffe0b0, intensity: 13 },
    sky: [0.012, 0.017, 0.035],
    background: 0x0a1020,
    exposure: 1.5,
  },
} as const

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
 * Photoreal stills of a room: choose where to stand with a quick preview, then trace.
 * three-gpu-pathtracer (MIT) runs on the viewer's own GPU; the model comes from Pascal's GLB export.
 */
export async function openRenderStudio(options: Options): Promise<RenderStudio> {
  const view = interiorView(options.graph, options.room)
  if (!view) throw new Error('no-room')
  const THREE = await import('three')
  const [{ GLTFLoader }, { DenoiseMaterial, EquirectCamera, WebGLPathTracer }, { FullScreenQuad }] =
    await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three-gpu-pathtracer'),
      import('three/examples/jsm/postprocessing/Pass.js'),
    ])
  const renderer: WebGLRenderer = new THREE.WebGLRenderer({
    canvas: options.canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  })
  const url = URL.createObjectURL(options.model)
  let stopped = true
  let disposed = false
  let tracing: Promise<void> = Promise.resolve()
  const cleanups: (() => void)[] = [() => URL.revokeObjectURL(url), () => renderer.dispose()]
  const cleanup = () => {
    for (const run of cleanups.splice(0)) run()
  }
  try {
    renderer.setSize(options.width, options.height, false)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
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
      LIGHTS.day.lamp.color,
      LIGHTS.day.lamp.intensity,
      Math.max(0.8, width * 0.4),
      Math.max(0.6, depth * 0.3),
    )
    lamp.position.set((room.minX + room.maxX) / 2, room.height - 0.08, (room.minZ + room.maxZ) / 2)
    lamp.rotation.x = -Math.PI / 2
    scene.add(lamp)
    for (const strip of ledStrips(options.graph)) {
      const led = new THREE.RectAreaLight(0xfff0d8, 18, strip.length, 0.04)
      led.position.set(...strip.position)
      led.rotation.set(-Math.PI / 2, 0, strip.angle, 'YXZ')
      scene.add(led)
    }
    const sky = new THREE.DataTexture(
      new Float32Array(4).fill(1),
      1,
      1,
      THREE.RGBAFormat,
      THREE.FloatType,
    )
    sky.mapping = THREE.EquirectangularReflectionMapping
    cleanups.push(() => sky.dispose())
    // The preview has no bounced light, so a soft fill stands in for it.
    const fill = new THREE.HemisphereLight(0xffffff, 0x9a8f80, 1.6)
    const bulb = new THREE.PointLight(0xffffff, 6, 0, 1.4)
    bulb.position.copy(lamp.position).setY(room.height - 0.3)
    const previewOnly = [fill, bulb]

    const camera = new THREE.PerspectiveCamera(62, options.width / options.height, 0.05, 60)
    const reach = 0.25
    const inside = (value: number, low: number, high: number) =>
      Math.min(Math.max(value, Math.min(low, high)), Math.max(low, high))
    const stand = (spot: number) => {
      camera.position.set(...(view.spots[spot] ?? view.position))
      camera.lookAt(...view.target)
      camera.rotation.reorder('YXZ')
      camera.rotation.z = 0
      camera.fov = 62
      camera.updateProjectionMatrix()
    }
    stand(0)

    const light = (daylight: Daylight) => {
      const look = LIGHTS[daylight]
      lamp.color.set(look.lamp.color)
      lamp.intensity = look.lamp.intensity
      sky.image.data!.set([...look.sky, 1])
      sky.needsUpdate = true
      scene.background = new THREE.Color(look.background)
      renderer.toneMappingExposure = look.exposure
      fill.intensity = daylight === 'day' ? 1.6 : 0.5
      bulb.color.set(look.lamp.color)
    }
    light('day')

    let queued = 0
    /** The quick picture, once a frame at most, and never over one being traced. */
    const preview = () => {
      if (queued || !stopped || disposed) return
      queued = requestAnimationFrame(() => {
        queued = 0
        if (!stopped || disposed) return
        // A panorama leaves the canvas twice as wide as it is high.
        if (options.canvas.width !== options.width || options.canvas.height !== options.height)
          renderer.setSize(options.width, options.height, false)
        scene.environment = null
        scene.add(...previewOnly)
        renderer.setRenderTarget(null)
        camera.updateMatrixWorld()
        renderer.render(scene, camera)
        scene.remove(...previewOnly)
      })
    }
    preview()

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

    const all = new EquirectCamera()
    const run = (
      through: typeof camera | typeof all,
      samples: number,
      onSample: (sample: number) => void,
    ) => {
      stopped = false
      cancelAnimationFrame(queued)
      queued = 0
      scene.environment = sky
      through.updateMatrixWorld()
      tracer.setScene(scene, through)
      tracer.reset()
      tracing = new Promise<void>((resolve, reject) => {
        const tick = () => {
          if (stopped) return resolve()
          try {
            tracer.renderSample()
          } catch (error) {
            stopped = true
            return reject(error)
          }
          const sample = Math.floor(tracer.samples)
          onSample(sample)
          if (sample >= samples) return resolve()
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      return tracing
    }
    const trace = (samples: number, onSample: (sample: number) => void) => {
      tracer.tiles.set(2, 2)
      return run(camera, samples, onSample)
    }
    const panorama = (width: number, samples: number, onSample: (sample: number) => void) => {
      const most = renderer.capabilities.maxTextureSize
      const wide = Math.min(width, most)
      renderer.setSize(wide, wide / 2, false)
      // Many small pieces a pass, so the page stays alive while a picture this large is made.
      tracer.tiles.set(4, 4)
      all.position.copy(camera.position)
      // The tracer puts +X in the middle of the picture; the camera looks along -Z.
      all.rotation.set(0, camera.rotation.y + Math.PI / 2, 0)
      return run(all, samples, onSample)
    }
    const moved = () => {
      camera.position.x = inside(camera.position.x, room.minX + reach, room.maxX - reach)
      camera.position.z = inside(camera.position.z, room.minZ + reach, room.maxZ - reach)
      camera.position.y = inside(camera.position.y, 0.3, room.height - 0.2)
      preview()
    }
    return {
      spots: view.spots.length,
      stand: (spot) => {
        stand(spot)
        preview()
      },
      look: (yaw, pitch) => {
        camera.rotation.y += yaw
        camera.rotation.x = inside(camera.rotation.x + pitch, -1.2, 1.2)
        preview()
      },
      move: (right, up, forward) => {
        const { y } = camera.rotation
        camera.position.x += right * Math.cos(y) - forward * Math.sin(y)
        camera.position.z += -right * Math.sin(y) - forward * Math.cos(y)
        camera.position.y += up
        moved()
      },
      zoom: (degrees) => {
        camera.fov = inside(camera.fov + degrees, 35, 85)
        camera.updateProjectionMatrix()
        preview()
      },
      light: (daylight) => {
        light(daylight)
        preview()
      },
      preview: () => {
        stopped = true
        void tracing.catch(() => {}).then(preview)
      },
      trace,
      panorama,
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
        cancelAnimationFrame(queued)
        void tracing.catch(() => {}).then(cleanup)
      },
    }
  } catch (error) {
    cleanup()
    throw error
  }
}
