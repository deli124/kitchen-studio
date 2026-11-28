'use client'

import {
  applyStyle,
  autoDesign,
  type DrawnRoom,
  drawnRooms,
  HOME_STYLES,
  type RoomKind,
  type SceneGraphLike,
  type StyleId,
} from '@kitchen/quote'
import { findOpenWallEnds, useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Sparkles } from 'lucide-react'
import { useParams } from 'next/navigation'
import { useEffect, useMemo, useState } from 'react'
import { planLevel } from '@/lib/plan-level'
import { ASSETS, KINDS, useCreateProject } from '../work/new-project'
import { useT } from './lang'
import { StyleChoice } from './style-picker'

const BUTTON =
  'flex min-h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-accent disabled:opacity-40'

/**
 * Wall ends the editor marks on this level as not joined: an end with a wall to join it to, on a
 * wall that bounds no room. While there are any, some room is not closed, and a design and a
 * price made from the rooms there are would be of a plan that is not the one drawn.
 */
function unjoinedEnds(): number {
  const { nodes } = useScene.getState()
  const level = planLevel(nodes, useViewer.getState().selection.levelId)
  if (!level) return 0
  const inRooms = new Set(
    Object.values(useEditor.getState().spaces)
      .filter((space) => space.levelId === level)
      .flatMap((space) => space.wallIds as string[]),
  )
  return findOpenWallEnds(nodes, level).filter((end) => end.candidate && !inRooms.has(end.wallId))
    .length
}

/**
 * A whole design for the plan that is open: every empty room is given a use, which the person may
 * change, and furnished. The answer is a new project, so what was drawn stays as it was.
 */
export function AutoDesign({ next = false }: { next?: boolean }) {
  const { id } = useParams<{ id: string }>()
  const { lang, t } = useT()
  const { busy, error, create } = useCreateProject()
  const [plan, setPlan] = useState<{
    name: string
    graph: SceneGraphLike
    rooms: DrawnRoom[]
  } | null>(null)
  const [kinds, setKinds] = useState<Record<string, RoomKind | null>>({})
  const [problem, setProblem] = useState<
    'ad_none' | 'ad_open' | 'ad_failed' | 'createFailed' | null
  >(null)
  const [reading, setReading] = useState(false)
  /** The look the design is made in; null leaves the furnisher's own. */
  const [style, setStyle] = useState<StyleId | null>(null)
  // The rooms were read from the walls as they stood: walls found again make that list stale,
  // and a design from it would be of the old plan. It is read again when asked.
  const walls = useScene((s) =>
    Object.values(s.nodes)
      .filter((n) => n.type === 'wall')
      .map((n) => n.id)
      .join(),
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: cleared whenever the walls change
  useEffect(() => {
    setPlan(null)
    setProblem(null)
  }, [walls])
  const names = useMemo(
    () =>
      Object.fromEntries(KINDS.map((kind) => [kind, t(`room_${kind}`)])) as Record<
        RoomKind,
        string
      >,
    [t],
  )
  const assets = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(ASSETS).map(([key, asset]) => [
          key,
          {
            ...asset,
            name:
              (asset as { names?: Partial<Record<string, string>> }).names?.[lang] ?? asset.name,
          },
        ]),
      ),
    [lang],
  )
  // The plan as the server has it: what was drawn a moment ago is saved within a second or two.
  const read = async () => {
    setProblem(null)
    // Walls left open would be furnished and priced as if they closed: said, and nothing made.
    if (unjoinedEnds() > 0) return setProblem('ad_open')
    setReading(true)
    const response = await fetch(`/api/scenes/${id}`, { cache: 'no-store' }).catch(() => null)
    setReading(false)
    if (!response?.ok) return setProblem('createFailed')
    const scene = (await response.json()) as { name: string; graph: SceneGraphLike }
    const rooms = drawnRooms(scene.graph)
    if (!rooms.some((room) => room.state === 'ready')) return setProblem('ad_none')
    setKinds(
      Object.fromEntries(rooms.map((room) => [room.id, room.state === 'ready' ? room.kind : null])),
    )
    setPlan({ name: scene.name, graph: scene.graph, rooms })
  }
  const make = () => {
    if (!plan) return
    setProblem(null)
    try {
      const result = autoDesign(plan.graph, kinds, assets, names)
      if (result.done.length === 0) return setProblem('ad_failed')
      void create(
        t('ad_name', { name: plan.name }),
        style ? applyStyle(result.graph, HOME_STYLES[style]) : result.graph,
      )
    } catch (cause) {
      console.error('[auto design]', cause)
      setProblem('ad_failed')
    }
  }
  return (
    <section
      className={`flex flex-col gap-3 rounded-xl border p-3 ${next ? 'border-primary' : 'border-border'}`}
      data-testid="auto-design"
    >
      <h3 className="font-medium">
        {next && <span className="mr-2 text-primary text-xs">{t('ad_next')}</span>}
        {t('ad_title')}
      </h3>
      <p className="text-muted-foreground text-xs">{t('ad_hint')}</p>
      {plan ? (
        <>
          <ul className="flex flex-col gap-1.5">
            {plan.rooms.map((room, index) => (
              <li className="flex items-center justify-between gap-2" key={room.id}>
                <span className="min-w-0 truncate">
                  {room.name || `${t('h_room')} ${index + 1}`}
                  <span className="text-muted-foreground text-xs">
                    {' '}
                    {room.area} {t('m2')}
                  </span>
                </span>
                {room.state === 'ready' ? (
                  <select
                    aria-label={room.name || `${t('h_room')} ${index + 1}`}
                    className="h-8 max-w-[55%] rounded-lg border border-border bg-background px-1 text-xs"
                    data-auto-room={index}
                    onChange={(event) =>
                      setKinds({
                        ...kinds,
                        [room.id]: (event.target.value || null) as RoomKind | null,
                      })
                    }
                    value={kinds[room.id] ?? ''}
                  >
                    {KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {t(`room_${kind}`)}
                      </option>
                    ))}
                    <option value="">{t('ad_skip')}</option>
                  </select>
                ) : (
                  <span className="shrink-0 text-muted-foreground text-xs">
                    {t(room.state === 'furnished' ? 'ad_furnished' : 'ad_shape')}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <StyleChoice none onPick={setStyle} value={style} />
          <button
            className={`${BUTTON} border-transparent bg-primary text-primary-foreground hover:bg-primary/90`}
            data-testid="auto-design-make"
            disabled={busy}
            onClick={make}
            type="button"
          >
            <Sparkles className="h-4 w-4" /> {t('ad_make')}
          </button>
        </>
      ) : (
        <button
          className={
            next
              ? `${BUTTON} border-transparent bg-primary text-primary-foreground hover:bg-primary/90`
              : BUTTON
          }
          data-testid="auto-design-read"
          disabled={reading}
          onClick={() => void read()}
          type="button"
        >
          <Sparkles className="h-4 w-4" /> {t('ad_read')}
        </button>
      )}
      {(problem || error) && (
        <p className="text-red-600 text-xs" data-testid="auto-design-problem" role="alert">
          {problem ? t(problem) : error}
        </p>
      )}
    </section>
  )
}
