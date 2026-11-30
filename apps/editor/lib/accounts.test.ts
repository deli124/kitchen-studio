import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  acceptInvite,
  addMember,
  changeAccounts,
  changeMember,
  changePassword,
  createInvite,
  createShop,
  endAllSessions,
  extendTrial,
  findInvite,
  freeAutomaticTrials,
  INVITE_MS,
  issueSession,
  limitShop,
  normalizeLogin,
  passwordProblem,
  readAccounts,
  readOnly,
  readSession,
  resetMember,
  SESSION_SECONDS,
  setAdminPassword,
  setShopSuspended,
  shopDataDir,
  signIn,
  TRIAL_DAYS,
  trialEnded,
  type User,
  unlimitShop,
} from './accounts'

let dir: string
const before = process.env.PASCAL_DATA_DIR
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ks-accounts-'))
  process.env.PASCAL_DATA_DIR = dir
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  if (before === undefined) delete process.env.PASCAL_DATA_DIR
  else process.env.PASCAL_DATA_DIR = before
})

const PASSWORD = 'correct horse 7'
function join_(shopId: string, email: string, role: 'owner' | 'staff' = 'owner'): User {
  const user = acceptInvite(createInvite({ shopId, role, userId: null, email }), 'Name', PASSWORD)
  if (typeof user === 'string') throw new Error(user)
  return user
}

describe('joining and signing in', () => {
  test('an invite makes one account, once, and only before it expires', () => {
    const shop = createShop('A')
    const token = createInvite({ shopId: shop.id, role: 'owner', userId: null, email: 'a@x.kz' })
    expect(findInvite(token, Date.now() + INVITE_MS + 1)).toBeNull()
    expect(acceptInvite(token, 'A', 'short')).toBe('short')
    expect(typeof acceptInvite(token, 'A', PASSWORD)).toBe('object')
    expect(acceptInvite(token, 'A', PASSWORD)).toBe('expired')
    expect(readAccounts().users).toHaveLength(1)
  })

  test('links and passwords are stored only as hashes, in a file only its owner can read', () => {
    const shop = createShop('A')
    const token = createInvite({ shopId: shop.id, role: 'owner', userId: null, email: 'a@x.kz' })
    acceptInvite(
      createInvite({ shopId: shop.id, role: 'staff', userId: null, email: 'b@x.kz' }),
      'B',
      PASSWORD,
    )
    const text = JSON.stringify(readAccounts())
    expect(text).not.toContain(token)
    expect(text).not.toContain(PASSWORD)
    expect(statSync(join(dir, 'accounts.json')).mode & 0o077).toBe(0)
  })

  test('the right password signs in; the wrong one, a stranger and a disabled user do not', () => {
    const shop = createShop('A')
    join_(shop.id, 'a@x.kz')
    const staff = join_(shop.id, 'b@x.kz', 'staff')
    expect(signIn(' A@X.kz ', PASSWORD)?.email).toBe('a@x.kz')
    expect(signIn('a@x.kz', 'correct horse 8')).toBeNull()
    expect(signIn('nobody@x.kz', PASSWORD)).toBeNull()
    changeMember(shop.id, staff.id, { disabled: true })
    expect(signIn('b@x.kz', PASSWORD)).toBeNull()
    setShopSuspended(shop.id, true)
    expect(signIn('a@x.kz', PASSWORD)).toBeNull()
  })

  test('an administrator from before shops were given gets one by signing in', () => {
    setAdminPassword('boss', 'abc123')
    changeAccounts((accounts) => {
      accounts.shops = []
      accounts.users[0]!.shopId = null
    })
    expect(readSession(issueSession(readAccounts().users[0]!))).toBeNull()
    expect(signIn('boss', 'abc123')).not.toBeNull()
    expect(readSession(issueSession(readAccounts().users[0]!))?.shop.name).toBe('boss')
  })

  test('an administrator made on the server signs in with a short name', () => {
    expect(setAdminPassword('boss', 'abc123')?.role).toBe('admin')
    expect(readAccounts().shops.map((x) => x.id)).toEqual([readAccounts().users[0]!.shopId!])
    expect(signIn(' BOSS ', 'abc123')?.email).toBe('boss')
    expect(signIn('boss', 'abc124')).toBeNull()
    const old = readSession(issueSession(signIn('boss', 'abc123')!))!
    const before = issueSession(old.user)
    expect(setAdminPassword('boss', 'other-password')?.version).toBe(old.user.version + 1)
    expect(readSession(before)).toBeNull()
    expect(signIn('boss', 'abc123')).toBeNull()
    expect(() => setAdminPassword('boss', '12345')).toThrow()
    // It can neither take over a shop's person nor loosen what people choose in the browser.
    const shop = createShop('S')
    join_(shop.id, 'owner@x.kz')
    expect(setAdminPassword('owner@x.kz', 'abc123')).toBeNull()
    expect(signIn('owner@x.kz', PASSWORD)).not.toBeNull()
    expect(changePassword(signIn('boss', 'other-password')!.id, 'other-password', '208108')).toBe(
      'short',
    )
    for (const bad of ['', 'ab', '../x', 'a b', '@x', 'админ', '-abc'])
      expect(normalizeLogin(bad)).toBeNull()
  })

  test('weak passwords are refused', () => {
    expect(passwordProblem('123456789', 'a@x.kz')).toBe('short')
    expect(passwordProblem('1234567890', 'a@x.kz')).toBe('guessable')
    expect(passwordProblem('aaaaaaaaaaaa', 'a@x.kz')).toBe('guessable')
    expect(passwordProblem('aidos-kitchen', 'aidos@x.kz')).toBe('guessable')
    expect(passwordProblem('x'.repeat(201), 'a@x.kz')).toBe('long')
    expect(passwordProblem(PASSWORD, 'a@x.kz')).toBeNull()
  })
})

