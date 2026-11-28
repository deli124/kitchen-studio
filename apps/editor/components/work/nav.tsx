'use client'

import type { MessageKey } from '@kitchen/quote/messages'
import {
  Activity,
  ClipboardList,
  FolderOpen,
  House,
  type LucideIcon,
  Palette,
  Store,
  Tags,
  Users,
  UsersRound,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { TitleCount, useInbox } from '../kitchen/inbox'
import { useT } from '../kitchen/lang'
import { useMe } from '../kitchen/me'
import { useNewActivity } from './activity'

type Entry = {
  href: string
  label: MessageKey
  icon: LucideIcon
  owner?: boolean
  admin?: boolean
  /** Only without accounts. */
  local?: boolean
  phone?: boolean
}
const ENTRIES: Entry[] = [
  { href: '/', label: 'home', icon: House, phone: true },
  { href: '/projects', label: 'projects', icon: FolderOpen, phone: true },
  { href: '/orders', label: 'orders', icon: ClipboardList, phone: true },
  { href: '/customers', label: 'customers', icon: UsersRound, phone: true },
  { href: '/materials', label: 'materialsPage', icon: Palette, phone: true },
  { href: '/prices', label: 'prices', icon: Tags, owner: true, phone: true },
  { href: '/team', label: 'team', icon: Users, owner: true },
  { href: '/admin', label: 'shops', icon: Store, admin: true },
  // Without accounts there are no shops to manage, but what broke and what was written is there.
  { href: '/admin', label: 'b_health', icon: Activity, local: true },
]

export function WorkNav({ phone = false }: { phone?: boolean }) {
  const { t } = useT()
  const me = useMe()
  const path = usePathname()
  const fresh = useNewActivity()
  // What suppliers did to the shop's orders, beside what customers did to its proposals.
  const orders = useInbox().count
  const badge = (href: string) => (href === '/' ? fresh : href === '/orders' ? orders : 0)
  const entries = ENTRIES.filter(
    (e) =>
      (!e.owner || me.role === 'owner') &&
      (!e.admin || me.admin) &&
      (!e.local || !me.accounts) &&
      (e.href !== '/team' || me.accounts) &&
      (!phone || e.phone),
  )
  const active = (href: string) =>
    href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`)
  if (phone)
    return (
      <nav className="fixed inset-x-0 bottom-0 z-20 flex border-border/60 border-t bg-sidebar pb-[env(safe-area-inset-bottom)] lg:hidden">
        {entries.map(({ href, label, icon: Icon }) => (
          <Link
            aria-current={active(href) ? 'page' : undefined}
            className="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px] text-muted-foreground aria-[current=page]:text-amber-400"
            href={href}
            key={href}
          >
            <span className="relative">
              <Icon className="h-5 w-5" />
              {badge(href) > 0 && (
                <span className="-top-1 -right-1 absolute h-2 w-2 rounded-full bg-amber-400" />
              )}
            </span>
            <span className="max-w-full truncate">{t(label)}</span>
          </Link>
        ))}
      </nav>
    )
  return (
    <nav className="flex flex-col gap-0.5">
      <TitleCount count={fresh + orders} />
      {entries.map(({ href, label, icon: Icon }) => (
        <Link
          aria-current={active(href) ? 'page' : undefined}
          className="flex items-center gap-3 rounded-lg px-3 py-2 text-muted-foreground text-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
          href={href}
          key={href}
        >
          <Icon className="h-4.5 w-4.5 shrink-0" />
          {t(label)}
          {badge(href) > 0 && (
            <span
              className="ml-auto rounded-full bg-amber-400 px-1.5 font-medium text-black text-xs tabular-nums"
              data-testid={`nav-count-${label}`}
            >
              {badge(href)}
            </span>
          )}
        </Link>
      ))}
    </nav>
  )
}
