'use client'

import {
  DndContext,
  type DragEndEvent,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { formatMoney } from '@kitchen/quote/messages'
import { ORDER_STATUSES, type OrderStatus, type Payment } from '@kitchen/quote/price-book'
import { Banknote, GripVertical, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { FreshMark, useInbox } from './inbox'
import { useT } from './lang'
import { Payments } from './payments'

export type OrderCard = {
  id: string
  name: string
  customer: string
  phone: string
  updatedAt: string
  status: OrderStatus
  total: number
  paid: number
  currency: string
  due: string
  payments: Payment[]
  /** How far the buying of its materials has got; nothing while there are no purchase orders. */
  purchase?: { orders: number; arrived: number }
}

export function OrderBoard({ cards: initial, today }: { cards: OrderCard[]; today: string }) {
  const { lang, t } = useT()
  const [cards, setCards] = useState(initial)
  const [failed, setFailed] = useState(false)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  )

  const move = async (id: string, status: OrderStatus) => {
    const before = cards.find((card) => card.id === id)?.status
    if (!before || before === status) return
    setFailed(false)
    const put = (value: OrderStatus) =>
      setCards((all) => all.map((card) => (card.id === id ? { ...card, status: value } : card)))
    put(status)
    const response = await fetch(`/api/kitchen/options/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }).catch(() => null)
    if (!response?.ok) {
      put(before)
      setFailed(true)
    }
  }
  const [paying, setPaying] = useState<string | null>(null)
  const payingCard = cards.find((card) => card.id === paying)
  const pay = async (id: string, payments: Payment[]) => {
    const before = cards
    setFailed(false)
    const paid = payments.reduce((sum, payment) => sum + payment.amount, 0)
    setCards((all) => all.map((card) => (card.id === id ? { ...card, payments, paid } : card)))
    const response = await fetch(`/api/kitchen/options/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payments }),
    }).catch(() => null)
    if (!response?.ok) {
      setCards(before)
      setFailed(true)
    }
  }
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (over) void move(String(active.id), over.id as OrderStatus)
  }

  return (
    <>
      {failed && (
        <p className="mb-3 text-destructive text-sm" role="alert">
          {t('saveFailed')}
        </p>
      )}
      <DndContext id="orders" onDragEnd={onDragEnd} sensors={sensors}>
        <div className="flex snap-x gap-3 overflow-x-auto pb-4">
          {ORDER_STATUSES.map((status) => {
            const own = cards.filter((card) => card.status === status)
            const sums = new Map<string, number>()
            for (const card of own)
              sums.set(card.currency, (sums.get(card.currency) ?? 0) + card.total)
            return (
              <Column key={status} status={status}>
                <header className="mb-2 px-1">
                  <h2 className="flex justify-between font-medium text-sm">
                    <span>{t(`o_${status}`)}</span>
                    <span className="text-muted-foreground tabular-nums">{own.length}</span>
                  </h2>
                  <p className="text-muted-foreground text-xs tabular-nums">
                    {[...sums]
                      .filter(([, sum]) => sum > 0)
                      .map(([currency, sum]) => formatMoney(lang, sum, currency))
                      .join(' · ') || ' '}
                  </p>
                </header>
                <div className="flex flex-col gap-2">
                  {own.map((card) => (
                    <Card
                      card={card}
                      key={card.id}
                      onMove={move}
                      onPay={() => setPaying(card.id)}
                      today={today}
                    />
                  ))}
                </div>
              </Column>
            )
          })}
        </div>
      </DndContext>
      {payingCard && (
        <PayDialog
          card={payingCard}
          onChange={(payments) => void pay(payingCard.id, payments)}
          onClose={() => setPaying(null)}
          today={today}
        />
      )}
    </>
  )
}

