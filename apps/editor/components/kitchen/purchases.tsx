'use client'

import type { Quote } from '@kitchen/quote'
import { formatMoney, type MessageKey, translate } from '@kitchen/quote/messages'
import {
  movesFrom,
  type PurchaseCategory,
  type PurchaseProgress,
  type PurchaseState,
} from '@kitchen/quote/purchase'
import { Copy, Printer, RefreshCw, ShoppingCart } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { FreshMark, seeInbox, TellThem, useFreshOnArrival, useInbox } from './inbox'
import { useT } from './lang'
import { useMe } from './me'
import type { SheetOrder } from './purchase-sheet'

type Row = SheetOrder & { id: string; group: string; url: string | null }
type Supplier = { id: string; name: string; city: string; phone: string }
type Data = { orders: Row[]; progress: PurchaseProgress; suppliers: Supplier[] }

const BUTTON =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 text-xs font-medium transition-colors hover:bg-accent disabled:opacity-50'
const ACTION =
  'flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50'
const TONE: Record<PurchaseState, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  confirmed: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  arrived: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  cancelled: 'bg-destructive/15 text-destructive',
}
/** The words for each step an order can be taken to from where it stands. */
const MOVE_LABEL = (from: PurchaseState, to: PurchaseState): MessageKey =>
  to === 'sent'
    ? 'po_send'
    : to === 'draft'
      ? 'po_withdraw'
      : to === 'arrived'
        ? 'po_toArrived'
        : from === 'arrived'
          ? 'po_undoArrived'
          : 'po_confirm'

