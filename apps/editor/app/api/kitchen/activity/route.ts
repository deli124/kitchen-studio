import type { NextRequest } from 'next/server'
import { shopActivity } from '@/lib/activity'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  return sceneApiJson(request, { events: await shopActivity() })
}
