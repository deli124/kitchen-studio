import type { PriceBook, ProjectOptions } from '@kitchen/quote/price-book'
import type { SceneGraphLike } from '@kitchen/quote/types'
import type { SurfacePrice } from '@kitchen/quote/work-keys'
import { PROJECT_ID, readOptions, visiblePriceBook } from './kitchen-store'
import { catalog } from './market'
import { getSceneOperations } from './scene-store-server'
import { ownCatalog } from './shop-assets'
import { surfacePrices } from './surface-prices'

export type KitchenProject = {
  id: string
  name: string
  updatedAt: string
  graph: SceneGraphLike
  book: PriceBook
  options: ProjectOptions
  /** The priced tiles, boards and wallpapers a floor or a wall of it may be laid with. */
  surfaces: SurfacePrice[]
}

export async function loadKitchenProject(id: string): Promise<KitchenProject | null> {
  if (!PROJECT_ID.test(id)) return null
  const operations = await getSceneOperations()
  const scene = await operations.loadStoredScene(id)
  if (!scene) return null
  const [book, options, own, market] = await Promise.all([
    visiblePriceBook(),
    readOptions(id),
    ownCatalog(),
    catalog(),
  ])
  return {
    id,
    name: scene.name,
    updatedAt: scene.updatedAt,
    graph: scene.graph as unknown as SceneGraphLike,
    book,
    options,
    surfaces: surfacePrices([...own, ...market]),
  }
}
