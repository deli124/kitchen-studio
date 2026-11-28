'use client'

import type { MessageKey } from '@kitchen/quote/messages'
import { Check, Copy, MessageCircle } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type FormEvent, type ReactNode, useState } from 'react'
import { PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { useT } from './lang'

const FIELD =
  'h-10 w-full rounded-lg border border-border bg-sidebar px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
const KNOWN = [
  'short',
  'long',
  'guessable',
  'wrong',
  'same',
  'expired',
  'taken',
  'bad_login',
  'last_owner',
  'rate_limited',
  'invalid_password',
  'missing',
  'forbidden',
]

export type NewAccount = { url: string; login: string; password: string }

async function post(
  url: string,
  body: unknown,
): Promise<{ ok: true; data: { account?: NewAccount } } | { ok: false; error: string }> {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = response.status === 204 ? {} : await response.json().catch(() => ({}))
    return response.ok ? { ok: true, data } : { ok: false, error: String(data.error ?? 'failed') }
  } catch {
    return { ok: false, error: 'failed' }
  }
}

function useProblem() {
  const { t } = useT()
  return (error: string) =>
    error === 'trial_ended'
      ? t('b_trialEnded')
      : t((KNOWN.includes(error) ? `e_${error}` : 'saveFailed') as MessageKey)
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground text-xs">{label}</span>
      {children}
    </label>
  )
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p className="text-destructive text-sm" role="alert">
      {text}
    </p>
  ) : null
}

export function AccountLogin({ next }: { next: string }) {
  const { t } = useT()
  const problem = useProblem()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError(null)
    const result = await post('/api/auth/login', {
      email: form.get('email'),
      password: form.get('password'),
    })
    if (result.ok) return window.location.assign(next)
    setError(problem(result.error))
    setBusy(false)
  }
  return (
    <form className="mt-5 flex flex-col gap-3" onSubmit={submit}>
      <Field label={t('login')}>
        <input
          autoCapitalize="none"
          autoComplete="username"
          className={FIELD}
          maxLength={200}
          name="email"
          required
          spellCheck={false}
          type="text"
        />
      </Field>
      <Field label={t('password')}>
        <input
          autoComplete="current-password"
          className={FIELD}
          maxLength={200}
          name="password"
          required
          type="password"
        />
      </Field>
      <Problem text={error} />
      <button className={`${PRIMARY_PILL} mt-1 py-2`} disabled={busy} type="submit">
        {t('signIn')}
      </button>
      <p className="text-muted-foreground text-xs">{t('forgotHint')}</p>
    </form>
  )
}

export function JoinForm({
  token,
  email,
  reset,
}: {
  token: string
  email: string
  reset: boolean
}) {
  const { t } = useT()
  const problem = useProblem()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get('password') !== form.get('repeat')) return setError(t('e_repeat'))
    setBusy(true)
    setError(null)
    const result = await post('/api/auth/join', {
      token,
      name: form.get('name') ?? '',
      password: form.get('password'),
    })
    if (result.ok) return window.location.assign('/')
    setError(problem(result.error))
    setBusy(false)
  }
  return (
    <form className="mt-5 flex flex-col gap-3" onSubmit={submit}>
      {/* A login may be an email or, for someone opened from a trial request, a phone's digits. */}
      <Field label={t('loginName')}>
        <input
          autoComplete="username"
          className={FIELD}
          name="email"
          readOnly
          type="text"
          value={email}
        />
      </Field>
      {!reset && (
        <Field label={t('customerName')}>
          <input autoComplete="name" className={FIELD} maxLength={80} name="name" required />
        </Field>
      )}
      <Field label={t('newPassword')}>
        <input
          autoComplete="new-password"
          className={FIELD}
          maxLength={200}
          minLength={10}
          name="password"
          required
          type="password"
        />
      </Field>
      <Field label={t('repeatPassword')}>
        <input
          autoComplete="new-password"
          className={FIELD}
          maxLength={200}
          minLength={10}
          name="repeat"
          required
          type="password"
        />
      </Field>
      <p className="text-muted-foreground text-xs">{t('passwordHint')}</p>
      <Problem text={error} />
      <button className={`${PRIMARY_PILL} mt-1 py-2`} disabled={busy} type="submit">
        {t(reset ? 'save' : 'join')}
      </button>
    </form>
  )
}

/**
 * `first`: the person signed in with a password someone else gave them, and goes there once they
 * have chosen their own.
 */
