'use client'

import {
  DEFAULT_TILING,
  type DrawModule,
  drawingsDxf,
  type Elevation,
  elevations,
  floorTilings,
  formatDate,
  middle,
  type Plan,
  plan,
  plumbingPlan,
  type SiteOptions,
  siteDxf,
  sitePlan,
  TILE_PATTERNS,
  TILE_STARTS,
  type TilingOptions,
  widthChain,
  wiringPlan,
} from '@kitchen/quote'
import { Download, Printer } from 'lucide-react'
import { type ReactNode, useMemo, useState } from 'react'
import type { KitchenProject } from '@/lib/kitchen-project'
import { download } from './download'
import { LangPicker, useT } from './lang'
import {
  CeilingPlan,
  ElectricLegend,
  ElectricPlan,
  PlumbingLegend,
  PlumbingPlan,
  SizePlan,
  TileLegend,
  TilePlan,
  WiringLegend,
  WiringPlan,
} from './site-drawings'
import { useClientQuote } from './use-client-quote'
import { useKitchenData } from './use-kitchen-data'

/** Grows with the drawing, so it is the same height on paper for a small and a large kitchen. */
export const textSize = (width: number) => Math.max(45, width / 62)

export function Dimension({
  from,
  to,
  at,
  size,
  vertical = false,
}: {
  from: number
  to: number
  at: number
  size: number
  vertical?: boolean
}) {
  const mid = (from + to) / 2
  const tick = size * 0.35
  const [x1, y1, x2, y2] = vertical ? [at, from, at, to] : [from, at, to, at]
  const label = String(Math.round(Math.abs(to - from)))
  // A narrow gap has no room for its number between the ticks.
  const font = Math.min(size, (Math.abs(to - from) / label.length) * 1.5)
  const [tx, ty] = vertical ? [at - size * 0.4, mid] : [mid, at - size * 0.4]
  return (
    <g className="kd-dim">
      <line x1={x1} x2={x2} y1={y1} y2={y2} />
      {[from, to].map((v, i) => {
        const [cx, cy] = vertical ? [at, v] : [v, at]
        // biome-ignore lint/suspicious/noArrayIndexKey: two ends
        return <line key={i} x1={cx - tick} x2={cx + tick} y1={cy + tick} y2={cy - tick} />
      })}
      <text
        fontSize={font}
        textAnchor="middle"
        transform={vertical ? `rotate(-90 ${tx} ${ty})` : undefined}
        x={tx}
        y={ty}
      >
        {label}
      </text>
    </g>
  )
}

/** Levels worth a number: floor, plinth, worktop, wall units. */
function levels(view: Elevation): number[] {
  const all = [
    0,
    ...view.modules.filter((m) => !m.appliance).flatMap((m) => [m.y, m.y + m.h]),
    ...view.extra.filter((r) => r.kind === 'worktop').flatMap((r) => [r.y + r.h]),
  ].sort((a, b) => a - b)
  return all.filter((v, i) => i === 0 || v - all[i - 1]! > 5)
}

function ElevationDrawing({ view, title }: { view: Elevation; title: string }) {
  const size = textSize(view.width)
  const pad = size * 5
  const up = (y: number) => view.height - y
  const upper = widthChain(view.modules, true, view.width)
  const lower = widthChain(view.modules, false, view.width)
  const heights = levels(view)
  return (
    <svg
      className="kd-svg"
      role="img"
      viewBox={`${-pad} ${-pad} ${view.width + pad * 1.6} ${view.height + pad * 2}`}
    >
      <title>{title}</title>
      <line className="kd-floor" x1={-size} x2={view.width + size} y1={up(0)} y2={up(0)} />
      {view.modules.map((m) => (
        <Cabinet key={m.label} module={m} size={size} up={up} />
      ))}
      {view.extra.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static list
        <rect
          className={`kd-${r.kind}`}
          height={r.h}
          key={i}
          width={r.w}
          x={r.x}
          y={up(r.y + r.h)}
        />
      ))}
      {upper.map((d) => (
        <Dimension at={-size * 1.4} from={d.from} key={`u${d.from}`} size={size} to={d.to} />
      ))}
      {lower.map((d) => (
        <Dimension at={up(0) + size * 2} from={d.from} key={`l${d.from}`} size={size} to={d.to} />
      ))}
      <Dimension at={up(0) + size * 4} from={0} size={size} to={view.width} />
      {heights.slice(1).map((v, i) => (
        <Dimension
          at={-size * 1.4}
          from={up(v)}
          key={v}
          size={size}
          to={up(heights[i]!)}
          vertical
        />
      ))}
      <Dimension at={-size * 3.4} from={up(view.height)} size={size} to={up(0)} vertical />
    </svg>
  )
}

