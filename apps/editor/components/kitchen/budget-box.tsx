'use client'

import { type BudgetFit, fitBudget, formatMoney } from '@kitchen/quote'
import { useEffect, useState } from 'react'
import { useT } from './lang'
import { useLiveQuote } from './live-quote'

/**
 * What the customer means to spend, held against the price while the design changes, and on
 * request the best fronts, worktop and drawers that sum buys from the shop's own price list.
 */
export function BudgetBox() {
  const { lang, t } = useT()
  const { book, options, setOptions, nodes, quote, surfaces } = useLiveQuote()
  const [fit, setFit] = useState<BudgetFit | null>(null)
  // An answer is for the design and the prices it was worked out from.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new quote is what makes it stale
  useEffect(() => setFit(null), [quote])
  if (!book || !options || !quote) return null
  const money = (value: number) => formatMoney(lang, value, book.currency)
  const budget = options.budget
  const over = quote.total - budget
  const front = (id: string | null) =>
    (book.fronts.find((f) => f.id === id) ?? book.fronts[0]!).names[lang]
  const worktop = (id: string | null) =>
    (book.worktops.find((w) => w.id === id) ?? book.worktops[0]!).names[lang]
  const drawers = (kind: 'box' | 'metal') => t(kind === 'metal' ? 'drawerMetal' : 'drawerBox')
  const work = () => {
    try {
      setFit(fitBudget({ nodes }, book, options, budget, quote, surfaces))
    } catch (cause) {
      console.error('[budget]', cause)
    }
  }
  return (
    <div className="flex flex-col gap-2" data-testid="budget">
      <label className="flex items-center justify-between gap-3 text-muted-foreground text-xs">
        {t('bg_title')}
        <input
          className="h-8 w-32 rounded-lg border border-border bg-background px-2 text-right text-foreground text-sm tabular-nums outline-none focus:border-primary"
          data-testid="budget-input"
          inputMode="numeric"
          min={0}
          onChange={(event) =>
            setOptions({
              ...options,
              budget: Math.min(1e9, Math.max(0, Math.round(Number(event.target.value)) || 0)),
            })
          }
          placeholder="0"
          type="number"
          value={budget || ''}
        />
      </label>
      {budget > 0 && (
        <>
          <p
            className={`text-xs ${over > 0 ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400'}`}
            data-over={over > 0}
            data-testid="budget-state"
          >
            {over > 0 ? t('bg_over', { d: money(over) }) : t('bg_left', { d: money(-over) })}
          </p>
          <button
            className="min-h-8 rounded-lg border border-border px-3 text-xs hover:bg-accent disabled:opacity-50"
            data-testid="budget-fit"
            disabled={quote.hasErrors}
            onClick={work}
            type="button"
          >
            {t('bg_fit')}
          </button>
        </>
      )}
      {fit && (
        <div
          className="flex flex-col gap-1.5 rounded-lg border border-border p-2 text-xs"
          data-fits={fit.fits}
          data-testid="budget-result"
        >
          {fit.changes.length === 0 && fit.fits && <p>{t('bg_best')}</p>}
          {fit.changes.includes('front') && (
            <p>
              {t('fronts')}: {front(options.frontId)} → <b>{front(fit.choice.frontId)}</b>
            </p>
          )}
          {fit.changes.includes('worktop') && (
            <p>
              {t('worktop')}: {worktop(options.worktopId)} → <b>{worktop(fit.choice.worktopId)}</b>
            </p>
          )}
          {fit.changes.includes('drawers') && (
            <p>
              {t('drawers')}: {drawers(options.drawerSystem)} →{' '}
              <b>{drawers(fit.choice.drawerSystem)}</b>
            </p>
          )}
          {!fit.fits && (
            <p className="text-destructive">
              {t('bg_short', { total: money(fit.total), d: money(fit.total - fit.budget) })}
            </p>
          )}
          {fit.changes.length > 0 && (
            <>
              {fit.fits && (
                <p className="tabular-nums" data-testid="budget-total">
                  {t('bg_total', { total: money(fit.total) })}
                </p>
              )}
              <button
                className="min-h-8 self-start rounded-lg bg-primary px-3 text-primary-foreground hover:bg-primary/90"
                data-testid="budget-apply"
                onClick={() => setOptions({ ...options, ...fit.choice })}
                type="button"
              >
                {t('bg_apply')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
