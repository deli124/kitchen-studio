'use client'

import { formatMoney } from '@kitchen/quote/messages'
import { Check, Eye } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import type { ActivityEvent } from '@/lib/activity'
import { useT } from '../kitchen/lang'

const SEEN = 'ks-activity-seen'
const EVERY = 60_000

const lastSeen = () => {
  try {
    return localStorage.getItem(SEEN) ?? ''
  } catch {
    return ''
  }
}

/** How many things customers did since this person last looked at the list. */
export function useNewActivity(): number {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let live = true
    const look = () => {
      if (document.visibilityState !== 'visible') return
      fetch('/api/kitchen/activity')
        .then((r) => (r.ok ? (r.json() as Promise<{ events: ActivityEvent[] }>) : null))
        .then((answer) => {
          if (!live || !answer) return
          const seen = lastSeen()
          setCount(answer.events.filter((event) => event.at > seen).length)
        })
        .catch(() => {})
    }
    look()
    const timer = setInterval(look, EVERY)
    window.addEventListener('focus', look)
    window.addEventListener(SEEN, look)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('focus', look)
      window.removeEventListener(SEEN, look)
    }
  }, [])
  return count
}

/** `when` is written on the server, so the page does not change between server and browser. */
export function ActivityFeed({ events }: { events: (ActivityEvent & { when: string })[] }) {
  const { lang, t } = useT()
  const [seen, setSeen] = useState<string | null>(null)
  const newest = events[0]?.at ?? ''
  useEffect(() => {
    setSeen(lastSeen())
    try {
      if (newest > lastSeen()) localStorage.setItem(SEEN, newest)
    } catch {}
    window.dispatchEvent(new Event(SEEN))
  }, [newest])
  return (
    <section>
      <h2 className="mb-3 font-semibold text-lg">{t('customerActivity')}</h2>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="activity">
        {events.map((event) => (
          <li key={`${event.project}-${event.version}-${event.kind}`}>
            <Link
              className="flex items-center gap-3 rounded-xl border border-border/50 bg-background p-3 transition-colors hover:bg-accent"
              href={`/project/${event.project}`}
            >
              <span
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                  event.kind === 'accepted'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-muted text-muted-foreground'
                }`}
              >
                {event.kind === 'accepted' ? (
                  <Check className="h-4.5 w-4.5" />
                ) : (
                  <Eye className="h-4.5 w-4.5" />
                )}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate">
                  {event.customer || t('customer')}{' '}
                  {t(event.kind === 'accepted' ? 'didAccept' : 'didView')}
                </span>
                <span className="block truncate text-muted-foreground text-xs">
                  {event.when} · {formatMoney(lang, event.total, event.currency)}
                  {event.kind === 'viewed' && ` · ${t('viewedTimes', { n: event.views })}`}
                </span>
              </span>
              {seen !== null && event.at > seen && (
                <span className="rounded-full bg-amber-400 px-2 py-0.5 font-medium text-black text-xs">
                  {t('fresh')}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
