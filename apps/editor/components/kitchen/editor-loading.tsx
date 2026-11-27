'use client'

import type { MessageKey } from '@kitchen/quote/messages'
import { Loader2 } from 'lucide-react'
import { useSyncExternalStore } from 'react'

// Whether the editor is still putting the project on screen. Panels that would otherwise say
// "nothing here yet" for the moment before the project arrives wait for it.
let loading = true
const listeners = new Set<() => void>()
export function setEditorLoading(next: boolean) {
  if (loading === next) return
  loading = next
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const useEditorLoading = () =>
  useSyncExternalStore(
    subscribe,
    () => loading,
    () => true,
  )

const STEPS: [MessageKey, MessageKey][] = [
  ['ld_1', 'ld_1n'],
  ['ld_2', 'ld_2n'],
  ['ld_3', 'ld_3n'],
]

/** While the editor opens: what the three steps of a design are, instead of a bare spinner. */
export function EditorLoading({ t }: { t: (key: MessageKey) => string }) {
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-8 bg-background px-6"
      data-testid="editor-loading"
    >
      <p className="flex items-center gap-2 text-muted-foreground text-sm">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t('ld_title')}
      </p>
      <ol className="flex w-full max-w-2xl flex-col items-stretch gap-3 sm:flex-row sm:items-start">
        {STEPS.map(([title, note], index) => (
          <li
            className="flex flex-1 items-start gap-3 sm:flex-col sm:items-center sm:text-center"
            key={title}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-amber-400/50 font-semibold text-amber-400 text-sm">
              {index + 1}
            </span>
            <span>
              <span className="block font-medium text-sm">{t(title)}</span>
              <span className="mt-0.5 block text-muted-foreground text-xs leading-snug">
                {t(note)}
              </span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
