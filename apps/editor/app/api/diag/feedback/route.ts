import { NextResponse } from 'next/server'
import { allowFeedback, sameOrigin, smallJson } from '@/lib/account-http'
import { accountsEnabled, kindOf, requestSession } from '@/lib/accounts'
import { cleanPath, FeedbackSchema, recordFeedback, sessionDir } from '@/lib/diagnostics'

export const dynamic = 'force-dynamic'

/** A sentence from someone in a shop to the platform administrator. */
export async function POST(request: Request) {
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const session = accountsEnabled() ? requestSession(request) : null
  if (accountsEnabled() && !session)
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (session && kindOf(session.shop) !== 'shop')
    return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  const parsed = FeedbackSchema.safeParse(await smallJson(request, 8 * 1024))
  if (!parsed.success) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  if (!allowFeedback(request, session?.user.id ?? 'local'))
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  await recordFeedback(sessionDir(session)!, {
    at: new Date().toISOString(),
    who: session?.user.name ?? '',
    text: parsed.data.text,
    page: parsed.data.path ? cleanPath(parsed.data.path).page : '',
  })
  return new NextResponse(null, { status: 204 })
}
