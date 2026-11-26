'use client'

import {
  buildKitchen,
  buildQuote,
  DEFAULT_BRIEF,
  DEFAULT_PROJECT_OPTIONS,
  formatMoney,
  formatQty,
  type KitchenBrief,
  KitchenBriefSchema,
  LayoutError,
  type MessageKey,
  type PriceBook,
  type Quote,
  SAMPLE_PRICE_BOOK,
  type SceneGraphLike,
} from '@kitchen/quote'
import type { AssetInput } from '@pascal-app/core'
import cc0Items from '@pascal-app/editor/items/cc0'
import { X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { ScenePlan } from '../work/scene-plan'
import { useT } from './lang'

/** The small things a worktop is dressed with, from the CC0 models the app ships. */
const DECOR = Object.fromEntries(
  cc0Items.map((item) => [item.id, item as unknown as AssetInput]),
) as Record<string, AssetInput>

export const FIELD =
  'h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

type Numeric =
  | 'roomWidth'
  | 'roomDepth'
  | 'legLength'
  | 'ceiling'
  | 'windowFrom'
  | 'windowWidth'
  | 'mainStart'

export function KitchenWizard({
  nextNumber,
  shape,
  onClose,
}: {
  nextNumber: number
  shape: 'L' | 'wardrobe'
  onClose: () => void
}) {
  const { lang, t } = useT()
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const [brief, setBrief] = useState<KitchenBrief>({ ...DEFAULT_BRIEF, shape })
  const [numbers, setNumbers] = useState<Record<Numeric, string>>({
    roomWidth: String(DEFAULT_BRIEF.roomWidth),
    roomDepth: String(DEFAULT_BRIEF.roomDepth),
    legLength: String(DEFAULT_BRIEF.legLength),
    ceiling: String(DEFAULT_BRIEF.ceiling),
    windowFrom: String(DEFAULT_BRIEF.windowFrom),
    windowWidth: String(DEFAULT_BRIEF.windowWidth),
    mainStart: String(DEFAULT_BRIEF.mainStart),
  })
  const [name, setName] = useState(
    `${t(shape === 'wardrobe' ? 'plan_wardrobe_only' : 'plan_kitchen')} ${nextNumber}`,
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  const set = (patch: Partial<KitchenBrief>) => setBrief((b) => ({ ...b, ...patch }))

  // The shop's own prices, for the figure beside the plan. The plan is drawn without them too.
  const [book, setBook] = useState<PriceBook | null>(null)
  useEffect(() => {
    let live = true
    fetch('/api/kitchen/prices', { cache: 'no-store' })
      .then((response) => (response.ok ? (response.json() as Promise<PriceBook>) : null))
      .then((prices) => live && setBook(prices))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  // What "Create" will make, kept up with the form.
  const key = useDeferredValue(
    JSON.stringify({
      ...brief,
      ...Object.fromEntries(
        Object.entries(numbers).map(([field, value]) => [field, Number(value)]),
      ),
    }),
  )
  const built = useMemo<{
    graph: SceneGraphLike | null
    quote: Quote | null
    problem: string | null
  }>(() => {
    const parsed = KitchenBriefSchema.safeParse(JSON.parse(key))
    if (!parsed.success) return { graph: null, quote: null, problem: t('badNumber') }
    try {
      const graph = buildKitchen(parsed.data, DECOR)
      return {
        graph,
        quote: buildQuote(graph, book ?? SAMPLE_PRICE_BOOK, DEFAULT_PROJECT_OPTIONS),
        problem: null,
      }
    } catch (cause) {
      if (cause instanceof LayoutError)
        return { graph: null, quote: null, problem: t(cause.code, { n: cause.needed }) }
      console.error('[wizard]', cause)
      return { graph: null, quote: null, problem: t('createFailed') }
    }
  }, [key, book, t])

  const submit = async () => {
    setError(null)
    const { graph } = built
    if (!graph || !name.trim()) return setError(built.problem ?? t('badNumber'))
    setBusy(true)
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
      console.error('[wizard]', cause)
      setError(t('createFailed'))
      setBusy(false)
    }
  }

  const numeric = (key: Numeric, label: MessageKey, min: number, max: number) => (
    <Field label={`${t(label)}, ${t('mm')}`}>
      <input
        className={FIELD}
        inputMode="numeric"
        max={max}
        min={min}
        onChange={(event) => setNumbers((n) => ({ ...n, [key]: event.target.value }))}
        required
        type="number"
        value={numbers[key]}
      />
    </Field>
  )

  return (
    <dialog
      className="dark m-auto w-[calc(100%-2rem)] max-w-5xl rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60"
      onClose={onClose}
      ref={dialog}
    >
      <form
        className="flex max-h-[88vh] flex-col gap-5 overflow-y-auto p-6"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-semibold text-lg">{t('wizardTitle')}</h2>
            <p className="mt-1 text-muted-foreground text-sm">{t('wizardHint')}</p>
          </div>
          <button
            aria-label={t('close')}
            className="rounded-lg p-1.5 hover:bg-accent"
            onClick={() => dialog.current?.close()}
            type="button"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="grid gap-5 md:grid-cols-[1fr_1fr]">
          <div className="flex flex-col gap-5">
            <Field label={t('projectName')}>
              <input
                className={FIELD}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                required
                value={name}
              />
            </Field>
            {shape !== 'wardrobe' && (
              <Choice
                label={t('shape')}
                onChange={(shape) => set({ shape })}
                options={[
                  ['L', t('shapeL')],
                  ['I', t('shapeI')],
                  ['U', t('shapeU')],
                ]}
                value={brief.shape}
              />
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {numeric('roomWidth', 'roomWidth', 1800, 8000)}
              {numeric('roomDepth', 'roomDepth', 1800, 8000)}
              {(brief.shape === 'L' || brief.shape === 'U') &&
                numeric('legLength', 'legLength', 1100, 8000)}
              {numeric('ceiling', 'ceiling', 2200, 4000)}
            </div>
            {brief.shape !== 'wardrobe' && (
              <>
                <Choice
                  label={t('windowWall')}
                  onChange={(windowWall) => set({ windowWall })}
                  options={[
                    ['left', t('window_left')],
                    ...(brief.shape === 'I'
                      ? []
                      : ([['leg', t('window_leg')]] as ['leg', string][])),
                    ['main', t('window_main')],
                    ['opposite', t('window_opposite')],
                  ]}
                  value={
                    brief.shape === 'I' && brief.windowWall === 'leg' ? 'left' : brief.windowWall
                  }
                />
                {brief.windowWall === 'main' && (
                  <div className="grid grid-cols-2 gap-3">
                    {numeric('windowFrom', 'windowFrom', 0, 8000)}
                    {numeric('windowWidth', 'windowWidth', 300, 4000)}
                  </div>
                )}
                {brief.shape !== 'U' && (
                  <div className="grid grid-cols-2 items-end gap-3">
                    <Choice
                      label={t('doorWall')}
                      onChange={(doorWall) => set({ doorWall })}
                      options={[
                        ['opposite', t('door_opposite')],
                        ['left', t('door_left')],
                      ]}
                      value={brief.doorWall}
                    />
                    {numeric('mainStart', 'mainStart', 0, 4000)}
                  </div>
                )}
              </>
            )}
            {brief.shape !== 'wardrobe' && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-muted-foreground text-xs">{t('appliances')}</legend>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                  {(
                    [
                      'fridge',
                      'dishwasher',
                      'oven',
                      ...(brief.oven ? (['ovenTower'] as const) : []),
                      'hood',
                      'uppers',
                      'island',
                    ] as const
                  ).map((key) => (
                    <label className="flex items-center gap-2" key={key}>
                      <input
                        checked={brief[key]}
                        className="h-4 w-4 accent-primary"
                        onChange={(e) => set({ [key]: e.target.checked })}
                        type="checkbox"
                      />
                      {t(
                        key === 'uppers' || key === 'island' || key === 'ovenTower'
                          ? key
                          : `a_${key}`,
                      )}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {brief.shape !== 'wardrobe' && (
              <Choice
                label={t('hob')}
                onChange={(hob) => set({ hob })}
                options={[
                  ['induction', t('induction')],
                  ['gas', t('gas')],
                ]}
                value={brief.hob}
              />
            )}
            {brief.shape === 'wardrobe' && (
              <Choice
                label={t('wardrobeDoors')}
                onChange={(wardrobeDoors) => set({ wardrobeDoors })}
                options={[
                  ['hinged', t('doorsHinged')],
                  ['sliding', t('doorsSliding')],
                  ['mirror', t('doorsMirror')],
                ]}
                value={brief.wardrobeDoors}
              />
            )}
            {(brief.shape === 'wardrobe' || brief.uppers) && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  checked={brief.toCeiling}
                  className="h-4 w-4 accent-primary"
                  onChange={(e) => set({ toCeiling: e.target.checked })}
                  type="checkbox"
                />
                {t('toCeiling')}
              </label>
            )}
            <Choice
              label={t('frontStyle')}
              onChange={(frontStyle) => set({ frontStyle })}
              options={[
                ['slab', t('slab')],
                ['shaker', t('shaker')],
                ['raised-arch', t('arch')],
              ]}
              value={brief.frontStyle}
            />
            <Choice
              label={t('handleStyle')}
              onChange={(handle) => set({ handle })}
              options={[
                ['bar', t('handleBar')],
                ['knob', t('handleKnob')],
                ['cutout', t('handleCutout')],
                ['none', t('handleNone')],
              ]}
              value={brief.handle}
            />
          </div>
          <Preview book={book} built={built} />
        </div>
        {error && (
          <p className="text-destructive text-sm" role="alert">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button className={SECONDARY_PILL} onClick={() => dialog.current?.close()} type="button">
            {t('cancel')}
          </button>
          <button className={PRIMARY_PILL} disabled={busy || !built.graph} type="submit">
            {busy ? t('creating') : t('create')}
          </button>
        </div>
      </form>
    </dialog>
  )
}

/** The kitchen as it will be made, seen from above, and what it comes to. */
function Preview({
  book,
  built,
}: {
  book: PriceBook | null
  built: { graph: SceneGraphLike | null; quote: Quote | null; problem: string | null }
}) {
  const { lang, t } = useT()
  const { graph, quote } = built
  if (!graph || !quote)
    return (
      <div
        className="flex min-h-64 items-center justify-center rounded-xl bg-sidebar p-3"
        data-testid="kitchen-preview"
      >
        <p className="text-center text-muted-foreground text-sm">{built.problem}</p>
      </div>
    )
  const cabinets = quote.takeoff.modules.filter((m) => m.hasCarcass).length
  const worktop = quote.takeoff.slabs.reduce((sum, slab) => sum + slab.length, 0) / 1000
  return (
    <div
      className="flex flex-col gap-3 self-start rounded-xl bg-sidebar p-3 md:sticky md:top-0"
      data-testid="kitchen-preview"
    >
      <ScenePlan
        bom={quote.takeoff}
        className="max-h-[46dvh] w-full"
        graph={graph}
        label={t('previewPlan')}
        widths
      />
      <div className="flex items-end justify-between gap-3 px-1">
        <div className="text-muted-foreground text-xs">
          {t('roomCabinets', { n: cabinets })}
          {worktop > 0 && ` · ${t('worktop')} ${formatQty(lang, worktop)} ${t('u_m')}`}
        </div>
        {book && (
          <div className="text-right">
            <div className="text-muted-foreground text-xs">{t('estimate')}</div>
            <div className="font-semibold text-lg tabular-nums" data-testid="kitchen-estimate">
              {formatMoney(lang, quote.total, book.currency)}
            </div>
          </div>
        )}
      </div>
      {book?.isSample && (
        <p className="px-1 text-amber-300 text-xs">{t('w_samplePrices', { d: '' })}</p>
      )}
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="flex min-w-0 flex-col justify-end gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </label>
  )
}

export function Choice<T extends string>({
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
      <div className="flex flex-wrap gap-1.5">
        {options.map(([key, text]) => (
          <label
            className="cursor-pointer rounded-lg border border-border px-3 py-1.5 text-sm transition-colors hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/15 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
            key={key}
          >
            <input
              checked={value === key}
              className="sr-only"
              name={label}
              onChange={() => onChange(key)}
              type="radio"
              value={key}
            />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}
