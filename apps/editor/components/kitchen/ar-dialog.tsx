'use client'

import { useEditor } from '@pascal-app/editor'
import { Copy, Smartphone, Trash2, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { furnitureOnly } from './furniture-only'
import { useT } from './lang'

const BUTTON =
  'inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50'
/** Only the furniture goes to the phone: the customer has the room (a stepped ceiling's blocks too). */
const ROOM_KINDS = [
  'wall',
  'slab',
  'ceiling',
  'block',
  'zone',
  'column',
  'separator',
  'floor-opening',
]

export function ArDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const { t } = useT()
  const [url, setUrl] = useState<string | null>(null)
  const [code, setCode] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'idle' | 'making' | 'failed'>('loading')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let live = true
    fetch(`/api/kitchen/ar/${projectId}`)
      .then((r) => r.json())
      .then((r: { url: string | null }) => {
        if (!live) return
        setUrl(r.url)
        setState('idle')
      })
      .catch(() => live && setState('failed'))
    return () => {
      live = false
    }
  }, [projectId])

  useEffect(() => {
    let live = true
    setCode(null)
    if (url)
      void import('qrcode')
        .then((qr) => qr.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }))
        .then((svg) => live && setCode(`data:image/svg+xml;utf8,${encodeURIComponent(svg)}`))
    return () => {
      live = false
    }
  }, [url])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      event.stopPropagation()
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const make = async () => {
    setState('making')
    try {
      const exportModel = useEditor.getState().modelExport
      const artifact = await exportModel?.('glb', {
        download: false,
        excludedNodeTypes: ROOM_KINDS,
      })
      if (!artifact) throw new Error('export')
      const model = await furnitureOnly(artifact.blob)
      const response = await fetch(`/api/kitchen/ar/${projectId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'model/gltf-binary' },
        body: model,
      })
      if (!response.ok) throw new Error(String(response.status))
      setUrl(((await response.json()) as { url: string }).url)
      setState('idle')
    } catch (error) {
      console.error('[ar]', error)
      setState('failed')
    }
  }
  const revoke = async () => {
    const response = await fetch(`/api/kitchen/ar/${projectId}`, { method: 'DELETE' }).catch(
      () => null,
    )
    if (response?.ok) setUrl(null)
    else setState('failed')
  }
  const local = url
    ? /^https?:\/\/(localhost|127\.|\[::1\])/.test(url) || url.startsWith('http://')
    : false

  return createPortal(
    <div
      aria-label={t('ar')}
      aria-modal="true"
      className="dark fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4 text-foreground"
      role="dialog"
    >
      <div className="flex max-h-full w-full max-w-sm flex-col gap-4 overflow-y-auto rounded-2xl border border-border bg-background p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{t('ar')}</h2>
          <button aria-label={t('close')} className={BUTTON} onClick={onClose} type="button">
            <X className="h-4 w-4" />
          </button>
        </div>
        {code && url && (
          <>
            <img
              alt={url}
              className="mx-auto w-60 rounded-xl bg-white p-2"
              data-testid="ar-code"
              src={code}
            />
            <p className="text-muted-foreground text-sm">{t('arScan')}</p>
            {local && (
              <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-amber-300 text-xs">
                {t('arLocal')}
              </p>
            )}
            <div className="flex gap-2">
              <a className={`${BUTTON} min-w-0 flex-1`} href={url} rel="noreferrer" target="_blank">
                <span className="truncate">{url.replace(/^https?:\/\//, '')}</span>
              </a>
              <button
                className={BUTTON}
                onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
                title={t('copyLink')}
                type="button"
              >
                <Copy className="h-4 w-4" />
                <span className="sr-only">{copied ? t('saved') : t('copyLink')}</span>
              </button>
              <button
                aria-label={t('arRevoke')}
                className={BUTTON}
                onClick={() => void revoke()}
                title={t('arRevoke')}
                type="button"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </>
        )}
        <button
          className={BUTTON}
          disabled={state === 'making' || state === 'loading'}
          onClick={() => void make()}
          type="button"
        >
          <Smartphone className="h-4 w-4" />
          {state === 'making' ? t('arMaking') : t('arMake')}
        </button>
        {state === 'failed' && (
          <p className="text-destructive text-sm" role="alert">
            {t('arFailed')}
          </p>
        )}
      </div>
    </div>,
    document.body,
  )
}
