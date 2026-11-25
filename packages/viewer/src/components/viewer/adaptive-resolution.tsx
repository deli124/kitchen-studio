import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import useViewer from '../../store/use-viewer'

const WINDOW = 45
/** Slower than about 45 frames a second while the view moves. */
export const SLOW_FRAME_MS = 22
const STEP = 0.25
const MIN_DPR = 0.75
/** The pixel-ratio ceiling of each tier; the viewer passes the current one in as `max`. */
export const MAX_DPR_BY_TIER: Record<'low' | 'medium' | 'high', number> = {
  high: 1.5,
  medium: 1.25,
  low: 1.5,
}

/** Faster by less than this after the picture got much smaller: the picture was not what took the time. */
const GAIN = 0.85

function median(frames: readonly number[]): number {
  return [...frames].sort((a, b) => a - b)[Math.floor(frames.length / 2)]!
}

export type Tier = 'low' | 'medium' | 'high'
/** What the picture is drawn with: how much is switched on, and at how many pixels. */
export type Drawn = { tier: Tier; dpr: number }

/**
 * The next thing to give up on a device that cannot keep up, or null when nothing is left. Effects
 * go before pixels: a picture without ambient occlusion is still sharp, a blurred one is not. The
 * tier is only touched while it is the device's own (`auto`), never a choice the person made.
 */
export function nextStep(drawn: Drawn, auto: boolean): Drawn | null {
  if (auto && drawn.tier !== 'low')
    return { ...drawn, tier: drawn.tier === 'high' ? 'medium' : 'low' }
  if (drawn.dpr > MIN_DPR) return { ...drawn, dpr: Math.max(MIN_DPR, drawn.dpr - STEP) }
  return null
}

/** The next pixel ratio alone, for a device that cannot keep up, or null. */
export function nextResolution(current: number, frames: readonly number[]): number | null {
  if (frames.length < WINDOW || current <= MIN_DPR) return null
  return median(frames) > SLOW_FRAME_MS ? Math.max(MIN_DPR, current - STEP) : null
}

/**
 * True when giving things up bought nothing. A browser saving battery, or a display at 30 Hz, hands
 * out a frame every 33 ms whatever it costs to draw; taking effects and pixels away there only
 * spoils the picture. Judged after two steps, or when nothing is left to give up.
 */
export function steppingFailed(
  steps: number,
  nothingLeft: boolean,
  slowMs: number,
  frames: readonly number[],
): boolean {
  if (frames.length < WINDOW) return false
  if (steps < 2 && !nothingLeft) return false
  return median(frames) > slowMs * GAIN
}

/** As `steppingFailed`, for pixels alone: two steps down, or at the floor. */
export function loweringFailed(
  start: number,
  current: number,
  slowMs: number,
  frames: readonly number[],
): boolean {
  return steppingFailed(Math.round((start - current) / STEP), current <= MIN_DPR, slowMs, frames)
}

/**
 * Trades effects, then sharpness, for smoothness on weak graphics, from what the frames actually
 * take while the view moves. Only ever down, and all the way back when it did not help.
 */
export function AdaptiveResolution({ max }: { max: number }) {
  const setDpr = useThree((state) => state.setDpr)
  const camera = useThree((state) => state.camera)
  const current = useRef(0)
  /** Where it began and how slow it was then; null until the first step down. */
  const began = useRef<{ drawn: Drawn; slowMs: number; steps: number } | null>(null)
  const settled = useRef(false)
  /** A change of tier made here moves `max` too; that must not start the count again. */
  const ownChange = useRef(false)
  const frames = useRef<number[]>([])
  const last = useRef(0)
  const pose = useRef('')
  useEffect(() => {
    // The canvas has just been given its pixel ratio for this tier.
    current.current = Math.min(max, Math.max(1, window.devicePixelRatio))
    frames.current = []
    if (ownChange.current) {
      ownChange.current = false
      return
    }
    began.current = null
    settled.current = false
  }, [max])
  useFrame(() => {
    const now = performance.now()
    const elapsed = now - last.current
    last.current = now
    const next = camera.position
      .toArray()
      .map((v) => v.toFixed(4))
      .join()
    const moving = next !== pose.current
    pose.current = next
    // Still frames are throttled on purpose, and a long gap is a hidden tab or a build, not drawing.
    if (!moving || elapsed > 120) {
      if (elapsed > 120) frames.current.length = 0
      return
    }
    if (settled.current) return
    frames.current.push(elapsed)
    if (frames.current.length < WINDOW) return
    const sample = frames.current
    frames.current = []
    const viewer = useViewer.getState()
    const auto = viewer.renderQualityChoice === 'auto'
    const drawn: Drawn = { tier: viewer.renderQuality, dpr: current.current }
    const apply = (to: Drawn) => {
      if (to.tier !== drawn.tier) {
        // The post-processing is rebuilt for the tier, and the canvas takes that tier's pixel ratio.
        ownChange.current = MAX_DPR_BY_TIER[to.tier] !== max
        viewer.setDetectedRenderQuality(to.tier, viewer.softwareRenderer)
      }
      if (to.dpr !== current.current) {
        current.current = to.dpr
        setDpr(to.dpr)
      }
    }
    const first = began.current
    const step = median(sample) > SLOW_FRAME_MS ? nextStep(drawn, auto) : null
    if (first && steppingFailed(first.steps, step === null, first.slowMs, sample)) {
      settled.current = true
      apply(first.drawn)
      return
    }
    if (!step) return
    began.current = first
      ? { ...first, steps: first.steps + 1 }
      : { drawn, slowMs: median(sample), steps: 1 }
    apply(step)
  })
  return null
}
