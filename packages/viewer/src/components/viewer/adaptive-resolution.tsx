import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

const WINDOW = 45
/** Slower than about 45 frames a second while the view moves. */
export const SLOW_FRAME_MS = 22
const STEP = 0.25
const MIN_DPR = 0.75

/**
 * The next pixel ratio for a device that cannot keep up, or null. Only ever down: going back up
 * would make it slow again, and the picture would keep switching.
 */
export function nextResolution(current: number, frames: readonly number[]): number | null {
  if (frames.length < WINDOW || current <= MIN_DPR) return null
  const sorted = [...frames].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]! > SLOW_FRAME_MS
    ? Math.max(MIN_DPR, current - STEP)
    : null
}

/** Trades sharpness for smoothness on weak graphics, from what the frames actually take. */
export function AdaptiveResolution({ max }: { max: number }) {
  const setDpr = useThree((state) => state.setDpr)
  const camera = useThree((state) => state.camera)
  const ceiling = useRef(max)
  const current = useRef(0)
  const frames = useRef<number[]>([])
  const last = useRef(0)
  const pose = useRef('')
  useEffect(() => {
    ceiling.current = max
    current.current = Math.min(max, Math.max(1, window.devicePixelRatio))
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
    frames.current.push(elapsed)
    if (frames.current.length < WINDOW) return
    const lower = nextResolution(current.current, frames.current)
    frames.current.length = 0
    if (lower === null) return
    current.current = lower
    setDpr(lower)
  })
  return null
}
