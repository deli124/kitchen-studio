'use client'

import { MessageSquarePlus } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useT } from './lang'

type State = 'idle' | 'sending' | 'sent' | 'failed' | 'limited'

/** A quiet way to tell the platform administrator what does not work or is missing. */
export function FeedbackButton() {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [withPage, setWithPage] = useState(true)
  const [state, setState] = useState<State>('idle')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (event: Event) => {
      if (
        event instanceof KeyboardEvent
          ? event.key === 'Escape'
          : !ref.current?.contains(event.target as Node)
      )
        setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])

  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || state === 'sending') return
    setState('sending')
    try {
      const response = await fetch('/api/diag/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.trim(),
          ...(withPage ? { path: window.location.pathname } : {}),
        }),
      })
      if (response.ok) {
        setText('')
        setState('sent')
      } else setState(response.status === 429 ? 'limited' : 'failed')
    } catch {
      setState('failed')
    }
  }

  return (
    <div className="relative shrink-0" ref={ref}>
      <button
        aria-expanded={open}
        aria-label={t('b_feedback')}
        className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        data-testid="feedback"
        onClick={() => {
          setOpen((was) => !was)
          setState('idle')
        }}
        title={t('b_feedbackHint')}
        type="button"
      >
        <MessageSquarePlus className="h-4 w-4" />
      </button>
      {open && (
        <form
          className="absolute top-full right-0 z-50 mt-1.5 flex w-72 flex-col gap-2 rounded-xl border border-border bg-popover p-3 text-sm shadow-2xl"
          data-testid="feedback-form"
          onSubmit={send}
        >
          <textarea
            aria-label={t('b_feedback')}
            // biome-ignore lint/a11y/noAutofocus: the box exists to be written in
            autoFocus
            className="min-h-20 w-full resize-y rounded-lg border border-border bg-sidebar px-2.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            maxLength={1000}
            onChange={(event) => {
              setText(event.target.value)
              if (state !== 'sending') setState('idle')
            }}
            // Letters typed here are words, not the editor's shortcuts.
            onKeyDown={(event) => event.stopPropagation()}
            placeholder={t('b_feedbackPlaceholder')}
            value={text}
          />
          <label className="flex items-center gap-2 text-muted-foreground text-xs">
            <input
              checked={withPage}
              onChange={(event) => setWithPage(event.target.checked)}
              type="checkbox"
            />
            {t('b_feedbackPage')}
          </label>
          {state === 'sent' && (
            <p className="text-emerald-600 text-xs dark:text-emerald-400" role="status">
              {t('b_feedbackSent')}
            </p>
          )}
          {(state === 'failed' || state === 'limited') && (
            <p className="text-destructive text-xs" role="alert">
              {t(state === 'limited' ? 'b_feedbackLimited' : 'b_feedbackFailed')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              className="h-8 rounded-lg px-3 text-xs hover:bg-accent"
              onClick={() => setOpen(false)}
              type="button"
            >
              {t('close')}
            </button>
            <button
              className="h-8 rounded-lg bg-primary px-3 font-medium text-primary-foreground text-xs hover:bg-primary/90 disabled:opacity-50"
              disabled={!text.trim() || state === 'sending'}
              type="submit"
            >
              {t('b_feedbackSend')}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
