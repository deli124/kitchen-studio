import { NextResponse } from 'next/server'
import { z } from 'zod'
import { allowCustomerWord, allowProposalView, sameOrigin } from '@/lib/account-http'
import { shopCity } from '@/lib/kitchen-store'
import {
  agreeInDeal,
  approvedPartners,
  askCrew,
  crewsFor,
  type Deal,
  dealsOfCustomer,
  declineDeal,
  publicPartner,
  rateCrew,
  sayInDeal,
} from '@/lib/market'
import { PROPOSAL_TOKEN, proposalForCustomer, proposalJob } from '@/lib/proposal-store'

export const dynamic = 'force-dynamic'

const id = z.string().max(20)
const word = {
  text: z.string().trim().max(600),
  price: z.number().finite().min(0).max(1e10).nullable(),
}
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ask'), crewId: id, phone: z.string().trim().max(60), ...word }),
  z.object({ action: z.literal('say'), dealId: id, ...word }),
  z.object({ action: z.literal('agree'), dealId: id }),
  z.object({ action: z.literal('decline'), dealId: id }),
  z.object({
    action: z.literal('rate'),
    dealId: id,
    stars: z.number().int().min(1).max(5),
    text: z.string().trim().max(600),
  }),
])
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** What the customer's page shows: the crews of the shop's town, and what has been said so far. */
async function page(token: string) {
  const [crews, deals, job] = await Promise.all([
    approvedPartners('crew'),
    dealsOfCustomer(token),
    proposalJob(token),
  ])
  const city = job ? await shopCity(job.shop) : ''
  return {
    crews: crewsFor(
      crews,
      city,
      deals.map((deal) => deal.crewId),
    ).map(publicPartner),
    deals: deals.map(({ customerKey: _key, job: _job, ...deal }: Deal) => deal),
  }
}
export type CustomerCrews = Awaited<ReturnType<typeof page>>

type Params = { params: Promise<{ token: string }> }

export async function GET(request: Request, { params }: Params) {
  const { token } = await params
  if (!PROPOSAL_TOKEN.test(token) || !(await proposalForCustomer(token)))
    return answer({ error: 'gone' }, 404)
  if (!allowProposalView(request)) return answer({ error: 'rate_limited' }, 429)
  return answer(await page(token))
}

/** The customer picks a crew, bargains, agrees and rates. The link to the proposal is the key. */
export async function POST(request: Request, { params }: Params) {
  if (!sameOrigin(request)) return answer({ error: 'forbidden' }, 403)
  const { token } = await params
  if (!PROPOSAL_TOKEN.test(token)) return answer({ error: 'gone' }, 404)
  if (Number(request.headers.get('content-length')) > 4_000)
    return answer({ error: 'too_large' }, 413)
  const proposal = await proposalForCustomer(token)
  if (!proposal) return answer({ error: 'gone' }, 404)
  if (!allowCustomerWord(request, token)) return answer({ error: 'rate_limited' }, 429)
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return answer({ error: 'invalid' }, 400)
  const body = parsed.data
  const side = { by: 'customer', token } as const
  const empty = (b: { text: string; price: number | null }) => !b.text && b.price === null
  const result =
    body.action === 'ask'
      ? empty(body)
        ? 'missing'
        : await askCrew(
            token,
            body.crewId,
            {
              projectName: proposal.projectName,
              shopName: proposal.company.name,
              customerName: proposal.accepted?.name || proposal.customerName,
              customerPhone: body.phone,
            },
            { text: body.text, price: body.price },
            undefined,
            await proposalJob(token),
          )
      : body.action === 'say'
        ? empty(body)
          ? 'missing'
          : await sayInDeal(side, body.dealId, { text: body.text, price: body.price })
        : body.action === 'agree'
          ? await agreeInDeal(side, body.dealId)
          : body.action === 'decline'
            ? await declineDeal(side, body.dealId)
            : await rateCrew(token, body.dealId, body.stars, body.text)
  if (typeof result === 'string') return answer({ error: result }, result === 'missing' ? 404 : 409)
  return answer(await page(token))
}
