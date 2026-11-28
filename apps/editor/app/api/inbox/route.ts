import { z } from 'zod'
import { sameOrigin, smallJson } from '@/lib/account-http'
import { accountsEnabled, requestSession } from '@/lib/accounts'
import { type Reader, readInbox, seeInbox } from '@/lib/inbox'
import { guardSceneApiRequest, sceneApiJson } from '@/lib/scene-api-security'

export const dynamic = 'force-dynamic'

const Body = z.union([
  z.object({ keys: z.array(z.string().max(40)).min(1).max(100) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
])

/** Whose list it is. Every desk asks here: a shop's people, a supplier and a crew alike. */
function readerOf(request: Request): Reader | Response {
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  if (!accountsEnabled()) return { id: 'local', session: null }
  const session = requestSession(request)
  if (!session) return sceneApiJson(request, { error: 'unauthorized' }, { status: 401 })
  return { id: session.user.id, session }
}

/** How many things the other side did that this person has not opened, and which. */
export async function GET(request: Request) {
  const reader = readerOf(request)
  if (reader instanceof Response) return reader
  return sceneApiJson(request, await readInbox(reader))
}

/** Opened: these (or all) are seen now. Keys that are not this person's own change nothing. */
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return sceneApiJson(request, { error: 'origin_not_allowed' }, { status: 403 })
  const reader = readerOf(request)
  if (reader instanceof Response) return reader
  const body = Body.safeParse(await smallJson(request, 8_000))
  if (!body.success) return sceneApiJson(request, { error: 'invalid_request' }, { status: 400 })
  return sceneApiJson(request, await seeInbox(reader, 'all' in body.data ? 'all' : body.data.keys))
}
