'use client'

import { formatMoney } from '@kitchen/quote'
import { showSidebarPanel } from '@pascal-app/editor'
import { useEffect, useRef, useState } from 'react'
import { useT } from './lang'
import { useLiveQuote } from './live-quote'
import { useMe } from './me'

/** How long the last change in price stays next to the total. */
const SHOWN_MS = 6000

/** The running total in the top bar, with what the last edit added or took off. */
export function QuoteChip() {
  const { lang, t } = useT()
  const { quote, book } = useLiveQuote()
  const me = useMe()
  // Nothing to price yet: the project is still loading, or has no cabinets.
  const empty = !quote || quote.warnings.some((warning) => warning.code === 'empty')
  const total = empty ? null : quote.total
  const last = useRef<number | null>(null)
  const [change, setChange] = useState(0)
  useEffect(() => {
    if (total === null) {
      last.current = null
      return
    }
    const before = last.current
    last.current = total
    if (before === null || before === total) return
    setChange(total - before)
    const timer = setTimeout(() => setChange(0), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [total])
  if (!quote || !book || empty) return null
  const money = (value: number) => formatMoney(lang, value, book.currency)
  // Until the shop saves its own prices the total is worked out from ours: said quietly beside it,
  // and for the owner a way to their own price list (a new tab, so the design stays open).
  const sample = book.isSample ? (
    me.role === 'owner' ? (
      <a
        className="hidden h-6 shrink-0 items-center rounded-full border border-amber-400/40 px-2 text-[11px] text-amber-400/90 transition-colors hover:bg-amber-400/10 md:flex"
        data-testid="sample-prices"
        href="/prices"
        rel="noopener"
        target="_blank"
        title={t('fr_sampleTip')}
      >
        {t('fr_sample')}
      </a>
    ) : (
      <span
        className="hidden h-6 shrink-0 items-center rounded-full border border-amber-400/40 px-2 text-[11px] text-amber-400/90 md:flex"
        data-testid="sample-prices"
        title={t('fr_sampleStaff')}
      >
        {t('fr_sample')}
      </span>
    )
  ) : null
  return (
    <>
      <button
        aria-live="polite"
        className="flex h-8 min-w-0 items-center gap-2 rounded-lg border border-border px-2.5 text-sm transition-colors hover:bg-accent"
        data-testid="quote-chip"
        // Opens the panel too when it has been closed.
        onClick={() => showSidebarPanel('quote')}
        title={t('quote')}
        type="button"
      >
        <span className="hidden text-muted-foreground text-xs sm:inline">{t('total')}</span>
        <span className="truncate font-semibold tabular-nums">{money(quote.total)}</span>
        {change !== 0 && (
          <span
            className={`shrink-0 text-xs tabular-nums ${change > 0 ? 'text-amber-400' : 'text-emerald-400'}`}
            data-testid="quote-change"
          >
            {change > 0 ? '+' : ''}
            {money(change)}
          </span>
        )}
        {quote.hasErrors && (
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-destructive" />
        )}
      </button>
      {sample}
    </>
  )
}
