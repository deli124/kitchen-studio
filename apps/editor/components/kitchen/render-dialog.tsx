'use client'

import { type SceneGraphLike, tourPlan } from '@kitchen/quote'
import { useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronsDown,
  ChevronsUp,
  Download,
  FolderPlus,
  Moon,
  Sparkles,
  Square,
  Sun,
  X,
} from 'lucide-react'
import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { GPU_LOST } from '@/lib/gpu-watch'
import {
  DEFAULT_PANORAMA,
  fitPanorama,
  M1_SECONDS_PER_WORK,
  PANORAMA_SAMPLES,
  PANORAMA_SIZES,
  type PanoramaSize,
  panoramaSeconds,
  panoramaSize,
  QUICK_PANORAMA,
  smallerPanorama,
  TOUR_FEATURED,
  TOUR_REST,
  timeLeft,
  viewWork,
} from '@/lib/panorama'
import { roomChoices } from './interior-camera'
import { useT } from './lang'
import { PanoViewer, useTourWords } from './pano-viewer'
import {
  type Daylight,
  isTooLarge,
  openRenderStudio,
  type Pose,
  type RenderStudio,
} from './path-trace'
import { type TourStop, TourViewer } from './tour-viewer'

const WIDTH = 1600
const HEIGHT = 900
const SAMPLES = 24
/** The finest panorama the sizes offer. */
const FINEST = PANORAMA_SIZES[PANORAMA_SIZES.length - 1]!
const QUICK = panoramaSize(QUICK_PANORAMA.size)
const rank = (size: PanoramaSize) => PANORAMA_SIZES.findIndex((s) => s.name === size.name)
/**
 * The largest panorama this tab may try: lowered for the rest of the tab's life when the card gave
 * out on one, so that after reloading the page (the browser may refuse 3D to it until then) the
 * next one starts a size down.
 */
const MOST = 'ks-pano-most'
const readMost = (): PanoramaSize => {
  try {
    const name = sessionStorage.getItem(MOST)
    return name ? panoramaSize(name) : FINEST
  } catch {
    return FINEST
  }
}
const keepMost = (size: PanoramaSize) => {
  try {
    sessionStorage.setItem(MOST, size.name)
  } catch {
    // Not kept: the next panorama tries the larger size again, and falls back again.
  }
}

/**
 * How fast this machine traced last time, in seconds per unit of `viewWork`, for the time a
 * panorama will take; before any finished panorama, the M1 the defaults were measured on.
 */
const SPEED = 'ks-trace-speed'
const readSpeed = (): { seconds: number; measured: boolean } => {
  try {
    const seconds = Number(localStorage.getItem(SPEED))
    if (seconds > 0 && Number.isFinite(seconds)) return { seconds, measured: true }
  } catch {
    // Not kept in this browser: the M1's speed it is.
  }
  return { seconds: M1_SECONDS_PER_WORK, measured: false }
}
const keepSpeed = (seconds: number) => {
  try {
    if (seconds > 0 && Number.isFinite(seconds)) localStorage.setItem(SPEED, String(seconds))
  } catch {
    // The next estimate uses the M1's speed again.
  }
}
/** A size, no larger than the card has allowed this tab. */
const within = (name: string, most: PanoramaSize) => {
  const size = panoramaSize(name)
  return rank(size) > rank(most) ? most : size
}

type Room = { index: number; name: string }
type Where = { name: string; x: number; z: number; heading: number }
/** One panorama to make: in the middle of a room, or (no room) where the camera stands. */
type Job = {
  room: Room | null
  size: PanoramaSize
  samples: number
  /** The first look, made fast to be seen at once while the real one is traced. */
  quick: boolean
  /** Which room of the walk it is. */
  step?: { n: number; m: number }
}
/** What the server keeps of one picture. */
const MAX_KEPT_BYTES = 6 * 1024 * 1024
const BUTTON =
  'inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50'

type State = 'preparing' | 'aiming' | 'running' | 'denoising' | 'done' | 'failed'

const STEP = 0.2

const WALK: Record<string, [right: number, up: number, forward: number]> = {
  arrowup: [0, 0, STEP],
  w: [0, 0, STEP],
  arrowdown: [0, 0, -STEP],
  s: [0, 0, -STEP],
  arrowleft: [-STEP, 0, 0],
  a: [-STEP, 0, 0],
  arrowright: [STEP, 0, 0],
  d: [STEP, 0, 0],
}

const STEPS = [
  ['walkForward', ArrowUp, [0, 0, STEP]],
  ['walkBack', ArrowDown, [0, 0, -STEP]],
  ['walkLeft', ArrowLeft, [-STEP, 0, 0]],
  ['walkRight', ArrowRight, [STEP, 0, 0]],
  ['eyeUp', ChevronsUp, [0, STEP / 2, 0]],
  ['eyeDown', ChevronsDown, [0, -STEP / 2, 0]],
] as const

