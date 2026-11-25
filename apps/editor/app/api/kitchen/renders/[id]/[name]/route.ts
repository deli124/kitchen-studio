import type { NextRequest } from 'next/server'
import { imageKind, imageResponse } from '@/lib/image-kind'
import { PROJECT_ID } from '@/lib/kitchen-store'
import { deleteRender, readRender } from '@/lib/render-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'
type RouteParams = { params: Promise<{ id: string; name: string }> }

export async function GET(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, name } = await params
  const bytes = PROJECT_ID.test(id) ? await readRender(id, name) : null
  const kind = bytes && imageKind(bytes)
  return bytes && kind
    ? imageResponse(bytes, kind)
    : sceneApiJson(request, { error: 'not_found' }, { status: 404 })
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const { id, name } = await params
  if (!PROJECT_ID.test(id)) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  return sceneApiJson(request, { renders: await deleteRender(id, name) })
}