/** The shop's purchase orders for the open project, in the quote panel. */
export function Purchases({
  projectId,
  quote,
  flush,
}: {
  projectId: string
  quote: Quote
  flush: () => Promise<boolean>
}) {
  const { lang, t } = useT()
  const owner = useMe().role === 'owner'
  const [data, setData] = useState<Data | null>(null)
  const [state, setState] = useState<'idle' | 'busy'>('idle')
  const [problem, setProblem] = useState<MessageKey | null>(null)
  const [held, setHeld] = useState<PurchaseCategory[]>([])
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(async () => {
    const response = await fetch(`/api/kitchen/purchases/${projectId}`, {
      cache: 'no-store',
    }).catch(() => null)
    if (response?.ok) setData((await response.json()) as Data)
  }, [projectId])
  useEffect(() => {
    void load()
    // A supplier may confirm while the panel is open.
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [load])
  // What a supplier did to this project's orders is seen once the orders are on screen.
  const isFresh = useFreshOnArrival()
  const fresh = useInbox()
    .fresh.filter((item) => item.project === projectId)
    .map((item) => item.key)
    .join(' ')
  useEffect(() => {
    if (fresh) void load().then(() => seeInbox(fresh.split(' ')))
  }, [fresh, load])

  const call = async (body: object) => {
    setState('busy')
    setProblem(null)
    const response = await fetch(`/api/kitchen/purchases/${projectId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    setState('idle')
    if (!response?.ok) {
      const code = ((await response?.json().catch(() => null)) as { error?: string } | null)?.error
      setProblem(code === 'full' ? 'po_full' : code === 'empty' ? 'po_noLines' : 'po_failed')
      return null
    }
    const next = (await response.json()) as Data & { held?: PurchaseCategory[] }
    setData(next)
    return next
  }
  const make = async () => {
    await flush()
    // What the customer pays stays here: an order carries only what the shop pays.
    const lines = quote.lines.map(({ price: _price, ...line }) => line)
    const made = await call({ action: 'make', lines })
    setHeld(made?.held ?? [])
  }
  const copy = async (row: Row) => {
    if (!row.url) return
    await navigator.clipboard?.writeText(row.url).catch(() => {})
    setCopied(row.id)
    setTimeout(() => setCopied(null), 2500)
  }
  const ask = (key: MessageKey) => window.confirm(t(key))

  const orders = data?.orders ?? []
  const category = (c: PurchaseCategory) => t(`po_cat_${c}` as MessageKey)
  return (
    <div className="flex flex-col gap-2.5" data-testid="purchases">
      {data && data.progress.orders > 0 && (
        <div className="font-medium text-sm" data-testid="po-progress">
          {t('po_progress', { a: data.progress.arrived, n: data.progress.orders })}
        </div>
      )}
      {owner && (
        <>
          <p className="text-muted-foreground text-xs">{t('po_hint')}</p>
          <button
            className={ACTION}
            data-testid="po-make"
            disabled={quote.hasErrors || state === 'busy' || !data}
            onClick={() => void make()}
            title={orders.length > 0 ? t('po_remakeHint') : undefined}
            type="button"
          >
            <ShoppingCart className="h-4 w-4" />
            {orders.some((o) => o.status === 'draft') ? t('po_remake') : t('po_make')}
          </button>
          {quote.hasErrors && <p className="text-destructive text-xs">{t('po_blocked')}</p>}
        </>
      )}
      {held.length > 0 && (
        <p className="text-muted-foreground text-xs" role="status">
          {t('po_held', { n: held.map(category).join(', ') })}
        </p>
      )}
      {problem && (
        <p className="text-destructive text-xs" role="alert">
          {t(problem)}
        </p>
      )}
      {data && orders.length === 0 && (
        <p className="text-muted-foreground text-xs">{owner ? t('po_none') : t('po_staffNone')}</p>
      )}
      {orders.map((row) => {
        const moves = movesFrom(owner ? 'owner' : 'staff', row.status)
        return (
          <article
            className="flex flex-col gap-2 rounded-lg border border-border p-2.5"
            data-category={row.category}
            data-status={row.status}
            data-testid="po-order"
            key={row.id}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">{category(row.category)}</div>
                <div className="truncate text-muted-foreground text-xs">
                  {[
                    row.supplier?.name ?? t('po_noSupplier'),
                    t('po_lines', { n: row.lines.length }),
                    row.total !== null ? formatMoney(lang, row.total, row.currency) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <span className="flex shrink-0 items-center gap-1">
                {isFresh(`po:${row.id}`) && <FreshMark />}
                <span
                  className={`rounded-md px-1.5 py-0.5 text-[11px] ${TONE[row.status]}`}
                  data-testid="po-state"
                >
                  {t(`po_st_${row.status}` as MessageKey)}
                </span>
              </span>
            </div>
            {owner && row.status === 'draft' && data && data.suppliers.length > 0 && (
              <select
                aria-label={t('po_supplier')}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 text-xs"
                disabled={state === 'busy'}
                onChange={(event) =>
                  void call({
                    action: 'assign',
                    order: row.id,
                    supplier: event.target.value || null,
                  })
                }
                value={row.supplier?.id ?? ''}
              >
                <option value="">{t('po_pickNone')}</option>
                {data.suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {[supplier.name, supplier.city].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </select>
            )}
            {row.note && (
              <p className="text-xs">
                {t('po_supplierNote')}: {row.note}
              </p>
            )}
            <div className="flex flex-wrap gap-1.5">
              <a
                className={BUTTON}
                data-testid="po-print"
                href={`/purchase/${projectId}/${row.id}`}
                rel="noopener"
                target="_blank"
              >
                <Printer className="h-3.5 w-3.5" /> {t('po_print')}
              </a>
              {moves.map((to) => (
                <button
                  className={BUTTON}
                  data-move={to}
                  disabled={state === 'busy'}
                  key={to}
                  onClick={() => {
                    if (to === 'draft' && !ask('po_withdrawHint')) return
                    void call({ action: 'move', order: row.id, to })
                  }}
                  type="button"
                >
                  {t(MOVE_LABEL(row.status, to))}
                </button>
              ))}
              {owner && row.url && (
                <>
                  <button
                    className={BUTTON}
                    data-testid="po-copy"
                    data-url={row.url}
                    onClick={() => void copy(row)}
                    type="button"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied === row.id ? t('po_copied') : t('po_copy')}
                  </button>
                  {/* The supplier reads Russian whatever language the shop works in. */}
                  {row.status === 'sent' && (
                    <TellThem
                      className={BUTTON}
                      phone={row.supplier?.phone}
                      text={translate('ru', 'n_poSent', {
                        s: row.company.name || translate('ru', 'appName'),
                        n: row.number,
                        u: row.url,
                      })}
                    />
                  )}
                  <button
                    className={BUTTON}
                    disabled={state === 'busy'}
                    onClick={() =>
                      ask('po_relinkHint') && void call({ action: 'relink', order: row.id })
                    }
                    title={t('po_relinkHint')}
                    type="button"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> {t('po_relink')}
                  </button>
                </>
              )}
              {owner && row.status === 'draft' && (
                <button
                  className={BUTTON}
                  disabled={state === 'busy'}
                  onClick={() =>
                    ask('po_discard') && void call({ action: 'discard', order: row.id })
                  }
                  type="button"
                >
                  {t('po_discard')}
                </button>
              )}
            </div>
          </article>
        )
      })}
    </div>
  )
}
