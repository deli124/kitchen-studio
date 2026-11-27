'use client'

import { ACCESSORIES, type Accessory, type MessageKey } from '@kitchen/quote'
import {
  type AnyNodeId,
  type CabinetModuleNode,
  type CabinetNode,
  emitter,
  type PascalI18n,
  runAsSingleSceneHistoryStep,
  usePascalI18n,
  useScene,
} from '@pascal-app/core'
import { deleteSelection, PanelWrapper, useSimpleMode } from '@pascal-app/editor'
import {
  addCabinetBeside,
  applyCabinetPreset,
  type CabinetPresetId,
  KITCHEN_ITEM_LABELS,
  KITCHEN_ITEMS,
  kitchenPresetForPlacedModule,
  normalizeCabinetStack,
  resizeCabinetCompartmentStack,
  resolveCompartmentTransition,
  setCabinetAbove,
  setCabinetStack,
  setCabinetToCeiling,
  stackForCabinet,
  updateCabinet,
} from '@pascal-app/nodes'
import { wallChildOf } from '@pascal-app/nodes/kitchen'
import { useViewer } from '@pascal-app/viewer'
import { Minus, Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useMemo, useState } from 'react'
import { cabinetRows } from '@/lib/cabinet-rows'
import { KitchenBrowser } from '../kitchen-browser'
import { useEditorLoading } from './editor-loading'
import { useT } from './lang'
import { useQuoteNodes } from './use-settled-nodes'

const CONTROL =
  'h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50'
const BUTTON =
  'flex h-9 items-center justify-center gap-1.5 rounded-lg border border-border px-2 text-sm transition-colors hover:bg-accent disabled:opacity-40'

type Compartment = ReturnType<typeof stackForCabinet>[number]
type DoorType = NonNullable<Extract<Compartment, { type: 'door' }>['doorType']>

const DOOR_TYPES: [DoorType, MessageKey][] = [
  ['single-left', 'c_doorLeft'],
  ['single-right', 'c_doorRight'],
  ['double', 'c_doorDouble'],
  ['glass', 'c_doorGlass'],
  ['lift', 'c_doorLift'],
]
const FRONTS: [CabinetNode['frontStyle'], MessageKey][] = [
  ['slab', 'slab'],
  ['shaker', 'shaker'],
  ['raised-arch', 'arch'],
]
const HANDLES: [CabinetNode['handleStyle'], MessageKey][] = [
  ['bar', 'handleBar'],
  ['knob', 'handleKnob'],
  ['cutout', 'handleCutout'],
  ['none', 'handleNone'],
]

function applianceLabel(type: Compartment['type']): MessageKey {
  if (type.startsWith('fridge')) return 'a_fridge'
  if (type.startsWith('hood')) return 'a_hood'
  if (type === 'cooktop-gas') return 'a_cooktopGas'
  if (type === 'cooktop-induction') return 'a_cooktopInduction'
  if (type === 'pull-out-pantry') return 'a_pullOutPantry'
  return `a_${type}` as MessageKey
}

/** What a person calls the cabinet. */
export function kindLabel(
  nodes: Parameters<typeof kitchenPresetForPlacedModule>[0],
  node: CabinetModuleNode,
  t: (key: MessageKey) => string,
  i18n: PascalI18n,
): string {
  if (node.moduleKind === 'wall-filler') return t('c_stripName')
  if (node.stack?.some((c) => c.type.startsWith('hood'))) return t('a_hood')
  const run = node.parentId ? nodes[node.parentId] : undefined
  if (run?.type === 'cabinet' && run.name === 'Wardrobe') return t('plan_wardrobe_only')
  return i18n._(KITCHEN_ITEM_LABELS[kitchenPresetForPlacedModule(nodes, node)])
}

/** One undo step for whatever the edit does. False when the row has no room for it. */
function edit(action: () => boolean): boolean {
  let done = false
  runAsSingleSceneHistoryStep(useScene, () => {
    done = action()
  })
  return done
}

