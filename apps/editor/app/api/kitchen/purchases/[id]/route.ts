import {
  MAX_PURCHASE_LINES,
  PURCHASE_ID,
  PURCHASE_STATES,
  SentLineSchema,
} from '@kitchen/quote/purchase'
import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { smallJson } from '@/lib/account-http'
import { PROJECT_ID, readPriceBook } from '@/lib/kitchen-store'
import { approvedPartners, catalog } from '@/lib/market'
import { resolvePublicUrl } from '@/lib/public-url'
import {
  assignPurchase,
  currentPurchaser,
  discardPurchase,
  listPurchases,
  makePurchases,
  moveShopPurchase,
  type PurchaseAsker,
  type PurchasePlace,
  relinkPurchase,
  type ShopOrder,
} from '@/lib/purchase-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'
type RouteParams = { params: Promise<{ id: string }> }

const order = z.string().regex(PURCHASE_ID)
const Body = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('make'),
      lines: z.array(SentLineSchema).min(1).max(MAX_PURCHASE_LINES),
    })
    .strict(),
  z.object({ action: z.literal('assign'), order, supplier: order.nullable() }).strict(),
  z.object({ action: z.literal('move'), order, to: z.enum(PURCHASE_STATES) }).strict(),
  z.object({ action: z.literal('relink'), order }).strict(),
  z.object({ action: z.literal('discard'), order }).strict(),
])
/** What only the owner does: everything but taking the goods in. */
const OWNERS = new Set(['make', 'assign', 'relink', 'discard'])

/** The link is the key to the order, so only the owner, who may see its prices, is given it. */
const withLinks = (request: NextRequest, orders: ShopOrder[]) =>
  orders.map(({ token, ...rest }) => ({
    ...rest,
    url: token ? `${resolvePublicUrl(request)}/po/${token}` : null,
  }))

async function answer(
  request: NextRequest,
  place: PurchasePlace,
  asker: PurchaseAsker,
  id: string,
  extra: object = {},
) {
  const { orders, progress } = await listPurchases(place, asker, id)
  const suppliers =
    asker.role === 'owner'
      ? (await approvedPartners('supplier')).map(({ id, name, city, phone }) => ({
          id,
          name,
          city,
          phone,
        }))
      : []
  return sceneApiJson(request, {
    orders: withLinks(request, orders),
    progress,
    suppliers,
    ...extra,
  })
}

async function project(request: NextRequest, params: RouteParams['params']) {
  const { id } = await params
  if (!PROJECT_ID.test(id))
    return { error: sceneApiJson(request, { error: 'invalid' }, { status: 400 }) }
  const scene = await (await getSceneOperations()).loadStoredScene(id)
  return scene
    ? { id, scene }
    : { error: sceneApiJson(request, { error: 'not_found' }, { status: 404 }) }
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, error } = await project(request, params)
  if (error) return error
  const { place, asker } = await currentPurchaser()
  return answer(request, place, asker, id)
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, scene, error } = await project(request, params)
  if (error) return error
  const parsed = Body.safeParse(await smallJson(request, 300_000))
  if (!parsed.success) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const body = parsed.data
  const { place, asker } = await currentPurchaser()
  if (OWNERS.has(body.action) && asker.role !== 'owner')
    return sceneApiJson(request, { error: 'forbidden' }, { status: 403 })
  const problem = (code: string) =>
    sceneApiJson(
      request,
      { error: code },
      { status: code === 'missing' ? 404 : code === 'forbidden' ? 403 : 409 },
    )

  if (body.action === 'make') {
    const [book, products, suppliers] = await Promise.all([
      readPriceBook(),
      catalog(),
      approvedPartners('supplier'),
    ])
    const made = await makePurchases(place, asker, id, body.lines, {
      projectName: scene.name,
      book,
      productSupplier: new Map(products.map((product) => [product.id, product.partnerId])),
      suppliers,
    })
    if (made === 'empty') return sceneApiJson(request, { error: made }, { status: 400 })
    if (made === 'full') return problem(made)
    return answer(request, place, asker, id, { held: made.held })
  }
  let result: string
  if (body.action === 'assign') {
    const supplier = body.supplier
      ? ((await approvedPartners('supplier')).find((p) => p.id === body.supplier) ?? null)
      : null
    if (body.supplier && !supplier) return problem('missing')
    result = await assignPurchase(place, asker, id, body.order, supplier)
  } else if (body.action === 'move')
    result = await moveShopPurchase(place, asker, id, body.order, body.to)
  else if (body.action === 'relink') result = await relinkPurchase(place, asker, id, body.order)
  else result = await discardPurchase(place, asker, id, body.order)
  return result === 'ok' ? answer(request, place, asker, id) : problem(result)
}
