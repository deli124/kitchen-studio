import { NextResponse } from 'next/server'
import { accountCookie, allowAccountAttempt, sameOrigin } from '@/lib/account-http'
import { accountsEnabled, issueSession as issueAccountSession, signIn } from '@/lib/accounts'
import { auditFor } from '@/lib/audit'
import {
  allowLoginAttempt,
  issueSession,
  resolveAuthMode,
  SESSION_TTL_SECONDS,
  sessionCookie,
  verifyPassword,
} from '@/lib/self-host-auth'

export const dynamic = 'force-dynamic'

async function accountLogin(request: Request): Promise<NextResponse> {
  if (!sameOrigin(request))
    return NextResponse.json({ error: 'origin_not_allowed' }, { status: 403 })
  const body = (await request.json().catch(() => null)) as {
    email?: unknown
    password?: unknown
  } | null
  const email = typeof body?.email === 'string' ? body.email.slice(0, 200) : ''
  const password = typeof body?.password === 'string' ? body.password.slice(0, 200) : ''
  if (!email || !password) return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  if (!allowAccountAttempt(request, email))
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  const user = signIn(email, password)
  if (!user) return NextResponse.json({ error: 'invalid_password' }, { status: 401 })
  if (user.shopId) await auditFor(user.shopId, user.name, 'login')
  const response = new NextResponse(null, { status: 204 })
  response.headers.set('Set-Cookie', accountCookie(request, issueAccountSession(user)))
  return response
}

export async function POST(request: Request) {
  if (accountsEnabled()) return accountLogin(request)
  if (resolveAuthMode(request) !== 'password') {
    return NextResponse.json({ error: 'password_not_configured' }, { status: 404 })
  }
  if (!allowLoginAttempt(request)) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
  }
  let password: unknown
  try {
    password = ((await request.json()) as { password?: unknown }).password
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 })
  }
  if (typeof password !== 'string' || !verifyPassword(password)) {
    return NextResponse.json({ error: 'invalid_password' }, { status: 401 })
  }
  const response = new NextResponse(null, { status: 204 })
  response.headers.set('Set-Cookie', sessionCookie(request, issueSession(), SESSION_TTL_SECONDS))
  return response
}
