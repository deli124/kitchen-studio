import { afterEach, expect, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'
import { issueSession, SESSION_COOKIE } from './lib/self-host-auth'
import { resolveUiLocale } from './lib/ui-locale'
import { config, gateRequest, showsLanding } from './proxy'

const OLD_ENV = { ...process.env }

afterEach(() => {
  for (const key of ['PASCAL_ADMIN_PASSWORD', 'PASCAL_AUTH'] as const) {
    if (OLD_ENV[key] === undefined) delete process.env[key]
    else process.env[key] = OLD_ENV[key]
  }
})

const request = (path: string, headers: Record<string, string> = {}) =>
  new Request(`https://pascal.example${path}`, { headers: { host: 'pascal.example', ...headers } })

test('an unconfigured network host sends pages to setup and APIs to 503', async () => {
  delete process.env.PASCAL_ADMIN_PASSWORD
  delete process.env.PASCAL_AUTH

  const page = gateRequest(request('/'))
  expect(page?.status).toBe(307)
  expect(page?.headers.get('location')).toBe('https://pascal.example/setup')

  const api = gateRequest(request('/api/plugins/mint/session'))
  expect(api?.status).toBe(503)
  expect(await api?.json()).toEqual({ error: 'self_host_unconfigured' })
})

test('a password gates pages behind login and keeps the requested path', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'

  const response = gateRequest(request('/project/abc?tab=build&lang=fr'))
  expect(response?.status).toBe(307)
  expect(response?.headers.get('location')).toBe(
    'https://pascal.example/login?next=%2Fproject%2Fabc%3Ftab%3Dbuild%26lang%3Dfr',
  )
  expect(gateRequest(request('/api/plugins/mint/session'))?.status).toBe(401)
})

test('the home page sends a signed-out visitor to login without a next param', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  const response = gateRequest(request('/'))
  expect(response?.status).toBe(307)
  expect(response?.headers.get('location')).toBe('https://pascal.example/login')
})

test('a valid session passes', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  const cookie = `${SESSION_COOKIE}=${issueSession()}`
  expect(gateRequest(request('/', { cookie }))).toBeNull()
  expect(gateRequest(request('/settings', { cookie }))).toBeNull()
  expect(gateRequest(request('/api/plugins/mint/session', { cookie }))).toBeNull()
})

test('public embed pages pass on a password-gated host without a session', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  expect(gateRequest(request('/embed/abc'))).toBeNull()
  expect(gateRequest(request('/embed-other/abc'))?.status).toBe(307)
})

test('the terms, the privacy note and error reports need nobody signed in', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  for (const path of ['/terms', '/privacy', '/api/diag/error'])
    expect([path, gateRequest(request(path))]).toEqual([path, null])
  for (const path of ['/api/diag/feedback', '/api/diag/step', '/terms/x'])
    expect([path, gateRequest(request(path))?.status]).not.toEqual([path, undefined])
})

test('with accounts, a signed-out visitor at / gets the public page; anything else still asks to sign in', () => {
  process.env.KS_ACCOUNTS = '1'
  try {
    expect(showsLanding(request('/'))).toBe(true)
    expect(showsLanding(request('/?lang=kk'))).toBe(true)
    expect(showsLanding(new Request('https://pascal.example/', { method: 'POST' }))).toBe(false)
    expect(showsLanding(request('/projects'))).toBe(false)
    for (const path of ['/welcome', '/api/trial', '/partners', '/terms'])
      expect([path, gateRequest(request(path))]).toEqual([path, null])
    expect(gateRequest(request('/api/admin/trials'))?.status).toBe(401)
    expect(gateRequest(request('/projects'))?.status).toBe(307)
  } finally {
    delete process.env.KS_ACCOUNTS
  }
  expect(showsLanding(request('/'))).toBe(false)
})

test('the public page and asking for a trial need nobody signed in on a password host too', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  for (const path of ['/welcome', '/api/trial'])
    expect([path, gateRequest(request(path))]).toEqual([path, null])
  expect(gateRequest(request('/api/admin/trials'))?.status).toBe(401)
})

