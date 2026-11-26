import { describe, expect, test } from 'bun:test'
import { toLibraryMaterialRef } from '@pascal-app/core'
import type { CatalogProduct } from './market'
import { surfaceMaterialId, surfacePrices, surfaceRef } from './surface-prices'

const product = (over: Partial<CatalogProduct>): CatalogProduct =>
  ({
    id: 'abc123',
    name: 'Tile 600',
    shape: 'surface',
    category: 'flooring',
    unit: 'm2',
    price: 8500,
    width: 600,
    height: 600,
    photoUrl: '/photo.webp',
    ...over,
  }) as CatalogProduct

describe('surface prices', () => {
  test('a laid surface is named the way the editor names it', () => {
    const tile = product({})
    expect(surfaceRef(tile)).toBe(toLibraryMaterialRef(surfaceMaterialId(tile)))
  })

  test('only what can be laid is counted, and a tile is known for one', () => {
    const prices = surfacePrices([
      product({}),
      product({ id: 'tile', category: 'tile' }),
      product({ id: 'chair', shape: 'object' }),
      product({ id: 'nopic', photoUrl: null }),
    ])
    expect(prices.map((p) => [p.ref, p.tile])).toEqual([
      ['library:market-abc123', false],
      ['library:market-tile', true],
    ])
    expect(prices[0]).toMatchObject({ name: 'Tile 600', unit: 'm2', price: 8500, width: 600 })
  })
})
