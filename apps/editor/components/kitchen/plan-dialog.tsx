'use client'

import { dimensionScale } from '@kitchen/quote/plan-dimensions'
import { readingTrouble } from '@kitchen/quote/plan-read'
import type { TracedWall } from '@kitchen/quote/plan-trace'
import { X } from 'lucide-react'
import { type PointerEvent, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  type GrayPlan,
  type PlanReading,
  type PrintedRoom,
  type PrintedWalls,
  pictureWalls,
  planGray,
  planPrint,
  printedWalls,
  wordless,
} from '@/lib/plan-image'
import type { PlanPrint } from '@/lib/plan-print'
import { useT } from './lang'

const BUTTON =
  'inline-flex min-h-9 items-center justify-center rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-40'
/** How long a sure reading waits before the walls are built, for the person to look and stop it. */
const AUTO_SECONDS = 3
const FIELD =
  'h-9 w-28 rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

type Point = { x: number; y: number }
const size = (wall: TracedWall) =>
  Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1])

export type PlanAnswer = {
  plan: GrayPlan
  metersPerPixel: number
  /** Both ends of the marked length, in pixels of `plan`. */
  mark: [Point, Point]
  length: number
  shade: number
  ceiling: number
  walls: boolean
  /** Walls the print says were missed, in the plan's own metres, and the rooms it names. */
  added: TracedWall[]
  rooms: PrintedRoom[]
}

/**
 * Gives the picture its size and shows the walls found over it at once. Where the rooms' names
 * and areas are printed on the plan and can be read, the areas give the size; two clicks and a
 * length give it otherwise, and are believed over the print when both are there.
 */