test('a supplier opens a purchase order by its link; the shop’s own copy needs a session', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  for (const path of ['/po/AbCdEfGhIjKlMnOpQrStU1', '/api/po/AbCdEfGhIjKlMnOpQrStU1'])
    expect([path, gateRequest(request(path))]).toEqual([path, null])
  for (const path of ['/purchase/abc/AbCdEfGhIjKl', '/api/kitchen/purchases/abc', '/pox/abc'])
    expect([path, gateRequest(request(path))?.status]).not.toEqual([path, undefined])
})

test('login, setup, health and the scene API are never gated here', () => {
  delete process.env.PASCAL_ADMIN_PASSWORD
  for (const path of ['/login', '/setup', '/api/health', '/api/scenes', '/api/artifacts/abc']) {
    expect(gateRequest(request(path))).toBeNull()
  }
})

test('the proxy runs on every page and API path, including dotted and locale-prefixed ones', () => {
  process.env.PASCAL_ADMIN_PASSWORD = 'secret'
  for (const path of [
    '/',
    '/project/abc',
    '/project/a.json',
    '/project/abc.d.e',
    '/api/x.json',
    '/api/plugins/mint/session',
    '/api/plugins/mint/api/x.json',
    '/fr/admin',
    '/en/api/x',
    '/en/project/a.json',
    '/fr/items/x.glb',
    '/settings',
  ]) {
    expect([path, unstable_doesMiddlewareMatch({ config, url: path })]).toEqual([path, true])
    expect([path, gateRequest(request(path))?.status]).not.toEqual([path, undefined])
  }
})

test('Next and public/ static assets skip the proxy', () => {
  for (const path of [
    '/_next/static/chunks/main.js',
    '/_next/static/media/font.woff2',
    '/_next/image?url=%2Fpascal.svg&w=64&q=75',
    '/favicon.ico',
    '/pascal-logo-shape.svg',
    '/decoders/draco/draco_decoder.wasm',
    '/fonts/PlusJakartaSans-SemiBold.ttf',
    '/icons/column.webp',
    '/items/cc0/sofa_02/model.glb',
    '/material/cc0/marble_white/color.webp',
    '/oidn/rt_hdr_alb_nrm.tza',
    '/landing/editor.jpg',
  ]) {
    expect([path, unstable_doesMiddlewareMatch({ config, url: path })]).toEqual([path, false])
  }
})

test('the proxy exclusion list stays aligned with public/ and app/ folders', () => {
  const topLevelFolders = (relativePath: string) =>
    readdirSync(new URL(relativePath, import.meta.url), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  const publicFolders = topLevelFolders('./public/')
  const appFolders = topLevelFolders('./app/')

  for (const folder of publicFolders) {
    const path = `/${folder}/__proxy-drift-check__`
    expect([folder, unstable_doesMiddlewareMatch({ config, url: path })]).toEqual([folder, false])
  }
  for (const folder of appFolders.filter((folder) => !publicFolders.includes(folder))) {
    const path = `/${folder}/__proxy-drift-check__`
    expect([folder, unstable_doesMiddlewareMatch({ config, url: path })]).toEqual([folder, true])
  }
})

test('loopback and an upstream proxy are open', () => {
  delete process.env.PASCAL_ADMIN_PASSWORD
  const loopback = new Request('http://localhost:3002/', {
    headers: { host: 'localhost:3002' },
  })
  expect(gateRequest(loopback)).toBeNull()
  process.env.PASCAL_AUTH = 'proxy'
  expect(gateRequest(request('/'))).toBeNull()
})

test('UI locale canonicalization is deterministic for server rendering', () => {
  expect(resolveUiLocale('fr')).toBe('fr')
  expect(resolveUiLocale('zh-hans-cn')).toBe('zh-Hans-CN')
  expect(resolveUiLocale('')).toBe('en')
  expect(resolveUiLocale('not_a_locale')).toBe('en')
})
