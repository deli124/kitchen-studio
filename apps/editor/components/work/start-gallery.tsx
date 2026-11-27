'use client'

import {
  floorArea,
  HOME_PLANS,
  type HomeId,
  NEW_HOME_IDS,
  OLD_HOME_IDS,
  ROOM_IDS,
  type SingleRoomId,
  singleRoom,
  singleRoomSize,
} from '@kitchen/quote/home-plans'
import type { MessageKey } from '@kitchen/quote/messages'
import { ChefHat, ChevronDown, ImageUp, LayoutGrid, Loader2, Plus, Shirt } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ComponentType, type ReactNode, useRef, useState } from 'react'
import { useT } from '../kitchen/lang'
import { postProject } from './create-project'
import { PlanPicture } from './plan-picture'

export type Start = HomeId | SingleRoomId | 'kitchen' | 'wardrobe_only' | 'blank'
type Dialog = ComponentType<{ start: Start; nextNumber: number; onClose: () => void }>

/**
 * What can be started. One thing stands out: a priced design in one click, nothing asked. Beside it
 * three starts named by what the shop wants to do; every other start is folded away below. The
 * builder itself loads only when something is chosen.
 */
export function StartGallery({ nextNumber }: { nextNumber: number }) {
  const { lang, t } = useT()
  const router = useRouter()
  const [start, setStart] = useState<Start | null>(null)
  const [Dialog, setDialog] = useState<Dialog | null>(null)
  const [loading, setLoading] = useState<Start | 'quick' | 'plan' | null>(null)
  const [failed, setFailed] = useState(false)
  const more = useRef<HTMLDetailsElement>(null)
  // Straight into the editor: the project is made here and opened, no form in between.
  const make = async (what: 'quick' | 'plan') => {
    setLoading(what)
    setFailed(false)
    try {
      const { blankRoom, quickHome } = await import('./new-project')
      const id =
        what === 'quick'
          ? await postProject(`${t('plan_euro2')} ${nextNumber}`, quickHome(lang, t))
          : await postProject(`${t('fr_plan')} ${nextNumber}`, { nodes: {}, rootNodeIds: [] })
      // Tracing starts on the floor plan panel, where the picture is chosen.
      router.push(what === 'quick' ? `/project/${id}` : `/project/${id}?panel=house`)
    } catch (cause) {
      console.error('[new project]', cause)
      setFailed(true)
      setLoading(null)
    }
  }
  const choose = async (next: Start) => {
    setLoading(next)
    try {
      const loaded = await import('./new-project')
      setDialog(() => loaded.NewProject)
      setStart(next)
    } finally {
      setLoading(null)
    }
  }
  const card = (id: Start, label: string, note: string, picture: ReactNode) => (
    <button
      aria-busy={loading === id}
      className="group flex flex-col gap-2 rounded-xl border border-border/50 bg-background p-2.5 text-left transition-colors hover:border-amber-400/60 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-busy:opacity-60"
      data-start={id}
      key={id}
      onClick={() => void choose(id)}
      type="button"
    >
      <span className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-lg bg-sidebar p-2">
        {picture}
      </span>
      <span className="px-0.5">
        <span className="block truncate font-medium text-sm">{label}</span>
        <span className="block truncate text-muted-foreground text-xs">{note}</span>
      </span>
    </button>
  )
  const area = (w: number, d: number) => `${Math.round(w * d)} ${t('m2')}`
  const NOTE: Partial<Record<HomeId, MessageKey>> = {
    euro2: 'note_euro',
    euro3: 'note_euro',
    old2: 'note_walkThrough',
  }
  const home = (id: HomeId) =>
    card(
      id,
      t(`plan_${id}` as MessageKey),
      // The area a flat is sold by: inside the walls.
      [`${Math.round(floorArea(HOME_PLANS[id]))} ${t('m2')}`, NOTE[id] && t(NOTE[id])]
        .filter(Boolean)
        .join(' · '),
      <PlanPicture className="h-full w-full" plan={HOME_PLANS[id]} />,
    )
  const task = (
    id: string,
    label: string,
    note: string,
    icon: ReactNode,
    onClick: () => void,
    busy = false,
  ) => (
    <button
      aria-busy={busy}
      className="flex items-start gap-3 rounded-xl border border-border/50 bg-background p-4 text-left transition-colors hover:border-amber-400/60 hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring aria-busy:opacity-60"
      data-task={id}
      onClick={onClick}
      type="button"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sidebar text-amber-400/90">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-medium text-sm">{label}</span>
        <span className="mt-0.5 block text-muted-foreground text-xs leading-snug">{note}</span>
      </span>
    </button>
  )
  return (
    <section>
      <h2 className="font-semibold text-lg">{t('startNew')}</h2>
      <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-amber-400/30 bg-gradient-to-br from-amber-400/10 to-transparent p-5 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <button
              aria-busy={loading === 'quick'}
              className="inline-flex h-12 items-center gap-2 rounded-xl bg-amber-400 px-5 font-semibold text-base text-neutral-950 shadow-lg shadow-amber-400/10 transition-colors hover:bg-amber-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 aria-busy:opacity-70"
              data-testid="quick-start"
              disabled={loading !== null}
              onClick={() => void make('quick')}
              type="button"
            >
              {loading === 'quick' && <Loader2 className="h-4 w-4 animate-spin" />}
              {loading === 'quick' ? t('fr_busy') : t('fr_quick')}
            </button>
            <p className="mt-3 max-w-md text-muted-foreground text-sm">{t('fr_quickSub')}</p>
            {failed && <p className="mt-2 text-destructive text-sm">{t('createFailed')}</p>}
          </div>
          <PlanPicture className="h-28 w-36 shrink-0 self-center" plan={HOME_PLANS.euro2} />
        </div>
        <div className="grid gap-3">
          {task(
            'kitchen',
            t('fr_kitchen'),
            t('fr_kitchenSub'),
            <ChefHat className="h-5 w-5" strokeWidth={1.6} />,
            () => void choose('kitchen'),
            loading === 'kitchen',
          )}
          {task(
            'plan',
            t('fr_plan'),
            t('fr_planSub'),
            <ImageUp className="h-5 w-5" strokeWidth={1.6} />,
            () => void make('plan'),
            loading === 'plan',
          )}
          {task(
            'homes',
            t('fr_homes'),
            t('fr_homesSub'),
            <LayoutGrid className="h-5 w-5" strokeWidth={1.6} />,
            () => {
              if (!more.current) return
              more.current.open = true
              more.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
            },
          )}
        </div>
      </div>
      <details className="group mt-6" data-testid="more-starts" ref={more}>
        <summary className="flex cursor-pointer list-none items-center gap-1.5 text-muted-foreground text-sm hover:text-foreground">
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
          {t('fr_more')}
        </summary>
        <p className="mt-2 max-w-2xl text-muted-foreground text-sm">{t('startHint')}</p>
        <Group title={`${t('wholeHome')} · ${t('homesNew')}`}>{NEW_HOME_IDS.map(home)}</Group>
        <Group title={`${t('wholeHome')} · ${t('homesOld')}`}>{OLD_HOME_IDS.map(home)}</Group>
        <Group title={t('singleRooms')}>
          {card(
            'kitchen',
            t('plan_kitchen'),
            `${t('shapeL')} · ${t('shapeI')} · ${t('shapeU')}`,
            <ChefHat className="h-10 w-10 text-amber-400/80" strokeWidth={1.4} />,
          )}
          {ROOM_IDS.map((id) => {
            const size = singleRoomSize(id)
            return card(
              id,
              t(`room_${id}` as MessageKey),
              `${size.w} × ${size.d} m`,
              <PlanPicture className="h-full w-full" plan={singleRoom(id, size.w, size.d)} />,
            )
          })}
          {card(
            'wardrobe_only',
            t('plan_wardrobe_only'),
            t('customMade'),
            <Shirt className="h-10 w-10 text-amber-400/80" strokeWidth={1.4} />,
          )}
          {card(
            'blank',
            t('plan_blank'),
            '',
            <Plus className="h-10 w-10 text-muted-foreground" strokeWidth={1.4} />,
          )}
        </Group>
      </details>
      {Dialog && start && (
        <Dialog nextNumber={nextNumber} onClose={() => setStart(null)} start={start} />
      )}
    </section>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <h3 className="mt-5 mb-2 font-medium text-muted-foreground text-xs">{title}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
        {children}
      </div>
    </>
  )
}