export function RenderDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { t } = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved' | 'full' | 'failed'>('idle')
  const studioRef = useRef<RenderStudio | null>(null)
  const closedRef = useRef(false)
  /** The graphics card gave out: whatever was being traced is spoiled, finished or not. */
  const lostRef = useRef(false)
  const [lost, setLost] = useState(false)
  const [state, setState] = useState<State>('preparing')
  const [spots, setSpots] = useState(1)
  const [spot, setSpot] = useState<number | null>(0)
  const [daylight, setDaylight] = useState<Daylight>('day')
  const [sample, setSample] = useState(0)
  const [aiReady, setAiReady] = useState(false)
  const [aiState, setAiState] = useState<'idle' | 'running' | 'failed'>('idle')
  const [aiImage, setAiImage] = useState<string | null>(null)
  const [prompt, setPrompt] = useState('')
  const [rooms] = useState(() =>
    roomChoices({ nodes: useScene.getState().nodes as unknown as SceneGraphLike['nodes'] }),
  )
  const [room, setRoom] = useState(rooms[0]?.index)
  const [mode, setMode] = useState<'still' | 'pano'>('still')
  /** The finest panorama this tab may try: 8K unless the card has given out on one. */
  const [most, setMost] = useState(readMost)
  const [size, setSize] = useState<PanoramaSize>(() => within(DEFAULT_PANORAMA, readMost()))
  /**
   * The size chosen for itself, or left to the defaults: a single panorama at `DEFAULT_PANORAMA`,
   * and a walk with its main room at `TOUR_FEATURED` and the rest at `TOUR_REST`.
   */
  const [auto, setAuto] = useState(true)
  const [speed, setSpeed] = useState(readSpeed)
  /** The room of a walk that gets the finest panorama; the rest get `size`. */
  const [featured, setFeatured] = useState<number | null>(() => rooms[0]?.index ?? null)
  /** The full turn, to look round in: first the quick look, then the finished one. */
  const [turn360, setTurn360] = useState<string | null>(null)
  /** How many passes the picture being traced takes: a panorama is six views, each traced in turn. */
  const [passes, setPasses] = useState(SAMPLES)
  /** Which kind of panorama is being traced, or (once done) was kept: the quick look or the finished one. */
  const [phase, setPhase] = useState<'quick' | 'final' | null>(null)
  /** The size being traced now; smaller than asked for when the machine could not hold that. */
  const [tracing, setTracing] = useState<string | null>(null)
  /** Milliseconds the finished panoramas still need, at the pace so far. */
  const [eta, setEta] = useState<number | null>(null)
  /** One line on what happened: a smaller size had to do, or only the quick look was made. */
  const [notice, setNotice] = useState<string | null>(null)
  /** How many rooms of a walk have their finished panorama. */
  const [finals, setFinals] = useState<{ n: number; m: number } | null>(null)
  /** Counts pictures made anew after the card dropped one; a new canvas is a new start for it. */
  const [generation, setGeneration] = useState(0)
  /** A panorama too large for the card is being made again in a new picture, one size down. */
  const rebuilding = useRef(false)
  /** Waits for that new picture. */
  const reopened = useRef<((studio: RenderStudio | null) => void) | null>(null)
  /** The size being traced, while a panorama is. */
  const pending = useRef<PanoramaSize | null>(null)
  const daylightRef = useRef<Daylight>('day')
  const whole = useRef<HTMLCanvasElement | null>(null)
  /** Which room the panorama shows and where it was taken, to go with it into the project. */
  const shot = useRef<{ name: string; x: number; z: number; heading: number } | null>(null)
  /** Every room's panorama, once the whole home has been done; and how far that has got. */
  const [tour, setTour] = useState<TourStop[] | null>(null)
  const [touring, setTouring] = useState<{ n: number; m: number; name: string } | null>(null)
  const words = useTourWords()
  const [plan] = useState(() =>
    tourPlan({ nodes: useScene.getState().nodes as unknown as SceneGraphLike['nodes'] }),
  )

  /** The room as it stands now, ready to look around in. */
  const open = useCallback(async () => {
    const canvas = canvasRef.current
    const exportModel = useEditor.getState().modelExport
    // Made again for a panorama under way: it goes on in the new picture.
    const resume = reopened.current
    const fail = () => {
      reopened.current = null
      if (resume) resume(null)
      else setState('failed')
    }
    if (!canvas || !exportModel) return fail()
    if (!resume) setState('preparing')
    try {
      // The editor has to draw while the walls are raised and the model is taken from it.
      useViewer.setState({ renderPaused: false })
      // Cut-away walls would be missing from the picture, so show them all for the export.
      const viewer = useViewer.getState()
      const wallMode = viewer.wallMode
      viewer.setWallMode('up')
      let artifact: Awaited<ReturnType<typeof exportModel>>
      try {
        await new Promise((resolve) => setTimeout(resolve, 400))
        artifact = await exportModel('glb', { download: false })
      } finally {
        useViewer.getState().setWallMode(wallMode)
      }
      if (!artifact) throw new Error('export')
      if (closedRef.current) return
      // From here the picture is made from the copy. The editor behind this window stops drawing:
      // it would only take the graphics card away from the picture, and a card pressed too hard
      // drops the editor's own view until the page is loaded again.
      useViewer.setState({ renderPaused: true })
      const studio = await openRenderStudio({
        canvas,
        model: artifact.blob,
        graph: { nodes: useScene.getState().nodes as unknown as SceneGraphLike['nodes'] },
        room,
        width: WIDTH,
        height: HEIGHT,
      })
      if (closedRef.current) return studio.dispose()
      studioRef.current = studio
      setSpots(studio.spots)
      if (resume) {
        reopened.current = null
        studio.light(daylightRef.current)
        return resume(studio)
      }
      setSpot(0)
      setDaylight('day')
      daylightRef.current = 'day'
      setState('aiming')
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) fail()
    }
  }, [room])

  const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
    new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('jpeg'))),
        'image/jpeg',
        quality,
      ),
    )
  /** A panorama small enough for the project to keep. */
  const fitted = async (canvas: HTMLCanvasElement) => {
    let blob = await jpeg(canvas, 0.92)
    for (const quality of [0.85, 0.75, 0.6])
      if (blob.size > MAX_KEPT_BYTES) blob = await jpeg(canvas, quality)
    return blob
  }

  const say = (from: PanoramaSize, to: PanoramaSize) =>
    setNotice(t('px_lowered', { from: from.name, to: to.name }))

  /** A new picture to trace in, after the card dropped the last one. Null if it cannot be made. */
  const fresh = () =>
    new Promise<RenderStudio | null>((resolve) => {
      reopened.current = resolve
      setGeneration((n) => n + 1)
    })

  /**
   * Traces `jobs` in turn and hands each panorama to `made`. A size the machine cannot hold is
   * made one size down instead, and so is everything after it, and the reader is told. True when
   * all were done; false when it was stopped or the card gave out.
   */
  const runJobs = async (
    jobs: Job[],
    made: (job: Job, picture: HTMLCanvasElement, where: Where) => Promise<void>,
    pose?: Pose,
  ) => {
    let studio = studioRef.current
    if (!studio) return false
    let cap: PanoramaSize = most
    const work = (job: Job, at: PanoramaSize) => 6 * viewWork(at.width, job.samples)
    /** What each job is counted as in `clock.total`: its size as asked, until it is made at another. */
    const planned = jobs.map((job) => (job.quick ? 0 : work(job, job.size)))
    const clock = { started: 0, done: 0, total: planned.reduce((sum, cost) => sum + cost, 0) }
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i]!
      if (job.room) {
        if (studio.enter(job.room.index) === null) continue
        studio.centre()
      } else if (pose) studio.put(pose)
      const where = { name: job.room?.name ?? shot.current?.name ?? '', ...studio.where() }
      const at = fitPanorama(rank(job.size) > rank(cap) ? cap.name : job.size.name, studio.limits)
      if (rank(at) < rank(job.size)) say(job.size, at)
      const cost = work(job, at)
      if (!job.quick) {
        clock.total += cost - planned[i]!
        planned[i] = cost
      }
      setPhase(job.quick ? 'quick' : 'final')
      setTracing(at.name)
      setPasses(job.samples * 6)
      setSample(0)
      setTouring(job.room && job.step ? { ...job.step, name: job.room.name } : null)
      if (!job.quick && clock.started === 0) clock.started = performance.now()
      const began = performance.now()
      pending.current = at
      let picture: HTMLCanvasElement | null = null
      let short = false
      try {
        picture = await studio.panorama(
          at.width,
          job.samples,
          (n) => {
            setSample(n)
            if (job.quick) return
            const done = clock.done + (Math.min(n, job.samples * 6) / (job.samples * 6)) * cost
            setEta(timeLeft(performance.now() - clock.started, done, clock.total))
          },
          !job.quick,
        )
      } catch (error) {
        if (!isTooLarge(error) || !smallerPanorama(at.name)) throw error
        short = true
      } finally {
        pending.current = null
      }
      if (closedRef.current) return false
      if (short || (!picture && rebuilding.current)) {
        // Too large for this machine after all: the same again one size down.
        const lower = smallerPanorama(at.name)!
        say(job.size, lower)
        cap = lower
        keepMost(lower)
        setMost(lower)
        if (rebuilding.current || studio.broken()) {
          rebuilding.current = false
          studio = await fresh()
          if (closedRef.current) return false
          if (!studio) {
            // The browser gives a page whose card gave out no more 3D until it is loaded again.
            lostRef.current = true
            setLost(true)
            setNotice(t('px_blocked', { from: at.name, to: lower.name }))
            return false
          }
        }
        i--
        continue
      }
      if (!picture) return false
      if (!job.quick) {
        // How fast this machine is, for the next estimate before tracing.
        keepSpeed((performance.now() - began) / 1000 / cost)
        setSpeed(readSpeed())
      }
      await made(job, picture, where)
      if (!job.quick) clock.done += cost
    }
    return true
  }

  /**
   * Every room in turn from its middle: first a quick look at each, to walk through at once, then
   * the finished panoramas, the featured room first, each swapped in and kept in the project as it
   * is done.
   */
  const traceTour = async () => {
    if (!studioRef.current) return
    setState('running')
    setSaving('idle')
    setNotice(null)
    setEta(null)
    const stops: TourStop[] = []
    const slots = new Map<number, number>()
    const kept = new Set<number>()
    let full = false
    const step = (room: Room) => ({ n: rooms.indexOf(room) + 1, m: rooms.length })
    try {
      const looked = await runJobs(
        rooms.map((room) => ({
          room,
          size: QUICK,
          samples: QUICK_PANORAMA.samples,
          quick: true,
          step: step(room),
        })),
        async (job, picture, where) => {
          slots.set(job.room!.index, stops.length)
          stops.push({ src: URL.createObjectURL(await jpeg(picture, 0.85)), ...where })
        },
      )
      if (closedRef.current) return
      if (lostRef.current || stops.length === 0) {
        for (const stop of stops) URL.revokeObjectURL(stop.src)
        return lostRef.current ? setState('failed') : aim()
      }
      setTour([...stops])
      let finished = false
      if (looked) {
        const order = rooms
          .filter((room) => slots.has(room.index))
          .sort((a, b) => Number(b.index === featured) - Number(a.index === featured))
        setFinals({ n: 0, m: order.length })
        finished = await runJobs(
          order.map((room) => ({
            room,
            ...tourSetting(room.index === featured),
            quick: false,
            step: step(room),
          })),
          async (job, picture, where) => {
            const blob = await fitted(picture)
            const response = await fetch(
              `/api/kitchen/renders/${projectId}?scene=${encodeURIComponent(JSON.stringify(where))}`,
              { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob },
            ).catch(() => null)
            full ||= response?.status === 409
            if (response?.ok) kept.add(job.room!.index)
            const slot = slots.get(job.room!.index)!
            URL.revokeObjectURL(stops[slot]!.src)
            stops[slot] = { src: URL.createObjectURL(blob), ...where }
            setTour([...stops])
            setFinals({ n: kept.size, m: order.length })
          },
        )
      }
      if (closedRef.current) return
      window.dispatchEvent(new Event('ks-renders'))
      if (lostRef.current) return setState('failed')
      if (!finished)
        setNotice(
          kept.size === 0
            ? t('px_quickOnly')
            : t('px_partly', { n: kept.size, m: stops.length - kept.size }),
        )
      setTouring(null)
      setFinals({ n: kept.size, m: stops.length })
      setEta(null)
      setPhase(finished ? 'final' : 'quick')
      setSaving(full ? 'full' : kept.size > 0 ? 'saved' : 'idle')
      setState('done')
      studioRef.current?.preview()
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) setState('failed')
    }
  }

  const trace = async () => {
    const studio = studioRef.current
    if (!studio) return
    setSample(0)
    setPasses(SAMPLES)
    setPhase(null)
    setState('running')
    try {
      await studio.trace(SAMPLES, setSample)
      if (closedRef.current) return
      if (lostRef.current) return setState('failed')
      setState('denoising')
      // Keeps the plain picture where the AI denoiser cannot run.
      await studio.clean().catch((error) => console.error('[denoise]', error))
      if (!closedRef.current) setState(lostRef.current ? 'failed' : 'done')
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) setState('failed')
    }
  }

  const aim = () => {
    setAiImage(null)
    setTurn360(null)
    whole.current = null
    shot.current = null
    setTouring(null)
    setPhase(null)
    setEta(null)
    setNotice(null)
    setFinals(null)
    if (tour) {
      for (const stop of tour) URL.revokeObjectURL(stop.src)
      setTour(null)
      // The walk ended in the last room; back to the one that is chosen.
      if (room !== undefined) studioRef.current?.enter(room)
    }
    setSaving('idle')
    setState('aiming')
    studioRef.current?.preview()
  }

  /** A quick look round first, to be seen at once; the finished panorama takes its place when done. */
  const tracePanorama = async () => {
    const studio = studioRef.current
    if (!studio) return
    setSample(0)
    setNotice(null)
    setEta(null)
    setState('running')
    // Set from inside the job's callback, which the compiler does not follow.
    let got = null as 'quick' | 'final' | null
    try {
      shot.current = {
        name: rooms.find((choice) => choice.index === room)?.name ?? '',
        ...studio.where(),
      }
      const finished = await runJobs(
        [
          { room: null, size: QUICK, samples: QUICK_PANORAMA.samples, quick: true },
          { room: null, size: single, samples: PANORAMA_SAMPLES, quick: false },
        ],
        async (job, picture) => {
          whole.current = picture
          setTurn360(URL.createObjectURL(await jpeg(picture, 0.92)))
          got = job.quick ? 'quick' : 'final'
        },
        studio.pose(),
      )
      if (closedRef.current) return
      if (lostRef.current) return setState('failed')
      // Stopped before even the quick look: there is no picture to show, so back to choosing the spot.
      if (!got) return aim()
      if (!finished) setNotice(t('px_quickOnly'))
      setEta(null)
      setPhase(got)
      setState('done')
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) setState('failed')
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new generation is a new canvas, which needs a new studio
  useEffect(() => {
    // Not in a development double mount: one export is enough, and a canvas keeps its GL context.
    let left = false
    closedRef.current = false
    const timer = setTimeout(() => !left && void open(), 0)
    return () => {
      left = true
      clearTimeout(timer)
      closedRef.current = true
      studioRef.current?.dispose()
      studioRef.current = null
      useViewer.setState({ renderPaused: false })
    }
  }, [open, generation])
  // Closed while a new picture was being made for a panorama: that panorama ends.
  useEffect(() => () => reopened.current?.(null), [])

  // The card can go from under the picture (the dialog's own WebGL) or the editor (WebGPU).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the canvas is made anew for each room and generation
  useEffect(() => {
    const onLost = () => {
      lostRef.current = true
      setLost(true)
      studioRef.current?.stop()
    }
    // Only the picture's own canvas: the editor behind may still be drawing, and says so itself.
    const canvas = canvasRef.current
    const onCanvasLost = () => {
      if (rebuilding.current || reopened.current) return
      // A panorama the card could not hold: it is made again one size down, in a new picture.
      if (pending.current && smallerPanorama(pending.current.name)) {
        rebuilding.current = true
        studioRef.current?.stop()
        return
      }
      onLost()
    }
    window.addEventListener(GPU_LOST, onLost)
    canvas?.addEventListener('webglcontextlost', onCanvasLost)
    return () => {
      window.removeEventListener(GPU_LOST, onLost)
      canvas?.removeEventListener('webglcontextlost', onCanvasLost)
    }
  }, [room, generation])

  useEffect(() => {
    fetch('/api/kitchen/ai')
      .then((r) => r.json())
      .then((r: { available: boolean }) => setAiReady(r.available))
      .catch(() => {})
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The editor must not see keys typed over it.
      event.stopPropagation()
      if (event.key === 'Escape') onClose()
      if (event.target instanceof HTMLInputElement) return
      const walk = WALK[event.key.toLowerCase()]
      if (!walk) return
      event.preventDefault()
      studioRef.current?.move(...walk)
      setSpot(null)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  useEffect(() => () => void (aiImage && URL.revokeObjectURL(aiImage)), [aiImage])
  useEffect(() => () => void (turn360 && URL.revokeObjectURL(turn360)), [turn360])

  const picture = (type: 'image/png' | 'image/jpeg', quality = 0.92) =>
    new Promise<Blob>((resolve, reject) =>
      (whole.current ?? canvasRef.current)?.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(type))),
        type,
        quality,
      ),
    )
  const keep = async () => {
    setSaving('busy')
    try {
      let body: Blob
      if (aiImage) {
        const bitmap = await createImageBitmap(await (await fetch(aiImage)).blob())
        const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0)
        body = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.92 })
      } else body = await picture('image/jpeg')
      // A large panorama is pressed harder until it fits what the project keeps.
      for (const quality of [0.85, 0.75, 0.6])
        if (!aiImage && body.size > MAX_KEPT_BYTES) body = await picture('image/jpeg', quality)
      const scene =
        whole.current && shot.current && !aiImage
          ? `?scene=${encodeURIComponent(JSON.stringify(shot.current))}`
          : ''
      const response = await fetch(`/api/kitchen/renders/${projectId}${scene}`, {
        method: 'POST',
        headers: { 'Content-Type': body.type },
        body,
      })
      setSaving(response.ok ? 'saved' : response.status === 409 ? 'full' : 'failed')
      if (response.ok) window.dispatchEvent(new Event('ks-renders'))
    } catch (error) {
      console.error('[render]', error)
      setSaving('failed')
    }
  }
  const save = async () => {
    const whole = mode === 'pano' && !aiImage
    const url =
      aiImage ??
      URL.createObjectURL(await (whole ? picture('image/jpeg', 0.95) : picture('image/png')))
    const link = document.createElement('a')
    link.href = url
    link.download = whole
      ? `kitchen-${projectId}-360.jpg`
      : `kitchen-${projectId}${aiImage ? '-ai' : ''}.png`
    link.click()
    if (!aiImage) setTimeout(() => URL.revokeObjectURL(url), 5_000)
  }
  const restyle = async () => {
    setAiState('running')
    try {
      const form = new FormData()
      form.set('image', await picture('image/png'), 'render.png')
      form.set('prompt', prompt.trim())
      const response = await fetch('/api/kitchen/ai', { method: 'POST', body: form })
      if (!response.ok) throw new Error(String(response.status))
      const blob = await response.blob()
      if (closedRef.current) return
      setAiImage(URL.createObjectURL(blob))
      setAiState('idle')
      setSaving('idle')
    } catch (error) {
      console.error('[ai]', error)
      setAiState('failed')
    }
  }
  /** What one panorama is made at, and what each room of a walk is. */
  const single = auto ? within(DEFAULT_PANORAMA, most) : size
  const tourSetting = (main: boolean) =>
    auto
      ? main
        ? { size: within(TOUR_FEATURED.size, most), samples: TOUR_FEATURED.samples }
        : { size: within(TOUR_REST.size, most), samples: TOUR_REST.samples }
      : { size, samples: PANORAMA_SAMPLES }
  const quickLook = { width: QUICK.width, samples: QUICK_PANORAMA.samples }
  const singleSeconds = panoramaSeconds(
    [quickLook, { width: single.width, samples: PANORAMA_SAMPLES }],
    speed.seconds,
  )
  const tourSeconds = panoramaSeconds(
    rooms.flatMap((choice) => {
      const at = tourSetting(choice.index === featured)
      return [quickLook, { width: at.size.width, samples: at.samples }]
    }),
    speed.seconds,
  )
  const duration = (seconds: number) => {
    const minutes = Math.max(1, Math.round(seconds / 60))
    return minutes < 60
      ? t('px_minutes', { m: minutes })
      : t('px_hours', { h: Math.floor(minutes / 60), m: minutes % 60 })
  }
  const timeWords = (ms: number) => {
    const minutes = Math.ceil(ms / 60_000)
    if (ms < 60_000) return t('px_soon')
    return minutes < 90
      ? t('px_left', { m: minutes })
      : t('px_leftLong', { h: Math.floor(minutes / 60), m: minutes % 60 })
  }
  const aiming = state === 'aiming'
  const hasPicture =
    sample > 0 && (state === 'running' || state === 'denoising' || state === 'done')
  const drag = useRef<{ x: number; y: number } | null>(null)
  const turn = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!drag.current) return
    const { width } = event.currentTarget.getBoundingClientRect()
    const perPixel = 1.6 / width
    studioRef.current?.look(
      (event.clientX - drag.current.x) * perPixel,
      (event.clientY - drag.current.y) * perPixel,
    )
    drag.current = { x: event.clientX, y: event.clientY }
    setSpot(null)
  }

  return createPortal(
    <div
      aria-label={t('render')}
      aria-modal="true"
      className="dark fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4 text-foreground"
      role="dialog"
    >
      <div className="flex max-h-full w-full max-w-5xl flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-background p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{t('render')}</h2>
          <div className="mr-auto flex gap-1 rounded-lg bg-muted p-1" data-testid="render-mode">
            {(['still', 'pano'] as const).map((kind) => (
              <button
                aria-pressed={mode === kind}
                className={`h-8 rounded-md px-3 text-sm ${
                  mode === kind ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'
                }`}
                data-mode={kind}
                disabled={state === 'running' || state === 'denoising' || state === 'preparing'}
                key={kind}
                onClick={() => {
                  if (mode === kind) return
                  setMode(kind)
                  if (state === 'done') aim()
                }}
                type="button"
              >
                {t(kind === 'still' ? 'renderStill' : 'renderPano')}
              </button>
            ))}
          </div>
          <button aria-label={t('close')} className={BUTTON} onClick={onClose} type="button">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          className="relative overflow-hidden rounded-xl bg-black"
          style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
        >
          <canvas
            className={`h-full w-full ${mode === 'pano' && !aiming ? 'object-contain' : ''} ${aiming ? 'cursor-grab touch-none active:cursor-grabbing' : ''}`}
            data-testid="render-canvas"
            height={HEIGHT}
            key={`${room ?? 0}:${generation}`}
            onPointerDown={(event) => {
              if (!aiming) return
              event.currentTarget.setPointerCapture(event.pointerId)
              drag.current = { x: event.clientX, y: event.clientY }
            }}
            onPointerMove={turn}
            onPointerUp={() => {
              drag.current = null
            }}
            onWheel={(event) => aiming && studioRef.current?.zoom(Math.sign(event.deltaY) * 2)}
            ref={canvasRef}
            width={WIDTH}
          />
          {aiImage && (
            <img
              alt={t('aiStyle')}
              className="absolute inset-0 h-full w-full object-cover"
              src={aiImage}
            />
          )}
          {turn360 && (
            <PanoViewer
              label={t('renderPano')}
              src={turn360}
              style={{ position: 'absolute', inset: 0 }}
            />
          )}
          {tour && (
            <TourViewer
              label={t('tourTitle')}
              plan={plan}
              stops={tour}
              style={{ position: 'absolute', inset: 0 }}
              words={words}
            />
          )}
          {(state === 'preparing' || state === 'failed' || (lost && state !== 'done')) && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">
              {t(lost ? 'renderLost' : state === 'failed' ? 'renderFailed' : 'renderPreparing')}
            </div>
          )}
        </div>
        {aiming && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="render-aim">
            {spots > 1 && (
              <div className="flex items-center gap-1">
                <span className="mr-1 text-muted-foreground text-xs">{t('renderSpot')}</span>
                {Array.from({ length: spots }, (_, i) => (
                  <button
                    aria-pressed={spot === i}
                    className={`${BUTTON} aria-pressed:border-primary aria-pressed:bg-primary/20`}
                    // biome-ignore lint/suspicious/noArrayIndexKey: the number is the identity
                    key={i}
                    onClick={() => {
                      studioRef.current?.stand(i)
                      setSpot(i)
                    }}
                    type="button"
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
            )}
            <div className="flex items-center gap-1">
              {STEPS.map(([label, Icon, step]) => (
                <button
                  aria-label={t(label)}
                  className={`${BUTTON} px-2`}
                  key={label}
                  onClick={() => {
                    studioRef.current?.move(step[0], step[1], step[2])
                    setSpot(null)
                  }}
                  title={t(label)}
                  type="button"
                >
                  <Icon className="h-4 w-4" />
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              {(['day', 'night'] as const).map((key) => (
                <button
                  aria-pressed={daylight === key}
                  className={`${BUTTON} aria-pressed:border-primary aria-pressed:bg-primary/20`}
                  key={key}
                  onClick={() => {
                    setDaylight(key)
                    daylightRef.current = key
                    studioRef.current?.light(key)
                  }}
                  type="button"
                >
                  {key === 'day' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                  {t(key === 'day' ? 'renderDay' : 'renderNight')}
                </button>
              ))}
            </div>
            <span className="text-muted-foreground text-xs">
              {t(mode === 'pano' ? 'panoHint' : 'renderAim')}
            </span>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {rooms.length > 1 && (
            <select
              aria-label={t('byRooms')}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
              disabled={!aiming && state !== 'done' && state !== 'failed'}
              onChange={(event) => {
                setAiImage(null)
                setSaving('idle')
                setRoom(Number(event.target.value))
              }}
              value={room}
            >
              {rooms.map((choice) => (
                <option key={choice.index} value={choice.index}>
                  {choice.name}
                </option>
              ))}
            </select>
          )}
          {state === 'running' ? (
            <button className={BUTTON} onClick={() => studioRef.current?.stop()} type="button">
              <Square className="h-4 w-4" /> {t('stop')}
            </button>
          ) : state === 'done' ? (
            <button className={BUTTON} onClick={aim} type="button">
              {t('renderAgain')}
            </button>
          ) : (
            <button
              className={`${BUTTON} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}
              disabled={!aiming || lost}
              onClick={() => void (mode === 'pano' ? tracePanorama() : trace())}
              type="button"
            >
              {t(mode === 'pano' ? 'panoStart' : 'renderStart')}
            </button>
          )}
          {mode === 'pano' && rooms.length > 1 && aiming && (
            <button
              className={`${BUTTON} border-primary text-primary`}
              data-testid="tour-all"
              onClick={() => void traceTour()}
              type="button"
            >
              {t('tourAll')}
            </button>
          )}
          {mode === 'pano' && (
            <select
              aria-label={t('panoSize')}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
              data-testid="pano-size"
              disabled={!aiming}
              onChange={(event) => {
                setAuto(event.target.value === 'auto')
                if (event.target.value !== 'auto') setSize(panoramaSize(event.target.value))
              }}
              value={auto ? 'auto' : size.name}
            >
              <option value="auto">
                {rooms.length > 1
                  ? t('px_auto', {
                      main: within(TOUR_FEATURED.size, most).name,
                      rest: within(TOUR_REST.size, most).name,
                    })
                  : t('px_autoOne', { size: within(DEFAULT_PANORAMA, most).name })}
              </option>
              {PANORAMA_SIZES.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} · {p.width} × {p.width / 2}
                </option>
              ))}
            </select>
          )}
          {mode === 'pano' && rooms.length > 1 && aiming && auto && (
            <select
              aria-label={t('px_featured', { size: within(TOUR_FEATURED.size, most).name })}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
              data-testid="pano-featured"
              onChange={(event) =>
                setFeatured(event.target.value === '' ? null : Number(event.target.value))
              }
              title={t('px_featured', { size: within(TOUR_FEATURED.size, most).name })}
              value={featured ?? ''}
            >
              <option value="">{t('px_featuredNone')}</option>
              {rooms.map((choice) => (
                <option key={choice.index} value={choice.index}>
                  {t('px_featuredRoom', {
                    name: choice.name,
                    size: within(TOUR_FEATURED.size, most).name,
                  })}
                </option>
              ))}
            </select>
          )}
          {mode === 'pano' && aiming && (
            <span
              className="basis-full text-muted-foreground text-xs"
              data-one={Math.round(singleSeconds)}
              data-testid="pano-estimate"
              data-tour={Math.round(tourSeconds)}
              title={t(speed.measured ? 'px_estimateHere' : 'px_estimateM1')}
            >
              {rooms.length > 1
                ? t('px_estimateBoth', { one: duration(singleSeconds), all: duration(tourSeconds) })
                : t('px_estimateOne', { one: duration(singleSeconds) })}
              {!speed.measured && ` · ${t('px_estimateM1')}`}
            </span>
          )}
          <button
            className={BUTTON}
            // A panorama is six views joined at the end: half way round there is nothing whole to keep.
            disabled={
              !hasPicture ||
              state === 'denoising' ||
              (mode === 'pano' && state !== 'done') ||
              !!tour ||
              !!touring
            }
            onClick={() => void save()}
            type="button"
          >
            <Download className="h-4 w-4" /> {t(mode === 'pano' ? 'panoSave' : 'savePng')}
          </button>
          <button
            className={BUTTON}
            disabled={state !== 'done' || saving === 'busy' || saving === 'saved' || !!tour}
            onClick={() => void keep()}
            type="button"
          >
            <FolderPlus className="h-4 w-4" />{' '}
            {saving === 'saved' ? t('saved') : t('saveToProject')}
          </button>
          {notice && (
            <span className="text-amber-500 text-xs" data-testid="pano-notice" role="status">
              {notice}
            </span>
          )}
          {(saving === 'full' || saving === 'failed') && (
            <span className="text-destructive text-xs" role="alert">
              {t(saving === 'full' ? 'picturesFull' : 'saveFailed')}
            </span>
          )}
          {hasPicture && (
            <span
              className="text-muted-foreground text-xs tabular-nums"
              data-phase={phase ?? undefined}
              data-state={state}
              data-testid="render-progress"
            >
              {state === 'denoising'
                ? t('aiDenoise')
                : state === 'done' && tour
                  ? t('tourSaved', { n: finals?.n ?? tour.length })
                  : state === 'done' && turn360
                    ? t('panoLook')
                    : [
                        phase === 'quick' && t('px_quick'),
                        phase === 'final' && tracing && t('px_final', { size: tracing }),
                        phase === 'final' && finals && t('px_rooms', finals),
                        touring && t('tourRoom', touring),
                        t('renderProgress', { n: Math.min(sample, passes), m: passes }),
                        phase === 'final' && eta !== null && timeWords(eta),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
            </span>
          )}
        </div>
        {aiReady && mode === 'still' && (
          <div className="flex flex-col gap-2 border-border border-t pt-3">
            <div className="flex items-center gap-2 font-medium text-sm">
              <Sparkles className="h-4 w-4" /> {t('aiStyle')}
            </div>
            <div className="flex gap-2">
              <input
                aria-label={t('aiPrompt')}
                className="h-9 flex-1 rounded-lg border border-border bg-background px-3 text-sm"
                maxLength={600}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder={t('aiPrompt')}
                value={prompt}
              />
              <button
                className={BUTTON}
                disabled={state !== 'done' || !prompt.trim() || aiState === 'running'}
                onClick={() => void restyle()}
                type="button"
              >
                {aiState === 'running' ? t('aiRunning') : t('aiRun')}
              </button>
            </div>
            {aiState === 'failed' && <p className="text-destructive text-xs">{t('aiFailed')}</p>}
            <p className="text-muted-foreground text-xs">{t('aiNotice')}</p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  )
}
