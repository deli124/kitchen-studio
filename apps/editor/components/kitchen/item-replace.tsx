'use client'

// Replace: the left panel lists only things of the same kind as the selected piece, the piece
// itself first and marked as the original. A click swaps the model in where the piece stands,
// facing the same way; however many are tried, undo goes back to the original in one step, and so
// does "put the original back".
import { type KindSource, sameKind, wallGaps } from '@kitchen/quote'
import type { MessageKey } from '@kitchen/quote/messages'
import {
  type AnyNode,
  type AnyNodeId,
  type Asset,
  type AssetInput,
  ItemNode,
  runAsSingleSceneHistoryStep,
  useScene,
} from '@pascal-app/core'
import { runUndo, showSidebarPanel } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Check, X } from 'lucide-react'
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { levelWalls } from './placement-guide'

type Catalogued = AssetInput & { names?: Partial<Record<string, string>>; tool?: string }

type Session = {
  itemId: string
  original: Asset
  originalName: string | undefined
  /** The history entry our first swap left on top; later swaps fold into it. */
  step: unknown
}

let session: Session | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function set(next: Session | null) {
  session = next
  for (const listener of listeners) listener()
}

export function useReplaceSession(): Session | null {
  return useSyncExternalStore(
    subscribe,
    () => session,
    () => null,
  )
}

export function endReplace() {
  set(null)
}

/** Opens the same-kind list for a piece of furniture in the left panel. */
export function startReplace(node: AnyNode) {
  if (node.type !== 'item') return
  if (session?.itemId !== node.id)
    set({ itemId: node.id, original: node.asset, originalName: node.name, step: null })
  showSidebarPanel('items')
}

const parseAsset = (asset: AssetInput): Asset => ItemNode.shape.asset.parse(asset)

/**
 * The node's new fields for `asset`. The centre and the turn stay; a piece whose back stood against
 * a wall keeps its back there when the new one is deeper or shallower, so it neither goes into the
 * wall nor stands off it.
 */
export function swappedFields(
  node: ItemNode,
  asset: Asset,
  walls = levelWalls(node.parentId ?? ''),
) {
  const [, , oldDepth] = node.asset.dimensions
  const [, , newDepth] = asset.dimensions
  const [sx, , sz] = node.scale ?? [1, 1, 1]
  let position = node.position
  if (!asset.attachTo && !node.asset.attachTo && Math.abs(newDepth - oldDepth) > 1e-6) {
    const footprint = {
      x: node.position[0],
      z: node.position[2],
      width: node.asset.dimensions[0] * sx,
      depth: oldDepth * sz,
      rotationY: node.rotation[1] ?? 0,
    }
    const back = wallGaps(footprint, walls).find((g) => g.side === 'back')
    if (back && Math.abs(back.gap) < 0.02) {
      const shift = ((newDepth - oldDepth) * sz) / 2
      position = [
        node.position[0] - back.dir[0] * shift,
        node.position[1],
        node.position[2] - back.dir[1] * shift,
      ]
    }
  }
  return {
    asset,
    position,
    // A name nobody changed follows the model; materials picked for the old model's parts do not fit the new one.
    ...(node.name === undefined || node.name === node.asset.name ? { name: asset.name } : {}),
    slots: undefined,
  } satisfies Partial<ItemNode>
}

const temporal = () => useScene.temporal.getState()
const ourStepOnTop = (s: Session) =>
  s.step !== null && temporal().pastStates.at(-1) === s.step && temporal().futureStates.length === 0

/** Swaps the model of the session's piece for `asset`, as one undo step for the whole session. */
export function replaceWith(asset: AssetInput) {
  const s = session
  const node = s && (useScene.getState().nodes[s.itemId as AnyNodeId] as ItemNode | undefined)
  if (!(s && node) || node.asset.id === asset.id) return
  const fold = ourStepOnTop(s)
  const before = temporal().pastStates.length
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene.getState().updateNode(node.id, swappedFields(node, parseAsset(asset))),
  )
  const past = temporal().pastStates
  if (past.length === before) return
  if (fold) useScene.temporal.setState({ pastStates: past.slice(0, -1) })
  else set({ ...s, step: past.at(-1) ?? null })
}

