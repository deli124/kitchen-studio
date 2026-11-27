import { PURCHASE_ID } from '@kitchen/quote/purchase'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sameOrigin, smallJson } from '@/lib/account-http'
import { partnerOfRequest } from '@/lib/partner-session'
import { confirmByPartner, ordersOfPartner } from '@/lib/purchase-store'

export const dynamic = 'force-dynamic'

const Body = z
  .object({
    action: z.literal('confirm'),
    order: z.string().regex(PURCHASE_ID),
    note: z.string().trim().max(300).default(''),
  })
  .strict()
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

async function supplier(request: Request) {
  const who = await partnerOfRequest(request)
  if ('error' in who) return { error: answer({ error: who.error }, who.status) }
  // A crew is sent no orders.
  if (who.partner.kind !== 'supplier') return { error: answer({ error: 'forbidden' }, 403) }
  return { partner: who.partner }
}

/** The orders shops have sent to the supplier signed in, and only those. */
export async function GET(request: Request) {
  const { partner, error } = await supplier(request)
  if (error) return error
  return answer({ orders: await ordersOfPartner(partner) })
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer({ error: 'origin_not_allowed' }, 403)
  const { partner, error } = await supplier(request)
  if (error) return error
  const body = Body.safeParse(await smallJson(request, 4_000))
  if (!body.success) return answer({ error: 'invalid_request' }, 400)
  const result = await confirmByPartner(partner, body.data.order, body.data.note)
  if (result === 'gone') return answer({ error: 'missing' }, 404)
  if (result === 'not_allowed') return answer({ error: result }, 409)
  return answer({ orders: await ordersOfPartner(partner) })
}
