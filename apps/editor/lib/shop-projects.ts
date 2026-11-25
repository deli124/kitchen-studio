import type { ProjectOptions } from '@kitchen/quote/price-book'
import { readOptions } from './kitchen-store'
import { getSceneOperations } from './scene-store-server'
import { sceneThumbnailUrl } from './scene-thumbnails'

export type ShopProject = {
  id: string
  name: string
  version: number
  updatedAt: string
  thumbnailUrl: string | null
  customer: ProjectOptions['customer']
  order: ProjectOptions['order']
}

/** Everything the shop has, newest first. */
export async function shopProjects(limit = 500): Promise<ShopProject[]> {
  const operations = await getSceneOperations()
  const scenes = await operations.listScenes({ limit })
  return Promise.all(
    scenes.map(async (scene) => {
      const [options, thumbnail] = await Promise.all([
        readOptions(scene.id),
        sceneThumbnailUrl(scene.id),
      ])
      return {
        id: scene.id,
        name: scene.name,
        version: scene.version,
        updatedAt: scene.updatedAt,
        thumbnailUrl: scene.thumbnailUrl ?? thumbnail,
        customer: options.customer,
        order: options.order,
      }
    }),
  )
}
