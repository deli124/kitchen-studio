import { notFound } from 'next/navigation'
import { PriceForm } from '@/components/kitchen/price-form'
import { serverT } from '@/lib/kitchen-server-lang'
import { readPriceBook } from '@/lib/kitchen-store'
import { isOwner } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export default async function PricesPage() {
  if (!(await isOwner())) notFound()
  const [{ t }, book] = await Promise.all([serverT(), readPriceBook()])
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="font-semibold text-lg">{t('pricesTitle')}</h1>
      <p className="mt-1 mb-6 text-muted-foreground text-sm">{t('pricesHint')}</p>
      <PriceForm initial={book} />
    </div>
  )
}
