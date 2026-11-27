'use client'

// Power and water in the editor: the same points, circuits and pipes the builders' drawings show,
// seen while designing and changed by hand. The shop's changes are kept on the level node
// (`metadata.ksMep`, see `MepEdits`), so they are saved with the design, priced with it and undone
// like any edit; a point nobody touched keeps following the design.
import {
  DEFAULT_SITE,
  type ElectricKind,
  MEP_KEY,
  type MepEdits,
  mepEdits,
  type Plumbing,
  plumbingPlan,
  renovation,
  type SceneGraphLike,
  type SitePlan,
  sitePlan,
  type Wiring,
  wiringPlan,
} from '@kitchen/quote'
import { formatMoney, type MessageKey } from '@kitchen/quote/messages'
import {
  type AnyNode,
  type AnyNodeId,
  runAsSingleSceneHistoryStep,
  useScene,
} from '@pascal-app/core'
import { Lightbulb, Plug, PlugZap, RotateCcw, ToggleLeft, Trash2, Zap } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useSyncExternalStore } from 'react'
import { useT } from './lang'
import { useLiveQuote } from './live-quote'
import { CIRCUIT_COLOUR, PIPE_COLOUR } from './mep-colours'
import { useSettledNodes } from './use-settled-nodes'

export type AddKind = ElectricKind | 'light'
/** What can be picked on the plan: a point by its key, the panel, or the riser. */
export type MepTarget = { kind: 'point'; key: string } | { kind: 'panel' } | { kind: 'riser' }
type Ui = { on: boolean; adding: AddKind | null; selected: MepTarget | null }