export function CabinetCard() {
  const id = useViewer((s) => s.selection.selectedIds[0]) as AnyNodeId | undefined
  const node = useScene((s) => (id ? s.nodes[id] : undefined))
  if (node?.type !== 'cabinet-module') return null
  return <ModuleCard key={node.id} node={node} />
}

function ModuleCard({ node }: { node: CabinetModuleNode }) {
  const { t } = useT()
  const i18n = usePascalI18n()
  const id = node.id as AnyNodeId
  const [full, setFull] = useState(false)
  const parent = useScene((s) => s.nodes[node.parentId as AnyNodeId])
  const above = useScene((s) => wallChildOf(node, s.nodes))
  const run = parent?.type === 'cabinet' ? parent : undefined
  const hangs = parent?.type === 'cabinet-module' || run?.runTier === 'wall'
  const tall = !hangs && (node.cabinetType === 'tall' || run?.runTier === 'tall')
  const filler = node.moduleKind !== 'standard'
  const stack = stackForCabinet(node)
  const preset = useScene((s) => kitchenPresetForPlacedModule(s.nodes, node))
  const label = useScene((s) => kindLabel(s.nodes, node, t, i18n))
  const accessories = ((node.metadata as { accessories?: Accessory[] } | null)?.accessories ??
    []) as Accessory[]
  useEffect(() => {
    if (!full) return
    const timer = setTimeout(() => setFull(false), 4000)
    return () => clearTimeout(timer)
  }, [full])
  const act = (action: () => boolean) => setFull(!edit(action))
  const patch = (value: Partial<CabinetModuleNode>) => act(() => updateCabinet(id, value))
  const replace = (index: number, next: Compartment) =>
    act(() => {
      const { stack: rows, modulePatch } = resolveCompartmentTransition({
        node,
        parentRun: run,
        index,
        next,
      })
      return setCabinetStack(id, rows, modulePatch)
    })
  const close = () => useViewer.getState().setSelection({ selectedIds: [] })
  const hood = above?.stack?.some((c) => c.type.startsWith('hood'))
  const isHood = stack.some((c) => c.type.startsWith('hood'))

  return (
    <PanelWrapper
      footer={null}
      onClose={close}
      title={`${label} · ${Math.round(node.width * 1000)} ${t('mm')}`}
      width={300}
    >
      <div className="flex flex-col gap-4 p-3 text-sm" data-testid="cabinet-card">
        {full && (
          <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-amber-300 text-xs" role="alert">
            {t('c_noRoom')}
          </p>
        )}
        {filler ? (
          <p className="text-muted-foreground text-xs">
            {t(node.moduleKind === 'wall-filler' ? 'c_strip' : 'c_filler')}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              {parent?.type === 'cabinet-module' ? (
                <p className="col-span-2 text-muted-foreground text-xs">{t('c_followsBelow')}</p>
              ) : (
                <Length
                  label={t('c_width')}
                  max={1500}
                  min={150}
                  onChange={(width) => patch({ width })}
                  step={50}
                  value={node.width}
                />
              )}
              {(hangs || tall) && !isHood && (
                <Length
                  label={t('c_height')}
                  max={2400}
                  min={400}
                  onChange={(carcassHeight) => patch({ carcassHeight })}
                  step={20}
                  value={node.carcassHeight}
                />
              )}
              {(tall || hangs) && !isHood && (
                <Length
                  label={t('c_depth')}
                  max={800}
                  min={300}
                  onChange={(depth) => patch({ depth })}
                  step={20}
                  value={node.depth}
                />
              )}
            </div>

            {!hangs && (
              <Labeled label={t('c_kind')}>
                <select
                  className={CONTROL}
                  onChange={(event) =>
                    act(() => changeKind(id, node, event.target.value as CabinetPresetId))
                  }
                  value={preset}
                >
                  {KITCHEN_ITEMS.filter((item) => item.id !== 'wall-cabinet').map((item) => (
                    <option key={item.id} value={item.id}>
                      {i18n._(KITCHEN_ITEM_LABELS[item.id])}
                    </option>
                  ))}
                </select>
              </Labeled>
            )}

            {!isHood && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-muted-foreground text-xs">{t('c_inside')}</legend>
                {normalizeCabinetStack(node)
                  .slice()
                  .reverse()
                  .map(({ compartment, index, height }) => (
                    <Row
                      compartment={compartment}
                      height={stack.length > 1 ? height : null}
                      key={compartment.id}
                      onChange={(next) => replace(index, next)}
                      onHeight={(next) =>
                        act(() =>
                          setCabinetStack(id, resizeCabinetCompartmentStack(node, index, next)),
                        )
                      }
                      onRemove={
                        stack.length > 1
                          ? () =>
                              act(() =>
                                setCabinetStack(
                                  id,
                                  stack.filter((_, i) => i !== index),
                                ),
                              )
                          : undefined
                      }
                      width={node.width}
                    />
                  ))}
                {stack.length < 5 &&
                  !stack.some((c) => c.type.startsWith('fridge') || c.type === 'dishwasher') && (
                    <button
                      className={BUTTON}
                      onClick={() =>
                        act(() =>
                          setCabinetStack(id, [
                            ...stack.slice(0, firstOnTop(stack)),
                            { id: newRowId(stack), type: 'drawer', drawerCount: 1 },
                            ...stack.slice(firstOnTop(stack)),
                          ]),
                        )
                      }
                      type="button"
                    >
                      <Plus className="h-4 w-4" /> {t('c_addRow')}
                    </button>
                  )}
              </fieldset>
            )}

            {!(hangs || tall) && (
              <Segments
                label={t('c_above')}
                onChange={(value) => act(() => setCabinetAbove(id, value))}
                options={[
                  ['none', t('c_aboveNone')],
                  ['cabinet', t('c_aboveCabinet')],
                  ['hood', t('c_aboveHood')],
                ]}
                value={above ? (hood ? 'hood' : 'cabinet') : 'none'}
              />
            )}
            {(hangs || tall) && !isHood && (
              <Check
                checked={node.topFinish !== 'none'}
                label={t('c_ceiling')}
                onChange={(on) => act(() => setCabinetToCeiling(id, on))}
              />
            )}

            {!isHood && (
              <>
                <Style
                  front={node.frontStyle}
                  handle={node.handleStyle}
                  onChange={(value) => patch(value)}
                />
                <details>
                  <summary className="cursor-pointer text-muted-foreground text-xs">
                    {t('accessories')}
                    {accessories.length > 0 && ` · ${accessories.length}`}
                  </summary>
                  <div className="mt-2 flex flex-col gap-1.5">
                    {ACCESSORIES.map((key) => (
                      <Check
                        checked={accessories.includes(key)}
                        key={key}
                        label={t(`l_${key}`)}
                        onChange={(on) =>
                          patch({
                            metadata: {
                              ...(node.metadata as object | null),
                              accessories: on
                                ? [...accessories, key]
                                : accessories.filter((a) => a !== key),
                            },
                          })
                        }
                      />
                    ))}
                  </div>
                </details>
              </>
            )}
          </>
        )}
        {run && run.runTier !== 'wall' && !filler && (
          <div className="grid grid-cols-2 gap-2">
            {(['left', 'right'] as const).map((side) => (
              <button
                className={BUTTON}
                key={side}
                onClick={() =>
                  act(() => {
                    const added = addCabinetBeside(id, side, tall ? 'tall-pantry' : 'base-door')
                    if (added) useViewer.getState().setSelection({ selectedIds: [added] })
                    return added !== null
                  })
                }
                type="button"
              >
                <Plus className="h-4 w-4 shrink-0" />{' '}
                {t(side === 'left' ? 'c_addLeft' : 'c_addRight')}
              </button>
            ))}
          </div>
        )}
        {run?.slidingDoors && <SlidingDoors run={run} />}
        <button
          className={`${BUTTON} text-destructive`}
          onClick={() => deleteSelection()}
          type="button"
        >
          <Trash2 className="h-4 w-4" /> {t('c_delete')}
        </button>
      </div>
    </PanelWrapper>
  )
}