/** Back to the piece as it was before the first swap. */
export function restoreOriginal() {
  const s = session
  const node = s && (useScene.getState().nodes[s.itemId as AnyNodeId] as ItemNode | undefined)
  if (!(s && node) || node.asset.id === s.original.id) return
  if (ourStepOnTop(s)) {
    runUndo()
    set({ ...s, step: null })
    return
  }
  // Other changes came after: put it back as a new step, keeping them.
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene.getState().updateNode(node.id, {
      ...swappedFields(node, s.original),
      ...(s.originalName === undefined ? {} : { name: s.originalName }),
    }),
  )
  set({ ...s, step: null })
}

type T = (key: MessageKey) => string

/** The left panel while replacing: the same-kind list, the original first. */
export function ReplacePanel({
  catalog,
  lang,
  t,
}: {
  catalog: readonly Catalogued[]
  lang: string
  t: T
}) {
  const s = useReplaceSession()
  const node = useScene((state) =>
    s ? (state.nodes[s.itemId as AnyNodeId] as ItemNode | undefined) : undefined,
  )
  const selected = useViewer((state) => state.selection.selectedIds)
  // The piece deleted, or another one chosen: this list is no longer about anything.
  useEffect(() => {
    if (s && (!node || (selected.length > 0 && !selected.includes(s.itemId)))) endReplace()
  }, [s, node, selected])
  const offered = useMemo(() => {
    if (!s) return []
    const original = catalog.find((item) => item.id === s.original.id) ?? (s.original as Catalogued)
    return sameKind(original as Catalogued & KindSource, catalog as (Catalogued & KindSource)[])
  }, [s, catalog])
  if (!(s && node)) return null
  const label = (item: Catalogued) => item.names?.[lang] ?? item.name
  const changed = node.asset.id !== s.original.id
  return (
    <div className="flex h-full flex-col" data-testid="replace-panel">
      <div className="flex shrink-0 items-center justify-between gap-2 px-3 pt-3">
        <h2 className="font-semibold text-sm">{t('rp_title')}</h2>
        <button
          aria-label={t('rp_done')}
          className="flex h-7 items-center gap-1 rounded-md px-2 text-muted-foreground text-xs hover:bg-accent hover:text-foreground"
          onClick={endReplace}
          type="button"
        >
          <X className="h-3.5 w-3.5" />
          {t('rp_done')}
        </button>
      </div>
      <p className="shrink-0 px-3 pt-1 text-muted-foreground text-xs">{t('rp_hint')}</p>
      {offered.length < 2 && <p className="px-3 pt-4 text-sm">{t('rp_none')}</p>}
      <ul className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-2 overflow-y-auto p-3">
        {offered.map((item) => {
          const current = item.id === node.asset.id
          return (
            <li key={item.id}>
              <button
                aria-pressed={current}
                className={`relative flex w-full flex-col items-stretch gap-1 rounded-lg border p-1.5 text-left transition-colors ${
                  current ? 'border-primary bg-accent' : 'border-border/50 hover:bg-accent'
                }`}
                data-replace-id={item.id}
                onClick={() => replaceWith(item)}
                type="button"
              >
                <img
                  alt=""
                  className="aspect-square w-full rounded object-contain"
                  src={item.thumbnail}
                />
                <span className="line-clamp-2 text-xs leading-tight">{label(item)}</span>
                {item.id === s.original.id && (
                  <span
                    className="absolute top-1 left-1 rounded bg-background/90 px-1.5 py-0.5 font-medium text-[10px]"
                    data-testid="replace-original"
                  >
                    {t('rp_original')}
                  </span>
                )}
                {current && (
                  <Check className="absolute top-1.5 right-1.5 h-4 w-4 rounded-full bg-primary p-0.5 text-primary-foreground" />
                )}
              </button>
            </li>
          )
        })}
      </ul>
      <div className="shrink-0 border-border/50 border-t p-3">
        <button
          className="h-8 w-full rounded-lg border border-border font-medium text-xs hover:bg-accent disabled:opacity-40 disabled:hover:bg-transparent"
          data-testid="replace-restore"
          disabled={!changed}
          onClick={restoreOriginal}
          type="button"
        >
          {t('rp_restore')}
        </button>
      </div>
    </div>
  )
}
