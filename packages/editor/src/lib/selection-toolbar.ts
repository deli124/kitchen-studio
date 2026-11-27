import type { AnyNode } from '@pascal-app/core'
import type { ReactNode } from 'react'

/**
 * A host's own buttons for the bar that floats over a selected node, in place of the built-in
 * Move / Duplicate / Delete row. Return null to keep the built-in row for that node.
 */
export type SelectionToolbar = (node: AnyNode) => ReactNode | null

let current: SelectionToolbar | null = null

/** Returns the function that removes it again. */
export function setSelectionToolbar(toolbar: SelectionToolbar): () => void {
  current = toolbar
  return () => {
    if (current === toolbar) current = null
  }
}

export function getSelectionToolbar(): SelectionToolbar | null {
  return current
}
