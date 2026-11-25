import { NextResponse } from 'next/server'
import { z } from 'zod'
import { allowJoinRequest, sameOrigin } from '@/lib/account-http'
import { applyToJoin, PARTNER_KINDS, ProfileSchema } from '@/lib/market'

export const dynamic = 'force-dynamic'

const Body = ProfileSchema.extend({ kind: z.enum(PARTNER_KINDS) }).strict()
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** A crew or a supplier asks to join. Nobody is signed in; an administrator reads the request. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer({ error: 'forbidden' }, 403)
  if (Number(request.headers.get('content-length')) > 6_000)
    return answer({ error: 'too_large' }, 413)
  if (!allowJoinRequest(request)) return answer({ error: 'rate_limited' }, 429)
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success) return answer({ error: 'invalid' }, 400)
  const { kind, ...profile } = body.data
  const made = await applyToJoin(kind, profile)
  return made === 'full' ? answer({ error: 'full' }, 503) : answer({ ok: true })
}
