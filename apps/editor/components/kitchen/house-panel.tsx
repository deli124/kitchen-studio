'use client'

import { type CadProblem, cadPlan } from '@kitchen/quote/dxf-plan'
import {
  type AnyNode,
  type AnyNodeId,
  applyStructureReconciliation,
  DoorNode,
  emitter,
  GuideNode,
  generateId,
  pauseSceneHistory,
  resumeSceneHistory,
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
  selectWallDrawVariant,
  useEditor,
  useWallDrawVariant,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Eye, EyeOff, FileUp, ImageUp, Ruler, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { activateBuildTool } from '@/lib/build-palette'
import { reportError, reportStep } from '@/lib/diag-client'
import {
  cropToDrawing,
  type PrintedRoom,
  placedPlan,
  planJpeg,
  planNodes,
  roomUses,
  tracedNodes,
} from '@/lib/plan-image'
import { planLevel } from '@/lib/plan-level'
import { isPdf, type PdfProblem } from '@/lib/plan-pdf'
import { useSupplierCatalog } from '../market/supplier-catalog'
import { SurfacePicker } from '../market/supplier-surfaces'
import { AutoDesign } from './auto-design'
import { useT } from './lang'
import { PdfPages } from './pdf-pages'
import { type PlanAnswer, PlanDialog } from './plan-dialog'
import { StylePicker } from './style-picker'

const BUTTON =
  'flex min-h-9 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm transition-colors hover:bg-accent disabled:opacity-40'

/** The level the panel works on: always one of this scene's, and the viewer is put right if not. */
function usePlanLevel(): string | null {
  const selected = useViewer((s) => s.selection.levelId)
  const levelId = useScene((s) => planLevel(s.nodes, selected))
  useEffect(() => {
    if (!levelId || levelId === selected) return
    const level = useScene.getState().nodes[levelId as AnyNodeId]
    useViewer.getState().setSelection({
      buildingId: level?.parentId ?? null,
      levelId,
      selectedIds: [],
      zoneId: null,
    } as never)
  }, [levelId, selected])
  return levelId
}

const roomsOn = (levelId: string) =>
  Object.values(useScene.getState().nodes).filter(
    (n) => n.type === 'zone' && n.parentId === levelId,
  ).length

/** Looks for the rooms between the level's walls once more, as if every wall had just been drawn. */
function findRoomsAgain(levelId: string) {
  pauseSceneHistory(useScene)
  try {
    applyStructureReconciliation(useScene as never, { levelIds: [levelId], mintId: generateId })
  } finally {
    resumeSceneHistory(useScene)
  }
}

export function HousePanel() {
  const { t } = useT()
  const levelId = usePlanLevel()
  const guide = useScene((s) =>
    Object.values(s.nodes).find(
      (n): n is GuideNode => n.type === 'guide' && n.parentId === levelId,
    ),
  )
  const mode = useEditor((s) => s.mode)
  const tool = useEditor((s) => s.tool)
  const variant = useWallDrawVariant()
  const [source, setSource] = useState<{ blob: Blob; name: string } | null>(null)
  const [problem, setProblem] = useState(false)
  /** A plan that came as a PDF, until the page with the plan is a picture; or why it gives none. */
  const [pdf, setPdf] = useState<File | null>(null)
  const [pdfProblem, setPdfProblem] = useState<PdfProblem | null>(null)
  const [cad, setCad] = useState<{ problem?: CadProblem | 'large'; slanted?: number } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const drawing = useRef<HTMLInputElement>(null)
  const supplied = useSupplierCatalog()
  // Where the plan stands decides what comes first: an empty level is drawn from a plan, and a
  // plan with walls and nothing in it yet is designed next.
  /** The walls of the level, as one string: empty for a level with none. */
  const walls = useScene((s) =>
    Object.values(s.nodes)
      .filter((n) => n.type === 'wall' && n.parentId === levelId)
      .map((n) => n.id)
      .join(),
  )
  const walled = walls !== ''
  const furnished = useScene((s) =>
    Object.values(s.nodes).some((n) => n.type === 'cabinet' || n.type === 'item'),
  )
  const rooms = useScene(
    (s) => Object.values(s.nodes).filter((n) => n.type === 'zone' && n.parentId === levelId).length,
  )
  /** Walls were just put up and no room came of them, even when looked for a second time. */
  const [roomless, setRoomless] = useState(false)

  const again = async () => {
    if (!guide) return
    setProblem(false)
    try {
      const response = await fetch(guide.url)
      if (!response.ok) throw new Error(String(response.status))
      setSource({ blob: await response.blob(), name: guide.name ?? '' })
    } catch (error) {
      console.error('[plan]', error)
      setProblem(true)
    }
  }
  /**
   * Puts walls with their doors and windows into the level. Inside one step of the history.
   * `printed` are the rooms a plan's print names, where each label stands on the floor.
   */
  const raise = (
    walls: ReturnType<typeof planNodes>['walls'],
    openings: ReturnType<typeof planNodes>['openings'],
    printed: Pick<PrintedRoom, 'use' | 'at'>[] = [],
  ): number | null => {
    if (!levelId || walls.length === 0) return null
    const scene = useScene.getState()
    scene.createNodes(
      walls.map((wall) => ({
        node: WallNode.parse(wall) as AnyNode,
        parentId: levelId as AnyNodeId,
      })),
    )
    scene.createNodes(
      openings.map(({ kind, ...opening }) => ({
        node: (kind === 'door' ? DoorNode : WindowNode).parse(opening) as AnyNode,
        parentId: opening.wallId as AnyNodeId,
      })),
    )
    // The rooms come as the walls go in. Where none did, they are looked for once more before
    // anybody is told.
    if (roomsOn(levelId) === 0) findRoomsAgain(levelId)
    nameRooms(printed)
    return roomsOn(levelId)
  }
  /**
   * Rooms found between the walls come with English names. One the plan's print names is called
   * what it is, which is also what it is then furnished as.
   */
  const nameRooms = (printed: Pick<PrintedRoom, 'use' | 'at'>[] = []) => {
    const scene = useScene.getState()
    const found = Object.values(useScene.getState().nodes).filter(
      (zone): zone is ZoneNode => zone.type === 'zone' && /^Room \d+$/.test(zone.name ?? ''),
    )
    const uses = roomUses(found, printed)
    for (const zone of found) {
      const use = uses[zone.id]
      const name = use ? t(`room_${use}`) : `${t('h_room')} ${zone.name.slice(5)}`
      scene.updateNode(zone.id as AnyNodeId, { name })
    }
  }
  /**
   * Walls stand and no room came of them: said plainly, with a way to look again, and what the
   * walls were made of is reported (counts and sizes, never the picture).
   */
  const noRooms = (
    from: 'picture' | 'cad',
    made: number | null,
    about: Record<string, unknown>,
  ) => {
    setRoomless(made === 0)
    if (made === 0)
      reportError('error', `No rooms after walls ${JSON.stringify({ from, ...about })}`)
  }
  const retryRooms = () => {
    if (!levelId) return
    findRoomsAgain(levelId)
    nameRooms()
    setRoomless(roomsOn(levelId) === 0)
  }
  /** A plan drawn in a CAD program: its walls, doors and windows stand at once, at their real size. */
  const importCad = async (picked: File) => {
    setCad(null)
    if (!levelId) return
    if (picked.size > 30 * 1024 * 1024) return setCad({ problem: 'large' })
    const plan = cadPlan(await picked.text())
    if ('problem' in plan) return setCad({ problem: plan.problem })
    const level = useScene.getState().nodes[levelId as AnyNodeId] as { height?: number } | undefined
    const round = (n: number) => Math.round(n * 1000) / 1000
    const { walls, openings } = planNodes(
      plan.walls,
      ([x, y]) => [round(x - plan.width / 2), round(y - plan.height / 2)],
      level?.height ?? 2.7,
    )
    const made = runAsSingleSceneHistoryStep(useScene, () => raise(walls, openings))
    noRooms('cad', made, { walls: walls.length, openings: openings.length })
    setCad({ slanted: plan.slanted })
    reportStep('plan')
    look(plan.width, plan.height)
    useEditor.getState().showView('3d')
  }
  const build = async (answer: PlanAnswer) => {
    if (!levelId || !source) return
    const url = guide?.url ?? (await upload(source.blob))
    const placed = placedPlan(answer)
    const traced = answer.walls
      ? tracedNodes(placed, answer.plan, answer.ceiling, answer.shade, answer.added)
      : null
    const { walls, openings } = traced ?? { walls: [], openings: [] }
    const printed = traced
      ? answer.rooms.map((room) => ({ use: room.use, at: traced.onFloor(room.at) }))
      : []
    const scene = useScene.getState()
    const made = runAsSingleSceneHistoryStep(useScene, () => {
      // Read again, the walls of the last reading give way to the new ones instead of standing
      // under them; the rooms follow their walls. One step back brings them all back.
      if (guide && walls.length > 0) {
        const old = Object.values(useScene.getState().nodes)
          .filter((n) => n.type === 'wall' && n.parentId === levelId)
          .map((n) => n.id as AnyNodeId)
        if (old.length > 0) scene.deleteNodes(old)
      }
      if (guide) scene.updateNode(guide.id as AnyNodeId, placed)
      else {
        const made = GuideNode.parse({
          name: source.name.slice(0, 80),
          url,
          opacity: 50,
          ...placed,
        })
        scene.createNode(made, levelId as AnyNodeId)
        // A stray drag must not move the picture away from the walls traced from it.
        useEditor.getState().setGuideLocked(made.id, true)
      }
      return raise(walls, openings, printed)
    })
    noRooms('picture', made, {
      walls: walls.length,
      openings: openings.length,
      printed: printed.length,
      again: !!guide,
      type: source.blob.type,
      size: [answer.plan.width, answer.plan.height],
      metersPerPixel: Math.round(answer.metersPerPixel * 1e5) / 1e5,
    })
    setSource(null)
    look(answer.plan.width * answer.metersPerPixel, answer.plan.height * answer.metersPerPixel)
    useEditor.getState().showView(walls.length > 0 ? '3d' : '2d')
  }

  const next = walled && !furnished
  // Walls just found, or found again: the panel goes back to its top, where the next step stands.
  const panel = useRef<HTMLDivElement>(null)
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolled whenever the walls change
  useEffect(() => {
    if (next) panel.current?.scrollTo({ top: 0, behavior: 'smooth' })
  }, [next, walls])
  const fromPlan = (
    <section className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <h3 className="font-medium">{t('h_fromPlan')}</h3>
      <input
        accept="image/*,.webp,.pdf,application/pdf"
        className="hidden"
        data-testid="plan-file"
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          setProblem(false)
          setPdfProblem(null)
          if (!picked) return
          // By its bytes: a PDF saved without its ending, or named .jpg, is still one.
          void isPdf(picked).then((pdf) =>
            pdf
              ? setPdf(picked)
              : void cropToDrawing(picked).then((blob) => setSource({ blob, name: picked.name })),
          )
        }}
        ref={file}
        type="file"
      />
      {guide ? (
        <>
          <button className={BUTTON} onClick={() => void again()} type="button">
            <Ruler className="h-4 w-4" /> {t('h_rescale')}
          </button>
          <Backdrop guide={guide} />
        </>
      ) : (
        <>
          <p className="text-muted-foreground text-xs">{t('pf_fromPlanHint')}</p>
          <button
            className={BUTTON}
            disabled={!levelId}
            onClick={() => file.current?.click()}
            type="button"
          >
            <ImageUp className="h-4 w-4" /> {t('h_upload')}
          </button>
        </>
      )}
      {problem && (
        <p className="text-destructive text-xs" role="alert">
          {t('h_badPicture')}
        </p>
      )}
      {pdfProblem && (
        <p className="text-destructive text-xs" data-testid="plan-pdf-problem" role="alert">
          {t(`pf_${pdfProblem}`)}
        </p>
      )}
      {pdf && (
        <PdfPages
          file={pdf}
          onClose={() => setPdf(null)}
          onPicture={(picture, name) => {
            setPdf(null)
            void cropToDrawing(picture).then((blob) => setSource({ blob, name }))
          }}
          onProblem={(why) => {
            setPdf(null)
            setPdfProblem(why)
          }}
        />
      )}
      {source && (
        <PlanDialog
          onAnother={() => {
            setSource(null)
            file.current?.click()
          }}
          onClose={() => setSource(null)}
          onDone={build}
          source={source.blob}
        />
      )}
      <input
        accept=".dxf,.dwg"
        className="hidden"
        data-testid="cad-file"
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (picked) void importCad(picked)
        }}
        ref={drawing}
        type="file"
      />
      <p className="text-muted-foreground text-xs">{t('h_cadHint')}</p>
      <button
        className={BUTTON}
        disabled={!levelId}
        onClick={() => drawing.current?.click()}
        type="button"
      >
        <FileUp className="h-4 w-4" /> {t('h_cad')}
      </button>
      {cad?.problem && (
        <p className="text-destructive text-xs" data-testid="cad-problem" role="alert">
          {t(`h_cad_${cad.problem}`)}
        </p>
      )}
      {!!cad?.slanted && (
        <p className="text-amber-600 text-xs" role="status">
          {t('h_cadSlanted', { n: cad.slanted })}
        </p>
      )}
    </section>
  )
  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-3 text-sm" ref={panel}>
      {roomless && walled && rooms === 0 && (
        <div
          className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3"
          data-testid="no-rooms"
          role="alert"
        >
          <p>{t('h_noRooms')}</p>
          <button className={BUTTON} data-testid="rooms-retry" onClick={retryRooms} type="button">
            {t('h_roomsRetry')}
          </button>
        </div>
      )}
      {!walled && fromPlan}
      {next && <AutoDesign next />}
      <SurfacePicker products={supplied} />
      <StylePicker />
      {walled && !next && <AutoDesign />}
      {walled && fromPlan}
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

async function upload(picture: Blob): Promise<string> {
  const response = await fetch('/api/kitchen/plans', {
    method: 'POST',
    headers: { 'Content-Type': 'image/jpeg' },
    body: await planJpeg(picture),
  })
  if (!response.ok) throw new Error(`Plan ${response.status}`)
  return ((await response.json()) as { url: string }).url
}

/** The whole plan, from above and square to the paper. */
function look(width: number, depth: number) {
  const reach = Math.max(width, depth * 1.3)
  emitter.emit('camera-controls:apply-pose', {
    position: [0, reach * 0.95, reach * 0.8],
    target: [0, 0, 0],
    projection: 'perspective',
  })
}

function Backdrop({ guide }: { guide: GuideNode }) {
  const { t } = useT()
  const update = (patch: Partial<GuideNode>) =>
    useScene.getState().updateNode(guide.id as AnyNodeId, patch)
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="shrink-0 text-muted-foreground">{t('h_opacity')}</span>
      <input
        aria-label={t('h_opacity')}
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
        onClick={() => useScene.getState().deleteNode(guide.id as AnyNodeId)}
        type="button"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  )
}

function Rooms() {
  const { t } = useT()
  const levelId = usePlanLevel()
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
