import { formatDate } from '@kitchen/quote/messages'
import { notFound } from 'next/navigation'
import { AdminPanel } from '@/components/kitchen/account-forms'
import { DiagnosticsAdmin } from '@/components/kitchen/diagnostics-admin'
import { PurchaseAdmin } from '@/components/kitchen/purchase-admin'
import { type TrialRow, TrialsAdmin } from '@/components/kitchen/trials-admin'
import { PartnersAdmin } from '@/components/market/partners-admin'
import { accountsEnabled, kindOf, readAccounts, trialEnded } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'
import { listPartners, publicPartner } from '@/lib/market'
import { currentSession } from '@/lib/shop-context'
import { listTrialRequests, suggestedLogin, whatsappOf } from '@/lib/trials'

/** The requests for a trial as the administrator's list shows them. */
async function trialRows(lang: Parameters<typeof formatDate>[0]): Promise<TrialRow[]> {
  const accounts = readAccounts()
  const taken = new Set(accounts.users.map((u) => u.email))
  return (await listTrialRequests()).map((r) => {
    const suggested = suggestedLogin(r)
    return {
      id: r.id,
      name: r.name,
      contact: r.contact,
      phone: r.phone,
      city: r.city,
      kind: r.kind,
      status: r.status,
      created: formatDate(lang, new Date(r.createdAt)),
      login: r.login,
      suggested: taken.has(suggested) ? '' : suggested,
      whatsapp: whatsappOf(r.phone),
      joined: !!r.login && taken.has(r.login),
    }
  })
}

export const dynamic = 'force-dynamic'

export default async function AdminPage() {
  const [{ lang, t }, session] = await Promise.all([serverT(), currentSession()])
  // Without accounts whoever runs the computer is the administrator; there are no shops to manage.
  if (!accountsEnabled())
    return (
      <div className="mx-auto max-w-4xl">
        <h1 className="mb-6 font-semibold text-lg">{t('b_health')}</h1>
        <TrialsAdmin accounts={false} requests={await trialRows(lang)} />
        <DiagnosticsAdmin accounts={false} lang={lang} />
        <PurchaseAdmin lang={lang} />
      </div>
    )
  if (session?.user.role !== 'admin') notFound()
  const accounts = readAccounts()
  const partners = await listPartners()
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 font-semibold text-lg">{t('shops')}</h1>
      <AdminPanel
        shops={accounts.shops
          // Crews and suppliers have accounts too, listed below with what they do.
          .filter((shop) => kindOf(shop) === 'shop')
          .map((shop) => ({
            id: shop.id,
            name: shop.name,
            people: accounts.users.filter((u) => u.shopId === shop.id).length,
            suspended: shop.suspended,
            created: formatDate(lang, new Date(shop.createdAt)),
            mine: shop.id === session.shop.id,
            owners: accounts.users
              .filter((u) => u.shopId === shop.id && u.role === 'owner')
              .map((u) => ({
                id: u.id,
                login: u.email,
                lastLogin: u.lastLoginAt ? formatDate(lang, new Date(u.lastLoginAt)) : null,
              })),
            trial: shop.trialEndsAt
              ? { ends: formatDate(lang, new Date(shop.trialEndsAt)), over: trialEnded(shop) }
              : null,
          }))}
      />
      <TrialsAdmin accounts requests={await trialRows(lang)} />
      <PartnersAdmin
        partners={partners
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .map((partner) => ({
            ...publicPartner(partner),
            status: partner.status,
            created: formatDate(lang, new Date(partner.createdAt)),
            login:
              accounts.users.find((u) => u.shopId === partner.shopId && u.role === 'owner')
                ?.email ?? null,
          }))}
      />
      <DiagnosticsAdmin accounts lang={lang} />
      <PurchaseAdmin lang={lang} />
    </div>
  )
}
