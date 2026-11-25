import type { NextRequest } from 'next/server'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { AssetInput, deleteAsset, ownCatalog, saveAsset } from '@/lib/shop-assets'

export const dynamic = 'force-dynamic'

/** The shop's own tiles, boards and models. The proxy lets in only whoever may use the shop. */
export async function GET(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(
    request,
    { products: await ownCatalog() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

/** `{ id?, ...what it is }`: a new thing, or new words and sizes for one already there. */
export async function POST(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const body = (await request.json().catch(() => null)) as { id?: unknown } | null
  const parsed = AssetInput.safeParse(body)
  const id = typeof body?.id === 'string' ? body.id : null
  if (!parsed.success) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  const saved = await saveAsset(parsed.data, id)
  if (typeof saved === 'string')
    return sceneApiJson(request, { error: saved }, { status: saved === 'missing' ? 404 : 409 })
  return sceneApiJson(request, { id: saved.id })
}

export async function DELETE(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const id = new URL(request.url).searchParams.get('id') ?? ''
  return (await deleteAsset(id))
    ? sceneApiJson(request, { ok: true })
    : sceneApiJson(request, { error: 'missing' }, { status: 404 })
}
