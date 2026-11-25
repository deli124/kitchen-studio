'use client'

import {
  type BoardGroup,
  drillingDxf,
  drillPanels,
  type MessageKey,
  nestingDxf,
  partsCsv,
} from '@kitchen/quote'
import { Download, Printer, Tag } from 'lucide-react'
import type { KitchenProject } from '@/lib/kitchen-project'
import { download } from './download'
import { downloadExcel, quoteSheets } from './excel'
import { LangPicker, useT } from './lang'
import { useClientQuote } from './use-client-quote'

export function CutList({ project }: { project: KitchenProject }) {
  const { t } = useT()
  const { quote, error } = useClientQuote(project)
  if (error) return <p className="p-8 text-red-700">{error}</p>
  if (!quote) return <p className="p-8">{t('loading')}</p>
  const kind = (k: string) => t(`p_${k}` as MessageKey)
  const group = (g: BoardGroup) =>
    t(g === 'front' ? 'fronts' : g === 'back' ? 'hdf' : g === 'drawer' ? 'drawers' : 'g_boards')
  const header = [
    t('cabinet'),
    t('part'),
    t('group'),
    t('lengthMm'),
    t('widthMm'),
    t('thicknessMm'),
    t('qty'),
    t('edgeLong'),
    t('edgeShort'),
  ]
  const base = `kitchen-${project.id.slice(0, 8)}`
  const partById = new Map(quote.takeoff.parts.map((p) => [p.id, p]))

  return (
    <div className="ks-doc">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <button
          onClick={() =>
            download(
              `${base}-parts.csv`,
              'text/csv;charset=utf-8',
              partsCsv(quote, header, kind, group),
            )
          }
          type="button"
        >
          <Download size={16} /> {t('downloadCsv')}
        </button>
        <button
          onClick={() => download(`${base}-sheets.dxf`, 'application/dxf', nestingDxf(quote))}
          type="button"
        >
          <Download size={16} /> {t('downloadDxf')}
        </button>
        <button
          onClick={() =>
            download(
              `${base}-drilling.dxf`,
              'application/dxf',
              drillingDxf(drillPanels(quote.takeoff)),
            )
          }
          type="button"
        >
          <Download size={16} /> {t('drilling')}
        </button>
        <button
          onClick={() =>
            void downloadExcel(
              `${base}.xlsx`,
              quoteSheets(quote, {
                line: (key) => t(`l_${key}` as MessageKey),
                unit: (unit) => t(`u_${unit}` as MessageKey),
                group: (g) => t(`g_${g}` as MessageKey),
                kind,
                board: group,
                head: {
                  item: t('item'),
                  qty: t('qty'),
                  unit: t('group'),
                  amount: t('amount'),
                  total: t('total'),
                  discount: t('discount'),
                },
                parts: header,
                sheets: { quote: t('quote'), parts: t('part') },
              }),
            )
          }
          type="button"
        >
          <Download size={16} /> {t('downloadXlsx')}
        </button>
        <a href={`/labels/${project.id}`}>
          <Tag size={16} /> {t('labels')}
        </a>
        <button onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
      </div>
      <article className="ks-page">
        <header>
          <div>
            <h1>{t('cutList')}</h1>
            <div>{project.name}</div>
          </div>
        </header>
        <p className="ks-note">{t('checkBeforeCut')}</p>
        {quote.takeoff.doors.length > 0 && <p className="ks-note">{t('drillingNote')}</p>}
        {quote.warnings
          .filter((w) => w.code !== 'samplePrices')
          .map((w, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: static list
            <p className="ks-error" key={i}>
              {t(`w_${w.code}` as MessageKey, { d: w.detail })}
            </p>
          ))}
        <div className="ks-sheets">
          {quote.nests.flatMap(({ group: board, thickness, nest }) =>
            nest.sheets.map((sheet, index) => (
              <figure key={`${board}${thickness}-${index}`}>
                <figcaption>
                  {t(board === 'back' ? 'l_backSheet' : 'l_carcassSheet')} {thickness} {t('mm')} ·{' '}
                  {t('sheetN', { n: index + 1 })} ·{' '}
                  {t('used', { n: Math.round(sheet.yield * 100) })}
                </figcaption>
                <svg role="img" viewBox={`0 0 ${sheet.spec.width} ${sheet.spec.length}`}>
                  <title>{`${thickness} mm ${index + 1}`}</title>
                  <rect
                    fill="#f4efe6"
                    height={sheet.spec.length}
                    stroke="#444"
                    strokeWidth={6}
                    width={sheet.spec.width}
                  />
                  {sheet.placed.map((p, i) => {
                    const part = partById.get(p.partId)
                    const size = Math.max(16, Math.min(44, p.w / 9, p.h / 3))
                    const turn = p.w < 160 && p.h > p.w
                    const cx = p.x + p.w / 2
                    const cy = p.y + p.h / 2
                    return (
                      // biome-ignore lint/suspicious/noArrayIndexKey: static list
                      <g key={i}>
                        <rect
                          fill="#d9c7a3"
                          height={p.h}
                          stroke="#5b4a2f"
                          strokeWidth={3}
                          width={p.w}
                          x={p.x}
                          y={p.y}
                        />
                        <text
                          dominantBaseline="middle"
                          fill="#222"
                          fontSize={turn ? Math.max(16, Math.min(44, p.h / 9, p.w / 3)) : size}
                          textAnchor="middle"
                          transform={turn ? `rotate(-90 ${cx} ${cy})` : undefined}
                          x={cx}
                          y={cy}
                        >
                          {part ? `${p.label} ${part.length}×${part.width}` : p.label}
                        </text>
                      </g>
                    )
                  })}
                </svg>
              </figure>
            )),
          )}
        </div>
        <table className="ks-parts">
          <thead>
            <tr>
              {header.map((h, i) => (
                <th className={i > 2 ? 'ks-num' : undefined} key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {quote.takeoff.parts.map((p) => (
              <tr key={p.id}>
                <td>{p.moduleLabel}</td>
                <td>{kind(p.kind)}</td>
                <td>{group(p.group)}</td>
                {[p.length, p.width, p.thickness, p.qty, p.edgeLong, p.edgeShort].map((v, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: fixed columns
                  <td className="ks-num" key={i}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </article>
    </div>
  )
}
