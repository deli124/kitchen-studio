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
import { ChefHat, Plus, Shirt } from 'lucide-react'
import { type ComponentType, type ReactNode, useState } from 'react'
import { useT } from '../kitchen/lang'
import { PlanPicture } from './plan-picture'

export type Start = HomeId | SingleRoomId | 'kitchen' | 'wardrobe_only' | 'blank'
type Dialog = ComponentType<{ start: Start; nextNumber: number; onClose: () => void }>

/** What can be started, all in one place. The builder itself loads only when something is chosen. */
export function StartGallery({ nextNumber }: { nextNumber: number }) {
  const { t } = useT()
  const [start, setStart] = useState<Start | null>(null)
  const [Dialog, setDialog] = useState<Dialog | null>(null)
  const [loading, setLoading] = useState<Start | null>(null)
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
  return (
    <section>
      <h2 className="font-semibold text-lg">{t('startNew')}</h2>
      <p className="mt-1 max-w-2xl text-muted-foreground text-sm">{t('startHint')}</p>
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