/** Appliances need this much; everything else keeps the width the cabinet has. */
const NEEDS: Partial<Record<CabinetPresetId, number>> = {
  dishwasher: 0.6,
  'oven-tower': 0.6,
  'fridge-single': 0.6,
  'cooktop-gas': 0.6,
  'cooktop-induction': 0.6,
  'sink-base': 0.5,
}

function changeKind(id: AnyNodeId, node: CabinetModuleNode, kind: CabinetPresetId): boolean {
  const width = Math.max(node.width, NEEDS[kind] ?? 0)
  if (!applyCabinetPreset(id, kind, width)) return false
  if (kind === 'base-door')
    return setCabinetStack(id, [
      {
        id: 'row-1',
        type: 'door',
        doorType: width > 0.5 ? 'double' : 'single-left',
        shelfCount: 1,
      },
    ])
  return true
}

/** A sink or a hob takes the top of its cabinet; a new section goes below it. */
function firstOnTop(stack: Compartment[]): number {
  const index = stack.findIndex((c) => c.type === 'sink' || c.type.startsWith('cooktop'))
  return index < 0 ? stack.length : index
}

function newRowId(stack: Compartment[]): string {
  let n = stack.length + 1
  while (stack.some((c) => c.id === `row-${n}`)) n++
  return `row-${n}`
}

