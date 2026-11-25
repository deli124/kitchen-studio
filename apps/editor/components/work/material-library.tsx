'use client'

import { FINISHES, type FinishKind } from '@kitchen/quote/finishes'
import type { MessageKey } from '@kitchen/quote/messages'
import cc0Items from '@pascal-app/editor/items/cc0'
import ksItems from '@pascal-app/editor/items/ks'
import { useState } from 'react'
import swatches from '@/lib/finish-swatches.json'
import { useT } from '../kitchen/lang'
import { SupplierCatalog, useSupplierCatalog } from '../market/supplier-catalog'

type Model = {
  id: string
  category: string
  name: string
  names?: Partial<Record<string, string>>
  thumbnail: string
  dimensions: number[]
}
const MODELS = [...ksItems, ...cc0Items] as unknown as Model[]
const SWATCHES = swatches as Record<string, { color: string | null; image: string | null }>

export function MaterialLibrary({
  hidden: initial,
  canEdit,
}: {
  hidden: string[]
  canEdit: boolean
}) {
  const { lang, t } = useT()
  const [tab, setTab] = useState<'finishes' | 'models' | 'suppliers'>('finishes')
  const supplied = useSupplierCatalog()
  const [hidden, setHidden] = useState(() => new Set(initial))
  const [failed, setFailed] = useState(false)
  const toggle = async (ref: string) => {
    const next = new Set(hidden)
    if (!next.delete(ref)) next.add(ref)
    setHidden(next)
    const response = await fetch('/api/kitchen/finishes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ hidden: [...next] }),
    }).catch(() => null)
    setFailed(!response?.ok)
    if (!response?.ok) setHidden(hidden)
  }
  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="font-semibold text-lg">{t('materialsPage')}</h1>
      <div className="mt-4 mb-5 flex gap-1.5" role="tablist">
        {(['finishes', 'models', 'suppliers'] as const).map((id) => (
          <button
            aria-selected={tab === id}
            className="rounded-lg border border-border px-4 py-1.5 text-sm hover:bg-accent aria-selected:border-amber-400/60 aria-selected:bg-amber-400/10"
            key={id}
            onClick={() => setTab(id)}
            role="tab"
            type="button"
          >
            {t(
              id === 'finishes'
                ? 'finishesTab'
                : id === 'models'
                  ? 'modelsTab'
                  : 'm_supplierCatalog',
            )}{' '}
            <span className="text-muted-foreground">
              {id === 'finishes'
                ? FINISHES.length
                : id === 'models'
                  ? MODELS.length
                  : supplied.length}
            </span>
          </button>
        ))}
      </div>
      {failed && (
        <p className="mb-3 text-destructive text-sm" role="alert">
          {t('saveFailed')}
        </p>
      )}
      {tab === 'finishes' ? (
        <>
          {canEdit && <p className="mb-4 text-muted-foreground text-sm">{t('materialsHint')}</p>}
          {(['color', 'wood', 'stone', 'metal'] as FinishKind[]).map((kind) => (
            <section className="mb-7" key={kind}>
              <h2 className="mb-2.5 font-medium text-muted-foreground text-xs">
                {t(`kind_${kind}`)}
              </h2>
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8">
                {FINISHES.filter((f) => f.kind === kind).map((f) => {
                  const swatch = SWATCHES[f.ref]
                  const off = hidden.has(f.ref)
                  return (
                    <li key={f.ref}>
                      <label
                        className={`block ${canEdit ? 'cursor-pointer' : ''} ${off ? 'opacity-40' : ''}`}
                      >
                        <span
                          className="relative block aspect-square rounded-xl border border-border bg-center bg-cover"
                          style={{
                            backgroundColor: swatch?.color ?? undefined,
                            backgroundImage: swatch?.image ? `url(${swatch.image})` : undefined,
                          }}
                        >
                          {canEdit && (
                            <input
                              checked={!off}
                              className="absolute top-2 right-2 h-4 w-4 accent-amber-500"
                              onChange={() => void toggle(f.ref)}
                              type="checkbox"
                            />
                          )}
                        </span>
                        <span className="mt-1 block truncate text-xs">{f.names[lang]}</span>
                      </label>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </>
      ) : tab === 'suppliers' ? (
        <SupplierCatalog products={supplied} />
      ) : (
        (['furniture', 'appliance', 'bathroom', 'kitchen', 'outdoor'] as const).map((category) => (
          <section className="mb-7" key={category}>
            <h2 className="mb-2.5 font-medium text-muted-foreground text-xs">
              {t(`cat_${category}` as MessageKey)}
            </h2>
            <ul className="grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-7 xl:grid-cols-8">
              {MODELS.filter((m) => m.category === category).map((m) => (
                <li key={m.id}>
                  <span className="block aspect-square overflow-hidden rounded-xl border border-border/60 bg-accent p-1.5">
                    <img
                      alt=""
                      className="h-full w-full object-contain"
                      loading="lazy"
                      src={m.thumbnail}
                    />
                  </span>
                  <span className="mt-1 block truncate text-xs">{m.names?.[lang] ?? m.name}</span>
                  <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                    {m.dimensions.map((d) => Math.round(d * 100)).join(' × ')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  )
}