function PayDialog({
  card,
  today,
  onChange,
  onClose,
}: {
  card: OrderCard
  today: string
  onChange: (payments: Payment[]) => void
  onClose: () => void
}) {
  const { t } = useT()
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return (
    <dialog
      className="dark m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-border bg-background p-5 text-foreground shadow-2xl backdrop:bg-black/60"
      onClose={onClose}
      ref={dialog}
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <h2 className="min-w-0 truncate font-semibold">{card.name}</h2>
        <button
          aria-label={t('close')}
          className="rounded-lg p-1.5 hover:bg-accent"
          onClick={() => dialog.current?.close()}
          type="button"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <Payments onChange={onChange} order={card} today={today} />
    </dialog>
  )
}

function Column({ status, children }: { status: OrderStatus; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <section
      className={`min-h-64 w-64 shrink-0 snap-start rounded-2xl border p-2.5 transition-colors ${isOver ? 'border-amber-400 bg-amber-400/10' : 'border-border/60 bg-background'}`}
      data-status={status}
      ref={setNodeRef}
    >
      {children}
    </section>
  )
}

function Card({
  card,
  onMove,
  onPay,
  today,
}: {
  card: OrderCard
  onMove: (id: string, status: OrderStatus) => void
  onPay: () => void
  today: string
}) {
  const { lang, t } = useT()
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: card.id })
  const open = card.status !== 'done' && card.status !== 'lost'
  const overdue = open && card.due !== '' && card.due < today
  const left = card.total - card.paid
  // A supplier did something to one of its orders that nobody here has opened yet.
  const fresh = useInbox().fresh.some((item) => item.project === card.id)
  return (
    <article
      className={`rounded-xl border border-border/60 bg-sidebar p-3 text-sm ${isDragging ? 'relative z-50 opacity-90 shadow-2xl' : ''}`}
      ref={setNodeRef}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
    >
      <div className="flex items-start gap-1.5">
        <button
          {...attributes}
          {...listeners}
          aria-label={t('moveHint')}
          className="-ml-1 cursor-grab touch-none rounded p-0.5 text-muted-foreground hover:bg-accent"
          type="button"
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <Link
          className="min-w-0 flex-1 truncate font-medium hover:underline"
          href={`/project/${card.id}`}
        >
          {card.name}
        </Link>
      </div>
      {(card.customer || card.phone) && (
        <p className="mt-1 truncate text-muted-foreground text-xs">
          {card.customer}{' '}
          {card.phone && <a href={`tel:${card.phone.replace(/[^\d+]/g, '')}`}>{card.phone}</a>}
        </p>
      )}
      {card.total > 0 && (
        <p className="mt-1.5 flex justify-between gap-2 text-xs tabular-nums">
          <span>{formatMoney(lang, card.total, card.currency)}</span>
          {open && card.paid > 0 && left > 0 && (
            <span className="text-muted-foreground">
              {t('left')}: {formatMoney(lang, left, card.currency)}
            </span>
          )}
        </p>
      )}
      {card.purchase && card.purchase.orders > 0 && (
        <Link
          className={`mt-1 flex items-center justify-between gap-2 text-xs hover:underline ${card.purchase.arrived === card.purchase.orders ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground'}`}
          data-testid="purchase-progress"
          href={`/project/${card.id}?at=purchases`}
        >
          {t('po_progress', { a: card.purchase.arrived, n: card.purchase.orders })}
          {fresh && <FreshMark />}
        </Link>
      )}
      {card.due && (
        <p
          className={`mt-1 text-xs ${overdue ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
        >
          {overdue ? t('overdue') : t('due')}: {card.due.split('-').reverse().join('.')}
        </p>
      )}
      <div className="mt-2 flex gap-1.5">
        <button
          aria-label={`${card.name}: ${t('payments')}`}
          className="flex h-7 shrink-0 items-center rounded-md border border-border px-2 hover:bg-accent"
          onClick={onPay}
          title={t('payments')}
          type="button"
        >
          <Banknote className="h-4 w-4" />
        </button>
        <select
          aria-label={`${card.name}: ${t('status')}`}
          className="h-7 w-full min-w-0 rounded-md border border-border bg-background px-1.5 text-xs"
          onChange={(event) => onMove(card.id, event.target.value as OrderStatus)}
          value={card.status}
        >
          {ORDER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {t(`o_${status}`)}
            </option>
          ))}
        </select>
      </div>
    </article>
  )
}
