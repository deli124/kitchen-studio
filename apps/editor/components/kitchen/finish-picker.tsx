'use client'

import {
  FINISHES,
  type FinishTarget,
  finishesInUse,
  finishName,
  finishUpdates,
  type MessageKey,
  type SceneGraphLike,
} from '@kitchen/quote'
import {
  type AnyNodeId,
  getCatalogMaterialById,
  getMaterialSwatch,
  useScene,
} from '@pascal-app/core'
import { useT } from './lang'

const TARGETS: FinishTarget[] = ['frontLower', 'frontUpper', 'worktop', 'carcass', 'handle']

/** Paints every matching cabinet at once, as one undo step. Single cabinets can still be painted by hand. */
export function FinishPicker({
  nodes,
  hidden,
}: {
  nodes: SceneGraphLike['nodes']
  hidden: readonly string[]
}) {
  const { lang, t } = useT()
  const graph = { nodes }
  const apply = (target: FinishTarget, ref: string) => {
    const state = useScene.getState()
    const updates = finishUpdates(
      { nodes: state.nodes as unknown as SceneGraphLike['nodes'] },
      target,
      ref,
    )
    state.applyNodeChanges({
      update: updates.map((u) => ({ id: u.id as AnyNodeId, data: u.data as never })),
    })
  }
  return (
    <div className="flex flex-col gap-3">
      {TARGETS.map((target) => {
        const used = finishesInUse(graph, target)
        if (used.length === 0) return null
        const label = used.length > 1 ? t('mixed') : finishName(used[0]!, lang)
        return (
          <fieldset key={target}>
            <legend className="mb-1.5 flex w-full justify-between gap-2 text-muted-foreground text-xs">
              <span>{t(`t_${target}` as MessageKey)}</span>
              <span>{label}</span>
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {FINISHES.filter(
                (finish) =>
                  finish.targets.includes(target) &&
                  (!hidden.includes(finish.ref) || used.includes(finish.ref)),
              ).map((finish) => {
                const material = getCatalogMaterialById(finish.ref.slice('library:'.length))
                const swatch = material ? getMaterialSwatch(material) : null
                const active = used.length === 1 && used[0] === finish.ref
                return (
                  <button
                    aria-label={`${t(`t_${target}` as MessageKey)}: ${finish.names[lang]}`}
                    aria-pressed={active}
                    className="h-8 w-8 rounded-lg border border-border bg-center bg-cover outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring aria-pressed:outline aria-pressed:outline-2 aria-pressed:outline-amber-400"
                    key={finish.ref}
                    onClick={() => apply(target, finish.ref)}
                    style={{
                      backgroundColor: swatch?.color,
                      backgroundImage: swatch?.imageUrl ? `url(${swatch.imageUrl})` : undefined,
                    }}
                    title={finish.names[lang]}
                    type="button"
                  />
                )
              })}
            </div>
          </fieldset>
        )
      })}
    </div>
  )
}
