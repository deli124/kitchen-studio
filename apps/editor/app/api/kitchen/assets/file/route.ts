import type { NextRequest } from 'next/server'
import { MAX_MODEL_BYTES, MAX_PHOTO_BYTES } from '@/lib/market'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { saveAssetFile } from '@/lib/shop-assets'

export const dynamic = 'force-dynamic'

/** `?asset=…&what=photo|model` with the file as the body. */
export async function POST(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const url = new URL(request.url)
  const what = url.searchParams.get('what')
  if (what !== 'photo' && what !== 'model')
    return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const limit = what === 'photo' ? MAX_PHOTO_BYTES : MAX_MODEL_BYTES
  if (Number(request.headers.get('content-length')) > limit)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const bytes = new Uint8Array(await request.arrayBuffer())
  const saved = await saveAssetFile(url.searchParams.get('asset') ?? '', what, bytes)
  if (typeof saved === 'string')
    return sceneApiJson(
      request,
      { error: saved },
      { status: saved === 'missing' ? 404 : saved === 'too_large' ? 413 : 400 },
    )
  return sceneApiJson(request, { ok: true })
}
