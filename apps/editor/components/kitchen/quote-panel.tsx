'use client'

import {
  buildQuote,
  formatMoney,
  formatQty,
  type MessageKey,
  ORDER_STATUSES,
  type ProjectOptions,
  type Quote,
  roomShares,
  type SceneGraphLike,
} from '@kitchen/quote'
import { useScene } from '@pascal-app/core'
import { FileText, Image as ImageIcon, Ruler, Scissors, Smartphone, Tags } from 'lucide-react'
import { useParams } from 'next/navigation'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { ArDialog } from './ar-dialog'
import { FinishPicker } from './finish-picker'
import { useT } from './lang'
import { useMe } from './me'
import { Proposals } from './proposals'
import { RenderDialog } from './render-dialog'
import { useKitchenData } from './use-kitchen-data'

const FIELD =
  'h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const ACTION =
  'flex h-9 w-full items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50'

/** Recomputes after the pointer rests: a drag fires dozens of scene updates a second. */
function useSettledNodes(delay = 350) {
  const nodes = useScene((state) => state.nodes)
  const [settled, setSettled] = useState(nodes)
  useEffect(() => {
    const id = setTimeout(() => setSettled(nodes), delay)
    return () => clearTimeout(id)
  }, [nodes, delay])
  return settled as unknown as SceneGraphLike['nodes']
}

export function QuotePanel() {
  const { id } = useParams<{ id: string }>()
  const { lang, t } = useT()
  const owner = useMe().role === 'owner'
  const { hiddenFinishes, book, options, setOptions, setOrder, flush, failed } = useKitchenData(id)
  const nodes = useSettledNodes()
  const [rendering, setRendering] = useState(false)
  const [sharing, setSharing] = useState(false)
  const result = useMemo<{ quote: Quote | null; error: string | null }>(() => {
    if (!book || !options) return { quote: null, error: null }
    try {
      return { quote: buildQuote({ nodes }, book, options), error: null }
    } catch (error) {
      console.error('[quote]', error)
      return { quote: null, error: error instanceof Error ? error.message : String(error) }
    }
  }, [nodes, book, options])
  const { quote } = result
  const shares = useMemo(() => {
    if (!book || !options || !quote) return []
    try {
      return roomShares({ nodes }, quote, book, options)
    } catch (error) {
      console.error('[rooms]', error)
      return []
    }
  }, [nodes, book, options, quote])

  if (result.error)
    return (
      <p className="p-4 text-destructive text-sm" role="alert">
        {result.error}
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
  const groups = ['boards', 'fronts', 'worktop', 'hardware', 'services'] as const
  const materialName = (line: Quote['lines'][number]) => {
    if (line.thickness) return `${line.thickness} ${t('mm')}`
    const list = line.key === 'worktop' ? book.worktops : book.fronts
    return line.materialId ? list.find((m) => m.id === line.materialId)?.names[lang] : undefined
  }

  return (
    <div
      className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sm"
      data-surface="quote-panel"
    >
      <div className="rounded-xl border border-border bg-background p-4">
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

      <div className="grid grid-cols-1 gap-2">
        <button
          className={ACTION}
          disabled={quote.hasErrors}
          onClick={() => void open(`/quote/${id}`)}
          type="button"
        >
          <FileText className="h-4 w-4" /> {t('printQuote')}
        </button>
        <button className={ACTION} onClick={() => void open(`/cutlist/${id}`)} type="button">
          <Scissors className="h-4 w-4" /> {t('cutList')}
        </button>
        <button className={ACTION} onClick={() => void open(`/drawings/${id}`)} type="button">
          <Ruler className="h-4 w-4" /> {t('drawings')}
        </button>
        <button className={ACTION} onClick={() => setRendering(true)} type="button">
          <ImageIcon className="h-4 w-4" /> {t('render')}
        </button>
        <button className={ACTION} onClick={() => setSharing(true)} type="button">
          <Smartphone className="h-4 w-4" /> {t('ar')}
        </button>
        {owner && (
          <button className={ACTION} onClick={() => void open('/prices')} type="button">
            <Tags className="h-4 w-4" /> {t('prices')}
          </button>
        )}
      </div>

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
                <li
                  className="flex items-baseline justify-between gap-3"
                  key={`${line.key}${line.thickness ?? ''}`}
                >
                  <span className="min-w-0">
                    {t(`l_${line.key}` as MessageKey)}
                    <span className="block text-muted-foreground text-xs">
                      {[materialName(line), `${formatQty(lang, line.qty)} ${t(`u_${line.unit}`)}`]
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

      <Section title={t('customer')}>
        {(['name', 'phone', 'address'] as const).map((key) => (
          <Field key={key} label={t(key === 'name' ? 'customerName' : key)}>
            <input
              autoComplete="off"
              className={FIELD}
              maxLength={key === 'phone' ? 60 : key === 'name' ? 120 : 200}
              onChange={(e) => patch({ customer: { ...options.customer, [key]: e.target.value } })}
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
        <Field label={t('paid')}>
          <input
            className={FIELD}
            defaultValue={options.order.paid}
            inputMode="decimal"
            key={`paid-${id}`}
            min={0}
            onBlur={(e) => {
              const paid = Number(e.target.value)
              if (Number.isFinite(paid) && paid >= 0 && paid !== options.order.paid)
                void setOrder({ paid, total: quote.total, currency: book.currency })
            }}
            onKeyDown={(e) => e.stopPropagation()}
            type="number"
          />
        </Field>
        <Row label={t('left')} value={money(Math.max(0, quote.total - options.order.paid))} />
      </Section>

      {owner && (
        <Section title={t('shopOnly')}>
          <Row label={t('subtotal')} value={money(quote.subtotal)} />
          {quote.discount > 0 && <Row label={t('discount')} value={money(-quote.discount)} />}
          <Row label={t('costPrice')} value={money(quote.cost)} />
          <Row label={t('profit')} value={money(quote.total - quote.vat - quote.cost)} />
        </Section>
      )}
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
