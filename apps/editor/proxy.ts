import { type NextRequest, NextResponse } from 'next/server'
import { accountsEnabled, kindOf, readOnly, requestSession } from '@/lib/accounts'
import { editorLocale, LANG_COOKIE, LANG_HEADER, resolveLang } from '@/lib/kitchen-lang'
import { resolveAuthMode, sessionPrincipal } from '@/lib/self-host-auth'
import { PASCAL_LOCALE_HEADER } from '@/lib/ui-locale'

/**
 * Self-host gate. Pages redirect to `/login` (or `/setup` when nothing is
 * configured); API routes answer JSON. The scene API is left to its own guard,
 * which also accepts the agents' bearer token.
 */
const OPEN_PATHS = new Set([
  '/login',
  '/setup',
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
  // What we keep and on what terms is for anyone to read, before signing in.
  '/terms',
  '/privacy',
  // The public page about the product, and asking for a trial from it.
  '/welcome',
  '/api/trial',
  // A customer's page or the login page that breaks has nobody signed in to say so.
  '/api/diag/error',
])
// A customer with an AR code or a proposal is not signed in; the random token in the address is the key.
const OPEN_PREFIXES = [
  '/embed/',
  '/ar/',
  '/api/kitchen/ar/model/',
  '/p/',
  '/api/p/',
  // A supplier with a purchase order, the same way: the link is the key.
  '/po/',
  '/api/po/',
  '/api/market/files/',
]
const SELF_GUARDED_API_PREFIXES = ['/api/scenes', '/api/artifacts']

export function proxy(request: NextRequest) {
  const landing = showsLanding(request)
  const gated = landing ? null : gateRequest(request)
  if (gated) return gated

  const headers = new Headers(request.headers)
  const lang = resolveLang(
    request.nextUrl.searchParams.get('lang'),
    request.cookies.get(LANG_COOKIE)?.value,
    request.headers.get('accept-language'),
  )
  headers.set(LANG_HEADER, lang)
  headers.set(PASCAL_LOCALE_HEADER, editorLocale(lang))
  // The address stays `/`, so a link to the site shows what it is; signed in, it is the desk.
  if (landing)
    return NextResponse.rewrite(new URL(`/welcome${request.nextUrl.search}`, request.url), {
      request: { headers },
    })
  return NextResponse.next({ request: { headers } })
}

/** Someone with no account opening the site's address sees what it is, not a login form. */
export function showsLanding(request: Request): boolean {
  return (
    accountsEnabled() &&
    new URL(request.url).pathname === '/' &&
    LOOKING.has(request.method) &&
    !requestSession(request)
  )
}

/** With accounts on: everything needs a session, and each role reaches only its own pages. */
function gateAccounts(request: Request, url: URL): NextResponse | null {
  const { pathname } = url
  if (
    pathname === '/login' ||
    pathname === '/api/health' ||
    // Asking to join is for people who have no account yet; a supplier's pictures are for everyone.
    pathname === '/partners' ||
    pathname === '/api/market/apply' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    pathname === '/welcome' ||
    pathname === '/api/trial' ||
    pathname === '/api/diag/error' ||
    [
      '/join/',
      '/api/auth/',
      '/ar/',
      '/api/kitchen/ar/model/',
      '/p/',
      '/api/p/',
      '/po/',
      '/api/po/',
      '/api/market/files/',
    ].some((prefix) => pathname.startsWith(prefix))
  )
    return null
  const api = pathname.startsWith('/api/')
  const session = requestSession(request)
  if (!session) {
    if (api) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
    const login = new URL('/login', request.url)
    if (pathname !== '/') login.searchParams.set('next', `${pathname}${url.search}`)
    return NextResponse.redirect(login)
  }
  const inside = (...prefixes: string[]) =>
    prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  const { role } = session.user
  // A password someone else handed over opens one page: the one to choose one's own. Signing out
  // and changing the password are under /api/auth/, open above; saying what broke still works.
  if (session.user.mustChange && !inside('/password', '/api/diag')) {
    if (api) return NextResponse.json({ error: 'password_change_required' }, { status: 403 })
    const to = new URL('/password', request.url)
    if (pathname !== '/') to.searchParams.set('next', `${pathname}${url.search}`)
    return NextResponse.redirect(to)
  }
  // A crew or a supplier has its own desk and nothing of a shop's: no projects, prices or customers.
  if (kindOf(session.shop) !== 'shop') {
    if (inside('/partner', '/api/market/me', '/account', '/api/inbox', '/password')) return null
    if (api) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    return NextResponse.redirect(new URL('/partner', request.url))
  }
  if (inside('/partner', '/api/market/me')) {
    if (api) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    return NextResponse.redirect(new URL('/', request.url))
  }
  const allowed = inside('/admin', '/api/admin', '/api/market/admin')
    ? role === 'admin'
    : inside('/settings', '/setup', '/import', '/embed')
      ? false
      : role !== 'staff' || !inside('/prices', '/team', '/api/team')
  if (!allowed) {
    if (api) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    return NextResponse.redirect(new URL('/', request.url))
  }
  // A trial that is over leaves everything to look at and nothing to change. Saying what broke,
  // asking for more time and marking a thing read still have to work.
  if (readOnly(session) && !LOOKING.has(request.method) && !inside('/api/diag', '/api/inbox'))
    return NextResponse.json({ error: 'trial_ended' }, { status: 403 })
  return null
}

const LOOKING = new Set(['GET', 'HEAD', 'OPTIONS'])

export function gateRequest(request: Request): NextResponse | null {
  const url = new URL(request.url)
  const { pathname } = url
  if (accountsEnabled()) return gateAccounts(request, url)
  if (OPEN_PATHS.has(pathname) || OPEN_PREFIXES.some((prefix) => pathname.startsWith(prefix)))
    return null
  if (SELF_GUARDED_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return null

  const mode = resolveAuthMode(request)
  if (mode === 'open') return null

  const isApi = pathname.startsWith('/api/')
  if (mode === 'unconfigured') {
    if (isApi) {
      return NextResponse.json({ error: 'self_host_unconfigured' }, { status: 503 })
    }
    return NextResponse.redirect(new URL('/setup', request.url))
  }

  if (sessionPrincipal(request)) return null
  if (isApi) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const login = new URL('/login', request.url)
  if (pathname !== '/') login.searchParams.set('next', `${pathname}${url.search}`)
  return NextResponse.redirect(login)
}

export const config = {
  // Everything except Next's own assets and the files served from `public/`
  // and `app/favicon.ico`, listed by location. Exclude assets by where they
  // live, never by a file extension, since dynamic route segments accept dots.
  // Keep this in sync with the folders in `public/`.
  matcher: [
    '/((?!_next/|favicon\\.ico$|(?:decoders|fonts|icons|items|landing|material|ocr|oidn)/|[^/]+\\.svg$).*)',
  ],
}
