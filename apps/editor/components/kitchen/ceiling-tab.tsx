'use client'

import { type Cove, DEFAULT_COVE } from '@kitchen/quote/ceiling-cove'
import type { MessageKey } from '@kitchen/quote/messages'
import {
  type AnyNode,
  emitter,
  getCatalogMaterialById,
  getLibraryMaterialIdFromRef,
  getMaterialSwatch,
  runAsSingleSceneHistoryStep,
  toLibraryMaterialRef,
  useScene,
  type ZoneNode,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Eye } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { BUILT_IN } from '@/lib/built-in-finishes'
import {
  ceilingFinishOf,
  coveOf,
  laidCeilings,
  lookUpAt,
  type NodeChanges,
  roomAt,
  roomsOf,
  steppedCeiling,
} from '@/lib/ceilings'
import { planLevel } from '@/lib/plan-level'
import { useT } from './lang'

const SMALL =
  'flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-border px-2.5 text-xs transition-colors hover:bg-accent'

const apply = (changes: NodeChanges) =>
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene
      .getState()
      .applyNodeChanges(
        changes as Parameters<ReturnType<typeof useScene.getState>['applyNodeChanges']>[0],
      ),
  )

/** The camera somewhere in plan coordinates of the level (the level stands at the origin). */
const pose = (position: [number, number, number], target: [number, number, number]) =>
  emitter.emit('camera-controls:apply-pose', { position, target, projection: 'perspective' })

/**
 * The ceiling tab: pick a finish, then click the rooms in the picture whose ceilings it goes on.
 * A ceiling is not seen from above, so each room can be looked at from below; and each can have a
 * stepped edge with a lit cove, made and taken away with one click.
 */
