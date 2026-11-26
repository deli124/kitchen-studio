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
import { roomChoices } from './interior-camera'
import { useT } from './lang'
import { PanoViewer, useTourWords } from './pano-viewer'
import { type Daylight, openRenderStudio, type RenderStudio } from './path-trace'
import { type TourStop, TourViewer } from './tour-viewer'

const WIDTH = 1600
const HEIGHT = 900
const SAMPLES = 24
/** A full turn of the room: how wide the picture is, and how many passes make it clean enough. */
const PANORAMAS = [
  { name: '2K', width: 2048, samples: 24 },
  { name: '4K', width: 4096, samples: 24 },
  { name: '6K', width: 6144, samples: 24 },
] as const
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
  const [panorama, setPanorama] = useState<(typeof PANORAMAS)[number]>(PANORAMAS[1])
  /** The finished full turn, to look round in. */
  const [turn360, setTurn360] = useState<string | null>(null)
  /** A panorama is six views, each traced in turn. */
  const passes = mode === 'pano' ? panorama.samples * 6 : SAMPLES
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
    if (!canvas || !exportModel) return setState('failed')
    setState('preparing')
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
      setSpot(0)
      setDaylight('day')
      setState('aiming')
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) setState('failed')
    }
  }, [room])

  /** A panorama small enough for the project to keep. */
  const fitted = async (canvas: HTMLCanvasElement) => {
    const press = (quality: number) =>
      new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error('jpeg'))),
          'image/jpeg',
          quality,
        ),
      )
    let blob = await press(0.92)
    for (const quality of [0.85, 0.75, 0.6])
      if (blob.size > MAX_KEPT_BYTES) blob = await press(quality)
    return blob
  }

  /** Every room in turn from its middle, each kept in the project as it is finished. */
  const traceTour = async () => {
    const studio = studioRef.current
    if (!studio) return
    setState('running')
    setSaving('idle')
    const made: TourStop[] = []
    let full = false
    try {
      for (const [n, choice] of rooms.entries()) {
        if (studio.enter(choice.index) === null) continue
        studio.centre()
        const where = { name: choice.name, ...studio.where() }
        setTouring({ n: n + 1, m: rooms.length, name: choice.name })
        setSample(0)
        const joined = await studio.panorama(panorama.width, panorama.samples, setSample)
        if (closedRef.current) return
        if (!joined || lostRef.current) break
        const blob = await fitted(joined)
        const response = await fetch(
          `/api/kitchen/renders/${projectId}?scene=${encodeURIComponent(JSON.stringify(where))}`,
          { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob },
        ).catch(() => null)
        full ||= response?.status === 409
        made.push({ src: URL.createObjectURL(blob), ...where })
      }
    } catch (error) {
      console.error('[render]', error)
    }
    if (closedRef.current) return
    window.dispatchEvent(new Event('ks-renders'))
    if (lostRef.current || made.length === 0) return setState('failed')
    setTour(made)
    setTouring(null)
    setSaving(full ? 'full' : 'saved')
    setState('done')
    studio.preview()
  }

  const trace = async () => {
    const studio = studioRef.current
    if (!studio) return
    setSample(0)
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

  const tracePanorama = async () => {
    const studio = studioRef.current
    if (!studio) return
    setSample(0)
    setState('running')
    try {
      shot.current = {
        name: rooms.find((choice) => choice.index === room)?.name ?? '',
        ...studio.where(),
      }
      const joined = await studio.panorama(panorama.width, panorama.samples, setSample)
      if (closedRef.current) return
      if (lostRef.current) return setState('failed')
      // Stopped part of the way round: there is no picture to show, so back to choosing the spot.
      if (!joined) return aim()
      whole.current = joined
      setTurn360(URL.createObjectURL(await picture('image/jpeg')))
      setState('done')
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) setState('failed')
    }
  }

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
  }, [open])

  // The card can go from under the picture (the dialog's own WebGL) or the editor (WebGPU).
  // biome-ignore lint/correctness/useExhaustiveDependencies: the canvas is made anew for each room
  useEffect(() => {
    const onLost = () => {
      lostRef.current = true
      setLost(true)
      studioRef.current?.stop()
    }
    // Only the picture's own canvas: the editor behind may still be drawing, and says so itself.
    const canvas = canvasRef.current
    window.addEventListener(GPU_LOST, onLost)
    canvas?.addEventListener('webglcontextlost', onLost)
    return () => {
      window.removeEventListener(GPU_LOST, onLost)
      canvas?.removeEventListener('webglcontextlost', onLost)
    }
  }, [room])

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
            key={room ?? 0}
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
              onChange={(event) =>
                setPanorama(PANORAMAS.find((p) => p.name === event.target.value) ?? PANORAMAS[1])
              }
              value={panorama.name}
            >
              {PANORAMAS.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} · {p.width} × {p.width / 2}
                </option>
              ))}
            </select>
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
          {(saving === 'full' || saving === 'failed') && (
            <span className="text-destructive text-xs" role="alert">
              {t(saving === 'full' ? 'picturesFull' : 'saveFailed')}
            </span>
          )}
          {hasPicture && (
            <span
              className="text-muted-foreground text-xs tabular-nums"
              data-state={state}
              data-testid="render-progress"
            >
              {state === 'denoising'
                ? t('aiDenoise')
                : state === 'done' && tour
                  ? t('tourSaved', { n: tour.length })
                  : state === 'done' && turn360
                    ? t('panoLook')
                    : `${touring ? `${t('tourRoom', touring)} · ` : ''}${t('renderProgress', {
                        n: Math.min(sample, passes),
                        m: passes,
                      })}`}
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
