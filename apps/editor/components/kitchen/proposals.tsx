'use client'

import {
  formatDate,
  formatMoney,
  makeProposal,
  type PriceBook,
  type ProjectOptions,
  type Proposal,
  type Quote,
  type SceneGraphLike,
  type Tier,
  tierOf,
  whatsappNumber,
} from '@kitchen/quote'
import { getCatalogMaterialById, getMaterialSwatch } from '@pascal-app/core'
import { Copy, ExternalLink, Film, MessageCircle, Send, Undo2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { reportStep } from '@/lib/diag-client'
import { recordTour } from '@/lib/tour-video'
import { useT } from './lang'
import { isPanorama } from './pano-viewer'

type Row = {
  version: number
  url: string
  createdAt: string
  createdBy: string
  validUntil: string
  views: number
  viewedAt: string | null
  accepted: { at: string; name: string; phone: string } | null
  revoked: boolean
  total: number
  currency: string
}
const BUTTON =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium transition-colors hover:bg-accent disabled:opacity-50'

function swatch(ref: string): { color: string | null; image: string | null } {
  const material = getCatalogMaterialById(ref.replace(/^library:/, ''))
  const found = material ? getMaterialSwatch(material) : null
  return { color: found?.color ?? null, image: found?.imageUrl ?? null }
}

export function Proposals(props: {
  projectId: string
  quote: Quote
  book: PriceBook
  options: ProjectOptions
  graph: SceneGraphLike
  /** The same design in three sets of materials; empty when the price list has nothing to compare. */
  tiers: { tier: Tier; quote: Quote }[]
  flush: () => Promise<boolean>
  onSent: (order: Partial<ProjectOptions['order']>) => void
}) {
  const { projectId, quote, book, options, graph } = props
  const { lang, t } = useT()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [pictures, setPictures] = useState<string[]>([])
  /** For each picture that is a panorama, the room it shows; null for a still. */
  const [rooms, setRooms] = useState<(string | null)[]>([])
  const [film, setFilm] = useState<number | 'failed' | null>(null)
  const [detail, setDetail] = useState<Proposal['detail']>('groups')
  const [withTiers, setWithTiers] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const [copied, setCopied] = useState(0)

  const load = useCallback(async () => {
    const [proposals, renders] = await Promise.all(
      [`/api/kitchen/proposals/${projectId}`, `/api/kitchen/renders/${projectId}`].map((url) =>
        fetch(url).then(
          (r) => (r.ok ? r.json() : null),
          () => null,
        ),
      ),
    )
    if (proposals) setRows(proposals.proposals)
    if (renders) {
      setPictures(renders.renders)
      setRooms(
        ((renders.scenes ?? []) as ({ name: string } | null)[]).map((scene) => scene?.name ?? null),
      )
    }
  }, [projectId])
  useEffect(() => {
    void load()
    // A customer may answer, or a picture may be saved, while the panel is open.
    window.addEventListener('focus', load)
    window.addEventListener('ks-renders', load)
    return () => {
      window.removeEventListener('focus', load)
      window.removeEventListener('ks-renders', load)
    }
  }, [load])

  const call = async (method: string, body: unknown) => {
    setState('busy')
    try {
      const response = await fetch(`/api/kitchen/proposals/${projectId}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
      setRows(((await response.json()) as { proposals: Row[] }).proposals)
      setState('idle')
      return true
    } catch (error) {
      console.error('[proposal]', error)
      setState('failed')
      return false
    }
  }
  const create = async () => {
    await props.flush()
    const proposal = makeProposal({
      quote,
      book,
      options,
      graph,
      projectName: projectId,
      detail,
      swatch,
      tiers: withTiers
        ? props.tiers.map((entry) => ({
            ...entry,
            chosen: tierOf(book, options) === entry.tier.id,
          }))
        : undefined,
    })
    if (await call('POST', proposal)) {
      const early = options.order.status === 'new' || options.order.status === 'measured'
      props.onSent({
        total: quote.total,
        currency: book.currency,
        ...(early ? { status: 'quoted' } : {}),
      })
    }
  }
  const removePicture = async (name: string) => {
    const response = await fetch(`/api/kitchen/renders/${projectId}/${name}`, {
      method: 'DELETE',
    }).catch(() => null)
    if (response?.ok) setPictures(((await response.json()) as { renders: string[] }).renders)
    else setState('failed')
  }
  const whatsapp = (row: Row) => {
    const text = t('whatsappText', { n: book.company.name || t('appName'), u: row.url })
    return `https://wa.me/${whatsappNumber(options.customer.phone) ?? ''}?text=${encodeURIComponent(text)}`
  }
  const status = (row: Row) =>
    row.revoked
      ? t('revoked')
      : row.accepted
        ? t('acceptedBy', { n: row.accepted.name, d: formatDate(lang, new Date(row.accepted.at)) })
        : row.viewedAt
          ? t('viewed', { d: formatDate(lang, new Date(row.viewedAt)) })
          : t('notViewed')

  // The panoramas, in the order they were traced, become a film of the home.
  const panoramas = pictures.flatMap((name, i) =>
    rooms[i] == null ? [] : [{ src: `/api/kitchen/renders/${projectId}/${name}`, name: rooms[i]! }],
  )
  const makeFilm = async () => {
    setFilm(0)
    const made = await recordTour(panoramas, {
      credit: [book.company.name, book.company.phone].filter(Boolean).join(' · '),
      onProgress: (share) => setFilm(Math.round(share * 100)),
    }).catch((cause) => {
      console.error('[film]', cause)
      return null
    })
    if (!made) return setFilm('failed')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(made.blob)
    link.download = `tour-${projectId.slice(0, 8)}.${made.ext}`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
    setFilm(null)
  }

  return (
    <div className="flex flex-col gap-2.5" data-testid="proposals">
      <div className="text-muted-foreground text-xs">{t('picturesHint')}</div>
      {pictures.length > 0 && (
        <ul className="grid grid-cols-4 gap-1.5">
          {pictures.map((name) => (
            <li className="group relative" key={name}>
              <img
                alt={t('pictures')}
                className="aspect-video w-full rounded-md object-cover"
                loading="lazy"
                onLoad={(event) => {
                  const { naturalWidth, naturalHeight, parentElement } = event.currentTarget
                  if (isPanorama(naturalWidth, naturalHeight)) parentElement!.dataset.turn = '1'
                }}
                src={`/api/kitchen/renders/${projectId}/${name}`}
              />
              <span className="pointer-events-none absolute bottom-0.5 left-0.5 hidden rounded bg-black/70 px-1 text-[10px] text-white leading-4 group-data-[turn]:block">
                360°
              </span>
              <button
                aria-label={`${t('remove')}: ${t('pictures')}`}
                className="absolute top-0.5 right-0.5 rounded bg-black/70 px-1.5 text-white text-xs leading-5 focus-visible:outline-2 focus-visible:outline-white"
                onClick={() => void removePicture(name)}
                type="button"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {panoramas.length > 0 && (
        <div className="flex flex-col gap-1">
          <button
            className={BUTTON}
            data-film={typeof film === 'number' ? film : ''}
            data-testid="tour-film"
            disabled={typeof film === 'number'}
            onClick={() => void makeFilm()}
            type="button"
          >
            <Film className="h-3.5 w-3.5" />
            {typeof film === 'number'
              ? t('filmMaking', { n: film })
              : t('filmMake', { n: panoramas.length })}
          </button>
          <span className="text-muted-foreground text-xs" role="status">
            {t(film === 'failed' ? 'filmFailed' : 'filmHint')}
          </span>
        </div>
      )}
      <label className="flex flex-col gap-1">
        <span className="text-muted-foreground text-xs">{t('detail')}</span>
        <select
          className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onChange={(e) => setDetail(e.target.value as Proposal['detail'])}
          value={detail}
        >
          {(['total', 'groups', 'lines'] as const).map((value) => (
            <option key={value} value={value}>
              {t(`detail_${value}`)}
            </option>
          ))}
        </select>
      </label>
      {props.tiers.length > 0 && (
        <label className="flex items-center gap-2">
          <input
            checked={withTiers}
            className="h-4 w-4 accent-primary"
            onChange={(e) => setWithTiers(e.target.checked)}
            type="checkbox"
          />
          {t('proposalTiers')}
        </label>
      )}
      <button
        className="flex min-h-9 w-full items-center justify-center gap-2 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-sm disabled:opacity-50"
        data-testid="proposal-new"
        disabled={quote.hasErrors || state === 'busy'}
        onClick={() => void create()}
        type="button"
      >
        <Send className="h-4 w-4 shrink-0" /> {t('proposalNew')}
      </button>
      <p className="text-muted-foreground text-xs">{t('proposalHint')}</p>
      {state === 'failed' && (
        <p className="text-destructive text-xs" role="alert">
          {t('saveFailed')}
        </p>
      )}
      {rows?.map((row, index) => {
        const live = !row.revoked
        return (
          <article
            className={`flex flex-col gap-2 rounded-xl border border-border p-3 ${live ? '' : 'opacity-60'}`}
            key={row.version}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-medium">{t('version', { n: row.version })}</span>
              <span className="tabular-nums">{formatMoney(lang, row.total, row.currency)}</span>
            </div>
            <div
              className={`text-xs ${row.accepted ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}
            >
              {formatDate(lang, new Date(row.createdAt))}
              {row.createdBy && ` · ${row.createdBy}`} · {status(row)}
            </div>
            {live && (
              <div className="flex flex-wrap gap-1.5">
                {index === 0 && (
                  <a
                    className={BUTTON}
                    href={whatsapp(row)}
                    onClick={() => reportStep('sent')}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> {t('sendWhatsapp')}
                  </a>
                )}
                <button
                  className={BUTTON}
                  onClick={() =>
                    void navigator.clipboard.writeText(row.url).then(() => {
                      reportStep('sent')
                      setCopied(row.version)
                      setTimeout(() => setCopied(0), 2500)
                    })
                  }
                  type="button"
                >
                  <Copy className="h-3.5 w-3.5" />{' '}
                  {copied === row.version ? t('copied') : t('copyLink')}
                </button>
                {/* The hash keeps the shop's own look from being counted as the customer's. */}
                <a
                  aria-label={t('openPage')}
                  className={BUTTON}
                  href={`${row.url}#shop`}
                  rel="noreferrer"
                  target="_blank"
                  title={t('openPage')}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                {!row.accepted && (
                  <button
                    aria-label={t('revoke')}
                    className={BUTTON}
                    onClick={() => void call('PATCH', { revoke: row.version })}
                    title={t('revoke')}
                    type="button"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </article>
        )
      })}
    </div>
  )
}
