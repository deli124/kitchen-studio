import type { NextRequest } from 'next/server'
import { sameOrigin, smallJson } from '@/lib/account-http'
import { accountsEnabled, kindOf, requestSession } from '@/lib/accounts'
import { PickChangeSchema } from '@/lib/item-picks'
import { allowPicks, changePicks, picksFile, readPicks } from '@/lib/item-picks-store'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'

/**
 * The asking person's own picks file. Only from this site's own pages, only signed in, only a shop's
 * people (a crew or a supplier has no item library), and never anybody else's file.
 */
function whose(request: NextRequest): { file: string } | Response {
  if (!sameOrigin(request))
    return sceneApiJson(request, { error: 'origin_not_allowed' }, { status: 403 })
  const guard = guardSceneApiRequest(request, { skipRateLimit: true })
  if (guard) return guard
  const session = accountsEnabled() ? requestSession(request) : null
  if (session && kindOf(session.shop) !== 'shop')
    return sceneApiJson(request, { error: 'forbidden' }, { status: 403 })
  const file = picksFile(session)
  if (!file) return sceneApiJson(request, { error: 'unauthorized' }, { status: 401 })
  if (!allowPicks(file)) return sceneApiJson(request, { error: 'rate_limited' }, { status: 429 })
  return { file }
}

export async function GET(request: NextRequest) {
  const own = whose(request)
  if (own instanceof Response) return own
  return sceneApiJson(request, await readPicks(own.file))
}

/** `{ favorite, on }` stars or unstars a piece; `{ used }` puts it first among the recent ones. */
export async function POST(request: NextRequest) {
  const own = whose(request)
  if (own instanceof Response) return own
  const parsed = PickChangeSchema.safeParse(await smallJson(request, 1024))
  if (!parsed.success) return sceneApiJson(request, { error: 'invalid' }, { status: 400 })
  return sceneApiJson(request, await changePicks(own.file, parsed.data))
}
