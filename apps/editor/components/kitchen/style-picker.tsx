'use client'

import { HOME_STYLES, STYLE_IDS, type StyleId, styleUpdates } from '@kitchen/quote'
import {
  type AnyNodeId,
  getCatalogMaterialById,
  getMaterialSwatch,
  runAsSingleSceneHistoryStep,
  useScene,
} from '@pascal-app/core'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useT } from './lang'

const colour = (ref: string) => {
  const material = getCatalogMaterialById(ref.replace(/^library:/, ''))
  return material ? getMaterialSwatch(material) : null
}

/** One look as three patches: the fronts, the worktop and the floor. */
function Patches({ id }: { id: StyleId }) {
  const style = HOME_STYLES[id]
  return (
    <span className="flex h-6 w-full overflow-hidden rounded-md border border-border">
      {[style.frontLower, style.worktop, style.floor].map((ref) => {
        const swatch = colour(ref)
        return (
          <span
            className="flex-1 bg-center bg-cover"
            key={ref}
            style={{
              backgroundColor: swatch?.color ?? '#ccc',
              backgroundImage: swatch?.imageUrl ? `url(${swatch.imageUrl})` : undefined,
            }}
          />
        )
      })}
    </span>
  )
}

/** The looks to choose from. `none` adds a first choice that leaves things as they are. */
export function StyleChoice({
  value,
  none = false,
  onPick,
}: {
  value: StyleId | null
  none?: boolean
  onPick: (id: StyleId | null) => void
}) {
  const { t } = useT()
  const button = (id: StyleId | null) => (
    <button
      aria-pressed={value === id}
      className={`flex min-w-0 flex-col gap-1 rounded-lg border p-1.5 text-left text-xs transition-colors hover:bg-accent ${
        value === id ? 'border-primary bg-primary/15' : 'border-border'
      }`}
      data-style={id ?? 'none'}
      key={id ?? 'none'}
      onClick={() => onPick(id)}
      type="button"
    >
      {id ? (
        <Patches id={id} />
      ) : (
        <span className="h-6 w-full rounded-md border border-border border-dashed" />
      )}
      <span className="line-clamp-2 leading-tight">{t(id ? `st_${id}` : 'st_keep')}</span>
    </button>
  )
  return (
    <div className={`grid gap-1.5 ${none ? 'grid-cols-3' : 'grid-cols-4'}`}>
      {none && button(null)}
      {STYLE_IDS.map(button)}
    </div>
  )
}

/**
 * A look for the whole home that is open: one click changes the fronts, worktops and handles of
 * every cabinet, the floors and the colour of the walls, as one step that can be undone.
 */
const depth = () => useScene.temporal.getState().pastStates.length
const subscribeDepth = (listener: () => void) => useScene.temporal.subscribe(listener)

export function StylePicker() {
  const { t } = useT()
  // The look picked last, and how deep the history was once it was laid: undone, it is not lit.
  const [last, setLast] = useState<{ id: StyleId; depth: number } | null>(null)
  const now = useSyncExternalStore(subscribeDepth, depth, () => 0)
  // Once undone it stays unlit: what is done after that is not the look.
  useEffect(() => {
    if (last && now < last.depth) setLast(null)
  }, [now, last])
  const apply = (id: StyleId | null) => {
    if (!id) return
    const scene = useScene.getState()
    const updates = styleUpdates({ nodes: scene.nodes as never }, HOME_STYLES[id])
    runAsSingleSceneHistoryStep(useScene, () => {
      for (const update of updates) scene.updateNode(update.id as AnyNodeId, update.data as never)
    })
    setLast({ id, depth: depth() })
  }
  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-border p-3"
      data-testid="style-picker"
    >
      <h3 className="font-medium">{t('st_title')}</h3>
      <p className="text-muted-foreground text-xs">{t('st_hint')}</p>
      <StyleChoice onPick={apply} value={last?.id ?? null} />
    </section>
  )
}
