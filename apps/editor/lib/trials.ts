import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { z } from 'zod'
import { rootDataDir } from './accounts'
import { inOrder, readJson, writeJson } from './kitchen-store'

/**
 * Requests for a free trial from the public page: a furniture shop, or a designer on their own, who
 * leaves a name and a phone. Nothing is made until the platform's administrator reads the request,
 * opens a shop for it and sends the invitation link by WhatsApp. A designer on their own is a shop
 * of one person: there is no separate role for them.
 *
 * One small JSON file beside the shops' folders, rewritten whole, one change at a time.
 */
const file = () => join(/*turbopackIgnore: true*/ rootDataDir(), 'trial-requests.json')
const newId = () => randomBytes(9).toString('base64url')
const ID = /^[A-Za-z0-9_-]{12}$/
const text = (min: number, max: number) => z.string().trim().min(min).max(max)

export const TRIAL_KINDS = ['shop', 'designer'] as const
export type TrialKind = (typeof TRIAL_KINDS)[number]

/** What the public form sends. A phone needs at least seven digits to be one someone can call. */
export const TrialFormSchema = z
  .object({
    name: text(2, 120),
    contact: text(2, 80),
    phone: text(5, 40).refine((value) => (value.match(/\d/g)?.length ?? 0) >= 7, 'phone'),
    city: text(2, 60),
    kind: z.enum(TRIAL_KINDS),
  })
  .strict()
export type TrialForm = z.infer<typeof TrialFormSchema>

const TrialRequestSchema = TrialFormSchema.extend({
  id: z.string().regex(ID),
  createdAt: z.string().max(40),
  /** `new` until the administrator opens a shop for it (`invited`) or sets it aside (`dismissed`). */
  status: z.enum(['new', 'invited', 'dismissed']),
  /** The shop opened for it. */
  shopId: z.string().max(20).nullable(),
  /** The login the invitation was made out to. */
  login: z.string().max(200).nullable(),
  invitedAt: z.string().max(40).nullable(),
}).strict()
export type TrialRequest = z.infer<typeof TrialRequestSchema>

/** A page someone fills in again and again, or a script, must not grow the list for ever. */
const MAX_REQUESTS = 3000
const MAX_NEW = 300

const digits = (phone: string) => phone.replace(/\D/g, '')

async function readRequests(): Promise<TrialRequest[]> {
  return z.array(TrialRequestSchema).parse((await readJson(file())) ?? [])
}
const changeRequests = <T>(change: (requests: TrialRequest[]) => T | Promise<T>) =>
  inOrder(file(), async () => {
    const requests = await readRequests()
    const result = await change(requests)
    await writeJson(file(), requests)
    return result
  })

/** Newest first. */
export async function listTrialRequests(): Promise<TrialRequest[]> {
  return (await readRequests()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

/**
 * Anyone may ask. The same phone asking again while the first request is still unread changes that
 * request instead of adding another, so the administrator calls once.
 */
export async function requestTrial(
  form: TrialForm,
  now = Date.now(),
): Promise<TrialRequest | 'full'> {
  return changeRequests((requests) => {
    const waiting = requests.find(
      (r) => r.status === 'new' && digits(r.phone) === digits(form.phone),
    )
    if (waiting) {
      Object.assign(waiting, form, { createdAt: new Date(now).toISOString() })
      return waiting
    }
    if (
      requests.length >= MAX_REQUESTS ||
      requests.filter((r) => r.status === 'new').length >= MAX_NEW
    )
      return 'full'
    const request: TrialRequest = {
      ...form,
      id: newId(),
      createdAt: new Date(now).toISOString(),
      status: 'new',
      shopId: null,
      login: null,
      invitedAt: null,
    }
    requests.push(request)
    return request
  })
}

export async function findTrialRequest(id: string): Promise<TrialRequest | null> {
  if (!ID.test(id)) return null
  return (await readRequests()).find((r) => r.id === id) ?? null
}

/** The shop is open and the link made: what the administrator did, kept with the request. */
export async function markInvited(
  id: string,
  shopId: string,
  login: string,
  now = Date.now(),
): Promise<TrialRequest | null> {
  return changeRequests((requests) => {
    const request = requests.find((r) => r.id === id)
    if (!request) return null
    request.status = 'invited'
    request.shopId = shopId
    request.login = login
    request.invitedAt = new Date(now).toISOString()
    return request
  })
}

/** Set aside (spam, a duplicate, not a furniture business) or brought back. */
export async function setDismissed(id: string, dismissed: boolean): Promise<boolean> {
  return changeRequests((requests) => {
    const request = requests.find((r) => r.id === id && r.status !== 'invited')
    if (request) request.status = dismissed ? 'dismissed' : 'new'
    return !!request
  })
}

/**
 * What the administrator is offered to sign the new owner in with: the phone's digits, which they
 * will remember, when nobody has that login yet.
 */
export function suggestedLogin(request: Pick<TrialRequest, 'phone'>): string {
  return digits(request.phone).slice(0, 40)
}

/** The WhatsApp address of a phone written any way people write one (`+7 (701) 123-45-67`). */
export function whatsappOf(phone: string): string | null {
  const number = digits(phone)
  return number.length >= 7 && number.length <= 15 ? `https://wa.me/${number}` : null
}
