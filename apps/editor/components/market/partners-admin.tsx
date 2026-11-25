'use client'

import { useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { AccountCard, useAccountAction } from '../kitchen/account-forms'
import { useT } from '../kitchen/lang'
import { FIELD } from './join-form'

export type PartnerRow = {
  id: string
  kind: 'crew' | 'supplier'
  status: 'pending' | 'approved' | 'paused'
  name: string
  city: string
  phone: string
  about: string
  services: string[]
  created: string
  stars: number | null
  ratings: number
  login: string | null
}

/** The administrator reads who asked to join, lets them in with a login, and can hide them again. */
export function PartnersAdmin({ partners }: { partners: PartnerRow[] }) {
  const { t } = useT()
  const { act, error, made } = useAccountAction('/api/market/admin')
  const [logins, setLogins] = useState<Record<string, string>>({})
  const pending = partners.filter((p) => p.status === 'pending')
  const others = partners.filter((p) => p.status !== 'pending')
  const card = (p: PartnerRow) => (
    <article
      className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-background p-4 text-sm"
      data-partner={p.name}
      key={p.id}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">
          {p.name}
          <span className="ml-2 font-normal text-muted-foreground text-xs">
            {t(`m_kind_${p.kind}`)} · {p.city}
          </span>
        </h3>
        <span className="text-muted-foreground text-xs">
          {p.status === 'pending'
            ? p.created
            : `${t(p.status === 'approved' ? 'm_statusApproved' : 'm_statusPaused')}${p.login ? ` · ${p.login}` : ''}`}
        </span>
      </div>
      <p className="text-muted-foreground">
        <a
          className="underline-offset-2 hover:underline"
          href={`tel:${p.phone.replace(/[^\d+]/g, '')}`}
        >
          {p.phone}
        </a>
        {p.services.length > 0 && ` · ${p.services.map((s) => t(`s_${s}` as never)).join(', ')}`}
        {p.ratings > 0 && ` · ★ ${p.stars} (${p.ratings})`}
      </p>
      {p.about && <p className="whitespace-pre-line">{p.about}</p>}
      {p.status === 'pending' ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            void act({ action: 'approve', id: p.id, login: logins[p.id] ?? '' }, p.name)
          }}
        >
          <label className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="text-muted-foreground text-xs">{t('loginName')}</span>
            <input
              className={FIELD}
              maxLength={200}
              onChange={(e) => setLogins((all) => ({ ...all, [p.id]: e.target.value }))}
              required
              value={logins[p.id] ?? ''}
            />
          </label>
          <button className={PRIMARY_PILL} type="submit">
            {t('m_approve')}
          </button>
          <button
            className={SECONDARY_PILL}
            onClick={() => void act({ action: 'reject', id: p.id })}
            type="button"
          >
            {t('m_reject')}
          </button>
        </form>
      ) : (
        <div>
          <button
            className={SECONDARY_PILL}
            onClick={() =>
              void act({ action: p.status === 'approved' ? 'pause' : 'resume', id: p.id })
            }
            type="button"
          >
            {t(p.status === 'approved' ? 'm_pause' : 'm_resume')}
          </button>
        </div>
      )}
    </article>
  )
  return (
    <section className="mt-10 flex flex-col gap-4" data-testid="partners-admin">
      <h2 className="font-semibold text-lg">{t('m_partners')}</h2>
      {made && <AccountCard account={made.account} title={made.title} />}
      {error && (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      )}
      {partners.length === 0 && (
        <p className="text-muted-foreground text-sm">{t('m_noPartners')}</p>
      )}
      {pending.length > 0 && (
        <>
          <h3 className="font-medium text-muted-foreground text-xs">{t('m_pending')}</h3>
          {pending.map(card)}
        </>
      )}
      {others.map(card)}
    </section>
  )
}
