import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PurchaseSheet } from '@/components/kitchen/purchase-sheet'
import { PROJECT_ID } from '@/lib/kitchen-store'
import { currentPurchaser, readPurchase } from '@/lib/purchase-store'
import '../../../purchase.css'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { robots: { index: false, follow: false } }

/** The shop's copy of one order, to print or keep as a PDF. Staff get it without prices. */
export default async function PurchasePage({
  params,
}: {
  params: Promise<{ id: string; order: string }>
}) {
  const { id, order: orderId } = await params
  if (!PROJECT_ID.test(id)) notFound()
  const { place, asker } = await currentPurchaser()
  const order = await readPurchase(place, asker, id, orderId)
  if (!order) notFound()
  // The link is the supplier's key; the page has no use for it.
  const { token: _token, ...shown } = order
  return <PurchaseSheet order={shown} />
}
