'use client'

import { formatMoney } from '@kitchen/quote/messages'
import { Box } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CatalogProduct } from '@/lib/market'
import { useT } from '../kitchen/lang'

const CURRENCY = 'KZT'

const shelfOf = (address: string) =>
  fetch(address, { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : { products: [] }))
    .then((data: { products: CatalogProduct[] }) => data.products)
    .catch(() => [] as CatalogProduct[])

/** Asked for by several panels at once; one answer serves them all for half a minute. */
let shelf: { at: number; products: Promise<CatalogProduct[]> } | null = null
function loadCatalog(): Promise<CatalogProduct[]> {
  if (shelf && Date.now() - shelf.at < 30_000) return shelf.products
  // The shop's own uploads first, then what suppliers sell.
  const products = Promise.all([
    shelfOf('/api/kitchen/assets'),
    shelfOf('/api/market/catalog'),
  ]).then(([own, market]) => [...own, ...market])
  shelf = { at: Date.now(), products }
  return products
}

const watchers = new Set<() => void>()
/** After the shop adds or removes something of its own: every open list asks again. */
export function reloadCatalog() {
  shelf = null
  for (const watcher of [...watchers]) watcher()
}

/**
 * What the shop uploaded for itself and what suppliers on the platform sell. Hook for the pages
 * that list it and the editor that uses it.
 */
export function useSupplierCatalog(): CatalogProduct[] {
  const [products, setProducts] = useState<CatalogProduct[]>([])
  useEffect(() => {
    let live = true
    const load = () => void loadCatalog().then((list) => live && setProducts(list))
    load()
    watchers.add(load)
    return () => {
      live = false
      watchers.delete(load)
    }
  }, [])
  return products
}

/** For a shop: the suppliers' shelf, with prices, sizes and a phone to call. */
export function SupplierCatalog({ products: all }: { products: CatalogProduct[] }) {
  const { lang, t } = useT()
  const products = all.filter((product) => !product.own)
  if (products.length === 0)
    return <p className="text-muted-foreground text-sm">{t('m_noProducts')}</p>
  const categories = [...new Set(products.map((p) => p.category))]
  return (
    <div data-testid="supplier-catalog">
      <p className="mb-4 text-muted-foreground text-sm">{t('m_supplierHint')}</p>
      {categories.map((category) => (
        <section className="mb-7" key={category}>
          <h2 className="mb-2.5 font-medium text-muted-foreground text-xs">
            {t(`pc_${category}`)}
          </h2>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {products
              .filter((p) => p.category === category)
              .map((p) => (
                <li
                  className="flex flex-col gap-1 rounded-xl border border-border/60 bg-background p-2 text-xs"
                  data-product={p.name}
                  key={p.id}
                >
                  <span className="relative block aspect-square overflow-hidden rounded-lg bg-accent">
                    {p.photoUrl && (
                      <img
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                        src={p.photoUrl}
                      />
                    )}
                    {p.modelUrl && (
                      <span
                        className="absolute right-1.5 bottom-1.5 rounded-md bg-black/70 p-1 text-white"
                        title={t(p.modelBy === 'ai' ? 'm_modelAi' : 'm_modelBox')}
                      >
                        <Box className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </span>
                  <span className="truncate font-medium text-sm">{p.name}</span>
                  <span className="tabular-nums">
                    {formatMoney(lang, p.price, CURRENCY)} / {t(`u_${p.unit}`)}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {p.shape === 'surface'
                      ? `${p.width} × ${p.height}`
                      : `${p.width} × ${p.height} × ${p.depth}`}{' '}
                    {t('mm')}
                  </span>
                  {p.note && <span className="text-muted-foreground">{p.note}</span>}
                  <span className="mt-auto border-border/60 border-t pt-1 text-muted-foreground">
                    {p.supplier.name} · {p.supplier.city}
                    <a
                      className="block text-foreground underline-offset-2 hover:underline"
                      href={`tel:${p.supplier.phone.replace(/[^\d+]/g, '')}`}
                    >
                      {p.supplier.phone}
                    </a>
                  </span>
                </li>
              ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
