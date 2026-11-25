'use client'

import { formatMoney } from '@kitchen/quote'
import { useEditor } from '@pascal-app/editor'
import { useEffect, useRef, useState } from 'react'
import { useT } from './lang'
import { useLiveQuote } from './live-quote'

/** How long the last change in price stays next to the total. */
const SHOWN_MS = 6000

/** The running total in the top bar, with what the last edit added or took off. */
export function QuoteChip() {
  const { lang, t } = useT()
  const { quote, book } = useLiveQuote()
  const total = quote?.total ?? null
  const last = useRef<number | null>(null)
  const [change, setChange] = useState(0)
  useEffect(() => {
    if (total === null) return
    const before = last.current
    last.current = total
    if (before === null || before === total) return
    setChange(total - before)
    const timer = setTimeout(() => setChange(0), SHOWN_MS)
    return () => clearTimeout(timer)
  }, [total])
  if (!quote || !book) return null
  const money = (value: number) => formatMoney(lang, value, book.currency)
  return (
    <button
      aria-live="polite"
      className="flex h-8 min-w-0 items-center gap-2 rounded-lg border border-border px-2.5 text-sm transition-colors hover:bg-accent"
      data-testid="quote-chip"
      onClick={() => useEditor.getState().setActiveSidebarPanel('quote')}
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
  )
}
