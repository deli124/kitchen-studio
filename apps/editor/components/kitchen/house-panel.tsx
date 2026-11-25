'use client'

import type { MessageKey } from '@kitchen/quote'
import {
  type AnyNode,
  type AnyNodeId,
  DoorNode,
  GuideNode,
  runAsSingleSceneHistoryStep,
  useScene,
  WallNode,
  WindowNode,
  type ZoneNode,
} from '@pascal-app/core'
import {
  BuildPanelRoomsSection,
  BuildToolGrid,
  BuildToolTile,
  guideEmitter,
  selectWallDrawVariant,
  useEditor,
  useWallDrawVariant,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Eye, EyeOff, ImageUp, Ruler, Trash2, Undo2, Wand2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { activateBuildTool } from '@/lib/build-palette'
import { planGray, planJpeg, tracedNodes } from '@/lib/plan-image'
import { useT } from './lang'

const BUTTON =
  'flex min-h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-accent disabled:opacity-40'

export function HousePanel() {
  const { t } = useT()
  const levelId = useViewer((s) => s.selection.levelId)
  const guide = useScene((s) =>
    Object.values(s.nodes).find(
      (n): n is GuideNode => n.type === 'guide' && n.parentId === levelId,
    ),
  )
  const mode = useEditor((s) => s.mode)
  const tool = useEditor((s) => s.tool)
  const variant = useWallDrawVariant()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<MessageKey | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const upload = async (picked: File) => {
    if (!levelId) return
    setBusy(true)
    setProblem(null)
    try {
      const response = await fetch('/api/kitchen/plans', {
        method: 'POST',
        headers: { 'Content-Type': 'image/jpeg' },
        body: await planJpeg(picked),
      })
      if (!response.ok) throw new Error(String(response.status))
      const { url } = (await response.json()) as { url: string }
      useScene
        .getState()
        .createNode(
          GuideNode.parse({ name: picked.name.slice(0, 80), url, opacity: 60 }),
          levelId as AnyNodeId,
        )
      useEditor.getState().showView('2d')
    } catch (error) {
      console.error('[plan]', error)
      setProblem('h_badPicture')
    }
    setBusy(false)
  }

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-3 text-sm">
      <section className="flex flex-col gap-3 rounded-xl border border-border p-3">
        <h3 className="font-medium">{t('h_fromPlan')}</h3>
        <input
          accept="image/*"
          className="hidden"
          onChange={(event) => {
            const picked = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (picked) void upload(picked)
          }}
          ref={file}
          type="file"
        />
        {guide ? (
          <PlanSteps guide={guide} />
        ) : (
          <>
            <p className="text-muted-foreground text-xs">{t('h_fromPlanHint')}</p>
            <button
              className={BUTTON}
              disabled={busy || !levelId}
              onClick={() => file.current?.click()}
              type="button"
            >
              <ImageUp className="h-4 w-4" /> {t(busy ? 'loading' : 'h_upload')}
            </button>
          </>
        )}
        {problem && (
          <p className="text-destructive text-xs" role="alert">
            {t(problem)}
          </p>
        )}
      </section>
      <BuildPanelRoomsSection
        activeVariant={mode === 'build' && tool === 'wall' ? variant : null}
        onSelect={(next) => {
          selectWallDrawVariant(next)
          if (!(mode === 'build' && tool === 'wall')) activateBuildTool('wall')
        }}
      />
      <BuildToolGrid columns={3}>
        {(['door', 'window', 'column'] as const).map((kind) => (
          <BuildToolTile
            active={mode === 'build' && tool === kind}
            iconSrc={`/icons/${kind}.webp`}
            key={kind}
            label={t(`h_${kind}`)}
            onClick={() => activateBuildTool(kind)}
          />
        ))}
      </BuildToolGrid>
      <Rooms />
    </div>
  )
}

