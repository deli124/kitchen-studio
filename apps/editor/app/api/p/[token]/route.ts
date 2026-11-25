import { NextResponse } from 'next/server'
import { z } from 'zod'
import { allowProposalAnswer, allowProposalView, sameOrigin } from '@/lib/account-http'
import { AcceptSchema, acceptProposal, PROPOSAL_TOKEN, recordView } from '@/lib/proposal-store'

export const dynamic = 'force-dynamic'

const Body = z.union([z.object({ view: z.literal(true) }).strict(), AcceptSchema])
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** From the customer's page. The token in the address is the key; nobody signs in. */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!sameOrigin(request)) return answer({ error: 'forbidden' }, 403)
  const { token } = await params
  if (!PROPOSAL_TOKEN.test(token)) return answer({ error: 'gone' }, 404)
  if (Number(request.headers.get('content-length')) > 4_000)
    return answer({ error: 'too_large' }, 413)
  const body = Body.safeParse(await request.json().catch(() => null))
  if (!body.success) return answer({ error: 'invalid' }, 400)
  if ('view' in body.data) {
    if (allowProposalView(request)) await recordView(token)
    return new NextResponse(null, { status: 204 })
  }
  if (!allowProposalAnswer(request, token)) return answer({ error: 'rate_limited' }, 429)
  const result = await acceptProposal(token, body.data)
  return answer({ result }, result === 'accepted' ? 200 : result === 'closed' ? 409 : 404)
}
