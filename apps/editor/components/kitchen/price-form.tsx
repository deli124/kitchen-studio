'use client'

import type { MessageKey } from '@kitchen/quote/messages'
import { type PriceBook, PriceBookSchema } from '@kitchen/quote/price-book'
import { ACCESSORIES } from '@kitchen/quote/types'
import { WORK_KEYS, WORK_UNITS } from '@kitchen/quote/work-keys'
import { Plus, Trash2 } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { useT } from './lang'
import { PriceExcel } from './price-excel'

const FIELD =
  'h-9 w-full min-w-0 rounded-lg border border-border bg-background px-2.5 text-sm tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive'

/** Numbers stay text while typing, so clearing a field does not silently become a price of 0. */
function NumberInput({
  value,
  onChange,
  label,
}: {
  value: number
  onChange: (value: number) => void
  label: string
}) {
  const [text, setText] = useState(String(value))
  useEffect(() => {
    setText((current) =>
      Number(current) === value && current.trim() !== ''
        ? current
        : Number.isNaN(value)
          ? current
          : String(value),
    )
  }, [value])
  return (
    <input
      aria-invalid={Number.isNaN(value)}
      aria-label={label}
      className={FIELD}
      inputMode="decimal"
      onChange={(event) => {
        setText(event.target.value)
        const trimmed = event.target.value.trim().replace(',', '.')
        onChange(trimmed === '' ? Number.NaN : Number(trimmed))
      }}
      value={text}
    />
  )
}

