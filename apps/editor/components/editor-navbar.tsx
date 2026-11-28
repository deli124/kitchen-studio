'use client'

import { usePascalI18n } from '@pascal-app/core'
import {
  getHistoryCommandState,
  runRedo,
  runUndo,
  subscribeHistoryCommandState,
  useEditor,
} from '@pascal-app/editor'
import { Eye, ImageIcon, Pencil, Redo2, Send, Share2, Undo2 } from 'lucide-react'
import Link from 'next/link'
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { PascalMark } from './app-shell'
import { FeedbackButton } from './kitchen/feedback-button'
import { useT } from './kitchen/lang'
import { useMe } from './kitchen/me'
import { QuoteChip } from './kitchen/quote-chip'
import { openQuoteAt } from './kitchen/quote-panel'
import { RenderDialog } from './kitchen/render-dialog'
import { TrialNotice } from './kitchen/trial-notice'
import { SharePanel } from './share-panel'

interface EditorNavbarProps {
  sceneId: string
  name: string
  /** Persists a new project name; resolves once the server has answered. */
  onRename: (name: string) => Promise<void>
}

export function EditorNavbar({ sceneId, name, onRename }: EditorNavbarProps) {
  const i18n = usePascalI18n()
  const { t } = useT()
  const { accounts } = useMe()
  const [rendering, setRendering] = useState(false)
  const [editing, setEditing] = useState(false)
  const [shareOpen, setShareOpen] = useState(false)
  const shareAnchorRef = useRef<HTMLDivElement>(null)
  const closeShare = useCallback(() => setShareOpen(false), [])
  const [draft, setDraft] = useState(name)
  const inputRef = useRef<HTMLInputElement>(null)
  // Escape cancels; the blur it causes must not save.
  const cancelledRef = useRef(false)

  // Sent here from the order board to see what a supplier did: the orders open at once.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('at') === 'purchases')
      openQuoteAt('customer', '[data-testid=purchases]')
  }, [])

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  const startEditing = () => {
    cancelledRef.current = false
    setDraft(name)
    setEditing(true)
  }

  const commit = () => {
    setEditing(false)
    if (cancelledRef.current) return
    const trimmed = draft.trim()
    if (trimmed && trimmed !== name) void onRename(trimmed)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    // Keep editor shortcuts (delete, undo, tool keys) out of the title field.
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      inputRef.current?.blur()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      cancelledRef.current = true
      inputRef.current?.blur()
    }
  }

  return (
    <nav className="flex h-12 shrink-0 items-center gap-2 border-border/30 border-b bg-sidebar px-2 lg:px-3">
      <div className="flex min-w-0 items-center gap-1.5 lg:gap-2">
        <Link
          aria-label={i18n._({ id: 'app.editorNavbar.allProjects', message: 'All projects' })}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-accent"
          href="/"
          title={i18n._({ id: 'app.editorNavbar.allProjects', message: 'All projects' })}
        >
          <PascalMark />
        </Link>

        <div className="h-5 w-px shrink-0 bg-border/50" />

        <div className="min-w-0 max-w-40 lg:max-w-72">
          {editing ? (
            <input
              aria-label={i18n._({ id: 'app.editorNavbar.projectName', message: 'Project name' })}
              className="h-7 w-full rounded-md bg-accent/50 px-2 py-0 font-medium text-foreground text-sm outline-none ring-1 ring-primary/50 focus:ring-primary"
              maxLength={200}
              onBlur={commit}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={handleKeyDown}
              ref={inputRef}
              value={draft}
            />
          ) : (
            <button
              className="group/title flex h-7 max-w-full items-center gap-1.5 rounded-md px-2 text-left transition-colors hover:bg-accent/50"
              onClick={startEditing}
              title={i18n._({ id: 'app.editorNavbar.renameProject', message: 'Rename project' })}
              type="button"
            >
              <span className="truncate font-medium text-sm">{name}</span>
              <Pencil className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/title:opacity-100" />
            </button>
          )}
        </div>
      </div>

      <History />

      <div className="flex-1" />

      <TrialNotice compact />

      <QuoteChip />

      {/* The two things a shop does with a finished design, where they can be seen. */}
      <button
        aria-label={t('renderShort')}
        className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
        data-testid="top-render"
        onClick={() => setRendering(true)}
        title={t('render')}
        type="button"
      >
        <ImageIcon className="h-4 w-4 shrink-0" />
        <span className="hidden whitespace-nowrap xl:inline">{t('renderShort')}</span>
      </button>
      <button
        aria-label={t('sendToCustomer')}
        className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 font-medium text-primary-foreground text-sm transition-colors hover:bg-primary/90"
        data-testid="top-send"
        onClick={() => openQuoteAt('customer', '[data-testid=proposal-new]')}
        title={t('sendToCustomer')}
        type="button"
      >
        <Send className="h-4 w-4 shrink-0" />
        <span className="hidden whitespace-nowrap sm:inline">{t('sendToCustomer')}</span>
      </button>
      {rendering && <RenderDialog onClose={() => setRendering(false)} projectId={sceneId} />}

      <button
        aria-label={i18n._({ id: 'app.editorNavbar.preview', message: 'Preview' })}
        className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
        onClick={() => useEditor.getState().setPreviewMode(true)}
        title={i18n._({ id: 'app.editorNavbar.preview', message: 'Preview' })}
        type="button"
      >
        <Eye className="h-4 w-4 shrink-0" />
        <span className="hidden whitespace-nowrap xl:inline">
          {i18n._({ id: 'app.editorNavbar.preview', message: 'Preview' })}
        </span>
      </button>

      {!accounts && (
        <div className="relative" ref={shareAnchorRef}>
          <button
            aria-expanded={shareOpen}
            aria-label={i18n._({ id: 'app.editorNavbar.share', message: 'Share' })}
            className="flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 font-medium text-sm transition-colors hover:bg-accent"
            onClick={() => setShareOpen((open) => !open)}
            title={i18n._({ id: 'app.editorNavbar.share', message: 'Share' })}
            type="button"
          >
            <Share2 className="h-4 w-4 shrink-0" />
            <span className="hidden whitespace-nowrap xl:inline">
              {i18n._({ id: 'app.editorNavbar.share', message: 'Share' })}
            </span>
          </button>
          {shareOpen && (
            <SharePanel anchorRef={shareAnchorRef} onClose={closeShare} sceneId={sceneId} />
          )}
        </div>
      )}

      <FeedbackButton />
    </nav>
  )
}