function Cabinet({
  module: m,
  size,
  up,
}: {
  module: DrawModule
  size: number
  up: (y: number) => number
}) {
  return (
    <g>
      {m.rects.map((r, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static list
        <rect
          className={`kd-${r.kind}`}
          height={r.h}
          key={i}
          width={r.w}
          x={r.x}
          y={up(r.y + r.h)}
        />
      ))}
      {m.hinge.map((h, i) => {
        const hinge = h.side === 'left' ? h.x : h.x + h.w
        const open = h.side === 'left' ? h.x + h.w : h.x
        // The point of the dashed lines is where the hinges are.
        return (
          <polyline
            className="kd-swing"
            // biome-ignore lint/suspicious/noArrayIndexKey: static list
            key={i}
            points={`${open},${up(h.y + h.h)} ${hinge},${up(h.y + h.h / 2)} ${open},${up(h.y)}`}
          />
        )
      })}
      <text
        className="kd-label"
        dominantBaseline="middle"
        fontSize={Math.min(size * 1.1, m.w / 2.6)}
        textAnchor="middle"
        x={m.x + m.w / 2}
        y={up(m.y + m.h / 2)}
      >
        {m.label}
      </text>
    </g>
  )
}

function PlanDrawing({ floor, title }: { floor: Plan; title: string }) {
  const width = floor.max[0] - floor.min[0]
  const height = floor.max[1] - floor.min[1]
  const size = textSize(Math.max(width, height * 1.5))
  const pad = size * 4
  const shape = (points: [number, number][]) => points.map((p) => p.join(',')).join(' ')
  return (
    <svg
      className="kd-svg"
      role="img"
      viewBox={`${floor.min[0] - pad} ${floor.min[1] - pad} ${width + pad * 2} ${height + pad * 2}`}
    >
      <title>{title}</title>
      {floor.walls.map((wall, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static list
        <polygon className="kd-wall" key={i} points={shape(wall.corners)} />
      ))}
      {floor.openings.map((opening, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: static list
        <polygon className={`kd-${opening.kind}`} key={i} points={shape(opening.corners)} />
      ))}
      {floor.modules
        .filter((m) => !m.upper)
        .map((m) => {
          // Nearer the front, clear of the wall units drawn over the back.
          const [cx, cy] = middle(m.corners)
          const [fx, fy] = middle(m.front)
          const [x, y] = [cx + (fx - cx) * 0.45, cy + (fy - cy) * 0.45]
          return (
            <g key={m.label}>
              <polygon className="kd-carcass" points={shape(m.corners)} />
              <line
                className="kd-face"
                x1={m.front[0][0]}
                x2={m.front[1][0]}
                y1={m.front[0][1]}
                y2={m.front[1][1]}
              />
              <text
                className="kd-label"
                dominantBaseline="middle"
                fontSize={size}
                textAnchor="middle"
                x={x}
                y={y}
              >
                {m.label}
              </text>
            </g>
          )
        })}
      {floor.modules
        .filter((m) => m.upper)
        .map((m) => (
          <polygon className="kd-upper" key={m.label} points={shape(m.corners)} />
        ))}
      {floor.room && (
        <>
          <Dimension
            at={floor.min[1] - size}
            from={floor.room.min[0]}
            size={size}
            to={floor.room.max[0]}
          />
          <Dimension
            at={floor.min[0] - size}
            from={floor.room.min[1]}
            size={size}
            to={floor.room.max[1]}
            vertical
          />
        </>
      )}
    </svg>
  )
}