export function PasswordForm({ first }: { first?: string } = {}) {
  const { t } = useT()
  const problem = useProblem()
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    if (form.get('next') !== form.get('repeat'))
      return setStatus({ ok: false, text: t('e_repeat') })
    const result = await post('/api/auth/password', {
      current: form.get('current'),
      next: form.get('next'),
    })
    if (result.ok && first !== undefined) return window.location.assign(first)
    setStatus(
      result.ok ? { ok: true, text: t('saved') } : { ok: false, text: problem(result.error) },
    )
    if (result.ok) element.reset()
  }
  return (
    <form className="flex max-w-sm flex-col gap-3" data-testid="password-form" onSubmit={submit}>
      <Field label={first !== undefined ? t('pw_given') : t('currentPassword')}>
        <input
          autoComplete="current-password"
          className={FIELD}
          maxLength={200}
          name="current"
          required
          type="password"
        />
      </Field>
      <Field label={t('newPassword')}>
        <input
          autoComplete="new-password"
          className={FIELD}
          maxLength={200}
          minLength={10}
          name="next"
          required
          type="password"
        />
      </Field>
      <Field label={t('repeatPassword')}>
        <input
          autoComplete="new-password"
          className={FIELD}
          maxLength={200}
          minLength={10}
          name="repeat"
          required
          type="password"
        />
      </Field>
      <p className="text-muted-foreground text-xs">{t('passwordHint')}</p>
      <button className={`${PRIMARY_PILL} w-fit`} type="submit">
        {t('save')}
      </button>
      {status && (
        <p
          aria-live="polite"
          className={`text-sm ${status.ok ? 'text-muted-foreground' : 'text-destructive'}`}
        >
          {status.text}
        </p>
      )}
    </form>
  )
}

export function SignOutEverywhere() {
  const { t } = useT()
  return (
    <button
      className={SECONDARY_PILL}
      onClick={async () => {
        await post('/api/auth/signout-all', {})
        window.location.assign('/login')
      }}
      type="button"
    >
      {t('signOutAll')}
    </button>
  )
}

/** A new login and password, ready to pass on. Shown once: only a hash is kept. */
export function AccountCard({ account, title }: { account: NewAccount; title: string }) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)
  const text = t('accountText', { u: account.url, l: account.login, p: account.password })
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-3 rounded-2xl border border-emerald-400/40 bg-emerald-400/10 p-5 text-sm"
      data-testid="new-account"
    >
      <p className="flex items-center gap-2 font-medium">
        <Check className="h-4 w-4" /> {title}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-muted-foreground">{t('site')}</dt>
        <dd className="break-all">{account.url}</dd>
        <dt className="text-muted-foreground">{t('loginName')}</dt>
        <dd className="break-all font-medium">{account.login}</dd>
        <dt className="text-muted-foreground">{t('password')}</dt>
        <dd className="font-medium font-mono">{account.password}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        <button
          className={PRIMARY_PILL}
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
          type="button"
        >
          <Copy className="h-4 w-4" /> {copied ? t('copied') : t('copyAll')}
        </button>
        <a
          className={SECONDARY_PILL}
          href={`https://wa.me/?text=${encodeURIComponent(text)}`}
          rel="noreferrer"
          target="_blank"
        >
          <MessageCircle className="h-4 w-4" /> WhatsApp
        </a>
      </div>
      <p className="text-muted-foreground text-xs">{t('accountHint')}</p>
    </section>
  )
}

/** Sends one change and keeps the account it may hand back. */
export function useAccountAction(url: string) {
  const router = useRouter()
  const problem = useProblem()
  const [error, setError] = useState<string | null>(null)
  const [made, setMade] = useState<{ account: NewAccount; title: string } | null>(null)
  const act = async (body: object, title = '', form?: HTMLFormElement) => {
    setError(null)
    setMade(null)
    const result = await post(url, body)
    if (!result.ok) return setError(problem(result.error))
    if (result.data.account) setMade({ account: result.data.account, title })
    form?.reset()
    router.refresh()
  }
  return { act, error, made }
}

export type Member = {
  id: string
  name: string
  email: string
  role: 'owner' | 'staff'
  disabled: boolean
  lastLogin: string | null
  me: boolean
}

