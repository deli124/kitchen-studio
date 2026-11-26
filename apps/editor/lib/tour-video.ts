// A film of the home from the panoramas that were already traced: in each room the camera turns
// slowly across the view the picture was taken for, and one room fades into the next. No new
// picture is traced for it, so it takes as long to make as it takes to watch.

/** Seconds the camera stays in one room, and how long two rooms are on screen together. */
export const SHOT_SECONDS = 7
export const FADE_SECONDS = 0.9
export const VIDEO_FPS = 30

export type VideoFrame = {
  /** The room on screen, and how far through its shot it is, 0 to 1. */
  room: number
  progress: number
  /** The room fading in over it, with how much of it shows. */
  next: { room: number; progress: number; mix: number } | null
}

/** How long a film of this many rooms runs. */
export const videoSeconds = (rooms: number) =>
  rooms <= 0 ? 0 : rooms * SHOT_SECONDS - (rooms - 1) * FADE_SECONDS

/** What is on screen at `time` seconds into a film of `rooms` rooms. */
export function frameAt(time: number, rooms: number): VideoFrame {
  const step = SHOT_SECONDS - FADE_SECONDS
  const room = Math.min(rooms - 1, Math.max(0, Math.floor(time / step)))
  const into = time - room * step
  // The first part of every shot but the first is the fade out of the one before.
  if (room > 0 && into < FADE_SECONDS)
    return {
      room: room - 1,
      progress: Math.min(1, (into + step) / SHOT_SECONDS),
      next: { room, progress: into / SHOT_SECONDS, mix: into / FADE_SECONDS },
    }
  return { room, progress: Math.min(1, Math.max(0, into / SHOT_SECONDS)), next: null }
}

/**
 * Where the camera looks through a shot: it turns evenly from one side of the view to the other,
 * a little below level, and comes in slightly, so the room is shown and nothing spins.
 */
export function shotView(progress: number): { yaw: number; pitch: number; fov: number } {
  const p = Math.min(1, Math.max(0, progress))
  return { yaw: (p - 0.5) * 2.2, pitch: -0.07, fov: 80 - 8 * p }
}

/**
 * Bits a second for a film of this length: sharp for a short one, and never so many that the file
 * outgrows what a messenger takes as a video (WhatsApp stops at 16 MB).
 */
export const videoBitrate = (seconds: number) =>
  Math.floor(Math.min(4_000_000, (14 * 8_000_000) / Math.max(1, seconds)))

/** The kind of file this browser can record: MP4 where it can, for phones and messengers. */
export function videoType(
  supported: (type: string) => boolean,
): { mime: string; ext: string } | null {
  for (const [mime, ext] of [
    ['video/mp4;codecs=avc1.640028', 'mp4'],
    ['video/mp4', 'mp4'],
    ['video/webm;codecs=vp9', 'webm'],
    ['video/webm', 'webm'],
  ] as const)
    if (supported(mime)) return { mime, ext }
  return null
}

export type VideoStop = { src: string; name: string }

/**
 * Records the film. The page has to stay in front while it does: a browser stops drawing a page
 * nobody is looking at. Null when this browser cannot record, or a picture cannot be read.
 */
export async function recordTour(
  stops: VideoStop[],
  options: {
    /** Written small in a corner of every frame: the shop's name and phone. */
    credit?: string
    width?: number
    height?: number
    onProgress?: (share: number) => void
  } = {},
): Promise<{ blob: Blob; ext: string } | null> {
  const type =
    typeof MediaRecorder === 'undefined' ? null : videoType((t) => MediaRecorder.isTypeSupported(t))
  if (!type || stops.length === 0) return null
  const width = options.width ?? 1280
  const height = options.height ?? 720
  const THREE = await import('three')
  const glCanvas = document.createElement('canvas')
  const renderer = new THREE.WebGLRenderer({
    canvas: glCanvas,
    antialias: true,
    preserveDrawingBuffer: true,
  })
  renderer.setPixelRatio(1)
  renderer.setSize(width, height, false)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(80, width / height, 0.1, 100)
  camera.rotation.order = 'YXZ'
  const geometry = new THREE.SphereGeometry(10, 96, 64)
  // Seen from inside, with the middle of the picture straight ahead: as the tour viewer has it.
  geometry.scale(-1, 1, 1)
  const material = new THREE.MeshBasicMaterial()
  const ball = new THREE.Mesh(geometry, material)
  ball.rotation.y = -Math.PI / 2
  scene.add(ball)
  const clean = (textures: import('three').Texture[]) => {
    for (const texture of textures) texture.dispose()
    geometry.dispose()
    material.dispose()
    renderer.dispose()
  }
  let textures: import('three').Texture[] = []
  try {
    textures = await Promise.all(
      stops.map((stop) =>
        new THREE.TextureLoader().loadAsync(stop.src).then((texture) => {
          texture.colorSpace = THREE.SRGBColorSpace
          texture.anisotropy = renderer.capabilities.getMaxAnisotropy()
          return texture
        }),
      ),
    )
  } catch {
    clean(textures)
    return null
  }
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const pen = out.getContext('2d')
  if (!pen) {
    clean(textures)
    return null
  }
  const draw = (room: number, progress: number, alpha: number) => {
    const view = shotView(progress)
    material.map = textures[room]!
    material.needsUpdate = true
    camera.fov = view.fov
    camera.updateProjectionMatrix()
    camera.rotation.set(view.pitch, view.yaw, 0)
    renderer.render(scene, camera)
    pen.globalAlpha = alpha
    pen.drawImage(glCanvas, 0, 0, width, height)
    pen.globalAlpha = 1
  }
  const words = (text: string, x: number, y: number, size: number, alpha: number) => {
    if (!text || alpha <= 0) return
    pen.globalAlpha = alpha
    pen.font = `600 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`
    pen.textBaseline = 'alphabetic'
    pen.shadowColor = 'rgba(0,0,0,.65)'
    pen.shadowBlur = size * 0.45
    pen.fillStyle = '#fff'
    pen.fillText(text, x, y)
    pen.shadowBlur = 0
    pen.globalAlpha = 1
  }
  const total = videoSeconds(stops.length)
  const paint = (time: number) => {
    const frame = frameAt(time, stops.length)
    draw(frame.room, frame.progress, 1)
    if (frame.next) draw(frame.next.room, frame.next.progress, frame.next.mix)
    // The room's name comes in with the room and goes out with it.
    const shown = frame.next && frame.next.mix > 0.5 ? frame.next : frame
    const edge = frame.next ? Math.abs(frame.next.mix - 0.5) * 2 : 1
    words(stops[shown.room]!.name, width * 0.045, height * 0.9, height * 0.05, edge)
    words(options.credit ?? '', width * 0.045, height * 0.085, height * 0.03, 0.9)
  }
  paint(0)
  const chunks: Blob[] = []
  const recorder = new MediaRecorder(out.captureStream(VIDEO_FPS), {
    mimeType: type.mime,
    videoBitsPerSecond: videoBitrate(total),
  })
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  const stopped = new Promise<void>((done) => {
    recorder.onstop = () => done()
  })
  recorder.start(500)
  const began = performance.now()
  await new Promise<void>((done) => {
    const tick = () => {
      const time = (performance.now() - began) / 1000
      paint(Math.min(time, total))
      options.onProgress?.(Math.min(1, time / total))
      if (time >= total) done()
      else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  recorder.stop()
  await stopped
  clean(textures)
  const blob = new Blob(chunks, { type: type.mime.split(';')[0] })
  return blob.size > 0 ? { blob, ext: type.ext } : null
}
