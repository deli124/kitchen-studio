'use client'

import {
  buildHome,
  HOME_IDS,
  HOME_PLANS,
  type HomeBrief,
  HomeBriefSchema,
  type HomeId,
  homePlan,
  LayoutError,
  type MessageKey,
  type RoomKind,
  roomArea,
  type SceneGraphLike,
  type SingleRoomId,
  singleRoomSize,
} from '@kitchen/quote'
import type { AssetInput } from '@pascal-app/core'
import cc0Items from '@pascal-app/editor/items/cc0'
import ksItems from '@pascal-app/editor/items/ks'
import { X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { useT } from '../kitchen/lang'
import { Choice, FIELD, Field, KitchenWizard } from '../kitchen/wizard'
import { postProject } from './create-project'
import { ScenePlan } from './scene-plan'
import type { Start } from './start-gallery'

export const KINDS: RoomKind[] = [
  'living',
  'kitchenLiving',
  'kitchen',
  'bedroom',
  'kids',
  'office',
  'bath',
  'wc',
  'hall',
  'wardrobe',
]
export const ASSETS = Object.fromEntries(
  [...ksItems, ...cc0Items].map((item) => [item.id, item as unknown as AssetInput]),
) as Record<string, AssetInput>

/** The built-in furniture, named in the shop's language. */
export function localAssets(lang: string): Record<string, AssetInput> {
  return Object.fromEntries(
    Object.entries(ASSETS).map(([id, asset]) => [
      id,
      {
        ...asset,
        name: (asset as { names?: Partial<Record<string, string>> }).names?.[lang] ?? asset.name,
      },
    ]),
  )
}

export const roomNames = (t: (key: MessageKey) => string) =>
  Object.fromEntries(KINDS.map((kind) => [kind, t(`room_${kind}` as MessageKey)])) as Record<
    RoomKind,
    string
  >

/** What the home form starts from: the plan at its usual size, furnished, nothing changed. */
export function defaultBrief(plan: HomeId | SingleRoomId): HomeBrief {
  const home = (HOME_IDS as readonly string[]).includes(plan)
  const size = home ? HOME_PLANS[plan as HomeId] : singleRoomSize(plan as SingleRoomId)
  return {
    plan,
    width: Math.round(size.w * 1000),
    depth: Math.round(size.d * 1000),
    ceiling: 2700,
    mirror: false,
    furniture: true,
    frontStyle: 'slab',
    handle: 'bar',
    wardrobeDoors: 'hinged',
  }
}

/** The first page's one click: a two-room flat with its defaults, furnished and priced, nothing asked. */
export function quickHome(lang: string, t: (key: MessageKey) => string): SceneGraphLike {
  return buildHome(defaultBrief('euro2'), localAssets(lang), roomNames(t))
}

/**
 * An "empty" project is still one room, so the first screen is never a bare canvas: walls, a door,
 * a window and a floor, without the cabinets a living room is otherwise given.
 */
export function blankRoom(lang: string, t: (key: MessageKey) => string): SceneGraphLike {
  const graph = buildHome(
    { ...defaultBrief('living'), width: 4000, depth: 5000, furniture: false },
    localAssets(lang),
    roomNames(t),
  )
  const nodes = graph.nodes as Record<string, { type: string; children?: string[] }>
  const gone = new Set(
    Object.keys(nodes).filter((id) => ['cabinet', 'cabinet-module'].includes(nodes[id]!.type)),
  )
  const kept = Object.fromEntries(
    Object.entries(nodes)
      .filter(([id]) => !gone.has(id))
      .map(([id, node]) => [
        id,
        node.children
          ? { ...node, children: node.children.filter((child) => !gone.has(child)) }
          : node,
      ]),
  )
  return { ...graph, nodes: kept } as SceneGraphLike
}

export function useCreateProject() {
  const { t } = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const create = async (name: string, graph: unknown) => {
    setBusy(true)
    setError(null)
    try {
      const id = await postProject(name, graph)
      router.push(`/project/${id}`)
    } catch (cause) {
      console.error('[new project]', cause)
      setError(t('createFailed'))
      setBusy(false)
    }
  }
  return { busy, error, setError, create }
}

export function NewProject({
  start,
  nextNumber,
  onClose,
}: {
  start: Start
  nextNumber: number
  onClose: () => void
}) {
  if (start === 'kitchen' || start === 'wardrobe_only')
    return (
      <KitchenWizard
        nextNumber={nextNumber}
        onClose={onClose}
        shape={start === 'kitchen' ? 'L' : 'wardrobe'}
      />
    )
  if (start === 'blank') return <Blank nextNumber={nextNumber} onClose={onClose} />
  return <HomeWizard nextNumber={nextNumber} onClose={onClose} start={start} />
}

function Blank({ nextNumber, onClose }: { nextNumber: number; onClose: () => void }) {
  const { lang, t } = useT()
  const { busy, error, create } = useCreateProject()
  const dialog = useModal()
  const [name, setName] = useState(`${t('plan_blank')} ${nextNumber}`)
  return (
    <dialog className={DIALOG} onClose={onClose} ref={dialog}>
      <form
        className="flex flex-col gap-4 p-6"
        onSubmit={(event) => {
          event.preventDefault()
          void create(name, blankRoom(lang, t))
        }}
      >
        <h2 className="font-semibold text-lg">{t('plan_blank')}</h2>
        <Field label={t('projectName')}>
          <input
            className={FIELD}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            required
            value={name}
          />
        </Field>
        {error && <p className="text-destructive text-sm">{error}</p>}
        <Buttons busy={busy} onCancel={() => dialog.current?.close()} />
      </form>
    </dialog>
  )
}

const DIALOG =
  'dark m-auto w-[calc(100%-2rem)] max-w-4xl rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60'

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  return dialog
}

