import type { NextRequest } from 'next/server'
import { imageKind, imageResponse } from '@/lib/image-kind'
import { readPlan } from '@/lib/plan-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest, { params }: { params: Promise<{ name: string }> }) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const bytes = await readPlan((await params).name)
  const kind = bytes && imageKind(bytes)
  return bytes && kind
    ? imageResponse(bytes, kind)
    : sceneApiJson(request, { error: 'not_found' }, { status: 404 })
}
