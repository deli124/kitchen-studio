import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sameOrigin } from '@/lib/account-http'
import {
  agreeInDeal,
  type Deal,
  dealsOfCrew,
  declineDeal,
  deleteProduct,
  marketFileUrl,
  type Partner,
  type Product,
  ProductInput,
  ProfileSchema,
  productsOf,
  publicPartner,
  reviewsOf,
  saveProduct,
  sayInDeal,
  updateProfile,
} from '@/lib/market'
import { partnerOfRequest } from '@/lib/partner-session'

export const dynamic = 'force-dynamic'

const id = z.string().max(20)
const word = {
  text: z.string().trim().max(600),
  price: z.number().finite().min(0).max(1e10).nullable(),
}
const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('profile'), profile: ProfileSchema }),
  z.object({ action: z.literal('say'), dealId: id, ...word }),
  z.object({ action: z.literal('agree'), dealId: id }),
  z.object({ action: z.literal('decline'), dealId: id }),
  z.object({ action: z.literal('product'), productId: id.nullable(), product: ProductInput }),
  z.object({ action: z.literal('deleteProduct'), productId: id }),
])
const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** What the crew sees of a conversation: the customer's link is not part of it. */
const dealForCrew = ({ customerKey: _key, ...deal }: Deal) => deal
const productForOwner = (product: Product) => ({
  ...product,
  photoUrl: product.photo ? marketFileUrl(product.partnerId, product.photo) : null,
  modelUrl: product.model ? marketFileUrl(product.partnerId, product.model) : null,
})

async function desk(partner: Partner) {
  return {
    partner: { ...publicPartner(partner), status: partner.status },
    deals: partner.kind === 'crew' ? (await dealsOfCrew(partner.id)).map(dealForCrew) : [],
    reviews: partner.kind === 'crew' ? await reviewsOf(partner.id) : [],
    products:
      partner.kind === 'supplier' ? (await productsOf(partner.id)).map(productForOwner) : [],
  }
}
export type PartnerDesk = Awaited<ReturnType<typeof desk>>

export async function GET(request: Request) {
  const who = await partnerOfRequest(request)
  if ('error' in who) return answer({ error: who.error }, who.status)
  return answer(await desk(who.partner))
}

/** A crew answers customers; a supplier keeps its shelf. Each only ever touches its own. */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer({ error: 'origin_not_allowed' }, 403)
  const who = await partnerOfRequest(request)
  if ('error' in who) return answer({ error: who.error }, who.status)
  const { partner } = who
  const parsed = Body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return answer({ error: 'invalid_request' }, 400)
  const body = parsed.data
  const problem = (code: string) => answer({ error: code }, code === 'missing' ? 404 : 409)

  if (body.action === 'profile') {
    const changed = await updateProfile(partner.shopId!, body.profile)
    return changed ? answer(await desk(changed)) : problem('missing')
  }
  if (body.action === 'product' || body.action === 'deleteProduct') {
    if (partner.kind !== 'supplier') return answer({ error: 'forbidden' }, 403)
    if (body.action === 'deleteProduct') {
      if (!(await deleteProduct(partner.id, body.productId))) return problem('missing')
    } else {
      const saved = await saveProduct(partner.id, body.product, body.productId)
      if (typeof saved === 'string') return problem(saved)
      return answer({ ...(await desk(partner)), saved: saved.id })
    }
    return answer(await desk(partner))
  }
  if (partner.kind !== 'crew') return answer({ error: 'forbidden' }, 403)
  const side = { by: 'crew', crewId: partner.id } as const
  const result =
    body.action === 'say'
      ? body.text || body.price !== null
        ? await sayInDeal(side, body.dealId, { text: body.text, price: body.price })
        : 'missing'
      : body.action === 'agree'
        ? await agreeInDeal(side, body.dealId)
        : await declineDeal(side, body.dealId)
  if (typeof result === 'string') return problem(result)
  return answer(await desk(partner))
}
