'use client'

// The item library's favourites and recent pieces. A star on every tile; two views beside "all"
// that list them as tiles that arm placement like any other. What is put in a room is noticed in
// the scene (a new item node of the piece the library armed), so placing needs nothing upstream.
import type { MessageKey } from '@kitchen/quote/messages'
import { type AnyNode, type AssetInput, useScene } from '@pascal-app/core'
import { activateCatalogItem, isCatalogItemSelected, useEditor } from '@pascal-app/editor'
import { resolveCdnUrl } from '@pascal-app/viewer'
import { Star } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'
import {
  applyPick,
  cleanPicks,
  NO_PICKS,
  type PickChange,
  type Picks,
  pickedItems,
  placedPiece,
  RECENT_MAX,
  toggleFavorite,
} from '@/lib/item-picks'

type T = (key: MessageKey, values?: Record<string, string | number>) => string
type Piece = AssetInput & { names?: Partial<Record<string, string>>; tool?: string }
export type PickView = 'all' | 'favorites' | 'recent'

const API = '/api/kitchen/picks'
let picks: Picks = NO_PICKS
/** Changes made here so far: a reply that left before the latest one is not shown over it. */
let edits = 0
let asked = false
/** One change after another, so the server applies them in the order they were made. */
let sending: Promise<unknown> = Promise.resolve()
const listeners = new Set<() => void>()
const show = (next: Picks) => {
  picks = next
  for (const listener of listeners) listener()
}

function load() {
  if (asked) return
  asked = true
  const at = edits
  fetch(API, { cache: 'no-store' })
    .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
    .then((body) => edits === at && show(cleanPicks(body)))
    .catch(() => {
      asked = false
    })
}

/** Shown at once; kept by the server when it can (not at all while a trial is over). */
function changePick(change: PickChange) {
  show(applyPick(picks, change))
  const at = ++edits
  sending = sending.then(() =>
    fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(change),
    })
      .then(async (response) => {
        if (response.ok && edits === at) show(cleanPicks(await response.json()))
      })
      .catch(() => {}),
  )
}

let recording = false
/**
 * From the first time the library opens, for as long as the page is open: a piece the library
 * armed that then stands in the scene goes to the front of the recent ones.
 */
function record() {
  if (recording) return
  recording = true
  let armed: { id: string; tool?: string } | null = null
  const arm = (item: AssetInput | null) => {
    if (item) armed = { id: item.id, tool: (item as Piece).tool }
  }
  arm(useEditor.getState().selectedItem)
  useEditor.subscribe((state) => arm(state.selectedItem))
  let last = useScene.getState().nodes
  let known = new Set(Object.keys(last))
  useScene.subscribe((state) => {
    const nodes = state.nodes
    if (nodes === last) return
    last = nodes
    const fresh: AnyNode[] = []
    let count = 0
    for (const id in nodes) {
      count++
      if (!known.has(id)) fresh.push(nodes[id as keyof typeof nodes] as AnyNode)
    }
    if (fresh.length === 0 && count === known.size) return
    known = new Set(Object.keys(nodes))
    const piece = placedPiece(fresh as Parameters<typeof placedPiece>[0], armed)
    if (piece) changePick({ used: piece })
  })
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePicks(): Picks {
  useEffect(() => {
    load()
    record()
  }, [])
  return useSyncExternalStore(
    subscribe,
    () => picks,
    () => NO_PICKS,
  )
}

/** The star over a tile's corner. */
export function PickStar({ id, t }: { id: string; t: T }) {
  const current = usePicks()
  const on = current.favorites.includes(id)
  return (
    <button
      aria-label={t(on ? 'pf_unstar' : 'pf_star')}
      aria-pressed={on}
      className={`absolute top-2.5 left-2.5 grid size-6 place-items-center rounded-full bg-background/85 shadow-sm transition-opacity hover:opacity-100 ${
        on ? 'opacity-100' : 'opacity-60'
      }`}
      data-pick-star={id}
      onClick={() => changePick(toggleFavorite(picks, id))}
      title={t(on ? 'pf_unstar' : 'pf_star')}
      type="button"
    >
      <Star
        className={`h-3.5 w-3.5 ${on ? 'fill-amber-400 text-amber-500' : 'text-muted-foreground'}`}
      />
    </button>
  )
}

/** All of the library, or only the favourites, or only the recent pieces. */
export function PickViews({
  view,
  onView,
  t,
}: {
  view: PickView
  onView: (view: PickView) => void
  t: T
}) {
  const current = usePicks()
  const views: { id: PickView; label: string }[] = [
    { id: 'all', label: t('pf_all') },
    { id: 'favorites', label: `${t('pf_favorites')} ${current.favorites.length || ''}`.trim() },
    { id: 'recent', label: `${t('pf_recent')} ${current.recent.length || ''}`.trim() },
  ]
  return (
    <div className="flex shrink-0 gap-0.5 rounded-lg bg-muted p-0.5">
      {views.map((option) => (
        <button
          aria-pressed={view === option.id}
          className={`min-w-0 flex-1 truncate rounded-md px-1.5 py-1 font-medium text-[11px] transition-colors ${
            view === option.id
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
          data-testid={`pick-view-${option.id}`}
          key={option.id}
          onClick={() => onView(option.id)}
          type="button"
        >
          {option.id === 'favorites' && (
            <Star className="mr-1 inline h-3 w-3 fill-amber-400 align-[-2px] text-amber-500" />
          )}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/** The favourites or the recent pieces, as tiles that arm placement as the library's own do. */
export function PickedItems({
  catalog,
  view,
  lang,
  t,
}: {
  catalog: readonly Piece[]
  view: Exclude<PickView, 'all'>
  lang: string
  t: T
}) {
  const current = usePicks()
  const selected = useEditor((state) => state.selectedItem)
  const list = pickedItems(view === 'favorites' ? current.favorites : current.recent, catalog)
  if (list.length === 0)
    return (
      <p className="p-4 text-muted-foreground text-xs" data-testid="picks-empty">
        {view === 'favorites' ? t('pf_noFavorites') : t('pf_noRecent', { n: RECENT_MAX })}
      </p>
    )
  return (
    <div className="h-full overflow-y-auto p-3">
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(90px, 1fr))' }}
      >
        {list.map((item) => {
          const label = item.names?.[lang] ?? item.name
          return (
            <div className="relative" key={item.id}>
              <button
                className={`group flex w-full flex-col gap-1.5 rounded-xl p-1.5 transition-colors hover:bg-sidebar-accent ${
                  isCatalogItemSelected(item, selected)
                    ? 'bg-sidebar-accent ring-2 ring-primary-foreground'
                    : ''
                }`}
                data-pick-tile={item.id}
                onClick={() => activateCatalogItem(item)}
                type="button"
              >
                <div className="aspect-square w-full overflow-hidden rounded-lg">
                  <img
                    alt={label}
                    className="h-full w-full object-cover"
                    src={resolveCdnUrl(item.thumbnail) || ''}
                  />
                </div>
                <span className="truncate px-0.5 text-left font-medium text-[11px] text-muted-foreground group-hover:text-foreground">
                  {label}
                </span>
              </button>
              <PickStar id={item.id} t={t} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
