import type { AssetInput } from '@pascal-app/core'
import cc0Items from './cc0-items.json'
import ksItems from './ks-items.json'

/**
 * A catalog tile: the asset plus optional editor placement metadata.
 * `tool` names the placement tool the tile arms (defaults to the generic
 * `'item'` drop tool) — kinds drawn by their own registry tool (e.g. the
 * modular cabinet) point at that tool id instead.
 */
export type CatalogItem = AssetInput & {
  tool?: string
  /** The name in the languages the shops use; `name` is English. */
  names?: Partial<Record<string, string>>
}

export function catalogLabel(item: AssetInput & { names?: Partial<Record<string, string>> }, locale: string): string {
  return item.names?.[locale.split('-')[0]!] ?? item.name
}

/**
 * Kitchen Studio ships its own models (scripts/make-furniture.py) and CC0 ones (see CC0_ASSETS.md). The upstream
 * catalog had no credits and was loaded from the upstream project's own cloud storage.
 */
export const CATALOG_ITEMS: CatalogItem[] = [
  {
    id: 'cabinet',
    tool: 'cabinet',
    category: 'furniture',
    name: 'Modular Cabinet',
    tags: [
      'cabinet',
      'cupboard',
      'storage',
      'kitchen',
      'pantry',
      'wood',
      'timber',
      'modern',
      'contemporary',
      'minimalist',
      'organization',
      'furniture',
    ],
    thumbnail: '/icons/kitchen.webp',
    src: '/items/cc0/drawer_cabinet/model.glb',
    dimensions: [1.65, 1.09, 0.77],
    offset: [0, 0.0004, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    surface: { height: 1.09 },
  },
  ...(ksItems as unknown as CatalogItem[]),
  ...(cc0Items as unknown as CatalogItem[]),
]