const canUndo = () => getHistoryCommandState().canUndo
const canRedo = () => getHistoryCommandState().canRedo
const cannot = () => false

/**
 * Undo and redo where they can be seen: the same history the keyboard steps through, and a step
 * back even while a paint brush is in hand (the keyboard's first press only puts the brush down).
 */
function History() {
  const { t } = useT()
  const undoable = useSyncExternalStore(subscribeHistoryCommandState, canUndo, cannot)
  const redoable = useSyncExternalStore(subscribeHistoryCommandState, canRedo, cannot)
  const [mac, setMac] = useState(true)
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), [])
  const keys = (shift: boolean) =>
    mac ? `⌘${shift ? '⇧' : ''}Z` : `Ctrl+${shift ? 'Shift+' : ''}Z`
  // Not `disabled`: a disabled button shows no tooltip, and the tooltip says why it does nothing.
  const BUTTON =
    'flex h-8 items-center gap-1.5 rounded-lg px-2 text-sm transition-colors hover:bg-accent aria-disabled:cursor-default aria-disabled:opacity-40 aria-disabled:hover:bg-transparent'
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <button
        aria-label={t('undo')}
        className={BUTTON}
        data-testid="undo"
        aria-disabled={!undoable}
        onClick={() => undoable && runUndo()}
        title={undoable ? `${t('undo')} (${keys(false)})` : t('undoNone')}
        type="button"
      >
        <Undo2 className="h-4 w-4 shrink-0" />
        <span className="hidden whitespace-nowrap xl:inline">{t('undo')}</span>
      </button>
      <button
        aria-label={t('redo')}
        className={BUTTON}
        data-testid="redo"
        aria-disabled={!redoable}
        onClick={() => redoable && runRedo()}
        title={redoable ? `${t('redo')} (${keys(true)})` : t('redoNone')}
        type="button"
      >
        <Redo2 className="h-4 w-4 shrink-0" />
      </button>
    </div>
  )
}
