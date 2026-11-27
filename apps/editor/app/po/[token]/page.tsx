import type { Metadata } from 'next'
import { PurchaseSheet } from '@/components/kitchen/purchase-sheet'
import { serverT } from '@/lib/kitchen-server-lang'
import { purchaseForSupplier } from '@/lib/purchase-store'
import '../../purchase.css'

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ token: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ t }, order] = await Promise.all([
    serverT(),
    params.then((p) => purchaseForSupplier(p.token)),
  ])
  return {
    title: order ? `${t('po_sheetTitle')} ${order.number}` : t('appName'),
    // The address is the key, so it must not reach a search engine or another site.
    robots: { index: false, follow: false },
    referrer: 'same-origin',
  }
}

/** What a shop sent a supplier: no sign-in, the link is the key. */
export default async function SupplierPurchasePage({ params }: Props) {
  const { token } = await params
  const [{ t }, order] = await Promise.all([serverT(), purchaseForSupplier(token)])
  if (!order)
    return (
      <main className="ks-po-gone" data-testid="po-gone">
        {t('po_gone')}
      </main>
    )
  return <PurchaseSheet order={order} token={token} />
}
