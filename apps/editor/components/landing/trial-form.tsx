'use client'

import { useEffect, useState } from 'react'
import { useT } from '../kitchen/lang'
import { FIELD } from '../market/join-form'

type Value = {
  name: string
  contact: string
  phone: string
  city: string
  kind: 'shop' | 'designer'
}

/**
 * A shop or a designer on their own asks for a free trial: who they are, whom to call and where.
 * The administrator answers with an invitation link; nothing is made by the form itself.
 */
export function TrialForm() {
  const { t } = useT()
  const [value, setValue] = useState<Value>({
    name: '',
    contact: '',
    phone: '',
    city: '',
    kind: 'shop',
  })
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'limited' | 'invalid' | 'failed'>(
    'idle',
  )
  const set = (patch: Partial<Value>) => setValue((v) => ({ ...v, ...patch }))
  // The designers' door on the page links here with ?kind=designer.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('kind') === 'designer')
      setValue((v) => ({ ...v, kind: 'designer' }))
  }, [])
  if (state === 'sent')
    return (
      <p
        className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm"
        data-testid="trial-sent"
        role="status"
      >
        {t('l_sent')}
      </p>
    )
  const field = (
    key: 'name' | 'contact' | 'phone' | 'city',
    label: Parameters<typeof t>[0],
    max: number,
    extra: { type?: string; autoComplete?: string; inputMode?: 'tel' } = {},
  ) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{t(label)}</span>
      <input
        className={`${FIELD} h-10`}
        maxLength={max}
        minLength={2}
        name={key}
        onChange={(e) => set({ [key]: e.target.value })}
        required
        type={extra.type ?? 'text'}
        {...(extra.autoComplete ? { autoComplete: extra.autoComplete } : {})}
        {...(extra.inputMode ? { inputMode: extra.inputMode } : {})}
        value={value[key]}
      />
    </label>
  )
  return (
    <form
      className="flex flex-col gap-4"
      data-testid="trial-form"
      onSubmit={async (event) => {
        event.preventDefault()
        if ((value.phone.match(/\d/g)?.length ?? 0) < 7) return setState('invalid')
        setState('busy')
        const website = new FormData(event.currentTarget).get('website')
        const response = await fetch('/api/trial', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...value, ...(website ? { website } : {}) }),
        }).catch(() => null)
        setState(
          response?.ok
            ? 'sent'
            : response?.status === 429
              ? 'limited'
              : response?.status === 400
                ? 'invalid'
                : 'failed',
        )
      }}
    >
      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="mb-1.5 text-muted-foreground text-xs">{t('l_kind')}</legend>
        {(['shop', 'designer'] as const).map((kind) => (
          <label
            className="cursor-pointer rounded-lg border border-white/15 px-3 py-2 text-center text-sm transition-colors hover:bg-white/5 has-[:checked]:border-[#d9c08d] has-[:checked]:bg-[#d9c08d]/10"
            key={kind}
          >
            <input
              checked={value.kind === kind}
              className="sr-only"
              name="kind"
              onChange={() => set({ kind })}
              type="radio"
              value={kind}
            />
            {t(kind === 'shop' ? 'l_kindShop' : 'l_kindDesigner')}
          </label>
        ))}
      </fieldset>
      {field('name', value.kind === 'shop' ? 'l_fShop' : 'l_fStudio', 120, {
        autoComplete: 'organization',
      })}
      {field('contact', 'l_fContact', 80, { autoComplete: 'name' })}
      <div className="grid gap-4 sm:grid-cols-2">
        {field('phone', 'l_fPhone', 40, { type: 'tel', autoComplete: 'tel', inputMode: 'tel' })}
        {field('city', 'm_city', 60, { autoComplete: 'address-level2' })}
      </div>
      {/* Left empty by people, who never see it. */}
      <input
        aria-hidden="true"
        autoComplete="off"
        className="absolute -left-[9999px] h-px w-px opacity-0"
        name="website"
        tabIndex={-1}
      />
      {state !== 'idle' && state !== 'busy' && (
        <p className="text-destructive text-sm" role="alert">
          {t(state === 'limited' ? 'l_limited' : state === 'invalid' ? 'l_invalid' : 'm_tryLater')}
        </p>
      )}
      <button
        className="lp-btn lp-btn-main w-full disabled:opacity-50"
        disabled={state === 'busy'}
        type="submit"
      >
        {t('l_send')}
      </button>
      <p className="text-muted-foreground text-xs">{t('l_formNote')}</p>
    </form>
  )
}
