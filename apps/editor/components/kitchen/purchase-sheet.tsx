'use client'

import { formatDate, formatMoney, formatQty, type MessageKey } from '@kitchen/quote/messages'
import type {
  PurchaseCategory,
  PurchaseLine,
  PurchaseState,
  PurchaseSupplier,
} from '@kitchen/quote/purchase'
import { Check, FileSpreadsheet, Printer } from 'lucide-react'
import { useState } from 'react'
import { downloadExcel } from './excel'
import { LangPicker, useT } from './lang'
import { purchaseSheet, type SheetRow } from './purchase-excel'

/**
 * An order as the shop's owner, its staff or the supplier sees it. Staff are given it without the
 * money columns, so they are not there to print.
 */
export type SheetOrder = {
  number: string
  category: PurchaseCategory
  supplier: PurchaseSupplier | null
  company: { name: string; phone: string; address: string }
  currency: string
  isSample: boolean
  lines: (Omit<PurchaseLine, 'unitCost' | 'cost'> & { unitCost?: number; cost?: number })[]
  total: number | null
  status: PurchaseState
  sentAt: string | null
  note: string
  createdAt: string
  history: {
    at: string
    side: 'shop' | 'supplier'
    from: PurchaseState | null
    to: PurchaseState
  }[]
  projectName?: string
  /** When the shop called it off by deleting the project. */
  cancelledAt?: string | null
}

type T = ReturnType<typeof useT>['t']
type Lang = ReturnType<typeof useT>['lang']

/** The day and the time in Kazakhstan, the same on the server and in the browser. */
export const dayAndTime = (lang: Lang, at: string) =>
  `${formatDate(lang, new Date(at))} ${new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Almaty',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(at))}`

export const lineItem = (t: T, line: SheetOrder['lines'][number]) =>
  t(`l_${line.key}` as MessageKey)
