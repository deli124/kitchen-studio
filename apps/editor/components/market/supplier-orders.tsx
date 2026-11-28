'use client'

import { formatDate, formatMoney, formatQty, type MessageKey } from '@kitchen/quote/messages'
import type { SupplierOrder } from '@kitchen/quote/purchase'
import { useCallback, useEffect, useState } from 'react'
import { PRIMARY_PILL } from '@/components/app-shell'
import { useT } from '../kitchen/lang'
import { dayAndTime, lineItem, lineSpec } from '../kitchen/purchase-sheet'
import { FIELD } from './join-form'

/** On a supplier's desk: what shops have ordered from it, and a button to take each order on. */
export function SupplierOrders() {
  const { lang, t } = useT()
  const [orders, setOrders] = useState<SupplierOrder[] | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [failed, setFailed] = useState(false)
  const load = useCallback(async () => {
    const response = await fetch('/api/market/me/purchases', { cache: 'no-store' }).catch(
      () => null,
    )
    if (response?.ok) setOrders(((await response.json()) as { orders: SupplierOrder[] }).orders)
  }, [])
  useEffect(() => {
    void load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])
  const confirm = async (id: string) => {
    const response = await fetch('/api/market/me/purchases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'confirm', order: id, note: notes[id] ?? '' }),
    }).catch(() => null)
    setFailed(!response?.ok)
    if (response?.ok) setOrders(((await response.json()) as { orders: SupplierOrder[] }).orders)
  }
  return (
    <section
      className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5"
      data-testid="supplier-orders"
    >
      <h2 className="font-semibold">{t('po_deskTitle')}</h2>
      {failed && (
        <p className="text-destructive text-sm" role="alert">
          {t('po_failed')}
        </p>
      )}
      {orders?.length === 0 && <p className="text-muted-foreground text-sm">{t('po_deskNone')}</p>}
      {orders?.map((order) => (
        <details
          className="rounded-xl border border-border/60 p-3 text-sm"
          data-number={order.number}
          data-status={order.status}
          key={order.id}
        >
          <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
            <span>
              <b>{order.company.name || t('appName')}</b> · {order.number}
              {order.sentAt ? ` · ${formatDate(lang, new Date(order.sentAt))}` : ''}
            </span>
            <span className="tabular-nums">
              {formatMoney(lang, order.total, order.currency)} ·{' '}
              {t(`po_st_${order.status}` as MessageKey)}
            </span>
          </summary>
          <p className="mt-2 text-muted-foreground text-xs">
            {[order.company.phone, order.company.address].filter(Boolean).join(' · ')}
          </p>
          <table className="mt-2 w-full text-left text-xs">
            <tbody>
              {order.lines.map((line, index) => (
                <tr className="border-border/40 border-b" key={`${line.key}-${index}`}>
                  <td className="py-1 pr-2">
                    {lineItem(t, line)}
                    <span className="block text-muted-foreground">{lineSpec(t, lang, line)}</span>
                  </td>
                  <td className="whitespace-nowrap py-1 pr-2 text-right tabular-nums">
                    {formatQty(lang, line.qty)} {t(`u_${line.unit}` as MessageKey)}
                  </td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">
                    {formatMoney(lang, line.cost, order.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {order.status === 'cancelled' && (
            <p className="mt-2 font-medium text-destructive text-sm" data-testid="po-cancelled">
              {t('po_cancelledNote', {
                d: order.cancelledAt ? dayAndTime(lang, order.cancelledAt) : '',
              })}
            </p>
          )}
          {order.note && (
            <p className="mt-2 text-xs">
              {t('po_supplierNote')}: {order.note}
            </p>
          )}
          {order.status === 'sent' && (
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <input
                aria-label={t('po_confirmNote')}
                className={`${FIELD} min-w-0 flex-1`}
                maxLength={300}
                onChange={(event) => setNotes({ ...notes, [order.id]: event.target.value })}
                placeholder={t('po_confirmNote')}
                value={notes[order.id] ?? ''}
              />
              <button
                className={PRIMARY_PILL}
                data-testid="supplier-confirm"
                onClick={() => void confirm(order.id)}
                type="button"
              >
                {t('po_confirm')}
              </button>
            </div>
          )}
        </details>
      ))}
    </section>
  )
}
