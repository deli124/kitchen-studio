'use client'

import { ChevronDown, KeyRound, LogOut, Store, Users } from 'lucide-react'
import Link from 'next/link'
import { createContext, type ReactNode, useContext, useEffect, useRef } from 'react'
import { useT } from './lang'

export type Me = {
  accounts: boolean
  role: 'owner' | 'staff'
  admin: boolean
  name: string
  shop: string
  /** When the shop's trial ends; null when it has none (or for an administrator). */
  trialEnds: string | null
  /** The trial is over: everything can be looked at, nothing changed. */
  readOnly: boolean
}
/** Without accounts the person at the computer is the owner. */
const MeContext = createContext<Me>({
  accounts: false,
  role: 'owner',
  admin: false,
  name: '',
  shop: '',
  trialEnds: null,
  readOnly: false,
})

export function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
  return <MeContext.Provider value={me}>{children}</MeContext.Provider>
}

export function useMe() {
  return useContext(MeContext)
}

const ITEM =
  'flex items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring'

export function MeMenu() {
  const me = useMe()
  const { t } = useT()
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const close = (event: Event) => {
      const menu = ref.current
      if (!menu?.open) return
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !menu.contains(event.target as Node)
      )
        menu.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [])
  if (!me.accounts) return null
  return (
    <details className="relative" ref={ref}>
      <summary className="flex h-8 max-w-24 cursor-pointer list-none items-center gap-1 rounded-lg border border-border px-2.5 text-sm hover:bg-accent sm:max-w-40 [&::-webkit-details-marker]:hidden">
        <span className="truncate">{me.name}</span>
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      </summary>
      <div className="absolute right-0 z-30 mt-1.5 flex w-56 flex-col rounded-xl border border-border bg-popover p-1 shadow-2xl">
        {me.shop && me.shop !== me.name && (
          <p className="truncate px-2.5 py-1.5 text-muted-foreground text-xs">{me.shop}</p>
        )}
        {me.role === 'owner' && (
          <Link className={ITEM} href="/team">
            <Users className="h-4 w-4" /> {t('team')}
          </Link>
        )}
        {me.admin && (
          <Link className={ITEM} href="/admin">
            <Store className="h-4 w-4" /> {t('shops')}
          </Link>
        )}
        <Link className={ITEM} href="/account">
          <KeyRound className="h-4 w-4" /> {t('account')}
        </Link>
        <form action="/api/auth/logout" method="post">
          <button className={`${ITEM} w-full`} type="submit">
            <LogOut className="h-4 w-4" /> {t('signOut')}
          </button>
        </form>
      </div>
    </details>
  )
}