export function PriceForm({ initial }: { initial: PriceBook }) {
  const { lang, t } = useT()
  const [book, setBook] = useState(initial)
  const [confirmed, setConfirmed] = useState(!initial.isSample)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed' | 'invalid'>('idle')
  const patch = (value: Partial<PriceBook>) => {
    setBook((b) => ({ ...b, ...value }))
    setStatus('idle')
  }

  const save = async () => {
    const parsed = PriceBookSchema.safeParse({ ...book, isSample: !confirmed })
    if (!parsed.success) return setStatus('invalid')
    setStatus('saving')
    const response = await fetch('/api/kitchen/prices', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(parsed.data),
    }).catch(() => null)
    setStatus(response?.ok ? 'saved' : 'failed')
  }

  const num = (label: string, value: number, onChange: (value: number) => void) => (
    <Field key={label} label={label}>
      <NumberInput label={label} onChange={onChange} value={value} />
    </Field>
  )
  const brand = (key: string) => (
    <input
      aria-label={`${t(`l_${key}` as MessageKey)}: ${t('brand')}`}
      className={`${FIELD} h-8 text-xs`}
      maxLength={80}
      onChange={(e) => {
        const { [key]: _old, ...rest } = book.brands
        patch({ brands: e.target.value ? { ...rest, [key]: e.target.value } : rest })
      }}
      placeholder={t('brand')}
      value={book.brands[key] ?? ''}
    />
  )
  const terms = (value: Partial<PriceBook['contract']>) =>
    patch({ contract: { ...book.contract, ...value } })
  const id = () => `m-${Math.random().toString(36).slice(2, 10)}`

  return (
    <>
      <PriceExcel
        book={book}
        onApply={(next) => {
          setBook(next)
          setStatus('idle')
        }}
      />
      <form
        className="flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <Section title={t('company')}>
          {(['name', 'phone', 'address'] as const).map((key) => (
            <Field key={key} label={t(key === 'name' ? 'companyName' : key)}>
              <input
                className={FIELD}
                maxLength={key === 'phone' ? 60 : key === 'name' ? 120 : 200}
                onChange={(e) => patch({ company: { ...book.company, [key]: e.target.value } })}
                value={book.company[key]}
              />
            </Field>
          ))}
          <Field label={t('currency')}>
            <select
              className={FIELD}
              onChange={(e) => patch({ currency: e.target.value as PriceBook['currency'] })}
              value={book.currency}
            >
              {PriceBookSchema.shape.currency.options.map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </Field>
        </Section>

        <Section title={t('boards')}>
          {num(t('sheetLength'), book.sheet.length, (length) =>
            patch({ sheet: { ...book.sheet, length } }),
          )}
          {num(t('sheetWidth'), book.sheet.width, (width) =>
            patch({ sheet: { ...book.sheet, width } }),
          )}
          {num(t('kerf'), book.sheet.kerf, (kerf) => patch({ sheet: { ...book.sheet, kerf } }))}
          {num(t('trim'), book.sheet.trim, (trim) => patch({ sheet: { ...book.sheet, trim } }))}
          {num(t('backSheet'), book.backSheetPrice, (backSheetPrice) => patch({ backSheetPrice }))}
          {num(t('edgePerM'), book.edgeThinPerM, (edgeThinPerM) => patch({ edgeThinPerM }))}
          {num(t('edgeWaste'), book.edgeWastePercent, (edgeWastePercent) =>
            patch({ edgeWastePercent }),
          )}
          <label className="col-span-full flex items-center gap-2 text-sm">
            <input
              checked={book.sheet.grain}
              className="h-4 w-4 accent-primary"
              onChange={(e) => patch({ sheet: { ...book.sheet, grain: e.target.checked } })}
              type="checkbox"
            />
            {t('grain')}
          </label>
          <div className="col-span-full flex flex-col gap-2">
            <span className="text-muted-foreground text-xs">{t('thicknessPrice')}</span>
            {book.carcassSheets.map((sheet, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: rows have no other identity
              <div className="flex gap-2" key={i}>
                <NumberInput
                  label={t('thicknessMm')}
                  onChange={(thickness) =>
                    patch({
                      carcassSheets: book.carcassSheets.map((s, j) =>
                        j === i ? { ...s, thickness } : s,
                      ),
                    })
                  }
                  value={sheet.thickness}
                />
                <NumberInput
                  label={t('thicknessPrice')}
                  onChange={(price) =>
                    patch({
                      carcassSheets: book.carcassSheets.map((s, j) =>
                        j === i ? { ...s, price } : s,
                      ),
                    })
                  }
                  value={sheet.price}
                />
                <RemoveButton
                  disabled={book.carcassSheets.length === 1}
                  onClick={() =>
                    patch({ carcassSheets: book.carcassSheets.filter((_, j) => j !== i) })
                  }
                />
              </div>
            ))}
            <AddButton
              onClick={() =>
                patch({ carcassSheets: [...book.carcassSheets, { thickness: 16, price: 0 }] })
              }
            />
          </div>
        </Section>

        <Section title={t('fronts')}>
          <div className="col-span-full flex flex-col gap-2">
            {book.fronts.map((front, i) => (
              <div className="flex gap-2" key={front.id}>
                <input
                  aria-label={t('companyName')}
                  className={FIELD}
                  maxLength={120}
                  onChange={(e) =>
                    patch({
                      fronts: book.fronts.map((f, j) =>
                        j === i ? { ...f, names: { ...f.names, [lang]: e.target.value } } : f,
                      ),
                    })
                  }
                  value={front.names[lang]}
                />
                <div className="w-40 shrink-0">
                  <NumberInput
                    label={t('perM2')}
                    onChange={(perM2) =>
                      patch({ fronts: book.fronts.map((f, j) => (j === i ? { ...f, perM2 } : f)) })
                    }
                    value={front.perM2}
                  />
                </div>
                <span className="w-14 shrink-0 self-center text-muted-foreground text-xs">
                  {t('perM2')}
                </span>
                <RemoveButton
                  disabled={book.fronts.length === 1}
                  onClick={() => patch({ fronts: book.fronts.filter((_, j) => j !== i) })}
                />
              </div>
            ))}
            <AddButton
              onClick={() =>
                patch({
                  fronts: [
                    ...book.fronts,
                    { id: id(), names: { ru: '', kk: '', zh: '', en: '' }, perM2: 0 },
                  ],
                })
              }
            />
          </div>
          {num(`${t('l_glassDoor')}, ${t('perM2')}`, book.glassDoorPerM2, (glassDoorPerM2) =>
            patch({ glassDoorPerM2 }),
          )}
        </Section>

        <Section title={t('g_worktop')}>
          <div className="col-span-full flex flex-col gap-2">
            {book.worktops.map((worktop, i) => (
              <div className="flex gap-2" key={worktop.id}>
                <input
                  aria-label={t('companyName')}
                  className={FIELD}
                  maxLength={120}
                  onChange={(e) =>
                    patch({
                      worktops: book.worktops.map((w, j) =>
                        j === i ? { ...w, names: { ...w.names, [lang]: e.target.value } } : w,
                      ),
                    })
                  }
                  value={worktop.names[lang]}
                />
                <div className="w-32 shrink-0">
                  <NumberInput
                    label={t('perM')}
                    onChange={(perM) =>
                      patch({
                        worktops: book.worktops.map((w, j) => (j === i ? { ...w, perM } : w)),
                      })
                    }
                    value={worktop.perM}
                  />
                </div>
                <div className="w-24 shrink-0">
                  <NumberInput
                    label={t('maxDepth')}
                    onChange={(maxDepth) =>
                      patch({
                        worktops: book.worktops.map((w, j) => (j === i ? { ...w, maxDepth } : w)),
                      })
                    }
                    value={worktop.maxDepth}
                  />
                </div>
                <RemoveButton
                  disabled={book.worktops.length === 1}
                  onClick={() => patch({ worktops: book.worktops.filter((_, j) => j !== i) })}
                />
              </div>
            ))}
            <p className="text-muted-foreground text-xs">
              {t('perM')} · {t('maxDepth')}
            </p>
            <AddButton
              onClick={() =>
                patch({
                  worktops: [
                    ...book.worktops,
                    { id: id(), names: { ru: '', kk: '', zh: '', en: '' }, perM: 0, maxDepth: 600 },
                  ],
                })
              }
            />
          </div>
          {num(`${t('l_plinth')}, ${t('perM')}`, book.plinthPerM, (plinthPerM) =>
            patch({ plinthPerM }),
          )}
          {(['sinkCutout', 'hobCutout', 'worktopJoint'] as const).map((key) =>
            num(t(`l_${key}`), book.services[key], (value) =>
              patch({ services: { ...book.services, [key]: value } }),
            ),
          )}
        </Section>

        <Section title={t('g_hardware')}>
          {(Object.keys(book.hardware) as (keyof PriceBook['hardware'])[]).map((key) => (
            <div className="flex min-w-0 flex-col justify-end gap-1" key={key}>
              {num(t(`l_${key}` as MessageKey), book.hardware[key], (value) =>
                patch({ hardware: { ...book.hardware, [key]: value } }),
              )}
              {brand(key)}
            </div>
          ))}
        </Section>

        <Section title={t('accessories')}>
          {ACCESSORIES.map((key) => (
            <div className="flex min-w-0 flex-col justify-end gap-1" key={key}>
              {num(t(`l_${key}`), book.accessories[key], (value) =>
                patch({ accessories: { ...book.accessories, [key]: value } }),
              )}
              {brand(key)}
            </div>
          ))}
        </Section>

        <Section title={t('g_works')}>
          {WORK_KEYS.map((key) =>
            num(`${t(`l_w_${key}`)}, ${t(`u_${WORK_UNITS[key]}`)}`, book.works[key], (value) =>
              patch({ works: { ...book.works, [key]: value } }),
            ),
          )}
        </Section>

        <Section title={t('services')}>
          {(['cuttingPerSheet', 'assemblyPerModule', 'installPercent', 'delivery'] as const).map(
            (key) =>
              num(t(key), book.services[key], (value) =>
                patch({ services: { ...book.services, [key]: value } }),
              ),
          )}
          {num(t('margin'), book.marginPercent, (marginPercent) => patch({ marginPercent }))}
          {num(t('vat'), book.vatPercent, (vatPercent) => patch({ vatPercent }))}
          {num(t('roundTo'), book.roundTo, (roundTo) => patch({ roundTo }))}
          {num(t('validDays'), book.validDays, (validDays) => patch({ validDays }))}
        </Section>

        <Section title={t('contractSettings')}>
          {(
            [
              ['bin', 20],
              ['signer', 160],
              ['city', 60],
            ] as const
          ).map(([key, max]) => (
            <Field key={key} label={t(key)}>
              <input
                className={FIELD}
                maxLength={max}
                onChange={(e) => terms({ [key]: e.target.value })}
                value={book.contract[key]}
              />
            </Field>
          ))}
          {num(t('prepayPercent'), book.contract.prepayPercent, (prepayPercent) =>
            terms({ prepayPercent }),
          )}
          {num(t('contractDays'), book.contract.days, (days) => terms({ days }))}
          {num(t('warrantyMonths'), book.contract.warrantyMonths, (warrantyMonths) =>
            terms({ warrantyMonths }),
          )}
          {(
            [
              ['bank', 'bank', 300],
              ['extra', 'contractExtra', 3000],
            ] as const
          ).map(([key, label, max]) => (
            <div className="col-span-full flex flex-col gap-1" key={key}>
              <span className="text-muted-foreground text-xs">{t(label)}</span>
              <textarea
                aria-label={t(label)}
                className={`${FIELD} h-20 resize-y py-2`}
                maxLength={max}
                onChange={(e) => terms({ [key]: e.target.value })}
                value={book.contract[key]}
              />
            </div>
          ))}
        </Section>

        <div className="sticky bottom-0 flex flex-wrap items-center gap-4 border-border border-t bg-sidebar py-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              checked={confirmed}
              className="h-4 w-4 accent-primary"
              onChange={(e) => setConfirmed(e.target.checked)}
              type="checkbox"
            />
            {t('confirmReal')}
          </label>
          <button className={PRIMARY_PILL} disabled={status === 'saving'} type="submit">
            {t('save')}
          </button>
          <span
            aria-live="polite"
            className={`text-sm ${status === 'saved' ? 'text-muted-foreground' : 'text-destructive'}`}
          >
            {status === 'saved' && t('saved')}
            {status === 'failed' && t('saveFailed')}
            {status === 'invalid' && t('invalidPrices')}
          </span>
        </div>
      </form>
    </>
  )

  function AddButton({ onClick }: { onClick: () => void }) {
    return (
      <button className={`${SECONDARY_PILL} w-fit`} onClick={onClick} type="button">
        <Plus className="h-4 w-4" /> {t('add')}
      </button>
    )
  }
  function RemoveButton({ onClick, disabled }: { onClick: () => void; disabled: boolean }) {
    return (
      <button
        aria-label={t('remove')}
        className="shrink-0 rounded-lg border border-border px-2 hover:bg-accent disabled:opacity-30"
        disabled={disabled}
        onClick={onClick}
        type="button"
      >
        <Trash2 className="h-4 w-4" />
      </button>
    )
  }
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border/60 bg-background p-5">
      <h2 className="mb-4 font-medium">{title}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col justify-end gap-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </div>
  )
}