describe('sessions', () => {
  test('a cookie names one user and cannot be forged, stretched or reused after a change', () => {
    const shop = createShop('A')
    const user = join_(shop.id, 'a@x.kz')
    const cookie = issueSession(user)
    expect(readSession(cookie)?.shop?.id).toBe(shop.id)
    expect(readSession(cookie, Date.now() + (SESSION_SECONDS + 60) * 1000)).toBeNull()
    const [body, signature] = cookie.split('.')
    const forged = Buffer.from(JSON.stringify({ u: user.id, v: 1, e: 9999999999 })).toString(
      'base64url',
    )
    for (const bad of [
      undefined,
      '',
      'x',
      `${body}.`,
      `${forged}.${signature}`,
      `${cookie}.x`,
      `${body}.${signature}x`,
      'a'.repeat(900),
    ])
      expect(readSession(bad)).toBeNull()
    endAllSessions(user.id)
    expect(readSession(cookie)).toBeNull()
  })

  test('changing the password, disabling, removing or suspending ends what is open', () => {
    const shop = createShop('A')
    join_(shop.id, 'boss@x.kz')
    for (const end of [
      (u: User) => changePassword(u.id, PASSWORD, 'another horse 9'),
      (u: User) => changeMember(shop.id, u.id, { disabled: true }),
      (u: User) => changeMember(shop.id, u.id, { role: 'owner' }),
      (u: User) => changeMember(shop.id, u.id, { remove: true }),
      () => setShopSuspended(shop.id, true),
    ]) {
      const user = join_(shop.id, `s${Math.random()}@x.kz`, 'staff')
      const cookie = issueSession(user)
      expect(readSession(cookie)).not.toBeNull()
      end(user)
      expect(readSession(cookie)).toBeNull()
    }
  })

  test('a reset link sets a new password and signs the old sessions out', () => {
    const shop = createShop('A')
    const user = join_(shop.id, 'a@x.kz')
    const cookie = issueSession(user)
    const token = createInvite({
      shopId: shop.id,
      role: 'owner',
      userId: user.id,
      email: user.email,
    })
    expect(typeof acceptInvite(token, '', 'another horse 9')).toBe('object')
    expect(readSession(cookie)).toBeNull()
    expect(signIn('a@x.kz', PASSWORD)).toBeNull()
    expect(signIn('a@x.kz', 'another horse 9')).not.toBeNull()
    expect(readAccounts().users).toHaveLength(1)
  })
})

