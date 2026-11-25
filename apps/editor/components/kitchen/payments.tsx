'use client'

import { formatMoney } from '@kitchen/quote/messages'
import { PAYMENT_METHODS, type Payment } from '@kitchen/quote/price-book'
import { Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useT } from './lang'

const FIELD =
  'h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export type Paid = { paid: number; payments: Payment[]; total: number; currency: string }

/** Money received for an order. A sum noted before there was a list becomes its first line. */
export function Payments({
  order,
  today,
  onChange,
}: {
  order: Paid
  /** YYYY-MM-DD */
  today: string
  onChange: (payments: Payment[]) => void
}) {
  const { lang, t } = useT()
  const money = (value: number) => formatMoney(lang, value, order.currency)
  const list: Payment[] =
    order.payments.length === 0 && order.paid > 0
      ? [{ id: 'before', date: '', amount: order.paid, method: null, note: '' }]
      : order.payments
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>('kaspi')
  const [note, setNote] = useState('')
  const value = Number(amount.replace(/\s/g, '').replace(',', '.'))
  const ready = amount.trim() !== '' && Number.isFinite(value) && value > 0
  const left = order.total - order.paid
  const add = () => {
    if (!ready) return
    onChange([
      ...list,
      {
        id: Math.random().toString(36).slice(2, 12),
        date,
        amount: value,
        method,
        note: note.trim(),
      },
    ])
    setAmount('')
    setNote('')
  }
  return (
    <div className="flex flex-col gap-2.5 text-sm" data-testid="payments">
      {list.length > 0 && (
        <ul className="flex flex-col gap-1">
          {list.map((payment) => (
            <li className="flex items-center gap-2" key={payment.id}>
              <span className="min-w-0 flex-1">
                <span className="tabular-nums">{money(payment.amount)}</span>
                <span className="block truncate text-muted-foreground text-xs">
                  {[
                    payment.date.split('-').reverse().join('.'),
                    payment.method && t(`pay_${payment.method}`),
                    payment.note,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <button
                aria-label={`${t('remove')}: ${money(payment.amount)}`}
                className="rounded-lg p-2 text-muted-foreground hover:bg-accent hover:text-destructive"
                onClick={() => {
                  if (window.confirm(t('payRemove', { n: money(payment.amount) })))
                    onChange(list.filter((p) => p.id !== payment.id))
                }}
                type="button"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{t('paid')}</span>
        <span className="tabular-nums">{money(order.paid)}</span>
      </div>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{t('left')}</span>
        <span className="font-medium tabular-nums">{money(Math.max(0, left))}</span>
      </div>
      <form
        className="grid grid-cols-2 gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          add()
        }}
      >
        <input
          aria-label={t('payAmount')}
          className={FIELD}
          inputMode="decimal"
          onChange={(event) => setAmount(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
          placeholder={t('payAmount')}
          value={amount}
        />
        <input
          aria-label={t('date')}
          className={FIELD}
          onChange={(event) => setDate(event.target.value)}
          type="date"
          value={date}
        />
        <select
          aria-label={t('payMethod')}
          className={FIELD}
          onChange={(event) => setMethod(event.target.value as typeof method)}
          value={method}
        >
          {PAYMENT_METHODS.map((key) => (
            <option key={key} value={key}>
              {t(`pay_${key}`)}
            </option>
          ))}
        </select>
        <input
          aria-label={t('note')}
          className={FIELD}
          maxLength={200}
          onChange={(event) => setNote(event.target.value)}
          onKeyDown={(event) => event.stopPropagation()}
          placeholder={t('note')}
          value={note}
        />
        <button
          className="col-span-2 flex h-9 items-center justify-center gap-2 rounded-lg border border-border hover:bg-accent disabled:opacity-40"
          disabled={!ready}
          type="submit"
        >
          <Plus className="h-4 w-4" /> {t('payAdd')}
        </button>
      </form>
    </div>
  )
}
