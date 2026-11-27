'use client'

import { formatDate } from '@kitchen/quote/messages'
import { Lock } from 'lucide-react'
import { useT } from './lang'
import { useMe } from './me'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Why nothing saves once the trial is over, and whom to ask; a quiet word in its last week.
 * `compact` is the editor's top bar, where a line of text has no room.
 */
export function TrialNotice({ compact = false }: { compact?: boolean }) {
  const { lang, t } = useT()
  const { readOnly, trialEnds } = useMe()
  if (!trialEnds) return null
  const left = Math.ceil((new Date(trialEnds).getTime() - Date.now()) / DAY_MS)
  if (compact)
    return readOnly ? (
      <span
        className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-destructive/15 px-2.5 font-medium text-destructive text-xs"
        data-testid="read-only"
        title={t('b_trialEnded')}
      >
        <Lock className="h-3.5 w-3.5" />
        <span className="hidden whitespace-nowrap sm:inline">{t('b_readOnly')}</span>
      </span>
    ) : null
  if (!readOnly && left > 7) return null
  return (
    <div
      className={`border-b px-4 py-2 text-sm sm:px-6 ${readOnly ? 'border-destructive/30 bg-destructive/10 text-destructive' : 'border-amber-400/30 bg-amber-400/10 text-amber-700 dark:text-amber-300'}`}
      data-testid="trial-notice"
      role={readOnly ? 'alert' : 'status'}
    >
      {readOnly
        ? t('b_trialEnded')
        : t('b_trialEndsIn', { n: Math.max(left, 1), d: formatDate(lang, new Date(trialEnds)) })}
    </div>
  )
}
