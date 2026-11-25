import { PriceBookSchema } from '@kitchen/quote/price-book'
import type { NextRequest } from 'next/server'
import { audit } from '@/lib/audit'
import { visiblePriceBook, writePriceBook } from '@/lib/kitchen-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { isOwner } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, await visiblePriceBook())
}

export async function PUT(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  if (!(await isOwner())) return sceneApiJson(request, { error: 'forbidden' }, { status: 403 })
  const parsed = PriceBookSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success)
    return sceneApiJson(
      request,
      { error: 'invalid_prices', details: parsed.error.issues },
      { status: 400 },
    )
  await writePriceBook(parsed.data)
  await audit('prices')
  return sceneApiJson(request, parsed.data)
}