describe('members', () => {
  test('nobody changes people of another shop', () => {
    const a = createShop('A')
    const b = createShop('B')
    const boss = join_(b.id, 'b@x.kz')
    expect(changeMember(a.id, boss.id, { disabled: true })).toBe('missing')
    expect(changeMember(a.id, boss.id, { remove: true })).toBe('missing')
    expect(readAccounts().users[0]!.disabled).toBe(false)
  })

  test('a shop always keeps one working owner', () => {
    const shop = createShop('A')
    const one = join_(shop.id, 'a@x.kz')
    for (const change of [{ remove: true }, { disabled: true }, { role: 'staff' as const }])
      expect(changeMember(shop.id, one.id, change)).toBe('last_owner')
    const two = join_(shop.id, 'b@x.kz')
    expect(changeMember(shop.id, one.id, { role: 'staff' })).toBe('ok')
    expect(changeMember(shop.id, two.id, { disabled: true })).toBe('last_owner')
  })

  test('a password handed over must be replaced by one of their own, and then works no more', () => {
    const shop = createShop('A')
    const owner = join_(shop.id, 'a@x.kz')
    expect(owner.mustChange).toBeUndefined()
    const made = addMember(shop.id, 'clerk', 'staff')
    if (typeof made === 'string') throw new Error(made)
    expect(made.user.mustChange).toBe(true)
    const clerk = signIn('clerk', made.password)!
    expect(clerk.mustChange).toBe(true)
    expect(changePassword(clerk.id, made.password, made.password)).toBe('same')
    expect(typeof changePassword(clerk.id, made.password, 'another horse 9')).toBe('object')
    expect(readAccounts().users.find((u) => u.id === clerk.id)!.mustChange).toBeUndefined()
    expect(signIn('clerk', made.password)).toBeNull()
    // A reset hands a password over again; a reset link lets them choose it themselves.
    const reset = resetMember(shop.id, clerk.id)
    if (typeof reset === 'string') throw new Error(reset)
    expect(reset.user.mustChange).toBe(true)
    const token = createInvite({ shopId: shop.id, role: 'staff', userId: clerk.id, email: 'clerk' })
    expect(typeof acceptInvite(token, '', 'a third horse 7')).toBe('object')
    expect(readAccounts().users.find((u) => u.id === clerk.id)!.mustChange).toBeUndefined()
  })

  test('folder names cannot leave the shops folder', () => {
    for (const bad of ['', '..', '../x', 'a/b', 'ABCDEFGHIJKL', '.', 'a'.repeat(13)])
      expect(() => shopDataDir(bad)).toThrow()
    expect(shopDataDir(createShop('A').id).startsWith(join(dir, 'shops'))).toBe(true)
  })
})

test('a lock left by a dead process does not last, and changes are not lost', () => {
  for (let i = 0; i < 40; i++) createShop(`S${i}`)
  expect(readAccounts().shops).toHaveLength(40)
  expect(() =>
    changeAccounts(() => {
      throw new Error('x')
    }),
  ).toThrow('x')
  expect(createShop('after').name).toBe('after')
})

