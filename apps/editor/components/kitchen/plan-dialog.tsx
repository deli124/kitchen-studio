'use client'

import { darkThreshold, tracePlan } from '@kitchen/quote/plan-trace'
import { X } from 'lucide-react'
import { type PointerEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { type GrayPlan, planGray } from '@/lib/plan-image'
import { useT } from './lang'

const BUTTON =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-40'
const FIELD =
  'h-9 w-28 rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

type Point = { x: number; y: number }

export type PlanAnswer = {
  plan: GrayPlan
  metersPerPixel: number
  /** Both ends of the marked length, in pixels of `plan`. */
  mark: [Point, Point]
  length: number
  shade: number
  ceiling: number
  walls: boolean
}

/** Two clicks and a length give the picture its size; the walls found show over it at once. */
export function PlanDialog({
  source,
  onDone,
  onClose,
}: {
  source: Blob
  onDone: (answer: PlanAnswer) => Promise<void>
  onClose: () => void
}) {
  const { t } = useT()
  const [plan, setPlan] = useState<GrayPlan | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mark, setMark] = useState<Point[]>([])
  const [text, setText] = useState('')
  const [ceiling, setCeiling] = useState('2700')
  const [shade, setShade] = useState(0)
  const url = useMemo(() => URL.createObjectURL(source), [source])
  useEffect(() => () => URL.revokeObjectURL(url), [url])
  useEffect(() => {
    let live = true
    planGray(source)
      .then((gray) => live && setPlan(gray))
      .catch((error) => {
        console.error('[plan]', error)
        if (live) setFailed(true)
      })
    return () => {
      live = false
    }
  }, [source])

  const length = Number(text.replace(/\s/g, '').replace(',', '.')) / 1000
  const pixels =
    mark.length === 2 ? Math.hypot(mark[0]!.x - mark[1]!.x, mark[0]!.y - mark[1]!.y) : 0
  const metersPerPixel = pixels > 5 && length >= 0.1 && length <= 100 ? length / pixels : null
  const asked = useDeferredValue(metersPerPixel)
  const askedShade = useDeferredValue(shade)
  const walls = useMemo(() => {
    if (!plan || asked === null) return []
    const threshold = Math.min(235, Math.max(15, darkThreshold(plan.gray) + askedShade))
    return tracePlan(plan.gray, plan.width, plan.height, asked, threshold)
  }, [plan, asked, askedShade])

  const svg = useRef<SVGSVGElement>(null)
  const dragging = useRef<number | null>(null)
  const at = (event: PointerEvent): Point => {
    const box = svg.current!.getBoundingClientRect()
    return {
      x: ((event.clientX - box.left) / box.width) * plan!.width,
      y: ((event.clientY - box.top) / box.height) * plan!.height,
    }
  }
  const finish = async (withWalls: boolean) => {
    if (!plan || metersPerPixel === null) return
    setBusy(true)
    try {
      await onDone({
        plan,
        metersPerPixel,
        mark: [mark[0]!, mark[1]!],
        length,
        shade,
        ceiling: Math.min(4, Math.max(2.2, Number(ceiling) / 1000 || 2.7)),
        walls: withWalls,
      })
    } catch (error) {
      console.error('[plan]', error)
      setFailed(true)
      setBusy(false)
    }
  }
  const unit = plan ? Math.max(plan.width, plan.height) / 400 : 1
  const doors = walls.reduce((n, w) => n + w.openings.filter((o) => o.kind === 'door').length, 0)
  const windows = walls.reduce(
    (n, w) => n + w.openings.filter((o) => o.kind === 'window').length,
    0,
  )

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: keeps keys from the editor underneath
    <div
      aria-label={t('h_fromPlan')}
      aria-modal="true"
      className="dark fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-3 text-foreground"
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Escape') onClose()
      }}
      role="dialog"
    >
      <div className="flex max-h-full w-full max-w-5xl flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-background p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-semibold">{t('h_fromPlan')}</h2>
          <button aria-label={t('close')} className={BUTTON} onClick={onClose} type="button">
            <X className="h-4 w-4" />
          </button>
        </div>
        <p className="text-sm">
          {t(
            mark.length === 0
              ? 'h_markFirst'
              : mark.length === 1
                ? 'h_markSecond'
                : metersPerPixel === null
                  ? 'h_markLength'
                  : 'h_markCheck',
          )}
        </p>
        <div className="flex min-h-0 justify-center overflow-hidden rounded-xl bg-white">
          {plan ? (
            <svg
              aria-label={t('h_scaleHint')}
              className="max-h-[58vh] max-w-full cursor-crosshair touch-none select-none"
              data-testid="plan-picture"
              onPointerDown={(event) => {
                const point = at(event)
                const near = mark.findIndex(
                  (m) => Math.hypot(m.x - point.x, m.y - point.y) < unit * 8,
                )
                event.currentTarget.setPointerCapture(event.pointerId)
                if (near >= 0) dragging.current = near
                else if (mark.length < 2) {
                  dragging.current = mark.length
                  setMark([...mark, point])
                }
              }}
              onPointerMove={(event) => {
                const index = dragging.current
                if (index === null) return
                const point = at(event)
                setMark((all) => all.map((m, i) => (i === index ? point : m)))
              }}
              onPointerUp={() => {
                dragging.current = null
              }}
              ref={svg}
              role="img"
              style={{ aspectRatio: `${plan.width} / ${plan.height}` }}
              viewBox={`0 0 ${plan.width} ${plan.height}`}
            >
              <image
                height={plan.height}
                href={url}
                preserveAspectRatio="none"
                width={plan.width}
              />
              {asked !== null &&
                walls.map((wall, i) => {
                  const [x0, y0] = wall.start.map((v) => v / asked) as [number, number]
                  const [x1, y1] = wall.end.map((v) => v / asked) as [number, number]
                  const size = Math.hypot(x1 - x0, y1 - y0) || 1
                  const on = (along: number): [number, number] => [
                    x0 + ((x1 - x0) / size) * (along / asked),
                    y0 + ((y1 - y0) / size) * (along / asked),
                  ]
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: walls have no other identity
                    <g key={i}>
                      <line
                        stroke="#e5484d"
                        strokeOpacity={0.75}
                        strokeWidth={Math.max(unit, wall.thickness / asked)}
                        x1={x0}
                        x2={x1}
                        y1={y0}
                        y2={y1}
                      />
                      {wall.openings.map((opening) => {
                        const a = on(opening.at - opening.width / 2)
                        const b = on(opening.at + opening.width / 2)
                        return (
                          <line
                            key={opening.at}
                            stroke={opening.kind === 'door' ? '#f5a524' : '#3e93f5'}
                            strokeWidth={Math.max(unit, wall.thickness / asked)}
                            x1={a[0]}
                            x2={b[0]}
                            y1={a[1]}
                            y2={b[1]}
                          />
                        )
                      })}
                    </g>
                  )
                })}
              {mark.length === 2 && (
                <line
                  stroke="#0a7d3f"
                  strokeDasharray={`${unit * 3} ${unit * 2}`}
                  strokeWidth={unit * 1.2}
                  x1={mark[0]!.x}
                  x2={mark[1]!.x}
                  y1={mark[0]!.y}
                  y2={mark[1]!.y}
                />
              )}
              {mark.map((point, i) => (
                <circle
                  cx={point.x}
                  cy={point.y}
                  fill="#0a7d3f"
                  fillOpacity={0.35}
                  // biome-ignore lint/suspicious/noArrayIndexKey: first end, second end
                  key={i}
                  r={unit * 4}
                  stroke="#0a7d3f"
                  strokeWidth={unit}
                />
              ))}
            </svg>
          ) : (
            <p className="p-10 text-neutral-600 text-sm">
              {t(failed ? 'h_badPicture' : 'loading')}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3 text-sm">
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">
              {t('h_length')}, {t('mm')}
            </span>
            <input
              className={FIELD}
              data-testid="plan-length"
              disabled={mark.length < 2}
              inputMode="numeric"
              onChange={(event) => setText(event.target.value)}
              placeholder="3600"
              value={text}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">
              {t('ceiling')}, {t('mm')}
            </span>
            <input
              className={FIELD}
              inputMode="numeric"
              onChange={(event) => setCeiling(event.target.value)}
              value={ceiling}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">{t('h_shade')}</span>
            <input
              className="h-9 w-40 accent-primary"
              max={80}
              min={-80}
              onChange={(event) => setShade(Number(event.target.value))}
              step={10}
              type="range"
              value={shade}
            />
          </label>
          {mark.length > 0 && (
            <button className={BUTTON} onClick={() => setMark([])} type="button">
              {t('h_again')}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-muted-foreground text-sm" data-testid="plan-found" role="status">
            {metersPerPixel !== null &&
              (walls.length > 0
                ? t('h_found', { n: walls.length, doors, windows })
                : t('h_foundNone'))}
            {failed && plan && ` ${t('h_badPicture')}`}
          </span>
          <span className="flex gap-2">
            <button
              className={BUTTON}
              disabled={metersPerPixel === null || busy}
              onClick={() => void finish(false)}
              type="button"
            >
              {t('h_onlyPicture')}
            </button>
            <button
              className={`${BUTTON} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}
              disabled={metersPerPixel === null || walls.length === 0 || busy}
              onClick={() => void finish(true)}
              type="button"
            >
              {t(busy ? 'loading' : 'h_build')}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  )
}