function Row({
  compartment,
  width,
  height,
  onChange,
  onHeight,
  onRemove,
}: {
  compartment: Compartment
  width: number
  /** Metres; null when it is the only section and simply fills the cabinet. */
  height: number | null
  onChange: (next: Compartment) => void
  onHeight: (height: number) => void
  onRemove?: () => void
}) {
  const { t } = useT()
  const { type } = compartment
  const storage = type === 'door' || type === 'drawer' || type === 'shelf'
  const { id } = compartment
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border p-2">
      <div className="flex gap-2">
        {storage ? (
          <select
            aria-label={t('c_inside')}
            className={CONTROL}
            onChange={(event) => {
              const next = event.target.value
              if (next === 'drawer') onChange({ id, type: 'drawer', drawerCount: 2 })
              else if (next === 'shelf') onChange({ id, type: 'shelf', shelfCount: 2 })
              else
                onChange({
                  id,
                  type: 'door',
                  doorType: width > 0.5 ? 'double' : 'single-left',
                  shelfCount: 1,
                })
            }}
            value={type}
          >
            {(['door', 'drawer', 'shelf'] as const).map((key) => (
              <option key={key} value={key}>
                {t(`c_${key}`)}
              </option>
            ))}
          </select>
        ) : (
          <span className="flex h-9 flex-1 items-center">{t(applianceLabel(type))}</span>
        )}
        {onRemove && storage && (
          <button
            aria-label={t('remove')}
            className={`${BUTTON} w-9 shrink-0`}
            onClick={onRemove}
            type="button"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>
      {type === 'door' && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
          <select
            aria-label={t('c_door')}
            className={CONTROL}
            onChange={(event) =>
              onChange({ ...compartment, doorType: event.target.value as DoorType })
            }
            value={compartment.doorType ?? (width > 0.5 ? 'double' : 'single-left')}
          >
            {DOOR_TYPES.map(([key, label]) => (
              <option key={key} value={key}>
                {t(label)}
              </option>
            ))}
          </select>
          <Count
            label={t('c_shelves')}
            max={8}
            min={0}
            onChange={(shelfCount) => onChange({ ...compartment, shelfCount })}
            value={compartment.shelfCount ?? 1}
          />
        </div>
      )}
      {type === 'drawer' && (
        <Count
          label={t('c_drawers')}
          max={6}
          min={1}
          onChange={(drawerCount) => onChange({ ...compartment, drawerCount })}
          value={compartment.drawerCount ?? 1}
        />
      )}
      {type === 'shelf' && (
        <Count
          label={t('c_shelves')}
          max={8}
          min={0}
          onChange={(shelfCount) => onChange({ ...compartment, shelfCount })}
          value={compartment.shelfCount ?? 1}
        />
      )}
      {storage && height !== null && (
        <Length
          label={t('c_height')}
          max={2400}
          min={80}
          onChange={onHeight}
          step={20}
          value={height}
        />
      )}
    </div>
  )
}

