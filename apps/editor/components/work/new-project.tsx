'use client'

import {
  buildHome,
  plan as floorPlan,
  HOME_IDS,
  HOME_PLANS,
  type HomeBrief,
  HomeBriefSchema,
  type HomeId,
  homePlan,
  LayoutError,
  type MessageKey,
  type RoomKind,
  type SceneGraphLike,
  type SingleRoomId,
  singleRoomSize,
  takeoff,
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
import type { Start } from './start-gallery'

const KINDS: RoomKind[] = [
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
const ASSETS = Object.fromEntries(
  [...ksItems, ...cc0Items].map((item) => [item.id, item as unknown as AssetInput]),
) as Record<string, AssetInput>

export function useCreateProject() {
  const { t } = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const create = async (name: string, graph: unknown) => {
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim().slice(0, 200), graph }),
      })
      if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
      const { id } = (await response.json()) as { id: string }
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
  const { t } = useT()
  const { busy, error, create } = useCreateProject()
  const dialog = useModal()
  const [name, setName] = useState(`${t('plan_blank')} ${nextNumber}`)
  return (
    <dialog className={DIALOG} onClose={onClose} ref={dialog}>
      <form
        className="flex flex-col gap-4 p-6"
        onSubmit={(event) => {
          event.preventDefault()
          void create(name, { nodes: {}, rootNodeIds: [] })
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
  const size = home ? HOME_PLANS[start as HomeId] : singleRoomSize(start as SingleRoomId)
  const title = t(`${home ? 'plan' : 'room'}_${start}` as MessageKey)
  const [name, setName] = useState(`${title} ${nextNumber}`)
  const [numbers, setNumbers] = useState({
    width: String(size.w * 1000),
    depth: String(size.d * 1000),
    ceiling: '2700',
  })
  const [rest, setRest] = useState<
    Pick<HomeBrief, 'mirror' | 'furniture' | 'frontStyle' | 'handle' | 'wardrobeDoors'>
  >({
    mirror: false,
    furniture: true,
    frontStyle: 'slab',
    handle: 'bar',
    wardrobeDoors: 'hinged',
  })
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
        Object.entries(ASSETS).map(([id, asset]) => [
          id,
          {
            ...asset,
            name:
              (asset as { names?: Partial<Record<string, string>> }).names?.[lang] ?? asset.name,
          },
        ]),
      ) as Record<string, AssetInput>,
    [lang],
  )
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

/** The real thing that will be made, seen from above. */
function PlanPreview({ graph, brief }: { graph: SceneGraphLike; brief: HomeBrief }) {
  const { t } = useT()
  const drawn = useMemo(
    () => ({
      floor: floorPlan(graph, takeoff(graph, { drawerSystem: 'box' })),
      plan: homePlan(brief),
    }),
    [graph, brief],
  )
  const { floor, plan } = drawn
  const pad = 250
  const points = (list: [number, number][]) => list.map((p) => p.join(',')).join(' ')
  const font = Math.max(150, plan.w * 24)
  return (
    <svg
      aria-label={t('previewPlan')}
      className="max-h-[52dvh] w-full"
      role="img"
      viewBox={`${floor.min[0] - pad} ${floor.min[1] - pad} ${floor.max[0] - floor.min[0] + pad * 2} ${floor.max[1] - floor.min[1] + pad * 2}`}
    >
      {floor.walls.map((wall) => (
        <polygon fill="#d8cfbf" key={points(wall.corners)} points={points(wall.corners)} />
      ))}
      {floor.openings.map((o) => (
        <polygon
          fill={o.kind === 'door' ? '#2a2927' : '#8fc7e0'}
          key={points(o.corners)}
          points={points(o.corners)}
        />
      ))}
      {Object.values(graph.nodes)
        .filter((n) => n.type === 'item')
        .map((n) => {
          const [w, , d] = (n.asset as { dimensions: [number, number, number] }).dimensions
          const [x, , z] = n.position as [number, number, number]
          return (
            <rect
              fill="#8b94a3"
              fillOpacity={0.28}
              height={d * 1000}
              key={n.id}
              rx={40}
              stroke="#8b94a3"
              strokeWidth={14}
              transform={`translate(${x * 1000} ${z * 1000}) rotate(${(-(n.rotation as number[])[1]! * 180) / Math.PI})`}
              width={w * 1000}
              x={-w * 500}
              y={-d * 500}
            />
          )
        })}
      {floor.modules
        .filter((m) => !m.upper)
        .map((m) => (
          <polygon
            fill="#d9a441"
            fillOpacity={0.55}
            key={m.label}
            points={points(m.corners)}
            stroke="#d9a441"
            strokeWidth={14}
          />
        ))}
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
            {(room.w * room.d).toFixed(1)} {t('m2')}
          </tspan>
        </text>
      ))}
    </svg>
  )
}
