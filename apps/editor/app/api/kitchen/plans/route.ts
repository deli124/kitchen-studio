import type { NextRequest } from 'next/server'
import { accountsEnabled, requestSession } from '@/lib/accounts'
import { countStep } from '@/lib/diagnostics'
import { MAX_PLAN_BYTES, savePlan } from '@/lib/plan-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  if (Number(request.headers.get('content-length')) > MAX_PLAN_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const bytes = new Uint8Array(await request.arrayBuffer())
  if (bytes.byteLength > MAX_PLAN_BYTES)
    return sceneApiJson(request, { error: 'too_large' }, { status: 413 })
  const result = await savePlan(bytes)
  if (!('error' in result))
    await countStep(accountsEnabled() ? requestSession(request) : null, 'plan')
  return 'error' in result
    ? sceneApiJson(request, result, { status: result.error === 'full' ? 409 : 400 })
    : sceneApiJson(request, { url: `/api/kitchen/plans/${result.name}` })
}
