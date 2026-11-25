import type { AnyNode } from '@pascal-app/core'
import { create } from 'zustand'

/**
 * A host that edits furniture rather than buildings turns this on: rooms, floors and ceilings are
 * not selectable, one click selects the thing under the pointer, and the building tools' controls
 * stay out of the way.
 */
export const useSimpleMode = create<{ simple: boolean }>(() => ({ simple: false }))

const BACKDROP: ReadonlySet<AnyNode['type']> = new Set([
  'site',
  'building',
  'level',
  'zone',
  'slab',
  'ceiling',
])

/** What a simple-mode click passes over, as if it had hit nothing. */
export const isBackdrop = (node: Pick<AnyNode, 'type'>) =>
  useSimpleMode.getState().simple && BACKDROP.has(node.type)
