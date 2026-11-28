'use client'

import type { MessageKey } from '@kitchen/quote/messages'
import { useState } from 'react'
import { PRIMARY_PILL } from '@/components/app-shell'
import { useT } from '../kitchen/lang'

export const CREW_SERVICES = [
  'kitchenFitting',
  'fullRenovation',
  'tiling',
  'plumbing',
  'electrics',
  'painting',
  'floors',
  'ceilings',
] as const
export const FIELD =
  'h-9 w-full rounded-lg border border-border bg-background px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export type ProfileValue = {
  name: string
  city: string
  phone: string
  about: string
  services: string[]
}

/** Name, town, phone, a few words and, for a crew, what it does. Shared by joining and the desk. */
export function ProfileFields({
  kind,
  value,
  onChange,
}: {
  kind: 'crew' | 'supplier'
  value: ProfileValue
  onChange: (value: ProfileValue) => void
}) {
  const { t } = useT()
  const set = (patch: Partial<ProfileValue>) => onChange({ ...value, ...patch })
  const field = (key: 'name' | 'city' | 'phone', label: MessageKey, max: number) => (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{t(label)}</span>
      <input
        className={FIELD}
        maxLength={max}
        onChange={(e) => set({ [key]: e.target.value })}
        required
        type={key === 'phone' ? 'tel' : 'text'}
        value={value[key]}
      />
    </label>
  )
  return (
    <>
      {field('name', 'm_name', 120)}
      <div className="grid grid-cols-2 gap-3">
        {field('city', 'm_city', 60)}
        {field('phone', 'phone', 40)}
      </div>
      {kind === 'crew' && (
        <fieldset>
          <legend className="mb-1.5 text-muted-foreground text-xs">{t('m_services')}</legend>
          <div className="flex flex-wrap gap-1.5">
            {CREW_SERVICES.map((service) => (
              <label
                className="cursor-pointer rounded-lg border border-border px-3 py-1.5 text-sm transition-colors hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/15"
                key={service}
              >
                <input
                  checked={value.services.includes(service)}
                  className="sr-only"
                  onChange={(e) =>
                    set({
                      services: e.target.checked
                        ? [...value.services, service]
                        : value.services.filter((s) => s !== service),
                    })
                  }
                  type="checkbox"
                />
                {t(`s_${service}`)}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted-foreground text-xs">{t('m_about')}</span>
        <textarea
          className={`${FIELD} h-24 resize-none py-2`}
          maxLength={1200}
          onChange={(e) => set({ about: e.target.value })}
          value={value.about}
        />
      </label>
    </>
  )
}

/** A crew or a supplier asks to join. Nothing is public until an administrator says yes. */
export function JoinForm({ initial = 'crew' }: { initial?: 'crew' | 'supplier' }) {
  const { t } = useT()
  const [kind, setKind] = useState<'crew' | 'supplier'>(initial)
  const [value, setValue] = useState<ProfileValue>({
    name: '',
    city: '',
    phone: '',
    about: '',
    services: [],
  })
  const [state, setState] = useState<'idle' | 'busy' | 'sent' | 'failed'>('idle')
  if (state === 'sent')
    return (
      <p className="mt-6 rounded-xl bg-emerald-400/10 p-4 text-sm" data-testid="join-sent">
        {t('m_sent')}
      </p>
    )
  return (
    <form
      className="mt-5 flex flex-col gap-4"
      data-testid="join-form"
      onSubmit={async (event) => {
        event.preventDefault()
        setState('busy')
        const response = await fetch('/api/market/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind, ...value, services: kind === 'crew' ? value.services : [] }),
        }).catch(() => null)
        setState(response?.ok ? 'sent' : 'failed')
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        {(['crew', 'supplier'] as const).map((option) => (
          <label
            className="cursor-pointer rounded-lg border border-border px-3 py-2 text-center text-sm transition-colors hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary/15"
            key={option}
          >
            <input
              checked={kind === option}
              className="sr-only"
              name="kind"
              onChange={() => setKind(option)}
              type="radio"
            />
            {t(`m_kind_${option}`)}
          </label>
        ))}
      </div>
      <ProfileFields kind={kind} onChange={setValue} value={value} />
      {state === 'failed' && (
        <p className="text-destructive text-sm" role="alert">
          {t('m_tryLater')}
        </p>
      )}
      <button className={PRIMARY_PILL} disabled={state === 'busy'} type="submit">
        {t('m_send')}
      </button>
    </form>
  )
}
