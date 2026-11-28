import { NextResponse } from 'next/server'
import { accountCookie, allowAccountAttempt, sameOrigin } from '@/lib/account-http'
import { acceptInvite, accountsEnabled, issueSession } from '@/lib/accounts'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  if (!accountsEnabled()) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const body = (await request.json().catch(() => null)) as {
    token?: unknown
    name?: unknown
    password?: unknown
  } | null
  if (typeof body?.token !== 'string' || typeof body.password !== 'string')
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  // Counted per link and per place. One key for every link let eight tries an hour, anyone's,
  // stop every new shop on the site from setting its password.
  if (!allowAccountAttempt(request, `join:${body.token.slice(0, 64)}`))
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const result = acceptInvite(
    body.token,
    typeof body.name === 'string' ? body.name : '',
    body.password,
  )
  if (typeof result === 'string') return NextResponse.json({ error: result }, { status: 400 })
  const response = new NextResponse(null, { status: 204 })
  response.headers.set('Set-Cookie', accountCookie(request, issueSession(result)))
  return response
}
