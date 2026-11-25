import { type AnyNode, sceneRegistry } from '@pascal-app/core'
import { create } from 'zustand'

/**
 * A host that edits furniture rather than buildings turns this on: rooms, floors and ceilings are
 * not selectable, one click selects the thing under the pointer, and the building tools' controls
 * stay out of the way.
 */
export const useSimpleMode = create<{
  simple: boolean
  /** What the host calls a thing; the thing's own name where this says nothing. */
  nodeName: ((node: AnyNode) => string | null) | null
}>(() => ({ simple: false, nodeName: null }))

const BACKDROP: ReadonlySet<AnyNode['type']> = new Set([
  'site',
  'building',
  'level',
  'zone',
  'slab',
  'ceiling',
])

/** A wall the cutaway hides or fades, or a door or window in one. */
function isCutAway(node: AnyNode): boolean {
  const wallId =
    node.type === 'wall'
      ? node.id
      : node.type === 'door' || node.type === 'window'
        ? node.parentId
        : null
  return !!wallId && !!sceneRegistry.nodes.get(wallId)?.userData.wallHidden
}

/**
 * In simple mode a wall the cutaway hides takes no paint: the brush goes to the floor or the wall
 * that is seen behind it, which is what the person is pointing at.
 */
export const isHiddenFromPaint = (node: AnyNode) =>
  useSimpleMode.getState().simple && isCutAway(node)

/** What the pointer passes through in simple mode, on its way to what is behind. */
export const isBackdrop = (node: AnyNode) =>
  useSimpleMode.getState().simple && (BACKDROP.has(node.type) || isCutAway(node))
