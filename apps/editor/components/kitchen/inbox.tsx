'use client'

import { whatsappNumber } from '@kitchen/quote/proposal'
import { Copy, MessageCircle } from 'lucide-react'
import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Inbox } from '@/lib/inbox'
import { useT } from './lang'

/**
 * What the other side did that this person has not opened yet, asked of the server once a minute
 * while the page is in front. One copy for the whole page however many parts show it.
 */
const EVERY = 60_000
const EMPTY: Inbox = { count: 0, fresh: [] }
let current: Inbox = EMPTY
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | null = null

function publish(next: Inbox) {
  current = next
  for (const listener of listeners) listener()
}

async function ask(body?: object) {
  const response = await fetch('/api/inbox', {
    cache: 'no-store',
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  }).catch(() => null)
  if (response?.ok) publish((await response.json()) as Inbox)
}

export const refreshInbox = () => {
  if (document.visibilityState === 'visible') void ask()
}

/** These were opened just now. */
export function seeInbox(keys: string[] | 'all') {
  if (keys !== 'all' && keys.length === 0) return
  void ask(keys === 'all' ? { all: true } : { keys })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    refreshInbox()
    timer = setInterval(refreshInbox, EVERY)
    window.addEventListener('focus', refreshInbox)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      if (timer) clearInterval(timer)
      timer = null
      window.removeEventListener('focus', refreshInbox)
    }
  }
}

export function useInbox(): Inbox {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => EMPTY,
  )
}

/**
 * Keys that were new when this page first showed them stay marked while it is open, even once
 * they have been marked seen on the server; the next visit starts clean.
 */
export function useFreshOnArrival(): (key: string) => boolean {
  const { fresh } = useInbox()
  const [shown, setShown] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (fresh.length === 0) return
    setShown((before) => {
      if (fresh.every((f) => before.has(f.key))) return before
      const next = new Set(before)
      for (const f of fresh) next.add(f.key)
      return next
    })
  }, [fresh])
  return (key) => shown.has(key)
}

const PREFIX = /^\(\d+\) /
/** The tab says how many things are new, so a page left open in the background still tells. */
export function TitleCount({ count }: { count: number }) {
  useEffect(() => {
    const apply = () => {
      const base = document.title.replace(PREFIX, '')
      const next = count > 0 ? `(${count}) ${base}` : base
      if (document.title !== next) document.title = next
    }
    apply()
    // Moving between pages puts the page's own title back.
    const watch = new MutationObserver(apply)
    watch.observe(document.head, { childList: true, subtree: true, characterData: true })
    return () => watch.disconnect()
  }, [count])
  return null
}

export function FreshMark() {
  const { t } = useT()
  return (
    <span
      className="shrink-0 rounded-full bg-amber-400 px-2 py-0.5 font-medium text-black text-xs"
      data-testid="fresh"
    >
      {t('fresh')}
    </span>
  )
}

/**
 * Telling the other side by hand, since the site itself sends nothing: a WhatsApp chat opened with
 * the message written, or when there is no number, the message to paste wherever they talk.
 */
export function TellThem({
  phone,
  text,
  className,
}: {
  phone: string | null | undefined
  text: string
  className: string
}) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)
  const number = phone ? whatsappNumber(phone) : null
  return (
    <span className="inline-flex flex-wrap gap-1.5" data-testid="tell" title={t('n_tellHint')}>
      {number && (
        <a
          className={className}
          data-testid="tell-whatsapp"
          href={`https://wa.me/${number}?text=${encodeURIComponent(text)}`}
          rel="noopener noreferrer"
          target="_blank"
        >
          <MessageCircle className="h-3.5 w-3.5" /> {t('n_tellWhatsapp')}
        </a>
      )}
      <button
        className={className}
        data-testid="tell-copy"
        data-text={text}
        onClick={async () => {
          await navigator.clipboard?.writeText(text).catch(() => {})
          setCopied(true)
          setTimeout(() => setCopied(false), 2500)
        }}
        type="button"
      >
        <Copy className="h-3.5 w-3.5" /> {copied ? t('po_copied') : t('n_copyMessage')}
      </button>
    </span>
  )
}