export function CeilingTab() {
  const { t } = useT()
  const selected = useViewer((s) => s.selection.levelId)
  const levelId = useScene((s) => planLevel(s.nodes, selected))
  const rooms = useScene(
    useShallow((s) => (levelId ? roomsOf(s.nodes as Record<string, AnyNode>, levelId) : [])),
  )
  const [armed, setArmed] = useState<string | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  const [lookingUp, setLookingUp] = useState(false)

  // While a finish is picked, a click on the picture lays it on the ceiling of the room it is in.
  useEffect(() => {
    if (!armed || !levelId) return
    const onClick = (event: { position?: [number, number, number] }) => {
      if (!event.position) return
      const nodes = useScene.getState().nodes as Record<string, AnyNode>
      const room = roomAt(nodes, levelId, [event.position[0], event.position[2]])
      if (!room) return setSaid(t('m_ceilNoRoom'))
      apply(laidCeilings(nodes, [room], armed))
      setSaid(t('m_ceilLaid', { room: room.name || '—' }))
    }
    emitter.on('node:click', onClick as never)
    return () => emitter.off('node:click', onClick as never)
  }, [armed, levelId, t])

  const lookUp = (room: ZoneNode) => {
    const view = lookUpAt(useScene.getState().nodes as Record<string, AnyNode>, room)
    pose(view.position, view.target)
    setLookingUp(true)
  }
  const fromAbove = () => {
    const points = rooms.flatMap((room) => room.polygon as [number, number][])
    if (points.length === 0) return
    const xs = points.map((p) => p[0])
    const zs = points.map((p) => p[1])
    const [cx, cz] = [
      (Math.min(...xs) + Math.max(...xs)) / 2,
      (Math.min(...zs) + Math.max(...zs)) / 2,
    ]
    const reach = Math.max(
      Math.max(...xs) - Math.min(...xs),
      (Math.max(...zs) - Math.min(...zs)) * 1.3,
    )
    pose([cx, reach * 0.95, cz + reach * 0.8], [cx, 0, cz])
    setLookingUp(false)
  }

  return (
    <div className="flex flex-col gap-3" data-testid="ceiling-tab">
      <p className="text-muted-foreground text-xs">{t('m_ceilHint')}</p>
      {Object.entries(BUILT_IN.ceiling).map(([group, ids]) => (
        <div className="flex flex-col gap-1.5" key={group}>
          <h4 className="text-muted-foreground text-xs">{t(group as MessageKey)}</h4>
          <ul className="grid grid-cols-6 gap-1.5">
            {(ids as readonly string[]).map((id) => {
              const item = getCatalogMaterialById(id)
              if (!item) return null
              const swatch = getMaterialSwatch(item)
              const ref = toLibraryMaterialRef(id)
              const chosen = armed === ref
              return (
                <li key={id}>
                  <button
                    aria-label={item.label}
                    aria-pressed={chosen}
                    className={`block aspect-square w-full overflow-hidden rounded-md border-2 transition-transform hover:scale-105 ${
                      chosen ? 'border-primary ring-2 ring-primary/40' : 'border-border'
                    }`}
                    data-ceiling-finish={id}
                    onClick={() => {
                      setArmed(chosen ? null : ref)
                      setSaid(null)
                    }}
                    style={{ backgroundColor: swatch.color }}
                    title={item.label}
                    type="button"
                  >
                    {swatch.imageUrl && (
                      <img
                        alt=""
                        className="h-full w-full object-cover"
                        loading="lazy"
                        src={swatch.imageUrl}
                      />
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {armed && rooms.length > 0 && (
        <button
          className={SMALL}
          data-testid="ceiling-all"
          onClick={() => {
            apply(laidCeilings(useScene.getState().nodes as Record<string, AnyNode>, rooms, armed))
            setSaid(t('m_ceilLaid', { room: t('m_ceilAll') }))
          }}
          type="button"
        >
          {t('m_ceilAll')}
        </button>
      )}
      {said && (
        <p className="text-xs" data-testid="ceiling-said" role="status">
          {said}
        </p>
      )}
      {rooms.length > 0 && (
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-muted-foreground text-xs">{t('m_ceilRooms')}</h4>
            {lookingUp && (
              <button
                className={SMALL}
                data-testid="ceiling-above"
                onClick={fromAbove}
                type="button"
              >
                {t('m_ceilBack')}
              </button>
            )}
          </div>
          <p className="text-muted-foreground text-xs">{t('m_ceilSeen')}</p>
          {rooms.map((room) => (
            <RoomCeiling key={room.id} onLook={() => lookUp(room)} room={room} />
          ))}
        </section>
      )}
    </div>
  )
}

function RoomCeiling({ room, onLook }: { room: ZoneNode; onLook: () => void }) {
  const { t } = useT()
  const finish = useScene((s) => ceilingFinishOf(s.nodes as Record<string, AnyNode>, room))
  const cove = useScene(
    useShallow((s) => coveOf(s.nodes as Record<string, AnyNode>, room.id) ?? undefined),
  )
  const [problem, setProblem] = useState<MessageKey | null>(null)
  const item = getCatalogMaterialById(getLibraryMaterialIdFromRef(finish) ?? undefined)
  const swatch = item ? getMaterialSwatch(item) : null
  const make = (next: Cove | null) => {
    const changes = steppedCeiling(useScene.getState().nodes as Record<string, AnyNode>, room, next)
    if ('problem' in changes) {
      setProblem(changes.problem === 'tooSmall' ? 'm_coveSmall' : 'm_coveNoCeiling')
      return
    }
    setProblem(null)
    apply(changes)
  }
  const mm = (value: number) => Math.round(value * 1000)
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-border p-2"
      data-ceiling-room={room.name}
    >
      <div className="flex items-center gap-2">
        <span
          className="h-6 w-6 shrink-0 overflow-hidden rounded border border-border"
          style={{ backgroundColor: swatch?.color ?? 'transparent' }}
          title={item?.label ?? t('m_ceilNone')}
        >
          {swatch?.imageUrl && (
            <img alt="" className="h-full w-full object-cover" src={swatch.imageUrl} />
          )}
        </span>
        <span className="min-w-0 flex-1 truncate">{room.name || '—'}</span>
        <button
          aria-label={t('m_ceilLook')}
          className={SMALL}
          data-ceiling-look={room.name}
          onClick={onLook}
          title={t('m_ceilLook')}
          type="button"
        >
          <Eye className="h-3.5 w-3.5" />
          {t('m_ceilLook')}
        </button>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input
          checked={!!cove}
          className="accent-primary"
          data-ceiling-cove={room.name}
          onChange={(event) => make(event.target.checked ? DEFAULT_COVE : null)}
          type="checkbox"
        />
        {t('m_cove')}
      </label>
      {cove && (
        <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-xs">
          <Millimetres
            label={t('m_coveDrop')}
            onChange={(drop) => make({ ...cove, drop: drop / 1000 })}
            testId="cove-drop"
            value={mm(cove.drop)}
          />
          <Millimetres
            label={t('m_coveWidth')}
            onChange={(width) => make({ ...cove, width: width / 1000 })}
            testId="cove-width"
            value={mm(cove.width)}
          />
          <label className="flex items-center gap-1">
            <input
              checked={cove.light}
              className="accent-primary"
              data-testid="cove-light"
              onChange={(event) => make({ ...cove, light: event.target.checked })}
              type="checkbox"
            />
            {t('m_coveLight')}
          </label>
        </div>
      )}
      {problem && (
        <p className="text-amber-700 text-xs dark:text-amber-300" role="alert">
          {t(problem)}
        </p>
      )}
    </div>
  )
}

/** A size in millimetres, taken when the field is left or Enter is pressed. */
function Millimetres({
  label,
  value,
  onChange,
  testId,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  testId: string
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])
  const commit = () => {
    const next = Math.round(Number(text))
    if (Number.isFinite(next) && next > 0 && next !== value) onChange(next)
    else setText(String(value))
  }
  return (
    <label className="flex items-center gap-1">
      {label}
      <input
        className="h-7 w-16 rounded border border-border bg-background px-1 text-foreground tabular-nums"
        data-testid={testId}
        inputMode="numeric"
        onBlur={commit}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter') event.currentTarget.blur()
        }}
        value={text}
      />
    </label>
  )
}