export function DrawingSheet({ project, today }: { project: KitchenProject; today: string }) {
  const { lang, t } = useT()
  const { quote, error } = useClientQuote(project)
  // The ceiling's settings are changed here, beside the drawing they change, and kept with the project.
  const saved = useKitchenData(project.id)
  const [site, setSite] = useState<SiteOptions>(project.options.site)
  const changeSite = (patch: Partial<SiteOptions>) => {
    const next = { ...site, ...patch }
    setSite(next)
    if (saved.options)
      saved.setOptions({ ...saved.options, site: { ...next, tile: next.tile ?? DEFAULT_TILING } })
  }
  const tile = site.tile ?? DEFAULT_TILING
  const changeTile = (patch: Partial<TilingOptions>) => changeSite({ tile: { ...tile, ...patch } })
  const drawn = useMemo(() => {
    if (!quote) return null
    const laidOut = sitePlan(project.graph, quote.takeoff, site)
    return {
      views: elevations(project.graph, quote.takeoff),
      floor: plan(project.graph, quote.takeoff),
      site: laidOut,
      tilings: floorTilings(laidOut, site.tile ?? DEFAULT_TILING, project.surfaces),
      wiring: wiringPlan(laidOut),
      plumbing: plumbingPlan(laidOut),
    }
  }, [project, quote, site])
  if (error) return <p className="p-8 text-red-700">{error}</p>
  if (!drawn) return <p className="p-8">{t('loading')}</p>
  const { views, floor } = drawn
  const { company } = project.book
  const pages: { title: string; drawing: ReactNode; below?: ReactNode }[] = [
    { title: t('planView'), drawing: <PlanDrawing floor={floor} title={t('planView')} /> },
    {
      title: t('sitePlanSizes'),
      drawing: <SizePlan site={drawn.site} title={t('sitePlanSizes')} />,
    },
    {
      title: `${t('siteCeiling')} · ${t('siteLight')}: ${drawn.site.lights}`,
      drawing: <CeilingPlan site={drawn.site} title={t('siteCeiling')} />,
    },
    {
      title: t('siteElectric'),
      drawing: <ElectricPlan site={drawn.site} title={t('siteElectric')} />,
      below: <ElectricLegend site={drawn.site} />,
    },
    ...(drawn.wiring.circuits.length > 0
      ? [
          {
            title: t('siteWiring'),
            drawing: <WiringPlan site={drawn.site} title={t('siteWiring')} wiring={drawn.wiring} />,
            below: <WiringLegend wiring={drawn.wiring} />,
          },
        ]
      : []),
    ...(drawn.plumbing.runs.length > 0
      ? [
          {
            title: t('siteWater'),
            drawing: (
              <PlumbingPlan plumbing={drawn.plumbing} site={drawn.site} title={t('siteWater')} />
            ),
            below: <PlumbingLegend plumbing={drawn.plumbing} />,
          },
        ]
      : []),
    ...(drawn.tilings.length > 0
      ? [
          {
            title: `${t('siteTiles')} · ${t(`tp_${tile.pattern}`)}, ${t(`ts_${tile.start}`)}`,
            drawing: <TilePlan site={drawn.site} tilings={drawn.tilings} title={t('siteTiles')} />,
            below: <TileLegend tilings={drawn.tilings} />,
          },
        ]
      : []),
    ...views.map((view) => {
      const title = [view.room, t('elevation', { n: view.name })].filter(Boolean).join(' · ')
      return { title, drawing: <ElevationDrawing title={title} view={view} /> }
    }),
  ]
  return (
    <div className="ks-doc ks-wide">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <button
          onClick={() =>
            download(
              `kitchen-${project.id.slice(0, 8)}-drawings.dxf`,
              'application/dxf',
              drawingsDxf(views, floor),
            )
          }
          type="button"
        >
          <Download size={16} /> DXF
        </button>
        <button
          onClick={() =>
            download(
              `kitchen-${project.id.slice(0, 8)}-site.dxf`,
              'application/dxf',
              siteDxf(drawn.site, drawn.tilings, drawn.wiring),
            )
          }
          type="button"
        >
          <Download size={16} /> {t('siteCad')}
        </button>
        <label className="kd-setting">
          {t('siteDrop')}
          <input
            max={600}
            min={0}
            onChange={(e) =>
              changeSite({ ceilingDrop: Math.min(600, Math.max(0, Number(e.target.value) || 0)) })
            }
            step={10}
            type="number"
            value={site.ceilingDrop}
          />
        </label>
        <label className="kd-setting">
          {t('siteSpacing')}
          <input
            max={3000}
            min={600}
            onChange={(e) => {
              const value = Number(e.target.value)
              if (value >= 600 && value <= 3000) changeSite({ lightSpacing: Math.round(value) })
            }}
            step={100}
            type="number"
            value={site.lightSpacing}
          />
        </label>
        <label className="kd-setting">
          <input
            checked={site.border}
            onChange={(e) => changeSite({ border: e.target.checked })}
            type="checkbox"
          />
          {t('siteBorder')}
        </label>
        {drawn.tilings.length > 0 && (
          <>
            <label className="kd-setting">
              {t('tilePattern')}
              <select
                data-testid="tile-pattern"
                onChange={(e) =>
                  changeTile({ pattern: e.target.value as TilingOptions['pattern'] })
                }
                value={tile.pattern}
              >
                {TILE_PATTERNS.map((pattern) => (
                  <option key={pattern} value={pattern}>
                    {t(`tp_${pattern}`)}
                  </option>
                ))}
              </select>
              <select
                data-testid="tile-start"
                onChange={(e) => changeTile({ start: e.target.value as TilingOptions['start'] })}
                value={tile.start}
              >
                {TILE_STARTS.map((start) => (
                  <option key={start} value={start}>
                    {t(`ts_${start}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="kd-setting" title={t('tileOwnSize')}>
              {t('tileSize')}
              {(['width', 'height'] as const).map((side) => (
                <input
                  data-testid={`tile-${side}`}
                  key={side}
                  max={3000}
                  min={50}
                  onChange={(e) => {
                    const value = Math.round(Number(e.target.value))
                    if (value >= 50 && value <= 3000) changeTile({ [side]: value })
                  }}
                  step={50}
                  type="number"
                  value={tile[side]}
                />
              ))}
            </label>
          </>
        )}
        <button onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
      </div>
      {pages.map(({ title, drawing, below }, index) => (
        <article className="kd-page" key={title}>
          <div className="kd-area">{drawing}</div>
          {below}
          <footer className="kd-stamp">
            <span>
              <b>{company.name || t('appName')}</b>
              {company.phone && <> · {company.phone}</>}
            </span>
            <span>
              {project.name}
              {project.options.customer.name && <> · {project.options.customer.name}</>}
            </span>
            <span>
              <b>{title}</b> · {index + 1}/{pages.length} · {formatDate(lang, new Date(today))}
            </span>
            <span className="kd-warn">
              {t(index >= 1 && index <= 3 ? 'siteNote' : 'drawingsNote')}
            </span>
          </footer>
        </article>
      ))}
    </div>
  )
}
