import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { AppHeader, AppShell } from '@/components/app-shell'
import { LangPicker } from '@/components/kitchen/lang'
import { MeMenu } from '@/components/kitchen/me'
import { PartnerDesk } from '@/components/market/partner-desk'
import { kindOf } from '@/lib/accounts'
import {
  dealsOfCrew,
  marketFileUrl,
  partnerOfShop,
  productsOf,
  publicPartner,
  reviewsOf,
} from '@/lib/market'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Kitchen Studio' }

/** The desk of a crew or a supplier. Shops never see it. */
export default async function PartnerPage() {
  const session = await currentSession()
  if (!session) redirect('/login')
  if (kindOf(session.shop) === 'shop') notFound()
  const partner = await partnerOfShop(session.shop.id)
  if (!partner || partner.status !== 'approved') notFound()
  const first = {
    partner: { ...publicPartner(partner), status: partner.status },
    deals:
      partner.kind === 'crew'
        ? (await dealsOfCrew(partner.id)).map(({ customerKey: _key, ...deal }) => deal)
        : [],
    reviews: partner.kind === 'crew' ? await reviewsOf(partner.id) : [],
    products:
      partner.kind === 'supplier'
        ? (await productsOf(partner.id)).map((product) => ({
            ...product,
            photoUrl: product.photo ? marketFileUrl(product.partnerId, product.photo) : null,
            modelUrl: product.model ? marketFileUrl(product.partnerId, product.model) : null,
          }))
        : [],
  }
  return (
    <AppShell>
      <AppHeader>
        <LangPicker />
        <MeMenu />
      </AppHeader>
      <main className="px-4 py-8 sm:px-6">
        <PartnerDesk first={first} />
      </main>
    </AppShell>
  )
}
