import type { Metadata } from 'next'
import { ArView } from '@/components/kitchen/ar-view'
import { arShop, readArModel } from '@/lib/ar-store'
import { serverT } from '@/lib/kitchen-server-lang'
import { shopContact } from '@/lib/kitchen-store'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false } }

export default async function ArPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const [{ t }, model, shop] = await Promise.all([serverT(), readArModel(token), arShop(token)])
  if (!model || shop === undefined)
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#f3efe8] p-6 text-[#1c1a17]">
        {t('arMissing')}
      </main>
    )
  const contact = await shopContact(shop)
  return (
    <ArView
      company={contact.name || t('appName')}
      phone={contact.phone}
      src={`/api/kitchen/ar/model/${token}`}
    />
  )
}
