'use client'

import { formatMoney } from '@kitchen/quote/messages'
import type { OrderStatus } from '@kitchen/quote/price-book'
import { MessageCircle, Phone } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import { SECONDARY_PILL } from '../app-shell'
import { useT } from '../kitchen/lang'
import { SearchBox } from './project-list'

export type Customer = {
  key: string
  name: string
  phone: string
  address: string
  chat: string | null
  projects: {
    id: string
    name: string
    status: OrderStatus
    total: number
    paid: number
    currency: string
  }[]
}

export function CustomerList({ customers }: { customers: Customer[] }) {
  const { lang, t } = useT()
  const [query, setQuery] = useState('')
  const wanted = query.trim().toLowerCase()
  const digits = wanted.replace(/\D/g, '')
  const shown = customers.filter(
    (c) =>
      !wanted ||
      `${c.name} ${c.address}`.toLowerCase().includes(wanted) ||
      (digits.length > 2 && c.phone.replace(/\D/g, '').includes(digits)),
  )
  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="mb-5 font-semibold text-lg">{t('customers')}</h1>
      {customers.length > 0 && (
        <div className="mb-5 flex">
          <SearchBox label={t('searchCustomers')} onChange={setQuery} value={query} />
        </div>
      )}
      {shown.length === 0 && (
        <p className="py-16 text-center text-muted-foreground text-sm">
          {t(customers.length === 0 ? 'noCustomers' : 'nothingFound')}
        </p>
      )}
      <ul className="flex flex-col gap-3">
        {shown.map((c) => {
          const left = c.projects.reduce(
            (sum, p) =>
              sum +
              (['accepted', 'deposit', 'production', 'install'].includes(p.status)
                ? Math.max(0, p.total - p.paid)
                : 0),
            0,
          )
          return (
            <li className="rounded-xl border border-border/50 bg-background p-4" key={c.key}>
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-48 flex-1">
                  <div className="font-medium">{c.name || c.phone}</div>
                  <div className="text-muted-foreground text-xs">
                    {[
                      c.name ? c.phone : '',
                      c.address,
                      t('projectsCount', { n: c.projects.length }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                {left > 0 && (
                  <span className="text-sm tabular-nums">
                    {t('left')}: {formatMoney(lang, left, c.projects[0]!.currency)}
                  </span>
                )}
                {c.phone && (
                  <a className={SECONDARY_PILL} href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}>
                    <Phone className="h-4 w-4" />{' '}
                    <span className="max-sm:sr-only">{t('phone')}</span>
                  </a>
                )}
                {c.chat && (
                  <a
                    className={SECONDARY_PILL}
                    href={`https://wa.me/${c.chat}`}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <MessageCircle className="h-4 w-4" />{' '}
                    <span className="max-sm:sr-only">WhatsApp</span>
                  </a>
                )}
              </div>
              <ul className="mt-3 flex flex-col border-border/40 border-t pt-2">
                {c.projects.map((p) => (
                  <li key={p.id}>
                    <Link
                      className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 rounded-lg px-2 py-1.5 text-sm hover:bg-accent"
                      href={`/project/${p.id}`}
                    >
                      <span className="min-w-40 flex-1">{p.name}</span>
                      <span className="text-muted-foreground text-xs">{t(`o_${p.status}`)}</span>
                      {p.total > 0 && (
                        <span className="tabular-nums">
                          {formatMoney(lang, p.total, p.currency)}
                        </span>
                      )}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
