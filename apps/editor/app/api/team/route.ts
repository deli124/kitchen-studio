import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sameOrigin } from '@/lib/account-http'
import {
  accountsEnabled,
  addMember,
  changeMember,
  normalizeLogin,
  requestSession,
  resetMember,
  shopMembers,
} from '@/lib/accounts'
import { auditFor } from '@/lib/audit'
import { resolvePublicUrl } from '@/lib/public-url'

export const dynamic = 'force-dynamic'

const Body = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add'),
    login: z.string().max(200),
    role: z.enum(['owner', 'staff']),
  }),
  z.object({ action: z.literal('reset'), userId: z.string().max(20) }),
  z.object({ action: z.literal('disable'), userId: z.string().max(20) }),
  z.object({ action: z.literal('enable'), userId: z.string().max(20) }),
  z.object({ action: z.literal('remove'), userId: z.string().max(20) }),
  z.object({
    action: z.literal('role'),
    userId: z.string().max(20),
    role: z.enum(['owner', 'staff']),
  }),
])

export async function POST(request: Request) {
  if (!accountsEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const session = requestSession(request)
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (session.user.role === 'staff')
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  const body = parsed.data
  const shop = session.shop
  const who = session.user.name
  const account = (made: { user: { email: string }; password: string }) =>
    NextResponse.json(
      {
        account: {
          url: `${resolvePublicUrl(request)}/login`,
          login: made.user.email,
          password: made.password,
        },
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )

  if (body.action === 'add') {
    const login = normalizeLogin(body.login)
    if (!login) return NextResponse.json({ error: 'bad_login' }, { status: 400 })
    const made = addMember(shop.id, login, body.role)
    if (typeof made === 'string') return NextResponse.json({ error: made }, { status: 400 })
    await auditFor(shop.id, who, 'invited', login)
    return account(made)
  }
  const target = shopMembers(shop.id).find((u) => u.id === body.userId)
  if (!target) return NextResponse.json({ error: 'missing' }, { status: 404 })
  if (body.action === 'reset') {
    const made = resetMember(shop.id, target.id)
    if (made === 'missing') return NextResponse.json({ error: made }, { status: 404 })
    await auditFor(shop.id, who, 'password_link', target.email)
    return account(made)
  }
  const result = changeMember(
    shop.id,
    target.id,
    body.action === 'remove'
      ? { remove: true }
      : body.action === 'role'
        ? { role: body.role }
        : { disabled: body.action === 'disable' },
  )
  if (result !== 'ok') return NextResponse.json({ error: result }, { status: 400 })
  const action = {
    remove: 'member_removed',
    role: 'member_role',
    disable: 'member_disabled',
    enable: 'member_enabled',
  } as const
  await auditFor(shop.id, who, action[body.action], target.email)
  return NextResponse.json({ ok: true })
}
