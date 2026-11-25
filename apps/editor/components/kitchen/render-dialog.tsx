'use client'

import type { SceneGraphLike } from '@kitchen/quote'
import { useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Download, FolderPlus, Sparkles, Square, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { roomChoices } from './interior-camera'
import { useT } from './lang'
import { type PathTraceJob, startPathTrace } from './path-trace'

const WIDTH = 1600
const HEIGHT = 900
const SAMPLES = 24
const BUTTON =
  'inline-flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50'

type State = 'idle' | 'preparing' | 'running' | 'denoising' | 'done' | 'failed'

export function RenderDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { t } = useT()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [saving, setSaving] = useState<'idle' | 'busy' | 'saved' | 'full' | 'failed'>('idle')
  const jobRef = useRef<PathTraceJob | null>(null)
  const closedRef = useRef(false)
  const [state, setState] = useState<State>('idle')
  const [sample, setSample] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const [aiReady, setAiReady] = useState<boolean | null>(null)
  const [aiState, setAiState] = useState<'idle' | 'running' | 'failed'>('idle')
  const [aiImage, setAiImage] = useState<string | null>(null)
  const [prompt, setPrompt] = useState('')
  const [rooms] = useState(() =>
    roomChoices({ nodes: useScene.getState().nodes as unknown as SceneGraphLike['nodes'] }),
  )
  const [room, setRoom] = useState(rooms[0]?.index)

  /** Cleans the picture with the AI denoiser; keeps the plain one where that cannot run. */
  const finish = useCallback(async () => {
    if (closedRef.current) return
    setState('denoising')
    try {
      await jobRef.current?.clean()
    } catch (error) {
      console.error('[denoise]', error)
    }
    if (!closedRef.current) setState('done')
  }, [])

  const start = useCallback(async () => {
    const canvas = canvasRef.current
    const exportModel = useEditor.getState().modelExport
    if (!canvas || !exportModel) return setState('failed')
    setState('preparing')
    setSample(0)
    try {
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
      const job = await startPathTrace({
        canvas,
        model: artifact.blob,
        graph: { nodes: useScene.getState().nodes as unknown as SceneGraphLike['nodes'] },
        room,
        width: WIDTH,
        height: HEIGHT,
        samples: SAMPLES,
        onSample: setSample,
      })
      if (closedRef.current) return job.dispose()
      jobRef.current = job
      setState('running')
      await job.done
      await finish()
    } catch (error) {
      console.error('[render]', error)
      if (!closedRef.current) setState('failed')
    }
  }, [finish, room])

  useEffect(() => {
    closedRef.current = false
    fetch('/api/kitchen/ai')
      .then((r) => r.json())
      .then((r: { available: boolean }) => setAiReady(r.available))
      .catch(() => setAiReady(false))
    return () => {
      closedRef.current = true
      jobRef.current?.dispose()
    }
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The editor must not see keys typed over it.
      event.stopPropagation()
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  useEffect(() => () => void (aiImage && URL.revokeObjectURL(aiImage)), [aiImage])

  const picture = (type: 'image/png' | 'image/jpeg') =>
    new Promise<Blob>((resolve, reject) =>
      canvasRef.current?.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(type))),
        type,
        0.92,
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
      const response = await fetch(`/api/kitchen/renders/${projectId}`, {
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
    const url = aiImage ?? URL.createObjectURL(await picture('image/png'))
    const link = document.createElement('a')
    link.href = url
    link.download = `kitchen-${projectId}${aiImage ? '-ai' : ''}.png`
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
  const hasPicture =
    sample > 0 && (state === 'running' || state === 'denoising' || state === 'done')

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
          <button aria-label={t('close')} className={BUTTON} onClick={onClose} type="button">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          className="relative overflow-hidden rounded-xl bg-black"
          style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
        >
          <canvas
            className="h-full w-full"
            height={HEIGHT}
            key={attempt}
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
          {!hasPicture && (
            <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-white/80">
              {state === 'failed'
                ? t('renderFailed')
                : state === 'idle'
                  ? t('renderHint')
                  : t('renderPreparing')}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {rooms.length > 1 && (
            <select
              aria-label={t('byRooms')}
              className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm"
              disabled={state === 'running' || state === 'preparing' || state === 'denoising'}
              onChange={(event) => setRoom(Number(event.target.value))}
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
            <button className={BUTTON} onClick={() => jobRef.current?.stop()} type="button">
              <Square className="h-4 w-4" /> {t('stop')}
            </button>
          ) : (
            <button
              className={BUTTON}
              disabled={state === 'preparing' || state === 'denoising'}
              onClick={() => {
                // A canvas keeps its GL context for life, so every run gets a new one.
                jobRef.current?.dispose()
                jobRef.current = null
                setAiImage(null)
                setSaving('idle')
                setAttempt((n) => n + 1)
                requestAnimationFrame(() => void start())
              }}
              type="button"
            >
              {t('renderStart')}
            </button>
          )}
          <button
            className={BUTTON}
            disabled={!hasPicture || state === 'denoising'}
            onClick={() => void save()}
            type="button"
          >
            <Download className="h-4 w-4" /> {t('savePng')}
          </button>
          <button
            className={BUTTON}
            disabled={state !== 'done' || saving === 'busy' || saving === 'saved'}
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
                : t('renderProgress', { n: sample, m: SAMPLES })}
            </span>
          )}
        </div>
        <div className="flex flex-col gap-2 border-border border-t pt-3">
          <div className="flex items-center gap-2 font-medium text-sm">
            <Sparkles className="h-4 w-4" /> {t('aiStyle')}
          </div>
          {aiReady ? (
            <>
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
            </>
          ) : (
            <p className="text-muted-foreground text-xs">
              {aiReady === null ? t('loading') : t('aiOff')}
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