function PlanSteps({ guide }: { guide: GuideNode }) {
  const { t } = useT()
  const scaling = useEditor((s) => s.referenceScaleActiveGuideId === guide.id)
  const scaled = guide.scaleReference !== null
  const update = (patch: Partial<GuideNode>) =>
    useScene.getState().updateNode(guide.id as AnyNodeId, patch)
  return (
    <>
      <Step done={scaled} n={1} title={t('h_scale')}>
        <p className="text-muted-foreground text-xs">{t('h_scaleHint')}</p>
        <button
          className={BUTTON}
          onClick={() => {
            if (scaling) return guideEmitter.emit('guide:cancel-reference-scale')
            useEditor.getState().showView('2d')
            guideEmitter.emit('guide:set-reference-scale', { guideId: guide.id })
          }}
          type="button"
        >
          <Ruler className="h-4 w-4" />
          {scaling
            ? t('cancel')
            : scaled
              ? `${guide.scaleReference!.realLengthMeters.toFixed(2)} ${t('u_m')} · ${t('h_again')}`
              : t('h_scale')}
        </button>
      </Step>
      <Step done={false} n={2} title={t('h_walls')}>
        <Trace disabled={!scaled} guide={guide} />
      </Step>
      <label className="flex items-center gap-2 text-xs">
        <span className="shrink-0 text-muted-foreground">{t('h_opacity')}</span>
        <input
          className="min-w-0 flex-1 accent-primary"
          max={100}
          min={10}
          onChange={(event) => update({ opacity: Number(event.target.value) })}
          type="range"
          value={guide.opacity}
        />
        <button
          aria-label={t(guide.visible === false ? 'h_show' : 'h_hide')}
          className="rounded-lg p-2 hover:bg-accent"
          onClick={() => update({ visible: guide.visible === false })}
          type="button"
        >
          {guide.visible === false ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
        <button
          aria-label={t('remove')}
          className="rounded-lg p-2 text-destructive hover:bg-accent"
          onClick={() => {
            useEditor.getState().setSelectedReferenceId(null)
            useScene.getState().deleteNode(guide.id as AnyNodeId)
          }}
          type="button"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </label>
    </>
  )
}

function Trace({ guide, disabled }: { guide: GuideNode; disabled: boolean }) {
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const [found, setFound] = useState<number | null>(null)
  const [ceiling, setCeiling] = useState('2700')
  /** Darker or lighter than what the picture suggests by itself. */
  const [shade, setShade] = useState(0)
  const run = async () => {
    setBusy(true)
    try {
      const { walls, openings } = tracedNodes(
        guide,
        await planGray(guide.url),
        Math.min(4, Math.max(2.2, Number(ceiling) / 1000 || 2.7)),
        shade,
      )
      setFound(walls.length)
      if (walls.length > 0)
        runAsSingleSceneHistoryStep(useScene, () => {
          const scene = useScene.getState()
          scene.createNodes(
            walls.map((wall) => ({
              node: WallNode.parse(wall) as AnyNode,
              parentId: guide.parentId as AnyNodeId,
            })),
          )
          scene.createNodes(
            openings.map(({ kind, ...opening }) => ({
              node: (kind === 'door' ? DoorNode : WindowNode).parse(opening) as AnyNode,
              parentId: opening.wallId as AnyNodeId,
            })),
          )
        })
    } catch (error) {
      console.error('[plan]', error)
      setFound(0)
    }
    setBusy(false)
  }
  return (
    <>
      <p className="text-muted-foreground text-xs">{t(disabled ? 'h_needScale' : 'h_traceHint')}</p>
      <div className="flex items-center gap-2 text-xs">
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <span className="shrink-0 text-muted-foreground">
            {t('ceiling')}, {t('mm')}
          </span>
          <input
            className="h-8 w-full min-w-0 rounded-lg border border-border bg-background px-2 tabular-nums"
            inputMode="numeric"
            onChange={(event) => setCeiling(event.target.value)}
            onKeyDown={(event) => event.stopPropagation()}
            value={ceiling}
          />
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <span className="shrink-0 text-muted-foreground">{t('h_shade')}</span>
        <input
          className="min-w-0 flex-1 accent-primary"
          max={80}
          min={-80}
          onChange={(event) => setShade(Number(event.target.value))}
          step={10}
          type="range"
          value={shade}
        />
      </label>
      <button
        className={BUTTON}
        disabled={disabled || busy}
        onClick={() => void run()}
        type="button"
      >
        <Wand2 className="h-4 w-4" /> {t(busy ? 'loading' : 'h_trace')}
      </button>
      {found !== null && (
        <div className="flex items-center justify-between gap-2 text-xs" role="status">
          <span>{found > 0 ? t('h_found', { n: found }) : t('h_foundNone')}</span>
          {found > 0 && (
            <button
              className="flex items-center gap-1 rounded-lg px-2 py-1 hover:bg-accent"
              onClick={() => {
                useScene.temporal.getState().undo()
                setFound(null)
              }}
              type="button"
            >
              <Undo2 className="h-3.5 w-3.5" /> {t('h_undo')}
            </button>
          )}
        </div>
      )}
    </>
  )
}

function Step({
  n,
  title,
  done,
  children,
}: {
  n: number
  title: string
  done: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span
          className={`flex h-5 w-5 items-center justify-center rounded-full text-xs ${
            done ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
          }`}
        >
          {done ? '✓' : n}
        </span>
        {title}
      </div>
      {children}
    </div>
  )
}

function Rooms() {
  const { t } = useT()
  const levelId = useViewer((s) => s.selection.levelId)
  const rooms = useScene(
    useShallow((s) =>
      Object.values(s.nodes).filter(
        (n): n is ZoneNode => n.type === 'zone' && n.parentId === levelId,
      ),
    ),
  )
  if (rooms.length === 0) return null
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">{t('h_rooms')}</h3>
      {rooms.map((room) => (
        <RoomName key={room.id} room={room} />
      ))}
    </section>
  )
}

function RoomName({ room }: { room: ZoneNode }) {
  const { t } = useT()
  const [name, setName] = useState(room.name ?? '')
  useEffect(() => setName(room.name ?? ''), [room.name])
  const commit = () => {
    const next = name.trim()
    if (next && next !== room.name)
      useScene.getState().updateNode(room.id as AnyNodeId, { name: next })
    else setName(room.name ?? '')
  }
  return (
    <input
      aria-label={t('h_roomName')}
      className="h-9 rounded-lg border border-border bg-background px-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      maxLength={60}
      onBlur={commit}
      onChange={(event) => setName(event.target.value)}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      value={name}
    />
  )
}
