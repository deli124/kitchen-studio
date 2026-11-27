import { PURCHASE_TOKEN } from '@kitchen/quote/purchase'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { allowPurchaseAnswer, sameOrigin, smallJson } from '@/lib/account-http'
import { confirmByLink } from '@/lib/purchase-store'

export const dynamic = 'force-dynamic'

const Body = z
  .object({ action: z.literal('confirm'), note: z.string().trim().max(300).default('') })
  .strict()
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** From the supplier's page. The key in the address is the key; nobody signs in. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(request)) return answer({ error: 'forbidden' }, 403)
  const { token } = await params
  if (!PURCHASE_TOKEN.test(token)) return answer({ error: 'gone' }, 404)
  const body = Body.safeParse(await smallJson(request, 4_000))
  if (!body.success) return answer({ error: 'invalid' }, 400)
  if (!allowPurchaseAnswer(request, token)) return answer({ error: 'rate_limited' }, 429)
  const result = await confirmByLink(token, body.data.note)
  if (result === 'gone') return answer({ error: result }, 404)
  if (result === 'not_allowed') return answer({ error: result }, 409)
  return answer({ order: result })
}
