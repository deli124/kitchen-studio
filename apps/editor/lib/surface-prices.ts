import type { SurfacePrice } from '@kitchen/quote/work-keys'
import type { CatalogProduct } from './market'

// What a quote needs to know of the tiles, boards and wallpapers a floor or a wall can be laid
// with. Kept apart from the picker that lays them, so the pages that only print a quote can use it.

/** The id a supplier's tile, board or panel goes by in the material library. */
export const surfaceMaterialId = (product: Pick<CatalogProduct, 'id'>) => `market-${product.id}`

/** What a floor or a wall names it by once it is laid with it: the library's own way of naming. */
export const surfaceRef = (product: Pick<CatalogProduct, 'id'>) =>
  `library:${surfaceMaterialId(product)}`

/** Something laid or stuck on, with the picture that makes it one. */
export const isSurface = (product: CatalogProduct) =>
  product.shape === 'surface' && product.photoUrl !== null

/** What the quote needs of each surface: its price, and whether laying it is a tiler's work. */
export function surfacePrices(products: readonly CatalogProduct[]): SurfacePrice[] {
  return products.filter(isSurface).map((product) => ({
    ref: surfaceRef(product),
    name: product.name,
    unit: product.unit,
    price: product.price,
    width: product.width,
    height: product.height,
    tile: product.category === 'tile',
  }))
}
