import type { PriceBook, ProjectOptions } from '@kitchen/quote/price-book'
import type { SceneGraphLike } from '@kitchen/quote/types'
import { PROJECT_ID, readOptions, visiblePriceBook } from './kitchen-store'
import { getSceneOperations } from './scene-store-server'

export type KitchenProject = {
  id: string
  name: string
  updatedAt: string
  graph: SceneGraphLike
  book: PriceBook
  options: ProjectOptions
}

export async function loadKitchenProject(id: string): Promise<KitchenProject | null> {
  if (!PROJECT_ID.test(id)) return null
  const operations = await getSceneOperations()
  const scene = await operations.loadStoredScene(id)
  if (!scene) return null
  const [book, options] = await Promise.all([visiblePriceBook(), readOptions(id)])
  return {
    id,
    name: scene.name,
    updatedAt: scene.updatedAt,
    graph: scene.graph as unknown as SceneGraphLike,
    book,
    options,
  }
}