function Buttons({
  busy,
  onCancel,
  disabled = false,
}: {
  busy: boolean
  onCancel: () => void
  disabled?: boolean
}) {
  const { t } = useT()
  return (
    <div className="flex justify-end gap-2">
      <button className={SECONDARY_PILL} onClick={onCancel} type="button">
        {t('cancel')}
      </button>
      <button className={PRIMARY_PILL} disabled={busy || disabled} type="submit">
        {busy ? t('creating') : t('create')}
      </button>
    </div>
  )
}

function HomeWizard({
  start,
  nextNumber,
  onClose,
}: {
  start: HomeId | SingleRoomId
  nextNumber: number
  onClose: () => void
}) {
  const { lang, t } = useT()
  const dialog = useModal()
  const { busy, error, setError, create } = useCreateProject()
  const home = (HOME_IDS as readonly string[]).includes(start)
  const title = t(`${home ? 'plan' : 'room'}_${start}` as MessageKey)
  const [name, setName] = useState(`${title} ${nextNumber}`)
  const usual = defaultBrief(start)
  const [numbers, setNumbers] = useState({
    width: String(usual.width),
    depth: String(usual.depth),
    ceiling: String(usual.ceiling),
  })
  const [rest, setRest] = useState<
    Pick<HomeBrief, 'mirror' | 'furniture' | 'frontStyle' | 'handle' | 'wardrobeDoors'>
  >({
    mirror: usual.mirror,
    furniture: usual.furniture,
    frontStyle: usual.frontStyle,
    handle: usual.handle,
    wardrobeDoors: usual.wardrobeDoors,
  })
  const names = useMemo(() => roomNames(t), [t])
  const assets = useMemo(() => localAssets(lang), [lang])
  const brief = {
    plan: start,
    ...rest,
    width: Math.round(Number(numbers.width)),
    depth: Math.round(Number(numbers.depth)),
    ceiling: Math.round(Number(numbers.ceiling)),
  }
  const key = useDeferredValue(JSON.stringify(brief))
  const built = useMemo<{ graph: SceneGraphLike | null; problem: string | null }>(() => {
    const parsed = HomeBriefSchema.safeParse(JSON.parse(key))
    if (!parsed.success) return { graph: null, problem: t('badNumber') }
    try {
      return { graph: buildHome(parsed.data, assets, names), problem: null }
    } catch (cause) {
      if (cause instanceof LayoutError)
        return { graph: null, problem: t('planTooSmall', { n: cause.needed }) }
      console.error('[home wizard]', cause)
      return { graph: null, problem: t('createFailed') }
    }
  }, [key, assets, names, t])
  const numeric = (field: keyof typeof numbers, label: MessageKey, min: number, max: number) => (
    <Field label={`${t(label)}, ${t('mm')}`}>
      <input
        className={FIELD}
        inputMode="numeric"
        max={max}
        min={min}
        onChange={(event) => setNumbers((n) => ({ ...n, [field]: event.target.value }))}
        required
        step={10}
        type="number"
        value={numbers[field]}
      />
    </Field>
  )
  const check = (field: 'mirror' | 'furniture', label: MessageKey) => (
    <label className="flex items-center gap-2 text-sm">
      <input
        checked={rest[field]}
        className="h-4 w-4 accent-primary"
        onChange={(e) => setRest((r) => ({ ...r, [field]: e.target.checked }))}
        type="checkbox"
      />
      {t(label)}
    </label>
  )
  return (
    <dialog className={DIALOG} onClose={onClose} ref={dialog}>
      <form
        className="flex max-h-[90dvh] flex-col gap-5 overflow-y-auto p-6"
        onSubmit={(event) => {
          event.preventDefault()
          if (!built.graph || !name.trim()) return setError(built.problem ?? t('badNumber'))
          void create(name, built.graph)
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-semibold text-lg">{title}</h2>
          <button
            aria-label={t('close')}
            className="rounded-lg p-1.5 hover:bg-accent"
            onClick={() => dialog.current?.close()}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-5 md:grid-cols-[1fr_1.15fr]">
          <div className="flex flex-col gap-4">
            <Field label={t('projectName')}>
              <input
                className={FIELD}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                required
                value={name}
              />
            </Field>
            <div className="grid grid-cols-3 gap-3">
              {numeric('width', home ? 'homeWidth' : 'roomWidth', 1400, 20000)}
              {numeric('depth', home ? 'homeDepth' : 'roomDepth', 1400, 16000)}
              {numeric('ceiling', 'ceiling', 2200, 4000)}
            </div>
            {check('furniture', 'withFurniture')}
            {check('mirror', 'mirrorPlan')}
            <Choice
              label={t('frontStyle')}
              onChange={(frontStyle) => setRest((r) => ({ ...r, frontStyle }))}
              options={[
                ['slab', t('slab')],
                ['shaker', t('shaker')],
                ['raised-arch', t('arch')],
              ]}
              value={rest.frontStyle}
            />
            <Choice
              label={t('handleStyle')}
              onChange={(handle) => setRest((r) => ({ ...r, handle }))}
              options={[
                ['bar', t('handleBar')],
                ['knob', t('handleKnob')],
                ['cutout', t('handleCutout')],
                ['none', t('handleNone')],
              ]}
              value={rest.handle}
            />
            <Choice
              label={t('wardrobeDoors')}
              onChange={(wardrobeDoors) => setRest((r) => ({ ...r, wardrobeDoors }))}
              options={[
                ['hinged', t('doorsHinged')],
                ['sliding', t('doorsSliding')],
                ['mirror', t('doorsMirror')],
              ]}
              value={rest.wardrobeDoors}
            />
          </div>
          <div
            className="flex min-h-64 items-center justify-center rounded-xl bg-sidebar p-3"
            data-testid="plan-preview"
          >
            {built.graph ? (
              <PlanPreview brief={JSON.parse(key) as HomeBrief} graph={built.graph} />
            ) : (
              <p className="text-center text-muted-foreground text-sm">{built.problem}</p>
            )}
          </div>
        </div>
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
        <Buttons busy={busy} disabled={!built.graph} onCancel={() => dialog.current?.close()} />
      </form>
    </dialog>
  )
}

/** The real thing that will be made, seen from above, with the rooms named. */
function PlanPreview({ graph, brief }: { graph: SceneGraphLike; brief: HomeBrief }) {
  const { t } = useT()
  const plan = useMemo(() => homePlan(brief), [brief])
  const font = Math.max(150, plan.w * 24)
  return (
    <ScenePlan graph={graph} label={t('previewPlan')}>
      {plan.rooms.map((room) => (
        <text
          fill="#f4efe6"
          fontSize={Math.min(font, (room.w * 1000) / 5.5)}
          key={`${room.x},${room.z}`}
          paintOrder="stroke"
          stroke="#1c1b19"
          strokeWidth={30}
          textAnchor="middle"
          x={(room.x + room.w / 2) * 1000}
          y={(room.z + room.d / 2) * 1000}
        >
          {t(`room_${room.kind}`)}
          <tspan dy="1.15em" fontSize="0.75em" x={(room.x + room.w / 2) * 1000}>
            {roomArea(plan, room).toFixed(1)} {t('m2')}
          </tspan>
        </text>
      ))}
    </ScenePlan>
  )
}
