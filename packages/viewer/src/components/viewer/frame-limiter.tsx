import { useInteractive, useLiveNodeOverrides, useLiveTransforms, useScene } from '@pascal-app/core'
import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { timeSpan } from '../../lib/perf-tracks'
import useViewer from '../../store/use-viewer'

type FrameLimiterProps = {
  fps?: number
  paused?: boolean
  onFrameError?: (cause: unknown) => void
}

export type FrameClock = {
  sample: (wallTimeMs: number, intervalMs: number) => number | null
  step: (seconds: number) => number
}

/**
 * Keeps R3F's manual clock monotonic while each limiter effect owns a fresh
 * wall-time baseline. The first rAF sample establishes that baseline instead
 * of treating the browser's process uptime as elapsed frame time.
 */
export function createFrameClock(initialTime = 0): FrameClock {
  let frameTime = initialTime
  let previousWallTime: number | null = null

  return {
    sample(wallTimeMs, intervalMs) {
      if (previousWallTime === null) {
        previousWallTime = wallTimeMs
        return null
      }

      const elapsedMs = wallTimeMs - previousWallTime
      // A display's own frames arrive a little early or late; a strict comparison would skip some.
      if (elapsedMs < intervalMs - FRAME_JITTER_MS) return null

      const remainderMs = elapsedMs < intervalMs ? 0 : elapsedMs % intervalMs
      frameTime += (elapsedMs - remainderMs) / 1000
      previousWallTime = wallTimeMs - remainderMs
      return frameTime
    },
    step(seconds) {
      frameTime += seconds
      return frameTime
    },
  }
}

// `?disable=draw` (see post-processing.tsx): the page renders no real frames,
// and Chromium's no-damage scheduler then throttles requestAnimationFrame to
// 1Hz on Linux (measured in the headless bake worker — every useFrame system
// ticked once per second and a heavy scene took 300+ seconds to settle). A
// plain timer is never throttled on a visible page, so drive the loop with
// setInterval instead of rAF when nothing is drawn.
const DRAW_DISABLED =
  typeof window !== 'undefined' &&
  new Set(
    (new URLSearchParams(window.location.search).get('disable') ?? '')
      .split(',')
      .map((s) => s.trim()),
  ).has('draw')

const FRAME_JITTER_MS = 1.5
/** Nothing has happened for this long: the picture is still, and drawing it again only makes heat. */
const IDLE_AFTER_MS = 2500
const IDLE_INTERVAL_MS = 250
const ACTIVITY_EVENTS = [
  'pointermove',
  'pointerdown',
  'wheel',
  'keydown',
  'touchmove',
  'dragover',
] as const

/** True while something may be changing on screen: input, the scene, the viewer, or the camera. */
export function createActivity(now: () => number) {
  // Loading brings models and textures in for a while.
  let until = now() + 8000
  return {
    touch: () => {
      until = Math.max(until, now() + IDLE_AFTER_MS)
    },
    active: () => now() < until,
  }
}

const FrameLimiter: React.FC<FrameLimiterProps> = ({ fps = 60, paused = false, onFrameError }) => {
  const { advance: advanceFrame, set, frameloop: initFrameloop } = useThree()
  const onFrameErrorRef = useRef(onFrameError)
  onFrameErrorRef.current = onFrameError
  const nextFrameTimeRef = useRef(0)
  const renderer = useThree((state) => state.gl)
  const size = useThree((state) => state.size)
  const dpr = useThree((state) => state.viewport.dpr)
  // Fully covered canvas (e.g. studio gallery) → stop advancing frames
  const renderPaused = useViewer((s) => s.renderPaused)
  const getState = useThree((state) => state.get)

  useLayoutEffect(() => {
    if (renderPaused || paused) return
    const clock = createFrameClock(nextFrameTimeRef.current)
    let raf: number | null = null
    let timer: ReturnType<typeof setInterval> | null = null
    let sizeSynced = false
    // A system that throws inside useFrame runs outside React's error
    // boundaries: report the first failure to the host and keep the loop alive.
    let frameErrorReported = false
    function advance(frameTime: number) {
      try {
        advanceFrame(frameTime)
      } catch (error) {
        if (frameErrorReported) return
        frameErrorReported = true
        if (onFrameErrorRef.current) onFrameErrorRef.current(error)
        else console.error('[viewer] a frame callback threw', error)
      }
    }
    const effectiveFps = Number.isFinite(fps) && fps > 0 ? fps : 60
    const interval = 1000 / effectiveFps
    function syncSize() {
      if (sizeSynced) return
      renderer.setPixelRatio(dpr)
      renderer.setSize(size.width, size.height, false)
      sizeSynced = true
    }
    const activity = createActivity(() => performance.now())
    const pose = new Float64Array(32)
    function noteCamera() {
      const { camera } = getState()
      let moved = false
      for (const [offset, matrix] of [camera.matrixWorld, camera.projectionMatrix].entries())
        for (let i = 0; i < 16; i++) {
          const value = matrix.elements[i]!
          if (Math.abs(pose[offset * 16 + i]! - value) > 1e-6) moved = true
          pose[offset * 16 + i] = value
        }
      if (moved) activity.touch()
    }
    function tick(t: DOMHighResTimeStamp) {
      raf = requestAnimationFrame(tick)
      syncSize()
      const frameTime = clock.sample(t, activity.active() ? interval : IDLE_INTERVAL_MS)
      if (frameTime === null) return
      nextFrameTimeRef.current = frameTime
      timeSpan('frame-cpu', () => advance(frameTime))
      noteCamera()
    }
    function kick() {
      syncSize()
      const frameTime = clock.step(1 / 1000)
      nextFrameTimeRef.current = frameTime
      timeSpan('frame-cpu', () => advance(frameTime))
    }
    function onVisibilityChange() {
      if (document.visibilityState === 'visible') kick()
    }
    // Set frameloop to never, it will shut down the default render loop
    set({ frameloop: 'never' })
    if (DRAW_DISABLED) {
      timer = setInterval(() => {
        const frameTime = clock.step(interval / 1000)
        nextFrameTimeRef.current = frameTime
        timeSpan('frame-cpu', () => advance(frameTime))
      }, interval)
    } else {
      // Kick off custom render loop
      raf = requestAnimationFrame(tick)
      // rAF can stall while a tab is hidden, unfocused, or occluded. With the
      // default loop disabled, force one current frame as soon as it resumes.
      document.addEventListener('visibilitychange', onVisibilityChange)
      window.addEventListener('focus', kick)
      window.addEventListener('pageshow', kick)
    }
    for (const name of ACTIVITY_EVENTS)
      window.addEventListener(name, activity.touch, { capture: true, passive: true })
    const stops = [
      useScene,
      useViewer,
      useInteractive,
      useLiveTransforms,
      useLiveNodeOverrides,
    ].map((store) => store.subscribe(activity.touch))
    // Restore initial setting
    return () => {
      if (raf) {
        cancelAnimationFrame(raf)
      }
      if (timer) {
        clearInterval(timer)
      }
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('focus', kick)
      window.removeEventListener('pageshow', kick)
      for (const name of ACTIVITY_EVENTS)
        window.removeEventListener(name, activity.touch, { capture: true })
      for (const stop of stops) stop()
      set({ frameloop: initFrameloop })
    }
  }, [
    advanceFrame,
    dpr,
    fps,
    getState,
    initFrameloop,
    paused,
    renderPaused,
    renderer,
    set,
    size.height,
    size.width,
  ])

  return null
}

export default FrameLimiter
