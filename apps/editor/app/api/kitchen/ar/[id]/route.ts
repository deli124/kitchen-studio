import type { NextRequest } from 'next/server'
import { arTokenFor, deleteArModel, isGlb, MAX_MODEL_BYTES, saveArModel } from '@/lib/ar-store'
import { PROJECT_ID } from '@/lib/kitchen-store'
import { resolvePublicUrl } from '@/lib/public-url'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'
import { getSceneOperations } from '@/lib/scene-store-server'

export const dynamic = 'force-dynamic'
type RouteParams = { params: Promise<{ id: string }> }

const link = (request: NextRequest, token: string) => `${resolvePublicUrl(request)}/ar/${token}`

export async function GET(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const token = await arTokenFor((await params).id)
  return sceneApiJson(request, { url: token ? link(request, token) : null })
}

export async function POST(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  if (Number(request.headers.get('content-length')) > MAX_MODEL_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const operations = await getSceneOperations()
  if (!(await operations.loadStoredScene(id)))
    return sceneApiJson(request, { error: 'not_found' }, { status: 404 })
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > MAX_MODEL_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  if (!isGlb(bytes)) return sceneApiJson(request, { error: 'not_a_model' }, { status: 400 })
  return sceneApiJson(request, { url: link(request, await saveArModel(id, bytes)) })
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  await deleteArModel((await params).id)
  return sceneApiJson(request, { url: null })
}
