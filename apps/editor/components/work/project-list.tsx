'use client'

import { ORDER_STATUSES } from '@kitchen/quote/price-book'
import { Search } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'
import type { ShopProject } from '@/lib/shop-projects'
import { PRIMARY_PILL } from '../app-shell'
import { useT } from '../kitchen/lang'
import { SceneCard } from '../scene-card'

export const SEARCH =
  'h-10 w-full rounded-lg border border-border bg-background pr-3 pl-9 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <div className="relative min-w-56 flex-1">
      <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
      <input
        aria-label={label}
        className={SEARCH}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        type="search"
        value={value}
      />
    </div>
  )
}

export function ProjectList({ projects }: { projects: ShopProject[] }) {
  const { t } = useT()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const wanted = query.trim().toLowerCase()
  const shown = projects.filter(
    (p) =>
      (!status || p.order.status === status) &&
      (!wanted ||
        [p.name, p.customer.name, p.customer.phone, p.customer.address].some((text) =>
          text.toLowerCase().includes(wanted),
        )),
  )
  return (
    <div className="mx-auto max-w-6xl">
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <h1 className="mr-auto font-semibold text-lg">{t('projects')}</h1>
        <Link className={PRIMARY_PILL} href="/">
          {t('startNew')}
        </Link>
      </div>
      <div className="mb-5 flex flex-wrap gap-3">
        <SearchBox label={t('searchProjects')} onChange={setQuery} value={query} />
        <select
          aria-label={t('status')}
          className="h-10 rounded-lg border border-border bg-background px-3 text-sm"
          onChange={(e) => setStatus(e.target.value)}
          value={status}
        >
          <option value="">{t('allStatuses')}</option>
          {ORDER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {t(`o_${s}`)}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 ? (
        <p className="py-16 text-center text-muted-foreground text-sm">
          {t(projects.length === 0 ? 'noProjects' : 'nothingFound')}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((project) => (
            <SceneCard key={project.id} scene={project} />
          ))}
        </ul>
      )}
    </div>
  )
}
