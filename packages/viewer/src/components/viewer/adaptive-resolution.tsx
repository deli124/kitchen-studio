import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

const WINDOW = 45
/** Slower than about 45 frames a second while the view moves. */
export const SLOW_FRAME_MS = 22
const STEP = 0.25
const MIN_DPR = 0.75

/** Faster by less than this after the picture got much smaller: the picture was not what took the time. */
const GAIN = 0.85

function median(frames: readonly number[]): number {
  return [...frames].sort((a, b) => a - b)[Math.floor(frames.length / 2)]!
}

/**
 * The next pixel ratio for a device that cannot keep up, or null. Only ever down: going back up
 * would make it slow again, and the picture would keep switching.
 */
export function nextResolution(current: number, frames: readonly number[]): number | null {
  if (frames.length < WINDOW || current <= MIN_DPR) return null
  return median(frames) > SLOW_FRAME_MS ? Math.max(MIN_DPR, current - STEP) : null
}

/**
 * True when a smaller picture bought nothing. A browser saving battery, or a display at 30 Hz,
 * hands out a frame every 33 ms whatever it costs to draw; lowering the resolution there only blurs
 * the picture. Judged after two steps or at the floor, by which point half the pixels are gone.
 */
export function loweringFailed(
  start: number,
  current: number,
  slowMs: number,
  frames: readonly number[],
): boolean {
  if (frames.length < WINDOW) return false
  if (current > MIN_DPR && start - current < 2 * STEP - 1e-9) return false
  return median(frames) > slowMs * GAIN
}

/** Trades sharpness for smoothness on weak graphics, from what the frames actually take. */
export function AdaptiveResolution({ max }: { max: number }) {
  const setDpr = useThree((state) => state.setDpr)
  const camera = useThree((state) => state.camera)
  const ceiling = useRef(max)
  const current = useRef(0)
  /** Where it began and how slow it was then; null until the first step down. */
  const began = useRef<{ dpr: number; slowMs: number } | null>(null)
  const settled = useRef(false)
  const frames = useRef<number[]>([])
  const last = useRef(0)
  const pose = useRef('')
  useEffect(() => {
    ceiling.current = max
    current.current = Math.min(max, Math.max(1, window.devicePixelRatio))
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
    const first = began.current
    if (first && loweringFailed(first.dpr, current.current, first.slowMs, sample)) {
      settled.current = true
      current.current = first.dpr
      setDpr(first.dpr)
      return
    }
    const lower = nextResolution(current.current, sample)
    if (lower === null) return
    began.current ??= { dpr: current.current, slowMs: median(sample) }
    current.current = lower
    setDpr(lower)
  })
  return null
}
