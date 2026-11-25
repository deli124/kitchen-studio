import { formatDate } from '@kitchen/quote/messages'
import { notFound } from 'next/navigation'
import { AdminPanel } from '@/components/kitchen/account-forms'
import { PartnersAdmin } from '@/components/market/partners-admin'
import { kindOf, readAccounts } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'
import { listPartners, publicPartner } from '@/lib/market'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export default async function AdminPage() {
  const [{ lang, t }, session] = await Promise.all([serverT(), currentSession()])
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
          }))}
      />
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
    </div>
  )
}