function SlidingDoors({ run }: { run: CabinetNode }) {
  const { t } = useT()
  const doors = run.slidingDoors
  if (!doors) return null
  const set = (value: Partial<typeof doors>) =>
    edit(() => {
      useScene.getState().updateNode(run.id as AnyNodeId, { slidingDoors: { ...doors, ...value } })
      return true
    })
  return (
    <div className="flex flex-col gap-2">
      <Count
        label={t('c_doorsCount')}
        max={6}
        min={2}
        onChange={(count) => set({ count })}
        value={doors.count}
      />
      <Segments
        label={t('wardrobeDoors')}
        onChange={(fill) => set({ fill })}
        options={[
          ['panel', t('c_fillPanel')],
          ['mirror', t('c_fillMirror')],
        ]}
        value={doors.fill}
      />
    </div>
  )
}

export function CabinetRunCard() {
  const { t } = useT()
  const id = useViewer((s) => s.selection.selectedIds[0]) as AnyNodeId | undefined
  const run = useScene((s) => (id ? s.nodes[id] : undefined))
  if (run?.type !== 'cabinet') return null
  return (
    <PanelWrapper
      footer={null}
      onClose={() => useViewer.getState().setSelection({ selectedIds: [] })}
      title={t('c_row')}
      width={300}
    >
      <div className="flex flex-col gap-4 p-3 text-sm">
        <Style
          front={run.frontStyle}
          handle={run.handleStyle}
          onChange={(value) => edit(() => styleCabinets([run.id as AnyNodeId], value))}
        />
        <SlidingDoors run={run} />
        <p className="text-muted-foreground text-xs">{t('c_hint')}</p>
        <button
          className={`${BUTTON} text-destructive`}
          onClick={() => deleteSelection()}
          type="button"
        >
          <Trash2 className="h-4 w-4" /> {t('c_delete')}
        </button>
      </div>
    </PanelWrapper>
  )
}

type StylePatch = Partial<Pick<CabinetNode, 'frontStyle' | 'handleStyle'>>

/** The same fronts and handles on the given rows and everything in and above them. */
function styleCabinets(roots: AnyNodeId[], value: StylePatch): boolean {
  const pending = [...roots]
  for (let id = pending.pop(); id; id = pending.pop()) {
    const node = useScene.getState().nodes[id]
    if (node?.type !== 'cabinet' && node?.type !== 'cabinet-module') continue
    useScene.getState().updateNode(id, value)
    pending.push(...((node.children ?? []) as AnyNodeId[]))
  }
  return true
}

const rootRuns = () => {
  const { nodes } = useScene.getState()
  return Object.values(nodes)
    .filter(
      (n) => n.type === 'cabinet' && !nodes[n.parentId as AnyNodeId]?.type.startsWith('cabinet'),
    )
    .map((n) => n.id as AnyNodeId)
}

const modulesThatReach = (): CabinetModuleNode[] => {
  const { nodes } = useScene.getState()
  return Object.values(nodes).filter((n): n is CabinetModuleNode => {
    if (n.type !== 'cabinet-module' || n.stack?.some((c) => c.type.startsWith('hood'))) return false
    const parent = nodes[n.parentId as AnyNodeId]
    return (
      parent?.type === 'cabinet-module' ||
      (parent?.type === 'cabinet' && parent.runTier !== 'base') ||
      n.cabinetType === 'tall'
    )
  })
}