export function TeamPanel({ members }: { members: Member[] }) {
  const { t } = useT()
  const { act, error, made } = useAccountAction('/api/team')
  const [removing, setRemoving] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-border/60 bg-background p-5"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void act(
            { action: 'add', login: form.get('login'), role: form.get('role') },
            t('personAdded'),
            event.currentTarget,
          )
        }}
      >
        <div className="min-w-56 flex-1">
          <Field label={t('loginNew')}>
            <input
              autoCapitalize="none"
              autoComplete="off"
              className={FIELD}
              maxLength={200}
              name="login"
              placeholder={t('loginExample')}
              required
              spellCheck={false}
            />
          </Field>
        </div>
        <Field label={t('role')}>
          <select className={FIELD} name="role">
            <option value="staff">{t('role_staff')}</option>
            <option value="owner">{t('role_owner')}</option>
          </select>
        </Field>
        <button className={`${PRIMARY_PILL} h-10`} type="submit">
          {t('addPerson')}
        </button>
        <p className="w-full text-muted-foreground text-xs">{t('roleHint')}</p>
      </form>
      <Problem text={error} />
      {made && <AccountCard key={made.account.password} {...made} />}
      <ul className="flex flex-col gap-2">
        {members.map((m) => (
          <li
            className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border/60 bg-background p-4 text-sm ${m.disabled ? 'opacity-60' : ''}`}
            key={m.id}
          >
            <div className="min-w-48 flex-1">
              <div className="font-medium">
                {m.name} {m.me && <span className="text-muted-foreground">· {t('you')}</span>}
              </div>
              <div className="text-muted-foreground text-xs">
                {m.email} ·{' '}
                {m.disabled
                  ? t('disabled')
                  : m.lastLogin
                    ? t('lastLogin', { d: m.lastLogin })
                    : t('neverIn')}
              </div>
            </div>
            <select
              aria-label={`${m.name}: ${t('role')}`}
              className="h-8 rounded-lg border border-border bg-sidebar px-2 text-xs disabled:opacity-50"
              disabled={m.me}
              onChange={(event) =>
                void act({ action: 'role', userId: m.id, role: event.target.value })
              }
              value={m.role}
            >
              <option value="staff">{t('role_staff')}</option>
              <option value="owner">{t('role_owner')}</option>
            </select>
            {!m.me && (
              <>
                <button
                  className={SECONDARY_PILL}
                  onClick={() => void act({ action: 'reset', userId: m.id }, t('passwordReset'))}
                  type="button"
                >
                  {t('resetLink')}
                </button>
                <button
                  className={SECONDARY_PILL}
                  onClick={() =>
                    void act({ action: m.disabled ? 'enable' : 'disable', userId: m.id })
                  }
                  type="button"
                >
                  {t(m.disabled ? 'enable' : 'disable')}
                </button>
                <button
                  className={`${SECONDARY_PILL} text-destructive`}
                  onClick={() => {
                    if (removing !== m.id) return setRemoving(m.id)
                    setRemoving(null)
                    void act({ action: 'remove', userId: m.id })
                  }}
                  type="button"
                >
                  {t(removing === m.id ? 'reallyRemove' : 'remove')}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

export type ShopRow = {
  id: string
  name: string
  people: number
  suspended: boolean
  created: string
  mine: boolean
  owners: { id: string; login: string; lastLogin: string | null }[]
  /** The end of the trial as a date to show; null for a shop without one. */
  trial: { ends: string; over: boolean } | null
}

export function AdminPanel({ shops }: { shops: ShopRow[] }) {
  const { t } = useT()
  const { act, error, made } = useAccountAction('/api/admin')
  const [renaming, setRenaming] = useState<string | null>(null)
  return (
    <div className="flex flex-col gap-6">
      <form
        className="flex flex-wrap items-end gap-3 rounded-2xl border border-border/60 bg-background p-5"
        onSubmit={(event) => {
          event.preventDefault()
          const form = new FormData(event.currentTarget)
          void act(
            { action: 'create', name: form.get('name'), login: form.get('login') },
            t('shopAdded', { n: String(form.get('name')) }),
            event.currentTarget,
          )
        }}
      >
        <div className="min-w-48 flex-1">
          <Field label={t('shopName')}>
            <input autoComplete="off" className={FIELD} maxLength={120} name="name" required />
          </Field>
        </div>
        <div className="min-w-48 flex-1">
          <Field label={t('ownerLogin')}>
            <input
              autoCapitalize="none"
              autoComplete="off"
              className={FIELD}
              maxLength={200}
              name="login"
              placeholder={t('loginExample')}
              required
              spellCheck={false}
            />
          </Field>
        </div>
        <button className={`${PRIMARY_PILL} h-10`} type="submit">
          {t('newShop')}
        </button>
        <p className="w-full text-muted-foreground text-xs">{t('newShopHint')}</p>
      </form>
      <Problem text={error} />
      {made && <AccountCard key={made.account.password} {...made} />}
      <ul className="flex flex-col gap-2">
        {shops.map((shop) => (
          <li
            className={`flex flex-col gap-3 rounded-xl border border-border/60 bg-background p-4 text-sm ${shop.suspended ? 'opacity-60' : ''}`}
            key={shop.id}
          >
            <div className="flex flex-wrap items-center gap-2">
              {renaming === shop.id ? (
                <form
                  className="flex min-w-48 flex-1 gap-2"
                  onSubmit={(event) => {
                    event.preventDefault()
                    setRenaming(null)
                    void act({
                      action: 'rename',
                      shopId: shop.id,
                      name: new FormData(event.currentTarget).get('name'),
                    })
                  }}
                >
                  <input
                    aria-label={t('shopName')}
                    // biome-ignore lint/a11y/noAutofocus: the form exists to edit this field
                    autoFocus
                    className={`${FIELD} h-8`}
                    defaultValue={shop.name}
                    maxLength={120}
                    name="name"
                    required
                  />
                  <button className={SECONDARY_PILL} type="submit">
                    {t('save')}
                  </button>
                </form>
              ) : (
                <div className="min-w-48 flex-1">
                  <div className="font-medium">
                    {shop.name}{' '}
                    {shop.mine && <span className="text-muted-foreground">· {t('myShop')}</span>}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {shop.created} · {t('people', { n: shop.people })}{' '}
                    {shop.suspended && `· ${t('suspended')}`}
                  </div>
                  <div
                    className={`text-xs ${shop.trial?.over ? 'text-destructive' : 'text-muted-foreground'}`}
                    data-testid="shop-trial"
                  >
                    {shop.trial
                      ? t(shop.trial.over ? 'b_trialOver' : 'b_trialUntil', { d: shop.trial.ends })
                      : t('b_noTrial')}
                  </div>
                </div>
              )}
              {renaming !== shop.id && (
                <button
                  className={SECONDARY_PILL}
                  onClick={() => setRenaming(shop.id)}
                  type="button"
                >
                  {t('rename')}
                </button>
              )}
              {!shop.mine && shop.trial && (
                <button
                  className={SECONDARY_PILL}
                  data-testid="extend-trial"
                  onClick={() => void act({ action: 'extend', shopId: shop.id })}
                  type="button"
                >
                  {t('b_extend30')}
                </button>
              )}
              {!shop.mine && shop.trial && (
                <button
                  className={SECONDARY_PILL}
                  data-testid="unlimit-trial"
                  onClick={() => void act({ action: 'unlimit', shopId: shop.id })}
                  type="button"
                >
                  {t('b_unlimit')}
                </button>
              )}
              {!shop.mine && !shop.trial && (
                <button
                  className={SECONDARY_PILL}
                  data-testid="limit-trial"
                  onClick={() => void act({ action: 'limit', shopId: shop.id })}
                  type="button"
                >
                  {t('b_limit30')}
                </button>
              )}
              {!shop.mine && (
                <button
                  className={SECONDARY_PILL}
                  onClick={() =>
                    void act({ action: shop.suspended ? 'resume' : 'suspend', shopId: shop.id })
                  }
                  type="button"
                >
                  {t(shop.suspended ? 'resume' : 'suspend')}
                </button>
              )}
            </div>
            {!shop.mine && shop.owners.length > 0 && (
              <ul className="flex flex-col gap-1.5 border-border/40 border-t pt-3">
                {shop.owners.map((owner) => (
                  <li className="flex flex-wrap items-center gap-2" key={owner.id}>
                    <span className="min-w-40 flex-1">
                      {owner.login}
                      <span className="text-muted-foreground text-xs">
                        {' '}
                        · {owner.lastLogin ? t('lastLogin', { d: owner.lastLogin }) : t('neverIn')}
                      </span>
                    </span>
                    <button
                      className={SECONDARY_PILL}
                      onClick={() =>
                        void act(
                          { action: 'reset', shopId: shop.id, userId: owner.id },
                          t('passwordReset'),
                        )
                      }
                      type="button"
                    >
                      {t('resetLink')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
