'use client'

// The bar over a selected piece of furniture: replace it with one of the same kind, duplicate it,
// turn it a quarter, delete it. Each button names itself and its key on hover.
import type { MessageKey } from '@kitchen/quote/messages'
import {
  type AnyNode,
  type AnyNodeId,
  type ItemNode,
  runAsSingleSceneHistoryStep,
  useScene,
} from '@pascal-app/core'
import { deleteSelection, duplicateNodeAndPickUp } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Copy, Replace, RotateCw, Trash2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { startReplace } from './item-replace'

type T = (key: MessageKey) => string

/** The key that opens replace for the one selected piece of furniture. */
export const REPLACE_KEY = 'q'

export function turnQuarter(node: ItemNode) {
  const [x, y, z] = node.rotation
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene.getState().updateNode(node.id, { rotation: [x, y + Math.PI / 2, z] }),
  )
}

function Action({
  children,
  danger = false,
  hint,
  label,
  onClick,
  testId,
}: {
  children: ReactNode
  danger?: boolean
  hint: string
  label: string
  onClick: () => void
  testId: string
}) {
  return (
    <button
      aria-label={label}
      className={`group relative flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
        danger
          ? 'text-muted-foreground hover:bg-destructive/15 hover:text-destructive'
          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
      }`}
      data-testid={testId}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      type="button"
    >
      {children}
      {/* The name and the key, above the button while the pointer is on it. */}
      <span className="pointer-events-none absolute bottom-full left-1/2 mb-1.5 hidden -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-[11px] text-background shadow group-hover:flex">
        {label}
        <kbd className="rounded bg-background/20 px-1 font-mono text-[10px]">{hint}</kbd>
      </span>
    </button>
  )
}

export function ItemToolbar({ node, t }: { node: AnyNode; t: T }) {
  if (node.type !== 'item') return null
  const item = node as ItemNode
  const live = () => useScene.getState().nodes[item.id as AnyNodeId] as ItemNode | undefined
  return (
    <div
      className="pointer-events-auto inline-flex items-center gap-0.5 rounded-lg border border-border/60 bg-background/95 p-1 shadow-lg backdrop-blur-md"
      data-testid="item-toolbar"
      onPointerDown={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
    >
      <Action
        hint={REPLACE_KEY.toUpperCase()}
        label={t('tb_replace')}
        onClick={() => startReplace(live() ?? item)}
        testId="item-replace"
      >
        <Replace className="h-4 w-4" />
      </Action>
      <Action
        hint="⌘C ⌘V"
        label={t('tb_copy')}
        onClick={() => duplicateNodeAndPickUp(live() ?? item)}
        testId="item-duplicate"
      >
        <Copy className="h-4 w-4" />
      </Action>
      <Action
        hint={t('tb_rKey')}
        label={t('tb_turn')}
        onClick={() => turnQuarter(live() ?? item)}
        testId="item-turn"
      >
        <RotateCw className="h-4 w-4" />
      </Action>
      <span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
      <Action
        danger
        hint="Delete"
        label={t('tb_delete')}
        onClick={() => deleteSelection()}
        testId="item-delete"
      >
        <Trash2 className="h-4 w-4" />
      </Action>
    </div>
  )
}

/** Q with one piece of furniture selected opens replace, as the button does. */
export function replaceKey(event: KeyboardEvent) {
  if (event.key.toLowerCase() !== REPLACE_KEY || event.metaKey || event.ctrlKey || event.altKey)
    return
  const target = event.target as HTMLElement | null
  if (target?.closest('input, textarea, select, [contenteditable=true]')) return
  const ids = useViewer.getState().selection.selectedIds
  const node = ids.length === 1 ? useScene.getState().nodes[ids[0] as AnyNodeId] : undefined
  if (node?.type !== 'item') return
  event.preventDefault()
  startReplace(node)
}
