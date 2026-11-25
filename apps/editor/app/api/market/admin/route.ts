import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sameOrigin } from '@/lib/account-http'
import {
  accountsEnabled,
  addMember,
  createShop,
  normalizeLogin,
  readAccounts,
  requestSession,
  setShopSuspended,
} from '@/lib/accounts'
import { approvePartner, listPartners, rejectApplication, setPartnerPaused } from '@/lib/market'
import { resolvePublicUrl } from '@/lib/public-url'

export const dynamic = 'force-dynamic'

const id = z.string().max(20)
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), id, login: z.string().max(200) }),
  z.object({ action: z.literal('reject'), id }),
  z.object({ action: z.literal('pause'), id }),
  z.object({ action: z.literal('resume'), id }),
])
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** The platform's administrator lets crews and suppliers in, and takes them off the list again. */
export async function POST(request: Request) {
  if (!accountsEnabled()) return answer({ error: 'not_found' }, 404)
  if (!sameOrigin(request)) return answer({ error: 'origin_not_allowed' }, 403)
  const session = requestSession(request)
  if (!session) return answer({ error: 'unauthorized' }, 401)
  if (session.user.role !== 'admin') return answer({ error: 'forbidden' }, 403)
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return answer({ error: 'invalid_request' }, 400)
  const body = parsed.data
  const partner = (await listPartners()).find((p) => p.id === body.id)
  if (!partner) return answer({ error: 'missing' }, 404)

  if (body.action === 'reject')
    return (await rejectApplication(body.id))
      ? answer({ ok: true })
      : answer({ error: 'missing' }, 404)
  if (body.action === 'pause' || body.action === 'resume') {
    const paused = body.action === 'pause'
    if (!(await setPartnerPaused(body.id, paused))) return answer({ error: 'missing' }, 404)
    // Paused partners cannot sign in either.
    if (partner.shopId) setShopSuspended(partner.shopId, paused)
    return answer({ ok: true })
  }

  if (partner.status !== 'pending') return answer({ error: 'missing' }, 404)
  const login = normalizeLogin(body.login)
  if (!login) return answer({ error: 'bad_login' }, 400)
  if (readAccounts().users.some((u) => u.email === login)) return answer({ error: 'taken' }, 400)
  const shop = createShop(partner.name, Date.now(), partner.kind)
  const made = addMember(shop.id, login, 'owner')
  if (made === 'missing' || made === 'taken') return answer({ error: made }, 400)
  await approvePartner(partner.id, shop.id)
  // Shown once, to hand over by phone or WhatsApp, as with a new shop.
  return answer({
    account: {
      url: `${resolvePublicUrl(request)}/login`,
      login: made.user.email,
      password: made.password,
    },
  })
}