export function CabinetsPanel() {
  const { t } = useT()
  const i18n = usePascalI18n()
  // The list is read off the cabinets alone, so moving furniture does not work it out again.
  const nodes = useQuoteNodes()
  const simple = useSimpleMode((s) => s.simple)
  const selected = useViewer((s) => s.selection.selectedIds)
  const rows = useMemo(() => cabinetRows({ nodes }), [nodes])
  const first = useScene((s) => Object.values(s.nodes).find((n) => n.type === 'cabinet'))
  const reach = useMemo(() => (nodes ? modulesThatReach() : []), [nodes])
  const loading = useEditorLoading()
  const pick = (id: string) => {
    useViewer.getState().setSelection({ selectedIds: [id as AnyNodeId] })
    emitter.emit('camera-controls:focus', { nodeId: id as AnyNodeId })
  }
  // Before the project is on screen it has no cabinets yet: not "none", just not arrived.
  if (loading) return <div aria-busy className="h-full" />
  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-3 text-sm">
      <p className="text-muted-foreground text-xs">{t(rows.length === 0 ? 'c_none' : 'c_hint')}</p>
      {rows.length > 0 && first?.type === 'cabinet' && (
        <section className="flex flex-col gap-3 rounded-xl border border-border p-3">
          <h3 className="font-medium">{t('c_whole')}</h3>
          <Style
            front={first.frontStyle}
            handle={first.handleStyle}
            onChange={(value) => edit(() => styleCabinets(rootRuns(), value))}
          />
          {reach.length > 0 && (
            <Check
              checked={reach.some((m) => m.topFinish !== 'none')}
              label={t('toCeiling')}
              onChange={(on) =>
                edit(() => {
                  for (const module of modulesThatReach())
                    setCabinetToCeiling(module.id as AnyNodeId, on)
                  return true
                })
              }
            />
          )}
        </section>
      )}
      <details className="group rounded-xl border border-border p-3" open={rows.length === 0}>
        <summary className="flex cursor-pointer list-none items-center gap-2 font-medium">
          <Plus className="h-4 w-4 transition-transform group-open:rotate-45" /> {t('c_add')}
        </summary>
        <p className="mt-2 mb-3 text-muted-foreground text-xs">{t('c_addHint')}</p>
        <KitchenBrowser heading={false} />
      </details>
      {rows.map((room) => (
        <section className="flex flex-col gap-1" key={room.name ?? ''}>
          {room.name !== null && <h3 className="mb-1 font-medium">{room.name}</h3>}
          {room.cabinets.map((cabinet) => {
            const node = nodes[cabinet.id] as unknown as CabinetModuleNode
            return (
              <button
                aria-pressed={selected.includes(cabinet.id as AnyNodeId)}
                className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-accent aria-pressed:bg-primary/20"
                key={cabinet.id}
                onClick={() => pick(cabinet.id)}
                type="button"
              >
                <span className="w-9 shrink-0 text-muted-foreground text-xs tabular-nums">
                  {cabinet.label}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {kindLabel(nodes as never, node, t, i18n)}
                </span>
                <span className="shrink-0 text-muted-foreground text-xs tabular-nums">
                  {Math.round(cabinet.width)}
                </span>
              </button>
            )
          })}
        </section>
      ))}
      <div className="mt-auto border-border border-t pt-3">
        <Check
          checked={!simple}
          label={t('c_pro')}
          onChange={(on) => {
            useSimpleMode.setState({ simple: !on })
            try {
              localStorage.setItem('ks-all-tools', on ? '1' : '0')
            } catch {}
          }}
        />
        <p className="mt-1 text-muted-foreground text-xs">{t('c_proHint')}</p>
      </div>
    </div>
  )
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </label>
  )
}

