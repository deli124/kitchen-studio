import { NextResponse } from 'next/server'
import { accountCookie, sameOrigin } from '@/lib/account-http'
import { accountsEnabled, endAllSessions, requestSession } from '@/lib/accounts'

export const dynamic = 'force-dynamic'

export function POST(request: Request) {
  if (!accountsEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const session = requestSession(request)
  if (session) endAllSessions(session.user.id)
  const response = new NextResponse(null, { status: 204 })
  response.headers.set('Set-Cookie', accountCookie(request, null))
  return response
}
