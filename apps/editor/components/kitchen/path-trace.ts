import { lightGrid, type SceneGraphLike } from '@kitchen/quote'
import {
  DataUtils,
  FloatType,
  type Material,
  type Mesh,
  type MeshPhysicalMaterial,
  type MeshStandardMaterial,
  type PerspectiveCamera,
  type Texture,
  type Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three'
import { denoise as denoisePicture } from './denoise'
import { interiorView, ledStrips, roomChoices } from './interior-camera'

export type Daylight = 'day' | 'night'

export type RenderStudio = {
  /** Good places to stand in the room. */
  spots: number
  stand: (spot: number) => void
  /** Goes to another room of the home. The number of places to stand there; null if it has none. */
  enter: (room: number) => number | null
  /** Stands as near the middle of the room as the furniture leaves free, looking level. */
  centre: () => void
  /** Where the camera is on the plan, in metres, and its turn about the vertical in radians. */
  where: () => { x: number; z: number; heading: number }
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
   * picture `width` wide and half as high. Its middle is where the camera was looking. Six views
   * are traced and cleaned one after another, `samples` passes each, then joined; `onSample` counts
   * passes over all six. Null when it was stopped before the last one was done.
   */
  panorama: (
    width: number,
    samples: number,
    onSample: (sample: number) => void,
  ) => Promise<HTMLCanvasElement | null>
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

/**
 * How a room is lit. By day the sky comes in at every window and the sun lays a patch on the floor;
 * by night the ceiling lights do the work. `panel` is a soft glow from the whole ceiling that stands
 * in for all the small bounces a few passes cannot gather.
 */
const LIGHTS = {
  day: {
    lamp: 0xfff1e0,
    panel: 1.4,
    spot: 2.5,
    window: { color: 0xdcebff, strength: 26 },
    sun: 110,
    zenith: [0.3, 0.5, 1],
    horizon: [1.3, 1.36, 1.45],
    ground: [0.32, 0.3, 0.28],
    background: 0xdfe8f2,
    exposure: 0.86,
  },
  night: {
    lamp: 0xffd9a8,
    panel: 2.2,
    spot: 9,
    window: { color: 0x26355e, strength: 0.05 },
    sun: 0,
    zenith: [0.01, 0.014, 0.03],
    horizon: [0.02, 0.026, 0.05],
    ground: [0.008, 0.008, 0.01],
    background: 0x0a1020,
    exposure: 1.35,
  },
} as const
/** By day, in a room with no window: the lights are on, and stronger for the eye set to daylight. */
const INNER_ROOM = { panel: 2.4, spot: 9 }
/** The sky as a picture of every direction, small: only its light matters, not its detail. */
const SKY_WIDTH = 64
const SKY_HEIGHT = 32
/** Ceiling lights are set about this far apart, in metres. */
const LAMP_SPACING = 1.5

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

/** How wide each of a panorama's six views is, in degrees. */
const VIEW_ANGLE = 100

/**
 * How a part is finished for a traced picture, told from where it sits in the model and what its
 * material is called. Null leaves it as the editor drew it.
 */
function finishOf(
  path: string,
  material: MeshStandardMaterial,
): { kind: string; roughness?: number; metalness?: number } | null {
  if (material.name === 'mirror') return { kind: 'mirror', metalness: 1, roughness: 0.08 }
  if (material.name === 'lamp') return { kind: 'lamp' }
  if (material.metalness >= 0.5) {
    // Bright metal is polished right through; dark steel keeps some of its own grey, or indoors,
    // with little bright to mirror, it would turn black.
    const { r, g, b } = material.color
    const bright = (r + g + b) / 3 > 0.35
    return {
      kind: 'metal',
      metalness: bright ? 1 : Math.min(material.metalness, 0.6),
      roughness: Math.min(material.roughness, bright ? 0.25 : 0.35),
    }
  }
  if (material.name === 'wood' || material.name === 'wood-dark')
    return { kind: 'wood', roughness: 0.4 }
  if (path.includes('cabinet-run-countertop')) return { kind: 'worktop', roughness: 0.3 }
  if (/cabinet-(door|drawer-front)/.test(path)) return { kind: 'front', roughness: 0.32 }
  if (/cabinet-(side|bottom|top|back|shelf|deck)|cabinet-run-plinth/.test(path))
    return { kind: 'carcass', roughness: 0.6 }
  if (/(^|\/)slab/.test(path) && material.map) return { kind: 'floor', roughness: 0.42 }
  if (/(^|\/)door/.test(path)) return { kind: 'door', roughness: 0.5 }
  return null
}

type View = { data: Uint8ClampedArray; right: Vector3; up: Vector3; ahead: Vector3 }

/**
 * Six square views from one spot, each a little over a quarter turn wide (`reach` is the tangent
 * of half that angle), joined into one picture of the whole turn: `width` wide, half as high, the
 * first view in its middle, right of it what is to the right.
 */
function joinViews(views: View[], side: number, width: number, reach: number): HTMLCanvasElement {
  const height = width / 2
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const picture = context.createImageData(width, height)
  const out = picture.data
  const [front] = views
  const basis = views.map((v) => [...v.right.toArray(), ...v.up.toArray(), ...v.ahead.toArray()])
  const [rx, ry, rz] = front!.right.toArray()
  const [fx, fy, fz] = front!.ahead.toArray()
  const turns = new Float64Array(width * 2)
  for (let x = 0; x < width; x++) {
    const turn = ((x + 0.5) / width) * 2 * Math.PI - Math.PI
    turns[x * 2] = Math.sin(turn)
    turns[x * 2 + 1] = Math.cos(turn)
  }
  const last = side - 1
  for (let y = 0; y < height; y++) {
    const rise = Math.PI / 2 - ((y + 0.5) / height) * Math.PI
    const level = Math.cos(rise)
    const dy = Math.sin(rise)
    for (let x = 0; x < width; x++) {
      const s = turns[x * 2]! * level
      const c = turns[x * 2 + 1]! * level
      // Level directions are spread between the first view's right and ahead; up is straight up.
      const dx = s * rx + c * fx
      const dz = s * rz + c * fz
      const dh = dy + s * ry + c * fy
      let red = 0
      let green = 0
      let blue = 0
      let total = 0
      for (let i = 0; i < 6; i++) {
        const b = basis[i]!
        const along = dx * b[6]! + dh * b[7]! + dz * b[8]!
        if (along <= 1e-6) continue
        const u = (dx * b[0]! + dh * b[1]! + dz * b[2]!) / along
        const v = (dx * b[3]! + dh * b[4]! + dz * b[5]!) / along
        // Each view sees a little past its quarter turn. Where two overlap they are mixed, each
        // counting for less towards its own edge, so no line shows where one ends.
        const inside = reach - Math.max(Math.abs(u), Math.abs(v))
        if (inside <= 0) continue
        const weight = inside * inside
        const px = Math.min(last, Math.max(0, ((u / reach + 1) / 2) * side - 0.5))
        const py = Math.min(last, Math.max(0, ((1 - v / reach) / 2) * side - 0.5))
        const x0 = Math.floor(px)
        const y0 = Math.floor(py)
        const x1 = Math.min(last, x0 + 1)
        const y1 = Math.min(last, y0 + 1)
        const ax = px - x0
        const ay = py - y0
        const data = views[i]!.data
        const p00 = (y0 * side + x0) * 4
        const p10 = (y0 * side + x1) * 4
        const p01 = (y1 * side + x0) * 4
        const p11 = (y1 * side + x1) * 4
        const w00 = (1 - ax) * (1 - ay) * weight
        const w10 = ax * (1 - ay) * weight
        const w01 = (1 - ax) * ay * weight
        const w11 = ax * ay * weight
        red += data[p00]! * w00 + data[p10]! * w10 + data[p01]! * w01 + data[p11]! * w11
        green +=
          data[p00 + 1]! * w00 + data[p10 + 1]! * w10 + data[p01 + 1]! * w01 + data[p11 + 1]! * w11
        blue +=
          data[p00 + 2]! * w00 + data[p10 + 2]! * w10 + data[p01 + 2]! * w01 + data[p11 + 2]! * w11
        total += weight
      }
      const o = (y * width + x) * 4
      out[o] = red / total
      out[o + 1] = green / total
      out[o + 2] = blue / total
      out[o + 3] = 255
    }
  }
  context.putImageData(picture, 0, 0)
  return canvas
}

/**
 * Photoreal stills of a room: choose where to stand with a quick preview, then trace.
 * three-gpu-pathtracer (MIT) runs on the viewer's own GPU; the model comes from Pascal's GLB export.
 */
export async function openRenderStudio(options: Options): Promise<RenderStudio> {
  let view = interiorView(options.graph, options.room)!
  if (!view) throw new Error('no-room')
  const THREE = await import('three')
  const [
    { GLTFLoader },
    { DenoiseMaterial, PhysicalSpotLight, WebGLPathTracer },
    { FullScreenQuad },
  ] = await Promise.all([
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
    // Models packed small keep their corners as whole numbers with a scale beside them. The tracer
    // reads the numbers as they stand, which puts such a model anywhere but where it is, so every
    // corner is written out in full first.
    const plain = new Set<Mesh['geometry']>()
    model.traverse((object) => {
      const { geometry, isMesh } = object as Mesh
      if (!isMesh || plain.has(geometry)) return
      plain.add(geometry)
      for (const [name, attribute] of Object.entries(geometry.attributes)) {
        if (attribute.array instanceof Float32Array && !('data' in attribute)) continue
        const { count, itemSize } = attribute
        const values = new Float32Array(count * itemSize)
        for (let i = 0; i < count; i++)
          for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = attribute.getComponent(i, k)
        geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize))
      }
    })
    // What things are made of, said more plainly than the editor's quick view needs: a floor with
    // a sheen, satin fronts, metal that is metal, a mirror that mirrors, a lampshade that glows.
    // One material is often shared by parts of different kinds, so each kind gets its own copy.
    const shared = new Set<Material>()
    const finished = new Map<string, Material>()
    const glowing: MeshStandardMaterial[] = []
    model.traverse((object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      let path = mesh.name
      for (let up = mesh.parent; up && up !== model; up = up.parent) path = `${up.name}/${path}`
      const dress = (material: Material) => {
        shared.add(material)
        const standard = material as MeshStandardMaterial
        if (!standard.isMeshStandardMaterial) return material
        const finish = finishOf(path, standard)
        if (!finish) return material
        const key = `${material.uuid}:${finish.kind}`
        let made = finished.get(key) as MeshStandardMaterial | undefined
        if (!made) {
          made = standard.clone()
          if (finish.roughness !== undefined) made.roughness = finish.roughness
          if (finish.metalness !== undefined) made.metalness = finish.metalness
          if (finish.kind === 'mirror') made.color.set(0xffffff)
          if (finish.kind === 'lamp') {
            made.emissive.set(0xffd9a8)
            glowing.push(made)
          }
          finished.set(key, made)
        }
        return made
      }
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(dress) : dress(mesh.material)
    })
    cleanups.push(() => {
      for (const material of shared) material.dispose()
    })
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
        // A pane of clear glass is drawn as a sheet that bends light, which a single sheet cannot
        // do rightly: the sun stops at it. Nearly clear and thin is what a window is.
        const glass = material as MeshPhysicalMaterial
        if (glass.isMeshPhysicalMaterial && glass.transmission > 0.5) {
          glass.transmission = 0
          glass.transparent = true
          glass.opacity = 0.08
        }
        // A ceiling or a wall drawn as one face lets the sky straight through its back; in a room
        // light has to come in at the windows.
        if (!material.transparent) material.side = THREE.DoubleSide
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

    let { room } = view
    // Every room has its lamp, so the one next door is not a black hole seen through the doorway.
    const lit = view.home
      ? roomChoices(options.graph)
          .map((choice) => interiorView(options.graph, choice.index)?.room)
          .filter((found) => !!found)
      : [room]
    const spaces = lit.length > 0 ? lit : [room]
    const lamps = spaces.map((space) => {
      const lamp = new THREE.RectAreaLight(
        LIGHTS.day.lamp,
        LIGHTS.day.panel,
        Math.max(0.8, (space.maxX - space.minX) * 0.4),
        Math.max(0.6, (space.maxZ - space.minZ) * 0.3),
      )
      lamp.position.set(
        (space.minX + space.maxX) / 2,
        space.height - 0.08,
        (space.minZ + space.maxZ) / 2,
      )
      lamp.rotation.x = -Math.PI / 2
      scene.add(lamp)
      return lamp
    })
    for (const strip of ledStrips(options.graph)) {
      const led = new THREE.RectAreaLight(0xfff0d8, 18, strip.length, 0.04)
      led.position.set(...strip.position)
      led.rotation.set(-Math.PI / 2, 0, strip.angle, 'YXZ')
      scene.add(led)
    }
    // The tracer reads a sky only when it is handed a new one, so each change of light makes one.
    const newSky = () => {
      const made = new THREE.DataTexture(
        new Float32Array(SKY_WIDTH * SKY_HEIGHT * 4),
        SKY_WIDTH,
        SKY_HEIGHT,
        THREE.RGBAFormat,
        THREE.FloatType,
      )
      made.mapping = THREE.EquirectangularReflectionMapping
      made.minFilter = THREE.LinearFilter
      made.magFilter = THREE.LinearFilter
      made.wrapS = THREE.RepeatWrapping
      return made
    }
    let sky = newSky()
    cleanups.push(() => sky.dispose())
    /**
     * Towards the sun: out through the room's widest window, a little to one side and well up,
     * so its patch lies across the floor at a slant. With no window, from where it does no harm.
     */
    const sunward = (): [number, number, number] => {
      const cx = (room.minX + room.maxX) / 2
      const cz = (room.minZ + room.maxZ) / 2
      let out: [number, number] = [0.5, 0.866]
      let widest = 0
      for (const node of Object.values(options.graph.nodes)) {
        const wall = node.parentId ? options.graph.nodes[node.parentId] : undefined
        if (node.type !== 'window' || wall?.type !== 'wall') continue
        const [ax, az] = wall.start as [number, number]
        const [bx, bz] = wall.end as [number, number]
        const length = Math.hypot(bx - ax, bz - az) || 1
        const along = Number((node.position as number[] | undefined)?.[0] ?? 0)
        const wx = ax + ((bx - ax) / length) * along
        const wz = az + ((bz - az) / length) * along
        if (
          wx < room.minX - 0.3 ||
          wx > room.maxX + 0.3 ||
          wz < room.minZ - 0.3 ||
          wz > room.maxZ + 0.3 ||
          Number(node.width ?? 0) <= widest
        )
          continue
        widest = Number(node.width ?? 0)
        const nx = -(bz - az) / length
        const nz = (bx - ax) / length
        const away = (wx - cx) * nx + (wz - cz) * nz < 0 ? -1 : 1
        out = [nx * away, nz * away]
      }
      const turn = 0.5
      const rise = 0.62
      return [
        (out[0] * Math.cos(turn) - out[1] * Math.sin(turn)) * Math.cos(rise),
        Math.sin(rise),
        (out[0] * Math.sin(turn) + out[1] * Math.cos(turn)) * Math.cos(rise),
      ]
    }
    const paintSky = (daylight: Daylight) => {
      const look = LIGHTS[daylight]
      sky.dispose()
      sky = newSky()
      const data = sky.image.data as Float32Array
      for (let y = 0; y < SKY_HEIGHT; y++) {
        const rise = ((y + 0.5) / SKY_HEIGHT - 0.5) * Math.PI
        const dy = Math.sin(rise)
        // Blue overhead, bright at the horizon, the ground's own dull colour below it.
        const up = Math.max(0, dy) ** 0.45
        const down = Math.min(1, Math.max(0, -dy) * 6)
        for (let x = 0; x < SKY_WIDTH; x++) {
          const at = (y * SKY_WIDTH + x) * 4
          for (let c = 0; c < 3; c++) {
            const above = look.horizon[c]! + (look.zenith[c]! - look.horizon[c]!) * up
            const base = dy >= 0 ? above : above + (look.ground[c]! - above) * down
            data[at + c] = base
          }
          data[at + 3] = 1
        }
      }
      sky.needsUpdate = true
    }
    // The room's own ceiling lights: small, in rows, each with the lamp that is seen on the ceiling.
    const glow = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: LIGHTS.day.lamp,
      emissiveIntensity: 5,
    })
    const disc = new THREE.CircleGeometry(0.045, 24)
    cleanups.push(() => {
      glow.dispose()
      disc.dispose()
    })
    let downlights: InstanceType<typeof PhysicalSpotLight>[] = []
    let fittings: Mesh[] = []
    const relamp = (daylight: Daylight) => {
      for (const old of downlights) scene.remove(old, old.target)
      for (const old of fittings) scene.remove(old)
      downlights = []
      fittings = []
      for (const [x, z] of lightGrid(
        [room.minX, room.minZ],
        [room.maxX, room.maxZ],
        LAMP_SPACING,
      )) {
        const lamp = new PhysicalSpotLight(
          LIGHTS[daylight].lamp,
          daylight === 'day' && !daylit(room) ? INNER_ROOM.spot : LIGHTS[daylight].spot,
          0,
          1.05,
          0.75,
          2,
        )
        lamp.radius = 0.04
        lamp.position.set(x, room.height - 0.04, z)
        lamp.target.position.set(x, 0, z)
        scene.add(lamp, lamp.target)
        downlights.push(lamp)
        const fitting = new THREE.Mesh(disc, glow)
        fitting.rotation.x = Math.PI / 2
        fitting.position.set(x, room.height - 0.025, z)
        scene.add(fitting)
        fittings.push(fitting)
      }
    }
    // Daylight proper: the sky shining in at each window, and the sun through the widest one of
    // the room. Only for the traced picture; the quick preview has no shadows to stop them.
    const heart: [number, number] = [
      (view.whole.minX + view.whole.maxX) / 2,
      (view.whole.minZ + view.whole.maxZ) / 2,
    ]
    const windows = Object.values(options.graph.nodes).flatMap((node) => {
      const wall = node.parentId ? options.graph.nodes[node.parentId] : undefined
      if (node.type !== 'window' || wall?.type !== 'wall') return []
      const [ax, az] = wall.start as [number, number]
      const [bx, bz] = wall.end as [number, number]
      const length = Math.hypot(bx - ax, bz - az) || 1
      const [along = 0, up = 1.5] = (node.position as number[] | undefined) ?? []
      const x = ax + ((bx - ax) / length) * along
      const z = az + ((bz - az) / length) * along
      // Into the home: the side of the wall its middle is on.
      const nx = -(bz - az) / length
      const nz = (bx - ax) / length
      const inward = (heart[0] - x) * nx + (heart[1] - z) * nz < 0 ? -1 : 1
      const reach = Number(wall.thickness ?? 0.1) / 2 + 0.03
      const pane = new THREE.RectAreaLight(
        LIGHTS.day.window.color,
        LIGHTS.day.window.strength,
        Number(node.width ?? 1) * 0.94,
        Number(node.height ?? 1.2) * 0.94,
      )
      pane.position.set(x + nx * inward * reach, up, z + nz * inward * reach)
      pane.lookAt(x + nx * inward * 2, up, z + nz * inward * 2)
      return [pane]
    })
    /** Whether a room has a window of its own. One without has its lights on by day as well. */
    const near = (position: { x: number; z: number }, space: typeof room) =>
      position.x > space.minX - 0.4 &&
      position.x < space.maxX + 0.4 &&
      position.z > space.minZ - 0.4 &&
      position.z < space.maxZ + 0.4
    const daylit = (space: typeof room) => windows.some(({ position }) => near(position, space))
    const sun = new THREE.DirectionalLight(0xfff0dc, LIGHTS.day.sun)
    const shine = () => {
      const [sx, sy, sz] = sunward()
      const cx = (room.minX + room.maxX) / 2
      const cz = (room.minZ + room.maxZ) / 2
      sun.position.set(cx + sx * 30, sy * 30, cz + sz * 30)
      sun.target.position.set(cx, 0, cz)
    }
    /**
     * What is added for the traced picture: the sun, and the sky at the windows of the room one
     * stands in. Other rooms keep their ceiling glow; every light more is noise in a short render.
     */
    const outdoors = () => [
      ...windows.filter(({ position }) => near(position, room)),
      sun,
      sun.target,
    ]
    const backdrop = new THREE.Color()
    let now: Daylight = 'day'
    // The preview has no bounced light, so a soft fill stands in for it.
    const fill = new THREE.HemisphereLight(0xffffff, 0x9a8f80, 1.6)
    const bulb = new THREE.PointLight(0xffffff, 6, 0, 1.4)
    const hang = () =>
      bulb.position.set((room.minX + room.maxX) / 2, room.height - 0.3, (room.minZ + room.maxZ) / 2)
    hang()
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
      now = daylight
      for (const [index, lamp] of lamps.entries()) {
        lamp.color.set(look.lamp)
        lamp.intensity =
          daylight === 'day' && !daylit(spaces[index]!) ? INNER_ROOM.panel : look.panel
      }
      relamp(daylight)
      glow.emissive.set(look.lamp)
      paintSky(daylight)
      for (const pane of windows) {
        pane.color.set(look.window.color)
        pane.intensity = look.window.strength
      }
      sun.intensity = look.sun
      shine()
      // A lampshade is lit from inside: faintly by day, plainly at night.
      for (const shade of glowing) shade.emissiveIntensity = daylight === 'day' ? 0.6 : 3
      backdrop.set(look.background)
      scene.background = backdrop
      renderer.toneMappingExposure = look.exposure
      fill.intensity = daylight === 'day' ? 1.6 : 0.5
      bulb.color.set(look.lamp)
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
        scene.background = backdrop
        scene.remove(...windows, sun, sun.target)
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
    const surfaces = (through: PerspectiveCamera, width: number, height: number) => {
      const target = new THREE.WebGLRenderTarget(width, height, {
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
        renderer.render(scene, through)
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

    const run = (
      through: PerspectiveCamera,
      samples: number,
      onSample: (sample: number) => void,
    ) => {
      stopped = false
      cancelAnimationFrame(queued)
      queued = 0
      scene.environment = sky
      // Out of the window: the sky itself, lighter towards the horizon.
      scene.background = sky
      scene.remove(...windows)
      scene.add(...outdoors())
      // The tracer reads the sun's direction from where it and its target were last placed.
      scene.updateMatrixWorld(true)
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
    const trace = (samples: number, onSample: (sample: number) => void) =>
      run(camera, samples, onSample)
    /** Cleans the picture just traced through `through` with the AI denoiser and draws it. */
    const clean = async (through: PerspectiveCamera, width: number, height: number) => {
      const picture = {
        width,
        height,
        color: readFloats(renderer, tracer.target),
        ...surfaces(through, width, height),
      }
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
    }
    /** Front, right, back, left, up, down: how far each view is turned and tilted from the camera. */
    const VIEWS: [turn: number, tilt: number][] = [
      [0, 0],
      [-Math.PI / 2, 0],
      [Math.PI, 0],
      [Math.PI / 2, 0],
      [0, Math.PI / 2],
      [0, -Math.PI / 2],
    ]
    const panorama = async (width: number, samples: number, onSample: (sample: number) => void) => {
      // Each view is 100 degrees wide: a quarter turn and five degrees more on every side, where
      // it is mixed with its neighbour. Enough pixels to stay sharp in the middle of a view, where
      // a flat picture is at its coarsest.
      const side = Math.min(Math.round((width * 0.36) / 16) * 16, 2048)
      const eye = new THREE.PerspectiveCamera(VIEW_ANGLE, 1, 0.05, 60)
      const flat = document.createElement('canvas')
      flat.width = flat.height = side
      const brush = flat.getContext('2d', { willReadFrequently: true })!
      const faces: { data: Uint8ClampedArray; right: Vector3; up: Vector3; ahead: Vector3 }[] = []
      renderer.setSize(side, side, false)
      tracer.tiles.set(2, 2)
      for (const [index, [turn, tilt]] of VIEWS.entries()) {
        eye.position.copy(camera.position)
        eye.rotation.set(tilt, camera.rotation.y + turn, 0, 'YXZ')
        eye.updateMatrixWorld(true)
        await run(eye, samples, (sample) => onSample(index * samples + Math.min(sample, samples)))
        if (stopped || disposed) return null
        // Where the denoiser cannot run the view keeps its quick filter.
        await clean(eye, side, side).catch((error) => console.error('[denoise]', error))
        if (stopped || disposed) return null
        brush.drawImage(options.canvas, 0, 0, side, side)
        const right = new THREE.Vector3()
        const up = new THREE.Vector3()
        const back = new THREE.Vector3()
        eye.matrixWorld.extractBasis(right, up, back)
        faces.push({
          data: brush.getImageData(0, 0, side, side).data,
          right,
          up,
          ahead: back.negate(),
        })
      }
      stopped = true
      return joinViews(faces, side, width, Math.tan((VIEW_ANGLE * Math.PI) / 360))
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
      enter: (index) => {
        const next = interiorView(options.graph, index)
        if (!next) return null
        view = next
        room = next.room
        hang()
        // The lights and the sun belong to the room one stands in.
        relamp(now)
        shine()
        stand(0)
        preview()
        return next.spots.length
      },
      centre: () => {
        camera.position.set(...view.middle)
        camera.lookAt(view.target[0], view.middle[1], view.target[2])
        camera.rotation.reorder('YXZ')
        camera.rotation.x = 0
        camera.rotation.z = 0
        preview()
      },
      where: () => ({
        x: camera.position.x,
        z: camera.position.z,
        heading: camera.rotation.y,
      }),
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
      clean: () => clean(camera, options.width, options.height),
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
