import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sameOrigin } from '@/lib/account-http'
import {
  accountsEnabled,
  createInvite,
  createShop,
  normalizeLogin,
  readAccounts,
  requestSession,
} from '@/lib/accounts'
import { auditFor } from '@/lib/audit'
import { resolvePublicUrl } from '@/lib/public-url'
import { findTrialRequest, listTrialRequests, markInvited, setDismissed } from '@/lib/trials'

export const dynamic = 'force-dynamic'

const id = z.string().max(20)
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('invite'), id, login: z.string().max(200) }),
  z.object({ action: z.literal('relink'), id }),
  z.object({ action: z.literal('dismiss'), id }),
  z.object({ action: z.literal('restore'), id }),
])
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Only the platform's administrator; the proxy says so too, and this does not lean on it. */
function admin(request: Request) {
  if (!accountsEnabled()) return { refused: answer({ error: 'not_found' }, 404) }
  const session = requestSession(request)
  if (!session) return { refused: answer({ error: 'unauthorized' }, 401) }
  if (session.user.role !== 'admin') return { refused: answer({ error: 'forbidden' }, 403) }
  return { session }
}

export async function GET(request: Request) {
  const { refused } = admin(request)
  if (refused) return refused
  return answer({ requests: await listTrialRequests() })
}

/**
 * Opens a shop for a request and makes the invitation link the new owner sets their password
 * with, or makes a fresh link when the first one ran out before it was used.
 */
export async function POST(request: Request) {
  const { refused, session } = admin(request)
  if (refused) return refused
  if (!sameOrigin(request)) return answer({ error: 'origin_not_allowed' }, 403)
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return answer({ error: 'invalid_request' }, 400)
  const body = parsed.data
  const trial = await findTrialRequest(body.id)
  if (!trial) return answer({ error: 'missing' }, 404)
  if (body.action === 'dismiss' || body.action === 'restore')
    return (await setDismissed(trial.id, body.action === 'dismiss'))
      ? answer({ ok: true })
      : answer({ error: 'invited' }, 409)
  const link = (token: string) => `${resolvePublicUrl(request)}/join/${token}`

  if (body.action === 'relink') {
    if (trial.status !== 'invited' || !trial.shopId || !trial.login)
      return answer({ error: 'not_invited' }, 409)
    // Once the owner has set a password the link has done its work; a lost password is a reset.
    if (readAccounts().users.some((u) => u.email === trial.login))
      return answer({ error: 'joined' }, 409)
    const token = createInvite({
      shopId: trial.shopId,
      role: 'owner',
      userId: null,
      email: trial.login,
    })
    return answer({ url: link(token), login: trial.login })
  }

  if (trial.status === 'invited') return answer({ error: 'invited' }, 409)
  const login = normalizeLogin(body.login)
  if (!login) return answer({ error: 'bad_login' }, 400)
  const accounts = readAccounts()
  if (
    accounts.users.some((u) => u.email === login) ||
    // Promised to someone by a link that has not been used yet.
    accounts.invites.some((i) => i.email === login && i.userId === null && i.expiresAt > Date.now())
  )
    return answer({ error: 'taken' }, 400)
  const shop = createShop(trial.name)
  const token = createInvite({ shopId: shop.id, role: 'owner', userId: null, email: login })
  await markInvited(trial.id, shop.id, login)
  await auditFor(shop.id, session.user.name, 'invited', login)
  return answer({ url: link(token), login, shopId: shop.id })
}
