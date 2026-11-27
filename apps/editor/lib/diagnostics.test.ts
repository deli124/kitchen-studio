import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  browserOf,
  cleanPath,
  dayOf,
  MAX_ERRORS,
  recentErrors,
  recentSteps,
  recordError,
  recordStep,
  shortMessage,
  shortStack,
} from './diagnostics'

let dir: string
const before = { data: process.env.PASCAL_DATA_DIR, accounts: process.env.KS_ACCOUNTS }
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ks-diag-'))
  process.env.PASCAL_DATA_DIR = dir
  delete process.env.KS_ACCOUNTS
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  if (before.data === undefined) delete process.env.PASCAL_DATA_DIR
  else process.env.PASCAL_DATA_DIR = before.data
  if (before.accounts !== undefined) process.env.KS_ACCOUNTS = before.accounts
})

test('a page is kept without its query and without the key of a link', () => {
  expect(cleanPath('/project/abc123def456?tab=quote#x')).toEqual({
    page: '/project/abc123def456',
    token: null,
  })
  expect(cleanPath('/p/AbCdEfGhIjKlMnOpQrStU1?x=1')).toEqual({
    page: '/p/…',
    token: 'AbCdEfGhIjKlMnOpQrStU1',
  })
  expect(cleanPath('/join/abc').page).toBe('/join/…')
  // A supplier's link, even one that happens to look like a word.
  expect(cleanPath('/po/abcdefghijklmnopqrstuv').page).toBe('/po/…')
  expect(cleanPath('/ar/xyz').page).toBe('/ar/…')
  expect(cleanPath('/x/aB3dEfGhIjKlMnOpQrStUvWxYz').page).toBe('/x/…')
  expect(cleanPath('https://other.site/quote/abc').page).toBe('/quote/abc')
})

test('an error message loses addresses, phone numbers and keys', () => {
  const message = shortMessage(
    'Failed for ivan@mail.kz, +7 701 234 56 78, at /api/p/AbCdEfGhIjKlMnOpQrStU1/0 in useLiveQuoteProviderInternal',
  )
  expect(message).not.toMatch(/ivan|701|AbCdEf/)
  expect(message).toContain('useLiveQuoteProviderInternal')
  expect(shortMessage('x'.repeat(2000))).toHaveLength(300)
  const stack = shortStack(
    Array.from(
      { length: 20 },
      (_, i) => `    at f${i} (http://127.0.0.1:3002/_next/a.js:1:${i})`,
    ).join('\n'),
  )
  expect(stack.split('\n')).toHaveLength(8)
  expect(stack).not.toContain('127.0.0.1')
})

test('a browser is named, not described', () => {
  expect(
    browserOf(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    ),
  ).toBe('Chrome 131 · Windows')
  expect(
    browserOf(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    ),
  ).toBe('Safari 17 · iOS')
  expect(
    browserOf(
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 YaBrowser/24.10 Mobile Safari/537.36',
    ),
  ).toBe('Yandex 24 · Android')
  expect(browserOf('')).toBe('? · ?')
})

test('only the latest errors are kept', async () => {
  for (let i = 0; i < MAX_ERRORS + 15; i++)
    await recordError(dir, {
      at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
      kind: 'error',
      page: '/',
      browser: 'Chrome 131 · macOS',
      message: `n${i}`,
      stack: '',
    })
  const kept = JSON.parse(readFileSync(join(dir, 'diagnostics', 'errors.json'), 'utf8'))
  expect(kept).toHaveLength(MAX_ERRORS)
  expect(kept[0].message).toBe('n15')
  const recent = await recentErrors(5)
  expect(recent.map((e) => e.message)).toEqual(['n214', 'n213', 'n212', 'n211', 'n210'])
})

test('steps are counted per day, at the same time from two places', async () => {
  const now = Date.UTC(2026, 10, 27, 12)
  await Promise.all([
    recordStep(dir, 'project', now),
    recordStep(dir, 'project', now),
    recordStep(dir, 'sent', now),
    recordStep(dir, 'plan', now - 3 * 24 * 60 * 60 * 1000),
    recordStep(dir, 'plan', now - 20 * 24 * 60 * 60 * 1000),
  ])
  const rows = await recentSteps(14, now)
  expect(rows).toEqual([
    { day: dayOf(now), shop: '', project: 2, plan: 0, proposal: 0, sent: 1 },
    {
      day: dayOf(now - 3 * 24 * 60 * 60 * 1000),
      shop: '',
      project: 0,
      plan: 1,
      proposal: 0,
      sent: 0,
    },
  ])
})