export function lineSpec(t: T, lang: Lang, line: SheetOrder['lines'][number]) {
  return [
    line.names?.[lang],
    line.thickness ? `${line.thickness} ${t('mm')}` : '',
    line.brand,
    line.rooms.join(', '),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function PurchaseSheet({
  order: first,
  token,
}: {
  order: SheetOrder
  /** On the supplier's page: the key of the link, to confirm the order with. */
  token?: string
}) {
  const { lang, t } = useT()
  const [order, setOrder] = useState(first)
  const prices = order.total !== null
  const money = (value: number) => formatMoney(lang, value, order.currency)
  const rows: SheetRow[] = order.lines.map((line) => ({
    item: lineItem(t, line),
    spec: lineSpec(t, lang, line),
    qty: line.qty,
    unit: t(`u_${line.unit}` as MessageKey),
    unitCost: line.unitCost ?? null,
    cost: line.cost ?? null,
  }))
  const title = `${t('po_sheetTitle')} ${order.number}`
  const excel = () =>
    void downloadExcel(
      `${order.number}.xlsx`,
      purchaseSheet(
        rows,
        {
          sheet: order.number,
          title: [title, order.supplier?.name, t(`po_cat_${order.category}` as MessageKey)]
            .filter(Boolean)
            .join(' · '),
          head: {
            item: t('item'),
            spec: t('po_spec'),
            qty: t('qty'),
            unit: t('po_unit'),
            unitCost: t('po_unitCost'),
            cost: t('amount'),
          },
          total: t('total'),
        },
        order.total,
      ),
    )
  return (
    <div className="ks-doc">
      <div className="ks-toolbar">
        <LangPicker className="ks-light" />
        <button onClick={() => window.print()} type="button">
          <Printer size={16} /> {t('printPdf')}
        </button>
        <button className="ks-light" data-testid="po-excel" onClick={excel} type="button">
          <FileSpreadsheet size={16} /> {t('po_excel')}
        </button>
        {!prices && <span>{t('po_noPrices')}</span>}
      </div>
      {order.status === 'cancelled' && (
        <p className="ks-po-cancelled" data-testid="po-cancelled" role="status">
          {t('po_cancelledNote', {
            d: order.cancelledAt ? dayAndTime(lang, order.cancelledAt) : '',
          })}
        </p>
      )}
      {/* Called off, there is nothing to answer: the banner above says it all. */}
      {token && order.status !== 'cancelled' && (
        <Answer order={order} setOrder={setOrder} token={token} />
      )}
      <article className="ks-page" data-status={order.status} data-testid="po-sheet">
        {order.isSample && <div className="ks-sample">{t('sampleMark')}</div>}
        <header>
          <div>
            <div className="ks-po-label">{t('po_buyer')}</div>
            <strong className="ks-company">{order.company.name || t('appName')}</strong>
            <div>{order.company.phone}</div>
            <div>{order.company.address}</div>
          </div>
          <div className="ks-right">
            <h1>{t('po_sheetTitle')}</h1>
            <div>
              {t('po_number')} <span data-testid="po-number">{order.number}</span>
            </div>
            <div>
              {t('date')}: {formatDate(lang, new Date(order.sentAt ?? order.createdAt))}
            </div>
            <div>
              {t('status')}:{' '}
              <b data-testid="po-status">{t(`po_st_${order.status}` as MessageKey)}</b>
            </div>
          </div>
        </header>
        <section className="ks-customer">
          <div className="ks-po-label">{t('po_supplier')}</div>
          <b>{order.supplier?.name ?? t('po_noSupplier')}</b>
          {order.supplier && (
            <div>{[order.supplier.phone, order.supplier.city].filter(Boolean).join(' · ')}</div>
          )}
          <div>
            {t(`po_cat_${order.category}` as MessageKey)}
            {order.projectName ? ` · ${order.projectName}` : ''}
          </div>
        </section>
        <table className="ks-po-table">
          <thead>
            <tr>
              <th>{t('item')}</th>
              <th className="ks-po-spec">{t('po_spec')}</th>
              <th className="ks-num">{t('qty')}</th>
              {prices && <th className="ks-num">{t('po_unitCost')}</th>}
              {prices && <th className="ks-num">{t('amount')}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr data-testid="po-line" key={`${row.item}-${index}`}>
                <td>
                  {row.item}
                  {row.spec && <small className="ks-po-inline">{row.spec}</small>}
                </td>
                <td className="ks-po-spec">{row.spec}</td>
                <td className="ks-num">
                  {formatQty(lang, row.qty)} {row.unit}
                </td>
                {prices && <td className="ks-num">{money(row.unitCost ?? 0)}</td>}
                {prices && <td className="ks-num">{money(row.cost ?? 0)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
        {prices && (
          <dl className="ks-totals">
            <div className="ks-grand">
              <dt>{t('total')}</dt>
              <dd data-testid="po-total">{money(order.total ?? 0)}</dd>
            </div>
          </dl>
        )}
        {order.note && (
          <p className="ks-note">
            {t('po_supplierNote')}: {order.note}
          </p>
        )}
        {order.history.length > 0 && (
          <section className="ks-schedule">
            <h2>{t('po_history')}</h2>
            <table>
              <tbody>
                {order.history.map((entry) => (
                  <tr key={`${entry.at}-${entry.to}`}>
                    <td>{formatDate(lang, new Date(entry.at))}</td>
                    <td>{t(entry.side === 'shop' ? 'po_side_shop' : 'po_side_supplier')}</td>
                    <td>{t(`po_st_${entry.to}` as MessageKey)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <footer>
          <span>{t('po_buyer')}: ______________________</span>
          <span>{t('po_supplier')}: ______________________</span>
        </footer>
      </article>
    </div>
  )
}

/** The supplier's answer: one button, and a line for when it will come. */
function Answer({
  order,
  setOrder,
  token,
}: {
  order: SheetOrder
  setOrder: (order: SheetOrder) => void
  token: string
}) {
  const { t } = useT()
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'busy' | 'failed' | 'done'>('idle')
  const confirm = async () => {
    setState('busy')
    const response = await fetch(`/api/po/${token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'confirm', note }),
    }).catch(() => null)
    if (!response?.ok) return setState('failed')
    setOrder(((await response.json()) as { order: SheetOrder }).order)
    setState('done')
  }
  return (
    <section className="ks-po-answer" data-testid="po-answer">
      {order.status === 'sent' && (
        <p>{t('po_forSupplier', { s: order.company.name || t('appName') })}</p>
      )}
      {order.status === 'sent' ? (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void confirm()
          }}
        >
          <label>
            {t('po_confirmNote')}
            <input maxLength={300} onChange={(event) => setNote(event.target.value)} value={note} />
          </label>
          <button data-testid="po-confirm" disabled={state === 'busy'} type="submit">
            <Check size={16} /> {t('po_confirm')}
          </button>
          {state === 'failed' && (
            <span className="ks-error" role="alert">
              {t('po_failed')}
            </span>
          )}
        </form>
      ) : (
        <p data-testid="po-answered">
          <b>{t(`po_st_${order.status}` as MessageKey)}</b>
          {state === 'done' ? ` · ${t('po_confirmedThanks')}` : ''}
        </p>
      )}
    </section>
  )
}