export function PlanDialog({
  source,
  onDone,
  onClose,
  onAnother,
}: {
  source: Blob
  onDone: (answer: PlanAnswer) => Promise<void>
  onClose: () => void
  /** Closes this and lets another picture or PDF be chosen. */
  onAnother?: () => void
}) {
  const { t } = useT()
  const [plan, setPlan] = useState<GrayPlan | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mark, setMark] = useState<Point[]>([])
  const [text, setText] = useState('')
  const [ceiling, setCeiling] = useState('2700')
  const [shade, setShade] = useState(0)
  /** What is printed on the plan; null while it is being read. */
  const [print, setPrint] = useState<PlanPrint['labels'] | null>(null)
  const [words, setWords] = useState<PlanReading['words']>([])
  /** The person did something here: nothing is built without their word then. */
  const [touched, setTouched] = useState(false)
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
    void planPrint(source).then((reading) => {
      if (!live) return
      setWords(reading.words)
      setPrint(reading.labels)
    })
    return () => {
      live = false
    }
  }, [source])

  const length = Number(text.replace(/\s/g, '').replace(',', '.')) / 1000
  const pixels =
    mark.length === 2 ? Math.hypot(mark[0]!.x - mark[1]!.x, mark[0]!.y - mark[1]!.y) : 0
  const metersPerPixel = pixels > 5 && length >= 0.1 && length <= 100 ? length / pixels : null
  // The lengths written on the dimension lines give the size when nobody marked one: better than
  // the printed areas, which only give it through the walls found around them.
  // Only where no rooms' areas are printed: a developer's catalogue picture is not always drawn
  // to the lengths written on it (a window's 1800 can be a tenth off), while its areas are right.
  const dimensions = useMemo(() => {
    if (!plan || words.length === 0) return null
    const printed = (print ?? []).filter((label) => label.kind !== 'outside').length
    return printed < 2 ? dimensionScale(words, plan.gray, plan.width, plan.height) : null
  }, [plan, words, print])
  // The walls are read with the words taken out; the dimension lines above need their words.
  const clean = useMemo(() => (plan ? wordless(plan, words) : null), [plan, words])
  const asked = useDeferredValue(metersPerPixel ?? dimensions?.metersPerPixel ?? null)
  const askedShade = useDeferredValue(shade)
  const askedPrint = useDeferredValue(print)
  const read = useMemo((): PrintedWalls | null => {
    if (!clean) return null
    const printed = askedPrint?.length ? printedWalls(clean, askedPrint, askedShade, asked) : null
    if (printed || asked === null) return printed
    return {
      metersPerPixel: asked,
      walls: pictureWalls(clean, asked, askedShade),
      added: [],
      rooms: [],
    }
  }, [clean, asked, askedShade, askedPrint])
  /** Nothing is built from a reading the answers have already moved on from. */
  const settled =
    asked === (metersPerPixel ?? dimensions?.metersPerPixel ?? null) &&
    askedShade === shade &&
    askedPrint === print
  const walls = read?.walls ?? []
  const scale = read?.metersPerPixel ?? 1
  // A reading that is plainly not the plan's walls is said so, and not built: never silently.
  const trouble = read === null ? null : readingTrouble(walls)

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
    if (!clean || !read || !settled || busy) return
    // With no length marked, the longest wall stands for it: its length is what was worked out.
    const longest = read.walls.reduce<TracedWall | null>(
      (best, wall) => (best && size(best) >= size(wall) ? best : wall),
      null,
    )
    const measured =
      metersPerPixel !== null
        ? { mark: [mark[0]!, mark[1]!] as [Point, Point], length }
        : longest && {
            mark: [longest.start, longest.end].map(([x, y]) => ({
              x: x / read.metersPerPixel,
              y: y / read.metersPerPixel,
            })) as [Point, Point],
            length: size(longest),
          }
    // No walls to go by (a picture that could not be read, traced by hand): the scale stands
    // for itself, across the picture's width.
    const sized = measured ?? {
      mark: [
        { x: 0, y: 0 },
        { x: clean.width, y: 0 },
      ] as [Point, Point],
      length: clean.width * read.metersPerPixel,
    }
    setBusy(true)
    try {
      await onDone({
        plan: clean,
        metersPerPixel: read.metersPerPixel,
        ...sized,
        shade,
        ceiling: Math.min(4, Math.max(2.2, Number(ceiling) / 1000 || 2.7)),
        walls: withWalls,
        added: read.added,
        rooms: read.rooms,
      })
    } catch (error) {
      console.error('[plan]', error)
      setFailed(true)
      setBusy(false)
    }
  }
  const unit = plan ? Math.max(plan.width, plan.height) / 400 : 1
  const byDimensions = read !== null && metersPerPixel === null && dimensions !== null
  const bySize = read !== null && metersPerPixel === null && !byDimensions
  // Sure of the size, from two dimension lines that agree or from the rooms printed, and walls
  // found: built on its own after a moment, unless the person steps in.
  const sure =
    read !== null &&
    metersPerPixel === null &&
    trouble === null &&
    walls.length >= 4 &&
    ((byDimensions && dimensions!.sure) || (bySize && read.rooms.length >= 2))
  const [countdown, setCountdown] = useState<number | null>(null)
  useEffect(() => {
    if (!sure || !settled || touched || busy) return setCountdown(null)
    setCountdown(AUTO_SECONDS)
    const tick = setInterval(() => setCountdown((n) => (n === null ? null : n - 1)), 1000)
    return () => clearInterval(tick)
  }, [sure, settled, touched, busy])
  // biome-ignore lint/correctness/useExhaustiveDependencies: fires once the count reaches nought
  useEffect(() => {
    if (countdown === 0) void finish(true)
  }, [countdown])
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
        <p className="text-sm" data-testid="plan-status">
          {byDimensions && mark.length === 0
            ? t('h_dimsSized', { n: dimensions!.lengths.length, l: dimensions!.lengths[0]! })
            : bySize && mark.length === 0
              ? t('h_printSized', { n: read.rooms.length })
              : t(
                  mark.length === 0
                    ? print === null
                      ? 'h_printReading'
                      : // Read, and nothing came of it: said, so the person knows why it is theirs to do.
                        print.length === 0
                        ? 'h_printNone'
                        : 'h_markFirst'
                    : mark.length === 1
                      ? 'h_markSecond'
                      : metersPerPixel === null
                        ? 'h_markLength'
                        : 'h_markCheck',
                )}
        </p>
        {trouble && settled && (
          <div
            className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm"
            data-testid="plan-trouble"
            data-trouble={trouble}
            role="alert"
          >
            <p>{t(trouble === 'few' ? 'h_readFew' : 'h_readTangled')}</p>
            <p className="text-muted-foreground">{t('h_readWays')}</p>
            <span className="flex flex-wrap gap-2">
              {onAnother && (
                <button className={BUTTON} onClick={onAnother} type="button">
                  {t('h_readAnother')}
                </button>
              )}
              <button
                className={BUTTON}
                data-testid="plan-by-hand"
                disabled={busy}
                onClick={() => void finish(false)}
                type="button"
              >
                {t('h_readByHand')}
              </button>
              <a className={BUTTON} data-testid="plan-layouts" href="/">
                {t('h_readLayout')}
              </a>
            </span>
          </div>
        )}
        {countdown !== null && countdown > 0 && (
          <p
            className="flex flex-wrap items-center gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm"
            data-testid="plan-auto"
            role="status"
          >
            {t('h_autoSoon', { s: countdown })}
            <button className={BUTTON} onClick={() => setTouched(true)} type="button">
              {t('h_autoStop')}
            </button>
          </p>
        )}
        <div className="flex min-h-0 justify-center overflow-hidden rounded-xl bg-white">
          {plan ? (
            <svg
              aria-label={t('h_scaleHint')}
              className="max-h-[58vh] max-w-full cursor-crosshair touch-none select-none"
              data-testid="plan-picture"
              onPointerDown={(event) => {
                setTouched(true)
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
              {read !== null &&
                walls.map((wall, i) => {
                  const [x0, y0] = wall.start.map((v) => v / scale) as [number, number]
                  const [x1, y1] = wall.end.map((v) => v / scale) as [number, number]
                  const long = Math.hypot(x1 - x0, y1 - y0) || 1
                  const on = (along: number): [number, number] => [
                    x0 + ((x1 - x0) / long) * (along / scale),
                    y0 + ((y1 - y0) / long) * (along / scale),
                  ]
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: walls have no other identity
                    <g key={i}>
                      <line
                        stroke="#e5484d"
                        strokeOpacity={0.75}
                        strokeWidth={Math.max(unit, wall.thickness / scale)}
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
                            strokeWidth={Math.max(unit, wall.thickness / scale)}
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
              {read?.added.map((wall, i) => (
                <line
                  data-testid="plan-added"
                  key={i}
                  stroke="#e5484d"
                  strokeDasharray={`${unit * 2.5} ${unit * 1.5}`}
                  strokeWidth={unit * 1.4}
                  x1={wall.start[0] / scale}
                  x2={wall.end[0] / scale}
                  y1={wall.start[1] / scale}
                  y2={wall.end[1] / scale}
                />
              ))}
              {read?.rooms.map((room, i) => (
                <text
                  fill="#0a7d3f"
                  fontSize={unit * 7}
                  fontWeight={600}
                  key={i}
                  paintOrder="stroke"
                  stroke="#fff"
                  strokeWidth={unit * 1.6}
                  textAnchor="middle"
                  x={room.at[0] / scale}
                  y={room.at[1] / scale - unit * 6}
                >
                  {room.use ? t(`room_${room.use}`) : '?'} {room.area}
                </text>
              ))}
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
              onChange={(event) => {
                setTouched(true)
                setText(event.target.value)
              }}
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
              onChange={(event) => {
                setTouched(true)
                setCeiling(event.target.value)
              }}
              value={ceiling}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs">{t('h_shade')}</span>
            <input
              className="h-9 w-40 accent-primary"
              max={80}
              min={-80}
              onChange={(event) => {
                setTouched(true)
                setShade(Number(event.target.value))
              }}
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
            {read !== null &&
              (walls.length > 0
                ? t('h_found', { n: walls.length, doors, windows })
                : t('h_foundNone'))}
            {read !== null &&
              read.added.length > 0 &&
              ` ${t('h_printAdded', { n: read.added.length })}`}
            {failed && plan && ` ${t('h_badPicture')}`}
          </span>
          <span className="flex gap-2">
            <button
              className={BUTTON}
              disabled={read === null || !settled || busy}
              onClick={() => void finish(false)}
              type="button"
            >
              {t('h_onlyPicture')}
            </button>
            <button
              className={`${BUTTON} border-primary bg-primary text-primary-foreground hover:bg-primary/90`}
              disabled={read === null || !settled || walls.length === 0 || trouble !== null || busy}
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
