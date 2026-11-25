import { formatDate, type MessageKey } from '@kitchen/quote/messages'
import { notFound } from 'next/navigation'
import { TeamPanel } from '@/components/kitchen/account-forms'
import { shopMembers } from '@/lib/accounts'
import { recentAudit } from '@/lib/audit'
import { serverT } from '@/lib/kitchen-server-lang'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export default async function TeamPage() {
  const [{ lang, t }, session] = await Promise.all([serverT(), currentSession()])
  if (!session || session.user.role === 'staff') notFound()
  const log = await recentAudit(session.shop.id)
  const time = (iso: string) => {
    const date = new Date(iso)
    return `${formatDate(lang, date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  }
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 font-semibold text-lg">
        {t('team')} · {session.shop.name}
      </h1>
      <TeamPanel
        members={shopMembers(session.shop.id).map((u) => ({
          id: u.id,
          name: u.name,
          email: u.email,
          role: u.role === 'owner' ? 'owner' : 'staff',
          disabled: u.disabled,
          lastLogin: u.lastLoginAt ? formatDate(lang, new Date(u.lastLoginAt)) : null,
          me: u.id === session.user.id,
        }))}
      />
      <h2 className="mt-10 mb-3 font-medium">{t('activity')}</h2>
      <ul className="flex flex-col gap-1 text-sm">
        {log.map((entry, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: an append-only list
          <li className="flex flex-wrap gap-x-3 border-border/40 border-b py-1.5" key={i}>
            <span className="text-muted-foreground tabular-nums">{time(entry.at)}</span>
            <span>{entry.who}</span>
            <span>{t(`audit_${entry.action}` as MessageKey)}</span>
            <span className="text-muted-foreground">{entry.what}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
