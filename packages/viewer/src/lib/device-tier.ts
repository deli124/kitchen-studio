import type { RenderQuality } from '../store/use-viewer'

/** What the browser tells us about the device: capabilities, never measured frame rate. */
export type DeviceSignals = {
  backend: 'webgpu' | 'webgl'
  /** GPU identity: WebGPU adapter info plus the WebGL renderer string, lower-cased. */
  gpu: string
  /** WebGPU fell back to a software adapter. */
  fallbackAdapter: boolean
  /** `navigator.deviceMemory` in GB (Chromium only, capped at 8). */
  memoryGb?: number
  cores?: number
  /** A phone or tablet: coarse primary pointer, or an iPad passing as a Mac. */
  touch: boolean
  /** The screen's short side in CSS px. */
  screenShortSide: number
  mac: boolean
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/
const APPLE_BIG = /apple m\d+\s*(pro|max|ultra)/

/**
 * How strong a graphics card with its own memory is, from its name. A card being "discrete" says
 * little: a GTX 1050 Ti is one, and ambient occlusion with temporal anti-aliasing leaves it at a
 * dozen frames a second. Null when the name is not a card we can place.
 */
function discreteTier(gpu: string): RenderQuality | null {
  const rtx = /rtx\s*(?:a|pro\s*)?(\d{3,4})/.exec(gpu)
  // The fifties of every RTX generation are the entry cards.
  if (rtx) return Number(rtx[1]) % 100 === 50 ? 'medium' : 'high'
  const gtx = /gtx\s*(\d{3,4})/.exec(gpu)
  if (gtx) {
    const model = Number(gtx[1])
    // 1660, 1070 and 1080 hold the middle tier; 1650, 1060 and everything older do not.
    return model === 1660 || model === 1070 || model === 1080 ? 'medium' : 'low'
  }
  if (/geforce\s*(gt|mx)\s*\d|quadro\s*[kmp]\d|nvidia\s*(t|p)\d{3,4}/.test(gpu)) return 'low'
  const rx = /radeon\s*(?:\(tm\)\s*)?rx\s*(\d{3,4})/.exec(gpu)
  if (rx) {
    const model = Number(rx[1])
    if (model >= 6600) return 'high'
    return model >= 5600 || (model >= 570 && model < 1000) ? 'medium' : 'low'
  }
  if (/radeon\s*(pro|r9|vii)/.test(gpu)) return 'medium'
  const arc = /intel.*arc(?:\(tm\))?\s*a(\d{3})/.exec(gpu)
  if (arc) return Number(arc[1]) >= 700 ? 'high' : 'medium'
  // A GeForce or Quadro we cannot place: newer than this list, so not weak.
  if (/nvidia|geforce|quadro/.test(gpu)) return 'medium'
  return null
}

/**
 * The quality tier a device starts on, from what it is rather than how fast it ran a frame:
 * - High: strong discrete GPUs and Apple Pro/Max/Ultra.
 * - Medium: mid-range discrete GPUs.
 * - Low: everything else. Ambient occlusion and temporal anti-aliasing cost an integrated GPU, or an
 *   old entry-level card, its smooth 60 frames, and Safari hides the model, so a Mac that does not
 *   say is taken as a base one.
 * What the frames then really take can only lower this (see `AdaptiveResolution`).
 */
export function classifyDevice(signals: DeviceSignals): RenderQuality {
  const gpu = signals.gpu
  if (signals.backend === 'webgl' || signals.fallbackAdapter || SOFTWARE.test(gpu)) return 'low'
  if (signals.memoryGb !== undefined && signals.memoryGb <= 4) return 'low'
  if (signals.touch) return 'low'
  if (APPLE_BIG.test(gpu)) return 'high'
  return discreteTier(gpu) ?? 'low'
}

/** Rendering on the CPU (a software adapter or rasterizer): every frame competes with the app. */
export function isSoftwareRenderer(signals: DeviceSignals): boolean {
  return signals.fallbackAdapter || SOFTWARE.test(signals.gpu)
}

type AdapterInfo = { vendor?: string; architecture?: string; description?: string; device?: string }

/** The device's signals, read once the renderer is up (its backend and WebGPU device). */
export function readDeviceSignals(backend: 'webgpu' | 'webgl', device?: unknown): DeviceSignals {
  const info = (device as { adapterInfo?: AdapterInfo & { isFallbackAdapter?: boolean } } | null)
    ?.adapterInfo
  const nav = navigator as Navigator & { deviceMemory?: number }
  const mac = /mac/i.test(nav.platform || nav.userAgent)
  const touch =
    window.matchMedia?.('(pointer: coarse)').matches === true || (mac && nav.maxTouchPoints > 1)
  return {
    backend,
    gpu: [info?.vendor, info?.architecture, info?.device, info?.description, webglRenderer()]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
    fallbackAdapter: info?.isFallbackAdapter === true,
    memoryGb: typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined,
    cores: nav.hardwareConcurrency || undefined,
    touch,
    screenShortSide: Math.min(window.screen?.width ?? 0, window.screen?.height ?? 0),
    mac,
  }
}

/** The WebGL renderer string (the GPU model on Chromium; masked on Safari and Firefox). */
function webglRenderer(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return ''
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return name
  } catch {
    return ''
  }
}
