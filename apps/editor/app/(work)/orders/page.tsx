import { OrderBoard, type OrderCard } from '@/components/kitchen/order-board'
import { serverT } from '@/lib/kitchen-server-lang'
import { readOptions } from '@/lib/kitchen-store'
import { currentPurchaser, purchaseProgressOf } from '@/lib/purchase-store'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'

export default async function OrdersPage() {
  const [{ t }, operations] = await Promise.all([serverT(), getSceneOperations()])
  const scenes = await operations.listScenes({ limit: 500 })
  const { place } = await currentPurchaser()
  const cards: OrderCard[] = await Promise.all(
    scenes.map(async (scene) => {
      const [options, purchase] = await Promise.all([
        readOptions(scene.id),
        purchaseProgressOf(place, scene.id),
      ])
      return {
        id: scene.id,
        name: scene.name,
        customer: options.customer.name,
        phone: options.customer.phone,
        updatedAt: scene.updatedAt,
        ...options.order,
        purchase,
      }
    }),
  )
  return (
    <>
      <h1 className="font-semibold text-lg">{t('orders')}</h1>
      <p className="mt-1 mb-6 text-muted-foreground text-sm">
        {cards.length > 0 ? t('moveHint') : t('noOrders')}
      </p>
      <OrderBoard cards={cards} today={new Date().toISOString().slice(0, 10)} />
    </>
  )
}
