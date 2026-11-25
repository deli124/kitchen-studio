'use client'

import { formatMoney, type MessageKey } from '@kitchen/quote/messages'
import {
  getCatalogMaterialById,
  getMaterialSwatch,
  type MaterialCatalogItem,
  registerLibraryMaterials,
  toLibraryMaterialRef,
  unregisterLibraryMaterials,
} from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useEffect, useMemo, useState } from 'react'
import type { CatalogProduct } from '@/lib/market'
import { useT } from '../kitchen/lang'
import { OwnAssets } from './own-assets'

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
    label: product.own ? product.name : `${product.name} · ${product.supplier.name}`,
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

/** What the app itself brings for floors and walls, so a room can be finished with no supplier. */
const BUILT_IN = {
  floor: {
    m_gWood: [
      'wood-floorplank1',
      'wood-woodparquet14',
      'wood-woodparquet121',
      'wood-woodplank48',
      'wood-hungarianparquet10',
      'wood-hungarianparquet2',
      'wood-finewood27',
      'wood-woodfine22',
      'wood-squareparquet23',
    ],
    m_gTile: [
      'flooring-tile85a',
      'flooring-ceramic53',
      'flooring-statuarettowhite',
      'flooring-lightceramic24',
      'flooring-tile79',
      'flooring-terrazzo19',
      'flooring-tile86',
      'flooring-darkceramic22',
      'concrete-polished',
    ],
  },
  wall: {
    m_gPaint: [
      'preset-white',
      'preset-softwhite',
      'preset-cream',
      'preset-beige',
      'preset-sand',
      'preset-greige',
      'preset-lightgrey',
      'preset-midgrey',
      'preset-blush',
      'preset-peach',
      'preset-paleyellow',
      'preset-mint',
      'preset-sage',
      'preset-paleteal',
      'preset-powderblue',
      'preset-lavender',
      'preset-terracotta',
      'preset-charcoal',
    ],
    m_gPlaster: [
      'concrete-plaster',
      'concrete-stucco',
      'concrete-drywall',
      'concrete-raw',
      'flooring-tiles3',
      'flooring-tiles4',
      'flooring-tile20',
      'flooring-statuarettowhite',
      'flooring-wallstone1',
    ],
  },
} as const

type Tab = 'floor' | 'wall' | 'suppliers' | 'mine'

/** Pick a finish, then click the floors and walls it goes on. */
export function SurfacePicker({ products }: { products: CatalogProduct[] }) {
  const { lang, t } = useT()
  const painting = useEditor((s) => s.mode === 'material-paint')
  const active = useEditor((s) => s.activePaintMaterial?.materialPreset)
  const surfaces = products.filter((product) => isSurface(product) && !product.own)
  const [tab, setTab] = useState<Tab>('floor')
  const stop = () => useEditor.getState().setMode('select')
  const arm = (ref: string) => {
    const editor = useEditor.getState()
    editor.setPhase('building')
    editor.armMaterialPaint({ materialPreset: ref, sourceTarget: 'slab' })
  }
  const tabs: Tab[] =
    surfaces.length > 0 ? ['floor', 'wall', 'suppliers', 'mine'] : ['floor', 'wall', 'mine']
  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border p-3"
      data-testid="surface-picker"
    >
      <h3 className="font-medium">{t('m_layTitle')}</h3>
      <p className="text-muted-foreground text-xs">{t(painting ? 'm_layNow' : 'm_layHint')}</p>
      <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
        {tabs.map((name) => (
          <button
            aria-selected={tab === name}
            className={`min-h-8 flex-1 rounded-md px-2 text-xs transition-colors ${
              tab === name ? 'bg-background font-medium shadow-sm' : 'text-muted-foreground'
            }`}
            data-surface-tab={name}
            key={name}
            onClick={() => setTab(name)}
            role="tab"
            type="button"
          >
            {t(`m_tab_${name}`)}
          </button>
        ))}
      </div>
      {tab === 'mine' && (
        <OwnAssets
          active={painting ? active : undefined}
          arm={arm}
          products={products.filter((product) => product.own)}
        />
      )}
      {(tab === 'floor' || tab === 'wall') &&
        Object.entries(BUILT_IN[tab]).map(([group, ids]) => (
          <div className="flex flex-col gap-1.5" key={group}>
            <h4 className="text-muted-foreground text-xs">{t(group as MessageKey)}</h4>
            <ul className="grid grid-cols-6 gap-1.5">
              {(ids as readonly string[]).map((id) => {
                const item = getCatalogMaterialById(id)
                if (!item) return null
                const swatch = getMaterialSwatch(item)
                const ref = toLibraryMaterialRef(id)
                const chosen = painting && active === ref
                return (
                  <li key={id}>
                    <button
                      aria-label={item.label}
                      aria-pressed={chosen}
                      className={`block aspect-square w-full overflow-hidden rounded-md border-2 transition-transform hover:scale-105 ${
                        chosen ? 'border-primary ring-2 ring-primary/40' : 'border-border'
                      }`}
                      data-built-in={id}
                      onClick={() => arm(ref)}
                      style={{ backgroundColor: swatch.color }}
                      title={item.label}
                      type="button"
                    >
                      {swatch.imageUrl && (
                        <img
                          alt=""
                          className="h-full w-full object-cover"
                          loading="lazy"
                          src={swatch.imageUrl}
                        />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      {tab === 'suppliers' && (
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
                  onClick={() => arm(ref)}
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
      )}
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
