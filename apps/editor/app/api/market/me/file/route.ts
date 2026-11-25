import { NextResponse } from 'next/server'
import { sameOrigin } from '@/lib/account-http'
import { aiServer, to3d } from '@/lib/ai-server'
import {
  MAX_MODEL_BYTES,
  MAX_PHOTO_BYTES,
  productsOf,
  readOwnProductFile,
  saveProductFile,
} from '@/lib/market'
import { partnerOfRequest } from '@/lib/partner-session'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

const answer = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Whether a photo can be turned into a model here, so the page offers only what will work. */
export async function GET(request: Request) {
  const who = await partnerOfRequest(request)
  if ('error' in who) return answer({ error: who.error }, who.status)
  return answer({ ai: aiServer() !== null })
}

/**
 * `?product=…&what=photo|model` with the file as the body, or `what=ai` with no body: the product's
 * photo is sent to the GPU server and what comes back is kept as its model.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request)) return answer({ error: 'origin_not_allowed' }, 403)
  const who = await partnerOfRequest(request)
  if ('error' in who) return answer({ error: who.error }, who.status)
  const { partner } = who
  if (partner.kind !== 'supplier') return answer({ error: 'forbidden' }, 403)
  const url = new URL(request.url)
  const productId = url.searchParams.get('product') ?? ''
  const what = url.searchParams.get('what')
  const by = url.searchParams.get('by') === 'box' ? 'box' : null

  if (what === 'ai') {
    const server = aiServer()
    if (!server) return answer({ error: 'ai_not_configured' }, 503)
    const product = (await productsOf(partner.id)).find((p) => p.id === productId)
    const photo = product?.photo ? await readOwnProductFile(partner.id, product.photo) : null
    if (!product || !photo) return answer({ error: 'no_photo' }, 409)
    try {
      const glb = await to3d(server, photo)
      const saved = await saveProductFile(partner.id, productId, 'model', glb, 'ai')
      return typeof saved === 'string' ? answer({ error: saved }, 400) : answer({ ok: true })
    } catch (error) {
      console.error('[market ai]', error instanceof Error ? error.message : error)
      return answer({ error: 'ai_failed' }, 502)
    }
  }

  if (what !== 'photo' && what !== 'model') return answer({ error: 'invalid_request' }, 400)
  const limit = what === 'photo' ? MAX_PHOTO_BYTES : MAX_MODEL_BYTES
  if (Number(request.headers.get('content-length')) > limit)
    return answer({ error: 'too_large' }, 413)
  const bytes = new Uint8Array(await request.arrayBuffer())
  const saved = await saveProductFile(
    partner.id,
    productId,
    what,
    bytes,
    what === 'model' ? by : null,
  )
  if (typeof saved === 'string')
    return answer({ error: saved }, saved === 'missing' ? 404 : saved === 'too_large' ? 413 : 400)
  return answer({ ok: true })
}