let ui: Ui = { on: false, adding: null, selected: null }
const listeners = new Set<() => void>()
export function setMepUi(patch: Partial<Ui>) {
  ui = { ...ui, ...patch }
  for (const listener of listeners) listener()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
export const getMepUi = () => ui
export const useMepUi = () =>
  useSyncExternalStore(
    subscribe,
    () => ui,
    () => ui,
  )

export type MepPlan = { site: SitePlan; wiring: Wiring; plumbing: Plumbing }

/** The points, circuits and pipes of the open design, as the drawings would show them now. */
export function useMepPlan(): MepPlan | null {
  const { quote, options } = useLiveQuote()
  const nodes = useSettledNodes(120)
  const site = options?.site
  return useMemo(() => {
    if (!quote) return null
    try {
      const laid = sitePlan({ nodes } as SceneGraphLike, quote.takeoff, site ?? DEFAULT_SITE)
      if (laid.rooms.length === 0) return null
      return { site: laid, wiring: wiringPlan(laid), plumbing: plumbingPlan(laid) }
    } catch (error) {
      console.warn('[mep]', error)
      return null
    }
  }, [nodes, quote, site])
}

/** The level the plan's edits are kept on: the first, as `sitePlan` reads it. */
const planLevel = () =>
  Object.values(useScene.getState().nodes as Record<string, AnyNode>).find(
    (node) => node.type === 'level',
  )

/** One change to the shop's edits, as one undo step. */
export function editMep(change: (edits: MepEdits) => MepEdits) {
  const level = planLevel()
  if (!level) return
  const nodes = useScene.getState().nodes as unknown as SceneGraphLike['nodes']
  const next = change(mepEdits({ nodes }))
  runAsSingleSceneHistoryStep(useScene, () =>
    useScene.getState().updateNode(level.id as AnyNodeId, {
      metadata: { ...(level.metadata as Record<string, unknown> | undefined), [MEP_KEY]: next },
    }),
  )
}

/** Metres in the level's plan, a millimetre apart at most. */
const metres = (at: readonly [number, number]): [number, number] => [
  Math.round(at[0] * 1000) / 1000,
  Math.round(at[1] * 1000) / 1000,
]
export const moveMep = (target: MepTarget, at: [number, number]) =>
  editMep((edits) =>
    target.kind === 'panel'
      ? { ...edits, panel: metres(at) }
      : target.kind === 'riser'
        ? { ...edits, riser: metres(at) }
        : { ...edits, moved: { ...edits.moved, [target.key]: metres(at) } },
  )
export const addMep = (kind: AddKind, at: [number, number]) =>
  editMep((edits) => ({
    ...edits,
    added: [
      ...(edits.added ?? []),
      {
        key: `m:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        kind,
        at: metres(at),
      },
    ],
  }))
export const removeMep = (key: string) =>
  editMep((edits) =>
    key.startsWith('m:')
      ? { ...edits, added: (edits.added ?? []).filter((extra) => extra.key !== key) }
      : { ...edits, removed: [...new Set([...(edits.removed ?? []), key])] },
  )

/** Where a target stands now, in metres. */
export function targetAt(plan: MepPlan, target: MepTarget): [number, number] | null {
  const mm = (at: readonly [number, number] | undefined) =>
    at ? ([at[0] / 1000, at[1] / 1000] as [number, number]) : null
  if (target.kind === 'panel') return mm(plan.wiring.panel?.at)
  if (target.kind === 'riser') return mm(plan.plumbing.riser?.at)
  const point =
    plan.site.points.find((p) => p.key === target.key) ??
    plan.site.water.find((p) => p.key === target.key)
  if (point) return mm(point.at)
  for (const room of plan.site.rooms) {
    const i = room.lightKeys?.indexOf(target.key) ?? -1
    if (i >= 0) return mm(room.lights[i])
  }
  return null
}

/** What a picked target is, in a few words. */
function targetName(plan: MepPlan, target: MepTarget, t: (key: MessageKey) => string): string {
  if (target.kind === 'panel') return t('mep_panel')
  if (target.kind === 'riser') return t('mep_riser')
  const electric = plan.site.points.find((p) => p.key === target.key)
  if (electric) return `${t(`mep_k_${electric.kind}`)} · ${electric.room}`
  const water = plan.site.water.find((p) => p.key === target.key)
  if (water) return `${t(`wf_${water.fixture}`)} · ${water.room}`
  return t('mep_k_light')
}

const ADD: [AddKind, (props: { className?: string }) => ReactNode][] = [
  ['socket', (p) => <Plug {...p} />],
  ['socketDouble', (p) => <Plug {...p} />],
  ['power', (p) => <PlugZap {...p} />],
  ['switch', (p) => <ToggleLeft {...p} />],
  ['light', (p) => <Lightbulb {...p} />],
]
/** The kinds of work power and water are priced by. */
const MEP_WORK = new Set([
  'electricPoint',
  'light',
  'cable15',
  'cable25',
  'cable6',
  'breaker',
  'rcd',
  'panel',
  'pipeCold',
  'pipeHot',
  'pipeDrain',
  'waterPoint',
  'drainPoint',
])

/** The left panel's "power and water" page: open, the view shows; the tables and the total beside. */
export function MepPanel() {
  const { lang, t } = useT()
  const plan = useMepPlan()
  const { book, options, setOptions } = useLiveQuote()
  const { adding, selected } = useMepUi()
  useEffect(() => {
    setMepUi({ on: true })
    const keys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable=true]')) return
      const now = getMepUi()
      if (event.key === 'Escape' && (now.adding || now.selected)) {
        event.stopPropagation()
        setMepUi({ adding: null, selected: null })
      } else if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        now.selected?.kind === 'point'
      ) {
        event.stopPropagation()
        event.preventDefault()
        removeMep(now.selected.key)
        setMepUi({ selected: null })
      }
    }
    window.addEventListener('keydown', keys, true)
    return () => {
      window.removeEventListener('keydown', keys, true)
      setMepUi({ on: false, adding: null, selected: null })
    }
  }, [])
  const price = useMemo(() => {
    if (!plan || !book) return null
    return renovation(plan.site, book.works)
      .filter((line) => MEP_WORK.has(line.key))
      .reduce((sum, line) => sum + line.price, 0)
  }, [plan, book])
  const level = useScene((state) =>
    Object.values(state.nodes as Record<string, AnyNode>).find((n) => n.type === 'level'),
  )
  const edited = Object.keys(
    ((level?.metadata as Record<string, unknown> | undefined)?.[MEP_KEY] as object | undefined) ??
      {},
  ).length
  if (!plan)
    return (
      <div className="p-3 text-muted-foreground text-sm" data-testid="mep-panel">
        {t('mep_noRooms')}
      </div>
    )
  const { wiring, plumbing } = plan
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sm" data-testid="mep-panel">
      <p
        className="rounded-lg border border-amber-400/30 bg-amber-400/5 px-3 py-2 text-amber-200/90 text-xs leading-snug"
        data-testid="mep-note"
      >
        {t('mep_note')}
      </p>
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="font-medium">{t('mep_total')}</h3>
          {price !== null && book && (
            <span className="font-semibold tabular-nums" data-testid="mep-price">
              {formatMoney(lang, price, book.currency)}
            </span>
          )}
        </div>
        {options && !options.works.enabled && (
          <div className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
            <span>{t('mep_worksOff')}</span>
            <button
              className="shrink-0 rounded-md border border-border px-2 py-1 text-foreground hover:bg-accent"
              data-testid="mep-works-on"
              onClick={() => setOptions({ ...options, works: { ...options.works, enabled: true } })}
              type="button"
            >
              {t('mep_worksOn')}
            </button>
          </div>
        )}
        <p className="text-muted-foreground text-xs">{t('mep_drag')}</p>
      </section>
      <section className="flex flex-col gap-2">
        <span className="text-muted-foreground text-xs">{t('mep_add')}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {ADD.map(([kind, Icon]) => (
            <button
              aria-pressed={adding === kind}
              className={`flex h-9 items-center gap-1.5 rounded-lg border px-2 text-xs transition-colors ${
                adding === kind
                  ? 'border-amber-400 bg-amber-400/15'
                  : 'border-border hover:bg-accent'
              }`}
              data-mep-add={kind}
              key={kind}
              onClick={() => setMepUi({ adding: adding === kind ? null : kind, selected: null })}
              type="button"
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t(`mep_k_${kind}`)}</span>
            </button>
          ))}
        </div>
        {adding && <p className="text-amber-200/90 text-xs">{t('mep_addHint')}</p>}
        {selected && (
          <div
            className="flex items-center justify-between gap-2 rounded-lg border border-border px-2 py-1.5 text-xs"
            data-testid="mep-selected"
          >
            <span className="truncate">
              {t('mep_selected')} {targetName(plan, selected, t)}
            </span>
            {selected.kind === 'point' && (
              <button
                className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
                data-testid="mep-delete"
                onClick={() => {
                  removeMep(selected.key)
                  setMepUi({ selected: null })
                }}
                type="button"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('mep_delete')}
              </button>
            )}
          </div>
        )}
      </section>
      <section className="flex flex-col gap-1.5" data-testid="mep-circuits">
        <h3 className="flex items-center gap-1.5 font-medium">
          <Zap className="h-3.5 w-3.5 text-amber-400" />
          {t('mep_circuits')}
        </h3>
        <table className="w-full text-xs tabular-nums">
          <tbody>
            {wiring.circuits.map((circuit) => (
              <tr className="border-border/40 border-t" data-circuit={circuit.id} key={circuit.id}>
                <td
                  className="py-1 pr-1.5 font-semibold"
                  style={{ color: CIRCUIT_COLOUR[circuit.kind] }}
                >
                  {circuit.id}
                </td>
                <td className="py-1 pr-1.5">{t(`wc_${circuit.kind}`)}</td>
                <td className="py-1 pr-1.5 text-right">{circuit.points}</td>
                <td className="py-1 pr-1.5 text-right">{circuit.breaker} A</td>
                <td className="py-1 pr-1.5 text-right">{circuit.cable.replace('.', ',')} mm²</td>
                <td className="py-1 text-right">{circuit.length} m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="flex flex-col gap-1.5" data-testid="mep-pipes">
        <h3 className="font-medium">{t('mep_pipes')}</h3>
        {plumbing.runs.length === 0 ? (
          <p className="text-muted-foreground text-xs">—</p>
        ) : (
          <table className="w-full text-xs tabular-nums">
            <tbody>
              {plumbing.runs.map((run) => (
                <tr className="border-border/40 border-t" data-pipe={run.id} key={run.id}>
                  <td
                    className="py-1 pr-1.5 font-semibold"
                    style={{ color: PIPE_COLOUR[run.kind] }}
                  >
                    {run.id}
                  </td>
                  <td className="py-1 pr-1.5">{t(`pk_${run.kind}`)}</td>
                  <td className="py-1 pr-1.5">{run.room}</td>
                  <td className="py-1 pr-1.5 text-right">{run.points}</td>
                  <td className="py-1 text-right">{run.length} m</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {edited > 0 && (
        <button
          className="flex h-8 items-center justify-center gap-1.5 rounded-lg border border-border text-xs hover:bg-accent"
          data-testid="mep-reset"
          onClick={() => {
            editMep(() => ({}))
            setMepUi({ selected: null })
          }}
          type="button"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t('mep_reset')}
        </button>
      )}
    </div>
  )
}