/** Millimetres on screen, metres in the scene. Typed sizes apply on Enter or when leaving the field. */
function Length({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (meters: number) => void
}) {
  const { t } = useT()
  const shown = Math.round(value * 1000)
  const [text, setText] = useState(String(shown))
  useEffect(() => setText(String(shown)), [shown])
  const commit = (next: number) => {
    const size = Math.round(Math.min(max, Math.max(min, next)))
    setText(String(Number.isFinite(size) ? size : shown))
    if (Number.isFinite(size) && size !== shown) onChange(size / 1000)
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-muted-foreground text-xs">
        {label}, {t('mm')}
      </span>
      <div className="flex h-9 overflow-hidden rounded-lg border border-border">
        <button
          aria-label={`${label} −`}
          className="w-8 shrink-0 hover:bg-accent"
          onClick={() => commit(shown - step)}
          type="button"
        >
          <Minus className="mx-auto h-3.5 w-3.5" />
        </button>
        <input
          aria-label={label}
          className="w-full min-w-0 bg-background text-center tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          inputMode="numeric"
          onBlur={() => commit(Number(text))}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit(Number(text))
            event.stopPropagation()
          }}
          value={text}
        />
        <button
          aria-label={`${label} +`}
          className="w-8 shrink-0 hover:bg-accent"
          onClick={() => commit(shown + step)}
          type="button"
        >
          <Plus className="mx-auto h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  )
}

function Count({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-1 rounded-lg border border-border pl-2 text-xs">
      <span className="whitespace-nowrap text-muted-foreground">{label}</span>
      <span className="flex shrink-0 items-center">
        <button
          aria-label={`${label} −`}
          className="h-9 w-7 hover:bg-accent disabled:opacity-30"
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
          type="button"
        >
          <Minus className="mx-auto h-3 w-3" />
        </button>
        <span className="w-4 text-center tabular-nums">{value}</span>
        <button
          aria-label={`${label} +`}
          className="h-9 w-7 hover:bg-accent disabled:opacity-30"
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          type="button"
        >
          <Plus className="mx-auto h-3 w-3" />
        </button>
      </span>
    </div>
  )
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string
  checked: boolean
  onChange: (on: boolean) => void
}) {
  return (
    <label className="flex items-center gap-2">
      <input
        checked={checked}
        className="h-4 w-4 accent-primary"
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      {label}
    </label>
  )
}

function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (value: T) => void
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 text-muted-foreground text-xs">{label}</legend>
      <div className="flex overflow-hidden rounded-lg border border-border">
        {options.map(([key, text]) => (
          <button
            aria-pressed={value === key}
            className="min-h-9 flex-1 px-1.5 text-xs transition-colors hover:bg-accent aria-pressed:bg-primary/20 aria-pressed:font-medium"
            key={key}
            onClick={() => value !== key && onChange(key)}
            type="button"
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function Style({
  front,
  handle,
  onChange,
}: {
  front: CabinetNode['frontStyle']
  handle: CabinetNode['handleStyle']
  onChange: (value: StylePatch) => void
}) {
  const { t } = useT()
  return (
    <div className="grid grid-cols-2 gap-2">
      <p className="col-span-2 text-muted-foreground text-xs">{t('c_styleFree')}</p>
      <Labeled label={t('frontStyle')}>
        <select
          className={CONTROL}
          onChange={(event) =>
            onChange({ frontStyle: event.target.value as CabinetNode['frontStyle'] })
          }
          value={front}
        >
          {FRONTS.map(([key, label]) => (
            <option key={key} value={key}>
              {t(label)}
            </option>
          ))}
        </select>
      </Labeled>
      <Labeled label={t('handleStyle')}>
        <select
          className={CONTROL}
          onChange={(event) =>
            onChange({ handleStyle: event.target.value as CabinetNode['handleStyle'] })
          }
          value={handle}
        >
          {HANDLES.map(([key, label]) => (
            <option key={key} value={key}>
              {t(label)}
            </option>
          ))}
        </select>
      </Labeled>
    </div>
  )
}
