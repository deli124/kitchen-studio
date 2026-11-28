import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sameOrigin } from '@/lib/account-http'
import {
  accountsEnabled,
  addMember,
  createShop,
  extendTrial,
  limitShop,
  normalizeLogin,
  readAccounts,
  renameShop,
  requestSession,
  resetMember,
  setShopSuspended,
  unlimitShop,
} from '@/lib/accounts'
import { auditFor } from '@/lib/audit'
import { resolvePublicUrl } from '@/lib/public-url'

export const dynamic = 'force-dynamic'

const shopId = z.string().max(20)
const Body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    name: z.string().trim().min(1).max(120),
    login: z.string().max(200),
  }),
  z.object({ action: z.literal('owner'), shopId, login: z.string().max(200) }),
  z.object({ action: z.literal('reset'), shopId, userId: z.string().max(20) }),
  z.object({ action: z.literal('rename'), shopId, name: z.string().trim().min(1).max(120) }),
  z.object({ action: z.literal('suspend'), shopId }),
  z.object({ action: z.literal('resume'), shopId }),
  z.object({ action: z.literal('extend'), shopId }),
  z.object({ action: z.literal('limit'), shopId }),
  z.object({ action: z.literal('unlimit'), shopId }),
])

/** The platform administrator opens and closes shops. Nothing here reads a shop's data. */
export async function POST(request: Request) {
  if (!accountsEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const session = requestSession(request)
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (session.user.role !== 'admin')
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  const body = parsed.data
  const missing = () => NextResponse.json({ error: 'missing' }, { status: 404 })
  const account = async (
    made: { user: { email: string; shopId: string | null }; password: string },
    action: 'invited' | 'password_link',
  ) => {
    if (made.user.shopId)
      await auditFor(made.user.shopId, session.user.name, action, made.user.email)
    return NextResponse.json(
      {
        account: {
          url: `${resolvePublicUrl(request)}/login`,
          login: made.user.email,
          password: made.password,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  }

  if (body.action === 'suspend' || body.action === 'resume')
    return setShopSuspended(body.shopId, body.action === 'suspend')
      ? NextResponse.json({ ok: true })
      : missing()
  if (body.action === 'extend') {
    const ends = extendTrial(body.shopId)
    if (ends === 'missing') return missing()
    if (ends === 'unlimited') return NextResponse.json({ error: 'unlimited' }, { status: 400 })
    return NextResponse.json({ ok: true, trialEndsAt: ends })
  }
  if (body.action === 'limit') {
    const ends = limitShop(body.shopId)
    if (ends === 'missing') return missing()
    if (ends === 'limited') return NextResponse.json({ error: 'limited' }, { status: 400 })
    return NextResponse.json({ ok: true, trialEndsAt: ends })
  }
  if (body.action === 'unlimit')
    return unlimitShop(body.shopId) ? NextResponse.json({ ok: true }) : missing()
  if (body.action === 'rename')
    return renameShop(body.shopId, body.name) ? NextResponse.json({ ok: true }) : missing()
  if (body.action === 'reset') {
    const made = resetMember(body.shopId, body.userId)
    return made === 'missing' ? missing() : account(made, 'password_link')
  }
  const login = normalizeLogin(body.login)
  if (!login) return NextResponse.json({ error: 'bad_login' }, { status: 400 })
  // Looked at before a shop is made, so a login that is taken does not leave an empty one behind.
  if (readAccounts().users.some((u) => u.email === login))
    return NextResponse.json({ error: 'taken' }, { status: 400 })
  const made = addMember(
    body.action === 'create' ? createShop(body.name).id : body.shopId,
    login,
    'owner',
  )
  if (made === 'missing') return missing()
  if (made === 'taken') return NextResponse.json({ error: 'taken' }, { status: 400 })
  return account(made, 'invited')
}
