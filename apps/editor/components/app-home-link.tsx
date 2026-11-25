'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { useT } from './kitchen/lang'

export function AppHomeLink({ children }: { children: ReactNode }) {
  const { t } = useT()
  return (
    <Link
      aria-label={t('home')}
      className="-mx-2 flex items-center rounded-lg px-2 py-1.5 transition-colors hover:bg-accent"
      href="/"
    >
      {children}
    </Link>
  )
}
