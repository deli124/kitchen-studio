'use client'

import { formatMoney, type MessageKey } from '@kitchen/quote/messages'
import { DEFAULT_TILING, TILE_PATTERNS, type TilePattern } from '@kitchen/quote/tiling'
import {
  getCatalogMaterialById,
  getMaterialSwatch,
  type MaterialCatalogItem,
  registerLibraryMaterials,
  toLibraryMaterialRef,
  unregisterLibraryMaterials,
} from '@pascal-app/core'
import { useEditor, useScene } from '@pascal-app/editor'
import { useEffect, useMemo, useState } from 'react'
import type { CatalogProduct } from '@/lib/market'
import { isSurface, surfaceMaterialId, surfaceRef } from '@/lib/surface-prices'
import { patternPicture, patternPlacement, patternRows } from '@/lib/tile-pattern'
import { useT } from '../kitchen/lang'
import { useLiveQuote } from '../kitchen/live-quote'
import { OwnAssets } from './own-assets'

const CURRENCY = 'KZT'

export { isSurface, surfaceMaterialId }

const KIND: Partial<Record<CatalogProduct['category'], MaterialCatalogItem['category']>> = {
  tile: 'tile',
  flooring: 'wood',
  wallPanel: 'wood',
  worktop: 'stone',
  front: 'wood',
}

/** What is laid piece by piece, and so can be laid in a pattern: wallpaper and panels are not. */
const isLaid = (product: CatalogProduct) =>
  product.category === 'tile' || product.category === 'flooring'

/**
 * A supplier's surface as a material: its photo is one piece, laid edge to edge at the piece's real
 * size, so a 600 mm tile comes out 600 mm in the room. A tile or a board follows the project's
 * pattern: turned for a diagonal lay, and for a bond drawn from `picture`, the photo set out row
 * over row; until that picture is made it is laid straight.
 */
export function surfaceMaterial(
  product: CatalogProduct,
  pattern: TilePattern = 'straight',
  picture?: string,
): MaterialCatalogItem {
  const bonded = patternRows(pattern).length > 1
  const laid = isLaid(product) && (!bonded || picture) ? pattern : 'straight'
  const placement = patternPlacement(product.width, product.height, laid)
  return {
    id: surfaceMaterialId(product),
    label: product.own ? product.name : `${product.name} · ${product.supplier.name}`,
    category: KIND[product.category] ?? 'tile',
    source: 'workspace',
    surfaces: ['floor', 'wall'],
    previewThumbnailUrl: product.photoUrl!,
    preset: {
      maps: { albedoMap: laid !== 'straight' && picture ? picture : product.photoUrl! },
      mapProperties: {
        color: '#ffffff',
        roughness: product.category === 'tile' ? 0.35 : 0.6,
        metalness: 0,
        // Repeats per metre: one piece per its own width and length, or one picture of a bond.
        repeatX: placement.repeatX,
        repeatY: placement.repeatY,
        rotation: placement.rotation,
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
export function useSupplierSurfaces(products: CatalogProduct[], pattern: TilePattern = 'straight') {
  // A bond needs a picture of its own for every tile. Only the tiles that are laid somewhere, and
  // the one about to be, get one: a shop may have hundreds.
  const laidWith = useScene((s) => {
    const refs = new Set<string>()
    const take = (value: unknown) => {
      if (typeof value === 'string' && value.startsWith('library:market-')) refs.add(value)
    }
    for (const node of Object.values(s.nodes) as Record<string, unknown>[]) {
      if (node.type !== 'zone' && node.type !== 'wall' && node.type !== 'slab') continue
      take((node.floor as { finish?: unknown } | undefined)?.finish)
      take(node.wallMaterial)
      for (const over of (node.wallOverrides as { finish?: unknown }[] | undefined) ?? [])
        take(over.finish)
      for (const slot of Object.values((node.slots as Record<string, unknown> | undefined) ?? {}))
        take(slot)
    }
    return [...refs].sort().join(' ')
  })
  const armed = useEditor((s) => s.activePaintMaterial?.materialPreset)
  const [pictures, setPictures] = useState<Record<string, string>>({})
  useEffect(() => {
    if (patternRows(pattern).length === 1) return
    let live = true
    const wanted = new Set([...laidWith.split(' '), armed])
    for (const product of products) {
      if (!isSurface(product) || !isLaid(product) || !wanted.has(surfaceRef(product))) continue
      const key = `${pattern} ${product.photoUrl}`
      void patternPicture(product.photoUrl!, pattern).then((picture) => {
        if (live && picture) setPictures((all) => (all[key] ? all : { ...all, [key]: picture }))
      })
    }
    return () => {
      live = false
    }
  }, [products, pattern, laidWith, armed])
  const materials = useMemo(
    () =>
      products
        .filter(isSurface)
        .map((product) =>
          surfaceMaterial(product, pattern, pictures[`${pattern} ${product.photoUrl}`]),
        ),
    [products, pattern, pictures],
  )
  useEffect(() => {
    registerLibraryMaterials(materials)
    return () => unregisterLibraryMaterials(materials.map((material) => material.id))
  }, [materials])
  return Object.keys(pictures).filter((key) => key.startsWith(`${pattern} `)).length
}

/**
 * Keeps the suppliers' and the shop's own surfaces known to the editor while a project is open,
 * laid in the pattern the project names. Stands inside the live quote, where the project's choices
 * are.
 */
export function SupplierSurfaces({ products }: { products: CatalogProduct[] }) {
  const { options } = useLiveQuote()
  const pattern = options?.site.tile?.pattern ?? DEFAULT_TILING.pattern
  const pictures = useSupplierSurfaces(products, pattern)
  return <span data-pattern={pattern} data-pictures={pictures} data-testid="tile-pictures" hidden />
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
  const { options, setOptions } = useLiveQuote()
  const tile = options?.site.tile ?? DEFAULT_TILING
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
      {options && !options.works.enabled && (
        <p
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-amber-500/10 px-2.5 py-2 text-amber-700 text-xs dark:text-amber-300"
          data-testid="surface-not-priced"
        >
          <span>{t('m_notPriced')}</span>
          <button
            className="font-medium underline underline-offset-2"
            onClick={() => setOptions({ ...options, works: { ...options.works, enabled: true } })}
            type="button"
          >
            {t('m_pricedOn')}
          </button>
        </p>
      )}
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
      {options && products.some((product) => isSurface(product) && isLaid(product)) && (
        <label
          className="flex items-center justify-between gap-2 text-muted-foreground text-xs"
          title={t('tilePatternHint')}
        >
          {t('tilePattern')}
          <select
            className="h-8 rounded-lg border border-border bg-background px-1 text-foreground text-xs"
            data-testid="lay-pattern"
            onChange={(event) =>
              setOptions({
                ...options,
                site: {
                  ...options.site,
                  tile: { ...tile, pattern: event.target.value as TilePattern },
                },
              })
            }
            value={tile.pattern}
          >
            {TILE_PATTERNS.map((pattern) => (
              <option key={pattern} value={pattern}>
                {t(`tp_${pattern}`)}
              </option>
            ))}
          </select>
        </label>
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
