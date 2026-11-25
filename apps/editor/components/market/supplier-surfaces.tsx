'use client'

import { formatMoney } from '@kitchen/quote/messages'
import {
  type MaterialCatalogItem,
  registerLibraryMaterials,
  toLibraryMaterialRef,
  unregisterLibraryMaterials,
} from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useEffect, useMemo } from 'react'
import type { CatalogProduct } from '@/lib/market'
import { useT } from '../kitchen/lang'

const CURRENCY = 'KZT'

/** The id a supplier's tile, board or panel goes by in the material library. */
export const surfaceMaterialId = (product: Pick<CatalogProduct, 'id'>) => `market-${product.id}`

/** Something laid or stuck on, with the picture that makes it one. */
export const isSurface = (product: CatalogProduct) =>
  product.shape === 'surface' && product.photoUrl !== null

const KIND: Partial<Record<CatalogProduct['category'], MaterialCatalogItem['category']>> = {
  tile: 'tile',
  flooring: 'wood',
  wallPanel: 'wood',
  worktop: 'stone',
  front: 'wood',
}

/**
 * A supplier's surface as a material: its photo is one piece, laid edge to edge at the piece's real
 * size, so a 600 mm tile comes out 600 mm in the room.
 */
export function surfaceMaterial(product: CatalogProduct): MaterialCatalogItem {
  return {
    id: surfaceMaterialId(product),
    label: `${product.name} · ${product.supplier.name}`,
    category: KIND[product.category] ?? 'tile',
    source: 'workspace',
    surfaces: ['floor', 'wall'],
    previewThumbnailUrl: product.photoUrl!,
    preset: {
      maps: { albedoMap: product.photoUrl! },
      mapProperties: {
        color: '#ffffff',
        roughness: product.category === 'tile' ? 0.35 : 0.6,
        metalness: 0,
        // Repeats per metre: one piece per its own width and length.
        repeatX: 1000 / product.width,
        repeatY: 1000 / product.height,
        rotation: 0,
        wrapS: 'Repeat',
        wrapT: 'Repeat',
        normalScaleX: 1,
        normalScaleY: 1,
        emissiveIntensity: 1,
        displacementScale: 0,
        transparent: false,
        flipY: true,
        bumpScale: 1,
        emissiveColor: '#000000',
        aoMapIntensity: 1,
        side: 0,
        opacity: 1,
        lightMapIntensity: 1,
      },
    },
  }
}

/**
 * Makes suppliers' surfaces known to the editor for as long as a project is open, so a floor laid
 * with one is drawn with it the next time the project opens too.
 */
export function useSupplierSurfaces(products: CatalogProduct[]) {
  const materials = useMemo(() => products.filter(isSurface).map(surfaceMaterial), [products])
  useEffect(() => {
    registerLibraryMaterials(materials)
    return () => unregisterLibraryMaterials(materials.map((material) => material.id))
  }, [materials])
}

/** Pick a tile or a board, then click the floors and walls it goes on. */
export function SurfacePicker({ products }: { products: CatalogProduct[] }) {
  const { lang, t } = useT()
  const painting = useEditor((s) => s.mode === 'material-paint')
  const active = useEditor((s) => s.activePaintMaterial?.materialPreset)
  const surfaces = products.filter(isSurface)
  if (surfaces.length === 0) return null
  const stop = () => useEditor.getState().setMode('select')
  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border p-3"
      data-testid="surface-picker"
    >
      <h3 className="font-medium">{t('m_layTitle')}</h3>
      <p className="text-muted-foreground text-xs">{t(painting ? 'm_layNow' : 'm_layHint')}</p>
      <ul className="grid grid-cols-3 gap-2">
        {surfaces.map((product) => {
          const ref = toLibraryMaterialRef(surfaceMaterialId(product))
          const chosen = painting && active === ref
          return (
            <li key={product.id}>
              <button
                aria-pressed={chosen}
                className={`flex w-full flex-col gap-1 rounded-lg border p-1 text-left text-xs transition-colors hover:bg-accent ${
                  chosen ? 'border-primary bg-primary/15' : 'border-border'
                }`}
                data-surface-product={product.name}
                onClick={() => {
                  const editor = useEditor.getState()
                  editor.setPhase('building')
                  editor.armMaterialPaint({ materialPreset: ref, sourceTarget: 'slab' })
                }}
                title={`${product.name} · ${product.supplier.name}`}
                type="button"
              >
                <img
                  alt=""
                  className="aspect-square w-full rounded-md object-cover"
                  loading="lazy"
                  src={product.photoUrl!}
                />
                <span className="truncate">{product.name}</span>
                <span className="truncate text-muted-foreground tabular-nums">
                  {formatMoney(lang, product.price, CURRENCY)}/{t(`u_${product.unit}`)}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {painting && (
        <button
          className="flex min-h-9 items-center justify-center rounded-lg border border-border px-3 text-sm hover:bg-accent"
          onClick={stop}
          type="button"
        >
          {t('m_layDone')}
        </button>
      )}
    </section>
  )
}
