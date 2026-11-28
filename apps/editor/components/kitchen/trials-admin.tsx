'use client'

import { translate } from '@kitchen/quote/messages'
import { Check, Copy, MessageCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { FIELD } from '../market/join-form'
import { useT } from './lang'

export type TrialRow = {
  id: string
  name: string
  contact: string
  phone: string
  city: string
  kind: 'shop' | 'designer'
  status: 'new' | 'invited' | 'dismissed'
  created: string
  login: string | null
  /** The login offered for a new request: the phone's digits, if nobody has them yet. */
  suggested: string
  /** Where WhatsApp opens a chat with this phone, if it is one. */
  whatsapp: string | null
  /** The owner has set a password: the link has done its work. */
  joined: boolean
}

const KNOWN = ['taken', 'bad_login', 'invited', 'joined', 'not_invited', 'missing']

/**
 * Requests for a trial from the public page. One button opens the shop and makes the invitation
 * link; the link goes to the person by WhatsApp, with a few words in Russian they can read.
 */
export function TrialsAdmin({ requests, accounts }: { requests: TrialRow[]; accounts: boolean }) {
  const { t } = useT()
  const router = useRouter()
  const [logins, setLogins] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<{ id: string; url: string; login: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const act = async (body: { action: string; id: string; login?: string }) => {
    setError(null)
    setMade(null)
    setCopied(false)
    setBusy(true)
    const response = await fetch('/api/admin/trials', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => null)
    setBusy(false)
    const data = (await response?.json().catch(() => ({}))) ?? {}
    if (!response?.ok) {
      const code = String(data.error ?? '')
      return setError(KNOWN.includes(code) ? t(`tr_e_${code}` as never) : t('saveFailed'))
    }
    if (data.url) setMade({ id: body.id, url: data.url, login: data.login })
    router.refresh()
  }
  // The one just answered stays in view with its link until the next action.
  const open = (r: TrialRow) => r.status === 'new' || r.id === made?.id
  const fresh = requests.filter(open)
  const rest = requests.filter((r) => !open(r))
  // To the person who asked, in the language of the page they asked from: Russian, mostly.
  const message = (row: TrialRow, url: string, login: string) =>
    translate('ru', 'tr_message', { n: row.contact, u: url, l: login })

  const card = (row: TrialRow) => (
    <article
      className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-background p-4 text-sm"
      data-status={row.status}
      data-trial={row.name}
      key={row.id}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">
          {row.name}
          <span className="ml-2 font-normal text-muted-foreground text-xs">
            {t(row.kind === 'shop' ? 'l_kindShop' : 'l_kindDesigner')} · {row.city}
          </span>
        </h3>
        <span className="text-muted-foreground text-xs">
          {row.created}
          {row.status !== 'new' &&
            ` · ${t(row.status === 'invited' ? (row.joined ? 'tr_joined' : 'tr_invited') : 'tr_dismissed')}`}
          {row.login && ` · ${row.login}`}
        </span>
      </div>
      <p className="text-muted-foreground">
        {row.contact} ·{' '}
        <a
          className="underline-offset-2 hover:underline"
          href={`tel:${row.phone.replace(/[^\d+]/g, '')}`}
        >
          {row.phone}
        </a>
      </p>
      {made?.id === row.id && (
        <section
          className="flex flex-col gap-2 rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-3"
          data-testid="trial-link"
        >
          <p className="flex items-center gap-2 font-medium">
            <Check className="h-4 w-4" /> {t('tr_linkMade', { l: made.login })}
          </p>
          <p className="break-all font-mono text-xs" data-testid="trial-url">
            {made.url}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              className={PRIMARY_PILL}
              onClick={() =>
                void navigator.clipboard
                  .writeText(message(row, made.url, made.login))
                  .then(() => setCopied(true))
              }
              type="button"
            >
              <Copy className="h-4 w-4" /> {copied ? t('copied') : t('tr_copy')}
            </button>
            <a
              className={SECONDARY_PILL}
              data-testid="trial-whatsapp"
              href={`${row.whatsapp ?? 'https://wa.me/'}?text=${encodeURIComponent(message(row, made.url, made.login))}`}
              rel="noreferrer"
              target="_blank"
            >
              <MessageCircle className="h-4 w-4" /> WhatsApp
            </a>
          </div>
          <p className="text-muted-foreground text-xs">{t('tr_linkHint')}</p>
        </section>
      )}
      {row.status === 'new' && accounts && (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void act({ action: 'invite', id: row.id, login: logins[row.id] ?? row.suggested })
          }}
        >
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="text-muted-foreground text-xs">{t('loginName')}</span>
            <input
              className={FIELD}
              maxLength={200}
              onChange={(e) => setLogins((all) => ({ ...all, [row.id]: e.target.value }))}
              required
              value={logins[row.id] ?? row.suggested}
            />
          </label>
          <button className={PRIMARY_PILL} data-testid="trial-invite" disabled={busy} type="submit">
            {t('tr_invite')}
          </button>
          <button
            className={SECONDARY_PILL}
            disabled={busy}
            onClick={() => void act({ action: 'dismiss', id: row.id })}
            type="button"
          >
            {t('tr_dismiss')}
          </button>
        </form>
      )}
      {row.status === 'invited' && !row.joined && made?.id !== row.id && accounts && (
        <div>
          <button
            className={SECONDARY_PILL}
            disabled={busy}
            onClick={() => void act({ action: 'relink', id: row.id })}
            type="button"
          >
            {t('tr_relink')}
          </button>
        </div>
      )}
      {row.status === 'dismissed' && (
        <div>
          <button
            className={SECONDARY_PILL}
            disabled={busy}
            onClick={() => void act({ action: 'restore', id: row.id })}
            type="button"
          >
            {t('tr_restore')}
          </button>
        </div>
      )}
    </article>
  )

  return (
    <section className="mt-10 flex flex-col gap-4" data-testid="trials-admin">
      <h2 className="font-semibold text-lg">{t('tr_title')}</h2>
      <p className="-mt-2 text-muted-foreground text-xs">{t('tr_hint')}</p>
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      {requests.length === 0 && <p className="text-muted-foreground text-sm">{t('tr_none')}</p>}
      {fresh.map(card)}
      {rest.length > 0 && (
        <details className="flex flex-col gap-3">
          <summary className="cursor-pointer text-muted-foreground text-xs">
            {t('tr_done', { n: rest.length })}
          </summary>
          <div className="mt-3 flex flex-col gap-3">{rest.map(card)}</div>
        </details>
      )}
    </section>
  )
}
