import { formatDate } from '@kitchen/quote/messages'
import { notFound } from 'next/navigation'
import { AdminPanel } from '@/components/kitchen/account-forms'
import { readAccounts } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export default async function AdminPage() {
  const [{ lang, t }, session] = await Promise.all([serverT(), currentSession()])
  if (session?.user.role !== 'admin') notFound()
  const accounts = readAccounts()
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 font-semibold text-lg">{t('shops')}</h1>
      <AdminPanel
        shops={accounts.shops.map((shop) => ({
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
    </div>
  )
}