describe('trials', () => {
  const DAY = 24 * 60 * 60 * 1000
  const now = Date.UTC(2026, 10, 27)

  test('a new shop is free with no end; one may still be given an end when asked', () => {
    expect(createShop('A', now).trialEndsAt).toBeUndefined()
    expect(trialEnded(createShop('B', now), now + 10_000 * DAY)).toBe(false)
    const shop = createShop('C', now, 'shop', TRIAL_DAYS)
    expect(new Date(shop.trialEndsAt!).getTime()).toBe(now + TRIAL_DAYS * DAY)
    expect(trialEnded(shop, now + TRIAL_DAYS * DAY - 1)).toBe(false)
    expect(trialEnded(shop, now + TRIAL_DAYS * DAY)).toBe(true)
    expect(createShop('Crew', now, 'crew', TRIAL_DAYS).trialEndsAt).toBeUndefined()
  })

  test('the administrator sets an end on a shop with none, and takes it off again', () => {
    const shop = createShop('A', now)
    expect(limitShop(shop.id, now)).toBe(new Date(now + TRIAL_DAYS * DAY).toISOString())
    // An end already there is extended, not set again.
    expect(limitShop(shop.id, now)).toBe('limited')
    const owner = join_(shop.id, 'o@a.kz')
    const later = now + 31 * DAY
    expect(
      readOnly({ user: owner, shop: readAccounts().shops.find((s) => s.id === shop.id)! }, later),
    ).toBe(true)
    expect(unlimitShop(shop.id)).toBe(true)
    const freed = readAccounts().shops.find((s) => s.id === shop.id)!
    expect(freed.trialEndsAt).toBeUndefined()
    expect(readOnly({ user: owner, shop: freed }, later)).toBe(false)
    const crew = createShop('Crew', now, 'crew')
    expect(limitShop(crew.id, now)).toBe('missing')
    expect(unlimitShop(crew.id)).toBe(false)
    expect(limitShop('nosuchshop00', now)).toBe('missing')
  })

  test('the trial a shop got by itself before shops became free is taken off, a hand-set end is not', () => {
    const automatic = createShop('Auto', now, 'shop', TRIAL_DAYS)
    const byHand = createShop('Hand', now, 'shop', TRIAL_DAYS)
    expect(extendTrial(byHand.id, now)).toBe(new Date(now + 60 * DAY).toISOString())
    const limited = createShop('Limited', now)
    limitShop(limited.id, now + 3_600_000)
    const later = createShop('Later', Date.UTC(2026, 11, 5), 'shop', TRIAL_DAYS)
    expect(freeAutomaticTrials()).toEqual(['Auto'])
    const ends = (id: string) => readAccounts().shops.find((s) => s.id === id)!.trialEndsAt
    expect(ends(automatic.id)).toBeUndefined()
    expect(ends(byHand.id)).toBeDefined()
    expect(ends(limited.id)).toBeDefined()
    expect(ends(later.id)).toBeDefined()
    expect(freeAutomaticTrials()).toEqual([])
  })

  test('a shop from before trials never ends', () => {
    const shop = createShop('Old', now, 'shop', TRIAL_DAYS)
    changeAccounts((accounts) => {
      delete accounts.shops.find((s) => s.id === shop.id)!.trialEndsAt
    })
    const stored = readAccounts().shops.find((s) => s.id === shop.id)!
    expect(trialEnded(stored, now + 10_000 * DAY)).toBe(false)
    expect(extendTrial(shop.id, now)).toBe('unlimited')
  })

  test('extending counts from the end, or from today once it has passed', () => {
    const shop = createShop('A', now, 'shop', TRIAL_DAYS)
    expect(extendTrial(shop.id, now)).toBe(new Date(now + 60 * DAY).toISOString())
    const late = now + 100 * DAY
    expect(extendTrial(shop.id, late)).toBe(new Date(late + 30 * DAY).toISOString())
    expect(extendTrial('nosuchshop00', now)).toBe('missing')
  })

  test('only the people of a shop whose trial is over are held to looking', () => {
    const shop = createShop('A', now - 40 * DAY, 'shop', TRIAL_DAYS)
    const owner = join_(shop.id, 'o@a.kz')
    const stored = readAccounts().shops.find((s) => s.id === shop.id)!
    expect(readOnly({ user: owner, shop: stored }, now)).toBe(true)
    expect(readOnly({ user: { ...owner, role: 'admin' }, shop: stored }, now)).toBe(false)
    expect(readOnly({ user: owner, shop: { ...stored, kind: 'crew' } }, now)).toBe(false)
    extendTrial(shop.id, now)
    expect(readOnly({ user: owner, shop: readAccounts().shops[0]! }, now)).toBe(false)
  })
})
