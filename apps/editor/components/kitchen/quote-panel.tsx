'use client'

import {
  formatMoney,
  formatQty,
  type MessageKey,
  ORDER_STATUSES,
  type ProjectOptions,
  type Quote,
  roomShares,
  tierOf,
  tierQuotes,
} from '@kitchen/quote'
import { showSidebarPanel, useEditor } from '@pascal-app/editor'
import {
  Building2,
  ChevronDown,
  FileSignature,
  FileText,
  Image as ImageIcon,
  Ruler,
  Scale,
  Scissors,
  Smartphone,
  Tags,
} from 'lucide-react'
import { useParams } from 'next/navigation'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { ArDialog } from './ar-dialog'
import { BudgetBox } from './budget-box'
import { FinishPicker } from './finish-picker'
import { useT } from './lang'
import { useLiveQuote } from './live-quote'
import { useMe } from './me'
import { Payments } from './payments'
import { Proposals } from './proposals'
import { Purchases } from './purchases'
import { RenderDialog } from './render-dialog'

const FIELD =
  'h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const ACTION =
  'flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50'

export function QuotePanel() {
  const { id } = useParams<{ id: string }>()
  const { lang, t } = useT()
  const owner = useMe().role === 'owner'
  const {
    hiddenFinishes,
    book,
    options,
    setOptions,
    setOrder,
    flush,
    failed,
    nodes,
    surfaces,
    quote,
    error,
  } = useLiveQuote()
  const [rendering, setRendering] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const shares = useMemo(() => {
    if (!book || !options || !quote) return []
    try {
      return roomShares({ nodes }, quote, book, options)
    } catch (cause) {
      console.error('[rooms]', cause)
      return []
    }
  }, [nodes, book, options, quote])

  const tiers = useMemo(() => {
    if (!book || !options || !quote) return []
    try {
      const list = tierQuotes({ nodes }, book, options, quote, surfaces)
      // A price list with one front and one worktop has nothing to compare.
      return list[0]!.quote.total === list[2]!.quote.total ? [] : list
    } catch (cause) {
      console.error('[tiers]', cause)
      return []
    }
  }, [nodes, book, options, quote, surfaces])

  if (error)
    return (
      <p className="p-4 text-destructive text-sm" role="alert">
        {error}
      </p>
    )
  if (!book || !options || !quote)
    return (
      <p className="p-4 text-muted-foreground text-sm">{failed ? t('saveFailed') : t('loading')}</p>
    )

  const money = (value: number) => formatMoney(lang, value, book.currency)
  const patch = (value: Partial<ProjectOptions>) => setOptions({ ...options, ...value })
  const open = async (path: string) => {
    // Opened before the await so the browser still counts it as the user's click.
    const tab = window.open('about:blank', '_blank')
    await flush()
    if (path.startsWith('/quote/')) await setOrder({ total: quote.total, currency: book.currency })
    if (tab) tab.location.href = path
    else window.location.href = path
  }
  const groups = ['boards', 'fronts', 'worktop', 'hardware', 'services', 'works'] as const
  const materialName = (line: Quote['lines'][number]) => {
    if (line.name) return line.name
    if (line.thickness) return `${line.thickness} ${t('mm')}`
    const list = line.key === 'worktop' ? book.worktops : book.fronts
    return line.materialId ? list.find((m) => m.id === line.materialId)?.names[lang] : undefined
  }

  const paid = options.order.paid
  const ownRooms = Object.values(options.rooms).filter((r) => r.frontId || r.worktopId).length
  return (
    <div
      className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sm"
      data-surface="quote-panel"
    >
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-background p-4">
        <div>
          <div className="text-muted-foreground text-xs">{t('total')}</div>
          <div className="font-semibold text-2xl tabular-nums" data-testid="quote-total">
            {money(quote.total)}
          </div>
          {quote.vat > 0 && (
            <div className="text-muted-foreground text-xs">
              {t('vatIncluded', { n: book.vatPercent })}: {money(quote.vat)}
            </div>
          )}
        </div>
        <BudgetBox />
        <button
          className={`${ACTION} border-transparent bg-primary text-primary-foreground hover:bg-primary/90`}
          disabled={quote.hasErrors}
          onClick={() => void open(`/quote/${id}`)}
          type="button"
        >
          <FileText className="h-4 w-4" /> {t('printQuote')}
        </button>
      </div>

      {tiers.length > 0 && (
        <section className="flex flex-col gap-2" data-testid="tiers">
          <h3 className="font-medium text-muted-foreground text-xs">{t('tiers')}</h3>
          <div className="grid grid-cols-3 gap-1.5">
            {tiers.map(({ tier, quote: own }) => {
              const chosen = tierOf(book, options) === tier.id
              return (
                <button
                  aria-pressed={chosen}
                  className={`flex min-w-0 flex-col rounded-lg border px-2 py-1.5 text-left transition-colors hover:bg-accent ${
                    chosen ? 'border-primary bg-primary/15' : 'border-border'
                  }`}
                  key={tier.id}
                  onClick={() =>
                    patch({
                      frontId: tier.frontId,
                      worktopId: tier.worktopId,
                      drawerSystem: tier.drawerSystem,
                      // A tier is the whole home in one set of materials.
                      rooms: {},
                    })
                  }
                  title={[
                    book.fronts.find((f) => f.id === tier.frontId)?.names[lang],
                    book.worktops.find((w) => w.id === tier.worktopId)?.names[lang],
                    t(tier.drawerSystem === 'metal' ? 'drawerMetal' : 'drawerBox'),
                  ].join(' · ')}
                  type="button"
                >
                  <span className="truncate text-xs">{t(`tier_${tier.id}`)}</span>
                  <span className="truncate font-medium text-[13px] tabular-nums">
                    {money(own.total)}
                  </span>
                </button>
              )
            })}
          </div>
          <button
            className="self-start text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
            disabled={quote.hasErrors}
            onClick={() => void open(`/quote/${id}?tiers=1`)}
            type="button"
          >
            {t('tiersSheet')}
          </button>
        </section>
      )}

      {quote.warnings.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {quote.warnings.map((warning, i) => (
            <li
              className={`rounded-lg px-3 py-2 text-xs ${
                ['oversize', 'noSheetPrice', 'unknownMesh', 'empty'].includes(warning.code)
                  ? 'bg-destructive/15 text-destructive'
                  : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
              }`}
              // biome-ignore lint/suspicious/noArrayIndexKey: warnings repeat and are rebuilt together
              key={i}
            >
              {t(`w_${warning.code}` as MessageKey, { d: warning.detail })}
            </li>
          ))}
        </ul>
      )}

      <Fold id="price" open title={t('q_secPrice')}>
        {shares.length > 0 && (
          <Section title={t('byRooms')}>
            <ul className="flex flex-col gap-1.5" data-testid="rooms">
              {shares.map((room) => (
                <li className="flex items-baseline justify-between gap-3" key={room.name}>
                  <span className="min-w-0">
                    {room.name}
                    <span className="block text-muted-foreground text-xs">
                      {t('roomCabinets', { n: room.cabinets })}
                    </span>
                  </span>
                  <span className="shrink-0 tabular-nums">{money(room.total)}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title={t('finishes')}>
          <FinishPicker hidden={hiddenFinishes} nodes={nodes} />
        </Section>

        <Section title={t('materials')}>
          <Field label={t('fronts')}>
            <select
              className={FIELD}
              onChange={(e) => patch({ frontId: e.target.value })}
              value={options.frontId ?? book.fronts[0]!.id}
            >
              {book.fronts.map((front) => (
                <option key={front.id} value={front.id}>
                  {front.names[lang]}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('worktop')}>
            <select
              className={FIELD}
              onChange={(e) => patch({ worktopId: e.target.value })}
              value={options.worktopId ?? book.worktops[0]!.id}
            >
              {book.worktops.map((worktop) => (
                <option key={worktop.id} value={worktop.id}>
                  {worktop.names[lang]}
                </option>
              ))}
            </select>
          </Field>
          {quote.rooms.length > 0 && (
            <details data-testid="room-materials">
              <summary className="cursor-pointer text-muted-foreground text-xs">
                {t('roomMaterials')}
                {ownRooms > 0 && ` · ${ownRooms}`}
              </summary>
              <div className="mt-2 flex flex-col gap-3">
                {quote.rooms.map((room) => {
                  const own = options.rooms[room.id] ?? {}
                  const choose = (value: {
                    frontId?: string | null
                    worktopId?: string | null
                  }) => {
                    const next = { ...own, ...value }
                    const { [room.id]: _old, ...others } = options.rooms
                    patch({
                      rooms:
                        next.frontId || next.worktopId ? { ...others, [room.id]: next } : others,
                    })
                  }
                  return (
                    <fieldset className="flex flex-col gap-1.5" data-room={room.name} key={room.id}>
                      <legend className="mb-1 text-xs">{room.name}</legend>
                      {room.fronts && (
                        <select
                          aria-label={`${room.name}: ${t('fronts')}`}
                          className={FIELD}
                          onChange={(e) => choose({ frontId: e.target.value || null })}
                          value={own.frontId ?? ''}
                        >
                          <option value="">
                            {t('fronts')}: {t('asProject')}
                          </option>
                          {book.fronts.map((front) => (
                            <option key={front.id} value={front.id}>
                              {front.names[lang]}
                            </option>
                          ))}
                        </select>
                      )}
                      {room.worktop && (
                        <select
                          aria-label={`${room.name}: ${t('worktop')}`}
                          className={FIELD}
                          onChange={(e) => choose({ worktopId: e.target.value || null })}
                          value={own.worktopId ?? ''}
                        >
                          <option value="">
                            {t('worktop')}: {t('asProject')}
                          </option>
                          {book.worktops.map((worktop) => (
                            <option key={worktop.id} value={worktop.id}>
                              {worktop.names[lang]}
                            </option>
                          ))}
                        </select>
                      )}
                    </fieldset>
                  )
                })}
              </div>
            </details>
          )}
          <Field label={t('drawers')}>
            <select
              className={FIELD}
              onChange={(e) =>
                patch({ drawerSystem: e.target.value as ProjectOptions['drawerSystem'] })
              }
              value={options.drawerSystem}
            >
              <option value="box">{t('drawerBox')}</option>
              <option value="metal">{t('drawerMetal')}</option>
            </select>
          </Field>
          <div className="flex flex-wrap gap-4">
            <Check
              checked={options.install}
              label={t('install')}
              onChange={(install) => patch({ install })}
            />
            <Check
              checked={options.delivery}
              label={t('delivery')}
              onChange={(delivery) => patch({ delivery })}
            />
            <Check
              checked={options.works.enabled}
              label={t('worksOn')}
              onChange={(enabled) => patch({ works: { enabled } })}
            />
          </div>
          <Field label={`${t('discount')}, %`}>
            <input
              className={FIELD}
              inputMode="decimal"
              max={100}
              min={0}
              onChange={(e) => {
                const value = Number(e.target.value)
                if (Number.isFinite(value))
                  patch({ discountPercent: Math.min(100, Math.max(0, value)) })
              }}
              onKeyDown={(e) => e.stopPropagation()}
              type="number"
              value={options.discountPercent}
            />
          </Field>
        </Section>

        {groups.map((group) => {
          const lines = quote.lines.filter((line) => line.group === group)
          if (lines.length === 0) return null
          return (
            <Section key={group} title={t(`g_${group}`)}>
              <ul className="flex flex-col gap-1.5">
                {lines.map((line) => (
                  <li className="flex items-baseline justify-between gap-3" key={line.id}>
                    <span className="min-w-0">
                      {t(`l_${line.key}` as MessageKey)}
                      <span className="block text-muted-foreground text-xs">
                        {[
                          materialName(line),
                          line.rooms?.join(', '),
                          book.brands[line.key],
                          `${formatQty(lang, line.qty)} ${t(`u_${line.unit}`)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums">{money(line.price)}</span>
                  </li>
                ))}
              </ul>
            </Section>
          )
        })}

        {owner && (
          <Section title={t('shopOnly')}>
            <Row label={t('subtotal')} value={money(quote.subtotal)} />
            {quote.discount > 0 && <Row label={t('discount')} value={money(-quote.discount)} />}
            <Row label={t('costPrice')} value={money(quote.cost)} />
            <Row label={t('profit')} value={money(quote.total - quote.vat - quote.cost)} />
          </Section>
        )}
      </Fold>

      <Fold id="docs" title={t('q_secDocs')}>
        <div className="grid grid-cols-2 gap-2">
          <button className={ACTION} onClick={() => void open(`/contract/${id}`)} type="button">
            <FileSignature className="h-4 w-4 shrink-0" /> {t('contract')}
          </button>
          <button className={ACTION} onClick={() => void open(`/cutlist/${id}`)} type="button">
            <Scissors className="h-4 w-4 shrink-0" /> {t('cutList')}
          </button>
          <button className={ACTION} onClick={() => void open(`/drawings/${id}`)} type="button">
            <Ruler className="h-4 w-4 shrink-0" /> {t('drawings')}
          </button>
          <button className={ACTION} onClick={() => setRendering(true)} type="button">
            <ImageIcon className="h-4 w-4 shrink-0" /> {t('render')}
          </button>
        </div>
        <button className={ACTION} onClick={() => setSharing(true)} type="button">
          <Smartphone className="h-4 w-4" /> {t('ar')}
        </button>
        <button
          className={ACTION}
          data-testid="export-ifc"
          onClick={() => void useEditor.getState().modelExport?.('ifc')}
          title={t('bimHint')}
          type="button"
        >
          <Building2 className="h-4 w-4" /> {t('bimExport')}
        </button>
        <button className={ACTION} onClick={() => void open(`/compare/${id}`)} type="button">
          <Scale className="h-4 w-4" /> {t('compare')}
        </button>
        {owner && (
          <button className={ACTION} onClick={() => void open('/prices')} type="button">
            <Tags className="h-4 w-4" /> {t('prices')}
          </button>
        )}
      </Fold>

      <Fold
        id="customer"
        note={[options.customer.name, t(`o_${options.order.status}`), paid > 0 ? money(paid) : '']
          .filter(Boolean)
          .join(' · ')}
        title={t('q_secCustomer')}
      >
        <Section title={t('customer')}>
          {(['name', 'phone', 'address'] as const).map((key) => (
            <Field key={key} label={t(key === 'name' ? 'customerName' : key)}>
              <input
                autoComplete="off"
                className={FIELD}
                maxLength={key === 'phone' ? 60 : key === 'name' ? 120 : 200}
                onChange={(e) =>
                  patch({ customer: { ...options.customer, [key]: e.target.value } })
                }
                onKeyDown={(e) => e.stopPropagation()}
                value={options.customer[key]}
              />
            </Field>
          ))}
          <Field label={t('note')}>
            <textarea
              className={`${FIELD} h-20 resize-none py-2`}
              maxLength={1000}
              onChange={(e) => patch({ note: e.target.value })}
              onKeyDown={(e) => e.stopPropagation()}
              value={options.note}
            />
          </Field>
        </Section>

        <Section title={t('proposals')}>
          <Proposals
            book={book}
            flush={flush}
            graph={{ nodes }}
            onSent={(order) => void setOrder(order)}
            options={options}
            projectId={id}
            quote={quote}
            tiers={tiers}
          />
        </Section>

        <Section title={t('orders')}>
          <Field label={t('status')}>
            <select
              className={FIELD}
              onChange={(e) =>
                void setOrder({ status: e.target.value as ProjectOptions['order']['status'] })
              }
              value={options.order.status}
            >
              {ORDER_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {t(`o_${status}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('due')}>
            <input
              className={FIELD}
              onChange={(e) => void setOrder({ due: e.target.value })}
              type="date"
              value={options.order.due}
            />
          </Field>
          <Payments
            onChange={(payments) =>
              void setOrder({ payments, total: quote.total, currency: book.currency })
            }
            order={{ ...options.order, total: quote.total, currency: book.currency }}
            today={today}
          />
        </Section>

        <Section title={t('po_title')}>
          <Purchases flush={flush} projectId={id} quote={quote} />
        </Section>
      </Fold>

      {failed && (
        <p className="text-destructive text-xs" role="alert">
          {t('saveFailed')}
        </p>
      )}
      {sharing && <ArDialog onClose={() => setSharing(false)} projectId={id} />}
      {rendering && <RenderDialog onClose={() => setRendering(false)} projectId={id} />}
    </div>
  )
}

const FOLDS_KEY = 'ks-quote-folds'
const OPEN_FOLD = 'ks-open-fold'

/**
 * The quote panel opened at one place in it, from elsewhere (the top bar): the part that holds it
 * unfolded, and `target` brought into view and given the focus, so the next click is plain.
 */
export function openQuoteAt(fold: string, target: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}') as Record<string, boolean>
    localStorage.setItem(FOLDS_KEY, JSON.stringify({ ...saved, [fold]: true }))
  } catch {}
  showSidebarPanel('quote')
  window.dispatchEvent(new CustomEvent(OPEN_FOLD, { detail: fold }))
  // The panel may only now be mounting.
  let tries = 0
  const look = () => {
    const found = document.querySelector<HTMLElement>(target)
    if (found) {
      found.scrollIntoView({ block: 'center', behavior: 'smooth' })
      found.focus({ preventScroll: true })
    } else if (++tries < 30) setTimeout(look, 100)
  }
  setTimeout(look, 50)
}

/** One of the panel's three parts. Each computer remembers which ones it keeps open. */
function Fold({
  id,
  title,
  note,
  open: openAtFirst = false,
  children,
}: {
  id: string
  title: string
  /** Shown beside the title while closed, so the part still says where things stand. */
  note?: string
  open?: boolean
  children: ReactNode
}) {
  const [open, setOpen] = useState(openAtFirst)
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}') as Record<string, boolean>
      if (typeof saved[id] === 'boolean') setOpen(saved[id])
    } catch {}
    const asked = (event: Event) => (event as CustomEvent<string>).detail === id && setOpen(true)
    window.addEventListener(OPEN_FOLD, asked)
    return () => window.removeEventListener(OPEN_FOLD, asked)
  }, [id])
  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      const saved = JSON.parse(localStorage.getItem(FOLDS_KEY) ?? '{}') as Record<string, boolean>
      localStorage.setItem(FOLDS_KEY, JSON.stringify({ ...saved, [id]: next }))
    } catch {}
  }
  return (
    <section className="rounded-xl border border-border" data-fold={id}>
      <button
        aria-expanded={open}
        className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 py-2 text-left transition-colors hover:bg-accent/50"
        onClick={toggle}
        type="button"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{title}</span>
          {!open && note && (
            <span className="block truncate text-muted-foreground text-xs">{note}</span>
          )}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && <div className="flex flex-col gap-4 px-3 pb-3">{children}</div>}
    </section>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5 border-border/60 border-t pt-3">
      <h3 className="font-medium text-muted-foreground text-xs">{title}</h3>
      {children}
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="flex flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </label>
  )
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="flex items-center gap-2">
      <input
        checked={checked}
        className="h-4 w-4 accent-primary"
        onChange={(e) => onChange(e.target.checked)}
        type="checkbox"
      />
      {label}
    </label>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  )
}
