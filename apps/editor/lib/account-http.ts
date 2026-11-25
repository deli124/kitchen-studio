import { SESSION_COOKIE, SESSION_SECONDS } from './accounts'

function secure(request: Request): boolean {
  const forwarded = request.headers.get('x-forwarded-proto')
  if (forwarded) return forwarded.split(',')[0]?.trim() === 'https'
  return new URL(request.url).protocol === 'https:'
}

/** Null signs out. */
export function accountCookie(request: Request, value: string | null): string {
  return [
    `${SESSION_COOKIE}=${value ?? ''}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${value ? SESSION_SECONDS : 0}`,
    ...(secure(request) ? ['Secure'] : []),
  ].join('; ')
}

/** Forms are only accepted from this site's own pages. */
export function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return request.headers.get('sec-fetch-site') !== 'cross-site'
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

const WINDOW_MS = 15 * 60_000
const PER_ADDRESS = 30
const PER_EMAIL = 8
const attempts = new Map<string, { count: number; until: number }>()

const addressOf = (request: Request) =>
  request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
  request.headers.get('x-real-ip') ??
  'local'

function take(key: string, limit: number, now: number): boolean {
  const entry = attempts.get(key)
  if (!entry || entry.until <= now) {
    attempts.set(key, { count: 1, until: now + WINDOW_MS })
    return true
  }
  entry.count++
  return entry.count <= limit
}

function forgetOld(now: number) {
  if (attempts.size > 5_000)
    for (const [key, entry] of attempts) if (entry.until <= now) attempts.delete(key)
}

/** A customer's answer to a proposal: a few tries for one link, more for a whole address. */
export function allowProposalAnswer(request: Request, token: string, now = Date.now()): boolean {
  forgetOld(now)
  const byAddress = take(`pa:${addressOf(request)}`, 40, now)
  const byLink = take(`pl:${token}`, 10, now)
  return byAddress && byLink
}

/** Asking to join: a handful of tries from one place, so the list an administrator reads stays short. */
export function allowJoinRequest(request: Request, now = Date.now()): boolean {
  forgetOld(now)
  return take(`mj:${addressOf(request)}`, 6, now)
}

/** A customer writing to crews: generous for a conversation, tight for a script. */
export function allowCustomerWord(request: Request, token: string, now = Date.now()): boolean {
  forgetOld(now)
  const byAddress = take(`mw:${addressOf(request)}`, 120, now)
  const byLink = take(`ml:${token}`, 60, now)
  return byAddress && byLink
}

/** Opening a page is counted, but not endlessly. */
export function allowProposalView(request: Request, now = Date.now()): boolean {
  forgetOld(now)
  return take(`pv:${addressOf(request)}`, 60, now)
}

/** Slows guessing down, both from one place at many people and from many places at one person. */
export function allowAccountAttempt(request: Request, email: string, now = Date.now()): boolean {
  forgetOld(now)
  const byAddress = take(`a:${addressOf(request)}`, PER_ADDRESS, now)
  const byEmail = take(`e:${email.trim().toLowerCase()}`, PER_EMAIL, now)
  return byAddress && byEmail
}
