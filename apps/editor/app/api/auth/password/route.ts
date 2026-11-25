import { NextResponse } from 'next/server'
import { accountCookie, allowAccountAttempt, sameOrigin } from '@/lib/account-http'
import { accountsEnabled, changePassword, issueSession, requestSession } from '@/lib/accounts'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!accountsEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const session = requestSession(request)
  if (!session) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  if (!allowAccountAttempt(request, `password:${session.user.id}`))
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const body = (await request.json().catch(() => null)) as {
    current?: unknown
    next?: unknown
  } | null
  if (typeof body?.current !== 'string' || typeof body.next !== 'string')
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  const result = changePassword(session.user.id, body.current.slice(0, 200), body.next)
  if (typeof result === 'string') return NextResponse.json({ error: result }, { status: 400 })
  // Every other place is signed out; this one stays.
  const response = new NextResponse(null, { status: 204 })
  response.headers.set('Set-Cookie', accountCookie(request, issueSession(result)))
  return response
}
