'use client'

import { compare, formatMoney, formatQty, type MessageKey } from '@kitchen/quote'
import { useState } from 'react'
import type { KitchenProject } from '@/lib/kitchen-project'
import { LangPicker, useT } from './lang'
import { useClientQuote } from './use-client-quote'
import { useKitchenData } from './use-kitchen-data'

const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}%`
/** Within 5 % is as good as a workshop counts; beyond 15 % something is set up wrong. */
const tone = (n: number) =>
  Math.abs(n) <= 5 ? '#1b7f4b' : Math.abs(n) <= 15 ? '#a06a00' : '#b3261e'

/** A finished kitchen's real numbers beside the estimate, so a shop can trust or correct its prices. */
export function CompareSheet({ project }: { project: KitchenProject }) {
  const { lang, t } = useT()
  const { quote, error } = useClientQuote(project)
  const { options, setOptions, failed } = useKitchenData(project.id)
  if (error) return <p className="p-8 text-red-700">{error}</p>
  if (!quote || !options) return <p className="p-8">{t(failed ? 'saveFailed' : 'loading')}</p>
  const money = (value: number) => formatMoney(lang, value, project.book.currency)
  const result = compare(quote, options.actual)
  const set = (key: string, value: number | null) => {
    const { [key]: _old, ...rest } = options.actual
    setOptions({ ...options, actual: value === null ? rest : { ...rest, [key]: value } })
  }
  return (
    <div className="ks-doc">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <span>{t('compareHint')}</span>
        {failed && <span className="ks-error">{t('saveFailed')}</span>}
      </div>
      <article className="ks-page">
        <h1>
          {t('compare')}: {project.name}
        </h1>
        <p className="ks-customer" data-testid="compare-result">
          {result.meanError === null
            ? t('compareEmpty')
            : t('compareMean', { n: result.filled, e: result.meanError.toFixed(1) })}
          {result.worst && (
            <>
              <br />
              {t('compareWorst', {
                item: t(`l_${result.worst.line.key}` as MessageKey),
                e: signed(result.worst.off!),
              })}
            </>
          )}
        </p>
        <table>
          <thead>
            <tr>
              <th>{t('item')}</th>
              <th className="ks-num">{t('compareOurs')}</th>
              <th className="ks-num">{t('compareReal')}</th>
              <th className="ks-num">{t('compareOff')}</th>
            </tr>
          </thead>
          <tbody>
            <tr className="ks-group">
              <td>{t('total')}</td>
              <td className="ks-num">{money(result.total.estimate)}</td>
              <td className="ks-num">
                <Actual
                  label={t('total')}
                  onChange={(value) => set('total', value)}
                  value={result.total.actual}
                />
              </td>
              <Off value={result.total.off} />
            </tr>
            {result.rows.map((row) => {
              const name = `${t(`l_${row.line.key}` as MessageKey)}${row.line.thickness ? ` ${row.line.thickness} ${t('mm')}` : ''}`
              return (
                <tr key={row.key}>
                  <td>{name}</td>
                  <td className="ks-num">
                    {formatQty(lang, row.estimate)} {t(`u_${row.line.unit}`)}
                  </td>
                  <td className="ks-num">
                    <Actual
                      label={name}
                      onChange={(value) => set(row.key, value)}
                      value={row.actual}
                    />
                  </td>
                  <Off value={row.off} />
                </tr>
              )
            })}
          </tbody>
        </table>
        <p className="ks-note">{t('compareAfter')}</p>
      </article>
    </div>
  )
}

function Off({ value }: { value: number | null }) {
  return (
    <td className="ks-num" style={value === null ? undefined : { color: tone(value) }}>
      {value === null ? '—' : signed(value)}
    </td>
  )
}

function Actual({
  label,
  value,
  onChange,
}: {
  label: string
  value: number | null
  onChange: (value: number | null) => void
}) {
  const [text, setText] = useState(value === null ? '' : String(value))
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      onChange={(event) => {
        setText(event.target.value)
        const clean = event.target.value.replace(/\s/g, '').replace(',', '.')
        if (clean === '') onChange(null)
        else if (Number.isFinite(Number(clean)) && Number(clean) >= 0) onChange(Number(clean))
      }}
      style={{
        width: 110,
        textAlign: 'right',
        border: '1px solid #cfc8ba',
        borderRadius: 6,
        padding: '3px 6px',
        background: '#fff',
        color: 'inherit',
      }}
      value={text}
    />
  )
}
