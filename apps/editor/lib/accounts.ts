import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { resolveDefaultDatabasePath } from '@pascal-app/mcp/storage'

/**
 * Accounts for several shops on one server. Off unless KS_ACCOUNTS=1; then every shop has its own
 * folder under `shops/` and nobody is signed in by being on localhost.
 *
 * One JSON file, read when it changes and rewritten whole under a lock, so the command line tool
 * and the server can both use it. A shop is a handful of people, not a social network.
 */
export type Role = 'admin' | 'owner' | 'staff'
/** Who an account belongs to: a furniture shop, a renovation crew, or a supplier of materials. */
export type ShopKind = 'shop' | 'crew' | 'supplier'
export type Shop = {
  id: string
  name: string
  createdAt: string
  suspended: boolean
  /** Left out for a shop, which is what every account was before partners could join. */
  kind?: ShopKind
  /**
   * After this moment the shop's people may look but not change anything. Left out it never ends:
   * shops made before there were trials must not be locked out by an update.
   */
  trialEndsAt?: string
}
export const kindOf = (shop: Pick<Shop, 'kind'>): ShopKind => shop.kind ?? 'shop'

export const TRIAL_DAYS = 30
const DAY_MS = 24 * 60 * 60 * 1000

export function trialEnded(shop: Pick<Shop, 'trialEndsAt'>, now = Date.now()): boolean {
  return !!shop.trialEndsAt && new Date(shop.trialEndsAt).getTime() <= now
}

/** Signed in, but only to look: a shop whose trial is over. An administrator is never held to one. */
export function readOnly(session: Session, now = Date.now()): boolean {
  return (
    session.user.role !== 'admin' &&
    kindOf(session.shop) === 'shop' &&
    trialEnded(session.shop, now)
  )
}
export type User = {
  id: string
  email: string
  name: string
  /** An administrator has a shop too, and sees the list of other shops but none of their data. */
  shopId: string | null
  role: Role
  password: string
  createdAt: string
  lastLoginAt: string | null
  disabled: boolean
  /** Raised to end every session of this user. */
  version: number
  /**
   * The password was made for this person and handed over by someone else (a new account, a
   * reset): it must be replaced by one of their own before anything else is done. Left out once
   * they chose their own.
   */
  mustChange?: boolean
}
export type Invite = {
  tokenHash: string
  shopId: string | null
  role: Role
  /** Set on a password reset link. */
  userId: string | null
  email: string
  expiresAt: number
}
export type Accounts = { secret: string; shops: Shop[]; users: User[]; invites: Invite[] }
export type Session = { user: User; shop: Shop }

export const SESSION_COOKIE = 'ks_session'
export const SESSION_SECONDS = 14 * 24 * 60 * 60
export const INVITE_MS = 7 * 24 * 60 * 60 * 1000
const SHOP_ID = /^[a-z0-9]{12}$/

export function accountsEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.KS_ACCOUNTS === '1'
}

export function rootDataDir(): string {
  return dirname(resolveDefaultDatabasePath())
}

const accountsFile = () => join(/*turbopackIgnore: true*/ rootDataDir(), 'accounts.json')

let cache: { file: string; stamp: string; data: Accounts } | null = null

export function readAccounts(): Accounts {
  const file = accountsFile()
  let stamp: string
  try {
    const info = statSync(file)
    stamp = `${info.mtimeMs}:${info.size}:${info.ino}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return { secret: '', shops: [], users: [], invites: [] }
  }
  if (cache?.file === file && cache.stamp === stamp) return cache.data
  const data = JSON.parse(readFileSync(file, 'utf8')) as Accounts
  cache = { file, stamp, data }
  return data
}

function sleep(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/** Reads, changes and writes under a lock shared by every process. */
export function changeAccounts<T>(change: (accounts: Accounts) => T): T {
  const file = accountsFile()
  const lock = `${file}.lock`
  mkdirSync(dirname(file), { recursive: true })
  for (let attempt = 0; ; attempt++) {
    try {
      mkdirSync(lock)
      break
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      try {
        // A process that died holding the lock must not lock everyone out for good.
        if (Date.now() - statSync(lock).mtimeMs > 10_000) rmdirSync(lock)
      } catch {
        // Somebody else just released or took it.
      }
      if (attempt > 400) throw new Error('accounts are busy')
      sleep(10)
    }
  }
  try {
    const accounts = structuredClone(readAccounts())
    if (!accounts.secret) accounts.secret = randomBytes(32).toString('base64url')
    const result = change(accounts)
    const temporary = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`
    writeFileSync(temporary, JSON.stringify(accounts, null, 1), { mode: 0o600 })
    renameSync(temporary, file)
    cache = null
    return result
  } finally {
    rmdirSync(lock)
  }
}

// ── Passwords ──

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }

export function hashPassword(password: string): string {
  const salt = randomBytes(16)
  return `s1$${salt.toString('base64url')}$${scryptSync(password.normalize('NFKC'), salt, 32, SCRYPT).toString('base64url')}`
}

export function checkPassword(password: string, stored: string): boolean {
  const [kind, salt, hash] = stored.split('$')
  if (kind !== 's1' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64url')
  const actual = scryptSync(
    password.normalize('NFKC'),
    Buffer.from(salt, 'base64url'),
    expected.length,
    SCRYPT,
  )
  return timingSafeEqual(actual, expected)
}

/** Spent on unknown addresses, so a stranger cannot tell them from known ones by the clock. */
let decoy: string | null = null
function wasteTime(password: string) {
  decoy ??= hashPassword(randomBytes(12).toString('hex'))
  checkPassword(password, decoy)
}

export type PasswordProblem = 'short' | 'long' | 'guessable'
export function passwordProblem(password: string, email: string): PasswordProblem | null {
  if (password.length < 10) return 'short'
  if (password.length > 200) return 'long'
  const lower = password.toLowerCase()
  const local = email.toLowerCase().split('@')[0] ?? ''
  if ((local.length >= 4 && lower.includes(local)) || new Set(lower).size < 5) return 'guessable'
  if (/^(0123456789|1234567890|password|qwertyuiop|йцукенгшщз)/.test(lower)) return 'guessable'
  return null
}

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase()
  return email.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? email : null
}

/** What people sign in with: an email, or for an administrator made on the server a short name. */
export function normalizeLogin(value: string): string | null {
  const login = value.trim().toLowerCase()
  return /^[a-z0-9][a-z0-9._-]{2,39}$/.test(login) ? login : normalizeEmail(value)
}

export function signIn(login: string, password: string): User | null {
  const normalized = normalizeLogin(login)
  const accounts = readAccounts()
  const user = normalized ? accounts.users.find((u) => u.email === normalized) : undefined
  if (!user) {
    wasteTime(password)
    return null
  }
  if (!checkPassword(password, user.password)) return null
  return changeAccounts((a) => {
    const own = a.users.find((u) => u.id === user.id)
    if (!own) return null
    ensureAdminShop(a, own)
    if (!sessionFor(a, own)) return null
    own.lastLoginAt = new Date().toISOString()
    return own
  })
}

// ── Sessions ──

const sign = (secret: string, body: string) =>
  createHmac('sha256', secret).update(`ks1.${body}`).digest('base64url')

export function issueSession(user: User, now = Date.now()): string {
  const { secret } = readAccounts()
  const body = Buffer.from(
    JSON.stringify({ u: user.id, v: user.version, e: Math.floor(now / 1000) + SESSION_SECONDS }),
  ).toString('base64url')
  return `${body}.${sign(secret, body)}`
}

function sessionFor(accounts: Accounts, user: User): Session | null {
  if (user.disabled) return null
  const shop = accounts.shops.find((s) => s.id === user.shopId)
  return shop && !shop.suspended ? { user, shop } : null
}

export function readSession(value: string | undefined, now = Date.now()): Session | null {
  if (!value || value.length > 600) return null
  const [body, signature, rest] = value.split('.')
  if (!body || !signature || rest !== undefined) return null
  const accounts = readAccounts()
  if (!accounts.secret) return null
  const expected = Buffer.from(sign(accounts.secret, body))
  const actual = Buffer.from(signature)
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null
  let claims: { u?: unknown; v?: unknown; e?: unknown }
  try {
    claims = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (typeof claims.e !== 'number' || claims.e * 1000 < now) return null
  const user = accounts.users.find((u) => u.id === claims.u)
  if (!user || user.version !== claims.v) return null
  return sessionFor(accounts, user)
}

export function cookieValue(header: string | null, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return undefined
}

export function requestSession(request: Request): Session | null {
  return readSession(cookieValue(request.headers.get('cookie'), SESSION_COOKIE))
}

// ── Invitations and password links ──

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
const newId = () => randomBytes(8).toString('hex').slice(0, 12)

export function createInvite(
  invite: Omit<Invite, 'tokenHash' | 'expiresAt'>,
  now = Date.now(),
): string {
  const token = randomBytes(24).toString('base64url')
  changeAccounts((accounts) => {
    accounts.invites = accounts.invites.filter(
      // A new link for the same person replaces the old one.
      (i) =>
        i.expiresAt > now &&
        !(i.email === invite.email && i.shopId === invite.shopId && i.userId === invite.userId),
    )
    accounts.invites.push({ ...invite, tokenHash: hashToken(token), expiresAt: now + INVITE_MS })
  })
  return token
}

export function findInvite(token: string, now = Date.now()): Invite | null {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null
  const hash = hashToken(token)
  return readAccounts().invites.find((i) => i.tokenHash === hash && i.expiresAt > now) ?? null
}

export type JoinProblem = 'expired' | 'taken' | PasswordProblem
/** Uses the link up: sets the password, and creates the account unless this is a reset. */
export function acceptInvite(
  token: string,
  name: string,
  password: string,
  now = Date.now(),
): User | JoinProblem {
  const invite = findInvite(token, now)
  if (!invite) return 'expired'
  const problem = passwordProblem(password, invite.email)
  if (problem) return problem
  const hashed = hashPassword(password)
  return changeAccounts((accounts): User | JoinProblem => {
    // Looked up again under the lock: the same link must not work twice at once.
    const index = accounts.invites.findIndex(
      (i) => i.tokenHash === invite.tokenHash && i.expiresAt > now,
    )
    if (index < 0) return 'expired'
    if (invite.userId) {
      const user = accounts.users.find((u) => u.id === invite.userId)
      if (!user) return 'expired'
      accounts.invites.splice(index, 1)
      user.password = hashed
      user.version++
      delete user.mustChange
      return user
    }
    if (accounts.users.some((u) => u.email === invite.email)) return 'taken'
    accounts.invites.splice(index, 1)
    const user: User = {
      id: newId(),
      email: invite.email,
      name: name.trim().slice(0, 80) || invite.email.split('@')[0]!,
      shopId: invite.shopId,
      role: invite.role,
      password: hashed,
      createdAt: new Date(now).toISOString(),
      lastLoginAt: new Date(now).toISOString(),
      disabled: false,
      version: 1,
    }
    ensureAdminShop(accounts, user)
    accounts.users.push(user)
    return user
  })
}

/** The password stays what it was; and a password someone else made is not one's own. */
export function changePassword(
  userId: string,
  current: string,
  next: string,
): User | PasswordProblem | 'wrong' | 'same' {
  const user = readAccounts().users.find((u) => u.id === userId)
  if (!user || !checkPassword(current, user.password)) return 'wrong'
  if (next.normalize('NFKC') === current.normalize('NFKC')) return 'same'
  const problem = passwordProblem(next, user.email)
  if (problem) return problem
  const hashed = hashPassword(next)
  return changeAccounts((accounts) => {
    const own = accounts.users.find((u) => u.id === userId)!
    own.password = hashed
    own.version++
    delete own.mustChange
    return own
  })
}

export function endAllSessions(userId: string) {
  changeAccounts((accounts) => {
    const user = accounts.users.find((u) => u.id === userId)
    if (user) user.version++
  })
}

/**
 * An administrator made by whoever runs the server, who may do anything to it anyway. Strength is
 * only advised there; six characters are the floor. Null when the login belongs to a shop's person.
 */
export function setAdminPassword(login: string, password: string, now = Date.now()): User | null {
  if (password.length < 6 || password.length > 200) throw new Error('6 to 200 characters')
  const hashed = hashPassword(password)
  return changeAccounts((accounts) => {
    const existing = accounts.users.find((u) => u.email === login)
    if (existing) {
      if (existing.role !== 'admin') return null
      ensureAdminShop(accounts, existing)
      existing.password = hashed
      existing.disabled = false
      existing.version++
      delete existing.mustChange
      return existing
    }
    const user: User = {
      id: newId(),
      email: login,
      name: login.split('@')[0]!,
      shopId: null,
      role: 'admin',
      password: hashed,
      createdAt: new Date(now).toISOString(),
      lastLoginAt: null,
      disabled: false,
      version: 1,
    }
    ensureAdminShop(accounts, user)
    accounts.users.push(user)
    return user
  })
}

// ── Shops and members ──

/** An administrator designs kitchens as well, so one without a shop gets their own. */
function ensureAdminShop(accounts: Accounts, user: User) {
  if (user.role !== 'admin' || accounts.shops.some((s) => s.id === user.shopId)) return
  const shop: Shop = {
    id: newId(),
    name: user.name,
    createdAt: new Date().toISOString(),
    suspended: false,
  }
  accounts.shops.push(shop)
  user.shopId = shop.id
}

/**
 * A new account. Shops and designers use the app free of charge, so a shop has no end date unless
 * one is asked for (`trialDays`); crews and suppliers never have one.
 */
export function createShop(
  name: string,
  now = Date.now(),
  kind: ShopKind = 'shop',
  trialDays?: number,
): Shop {
  return changeAccounts((accounts) => {
    const shop: Shop = {
      id: newId(),
      name: name.trim().slice(0, 120),
      createdAt: new Date(now).toISOString(),
      suspended: false,
      ...(kind === 'shop'
        ? trialDays
          ? { trialEndsAt: new Date(now + trialDays * DAY_MS).toISOString() }
          : {}
        : { kind }),
    }
    accounts.shops.push(shop)
    return shop
  })
}

/**
 * Thirty more days, counted from the end of the trial or from today if it is already over.
 * A shop without a trial has nothing to extend.
 */
export function extendTrial(
  shopId: string,
  now = Date.now(),
  days = TRIAL_DAYS,
): string | 'missing' | 'unlimited' {
  return changeAccounts((accounts) => {
    const shop = accounts.shops.find((s) => s.id === shopId && kindOf(s) === 'shop')
    if (!shop) return 'missing'
    if (!shop.trialEndsAt) return 'unlimited'
    const from = Math.max(now, new Date(shop.trialEndsAt).getTime())
    shop.trialEndsAt = new Date(from + days * DAY_MS).toISOString()
    return shop.trialEndsAt
  })
}

/**
 * An end date set by hand on a shop that has none: `days` from today. The administrator's way to
 * limit one shop; nothing sets it by itself any more.
 */
export function limitShop(
  shopId: string,
  now = Date.now(),
  days = TRIAL_DAYS,
): string | 'missing' | 'limited' {
  return changeAccounts((accounts) => {
    const shop = accounts.shops.find((s) => s.id === shopId && kindOf(s) === 'shop')
    if (!shop) return 'missing'
    if (shop.trialEndsAt) return 'limited'
    shop.trialEndsAt = new Date(now + days * DAY_MS).toISOString()
    return shop.trialEndsAt
  })
}

/** Shops were made with a trial by themselves from round 33 until shops became free on this day. */
const FREE_FROM = Date.UTC(2026, 10, 29)

/**
 * The trial a shop was given by itself when it was made, in the day or so before shops became free,
 * taken off: those shops would otherwise turn read-only a month later. Only an end exactly
 * `TRIAL_DAYS` after the shop was made, on a shop made before `FREE_FROM`, is such a trial; an end
 * an administrator set or moved by hand is left. Returns the names of the shops freed.
 */
export function freeAutomaticTrials(): string[] {
  return changeAccounts((accounts) => {
    const freed: string[] = []
    for (const shop of accounts.shops) {
      if (!shop.trialEndsAt || kindOf(shop) !== 'shop') continue
      const made = new Date(shop.createdAt).getTime()
      if (made < FREE_FROM && new Date(shop.trialEndsAt).getTime() === made + TRIAL_DAYS * DAY_MS) {
        delete shop.trialEndsAt
        freed.push(shop.name)
      }
    }
    return freed
  })
}

/** The end date taken off: the shop works on with no end, its people can change things again. */
export function unlimitShop(shopId: string): boolean {
  return changeAccounts((accounts) => {
    const shop = accounts.shops.find((s) => s.id === shopId && kindOf(s) === 'shop')
    if (shop) delete shop.trialEndsAt
    return !!shop
  })
}

export function setShopSuspended(shopId: string, suspended: boolean): boolean {
  return changeAccounts((accounts) => {
    const shop = accounts.shops.find((s) => s.id === shopId)
    // An administrator who paused their own shop could not come back to undo it.
    if (!shop || accounts.users.some((u) => u.shopId === shopId && u.role === 'admin')) return false
    shop.suspended = suspended
    return true
  })
}

export function renameShop(shopId: string, name: string): boolean {
  return changeAccounts((accounts) => {
    const shop = accounts.shops.find((s) => s.id === shopId)
    if (shop) shop.name = name.trim().slice(0, 120) || shop.name
    return !!shop
  })
}

/** Without administrators: nobody in a shop may reset, switch off or remove one. */
export function shopMembers(shopId: string): User[] {
  return readAccounts().users.filter((u) => u.shopId === shopId && u.role !== 'admin')
}

/** No letters or digits that look alike, so it can be read out on the phone. */
function makePassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789'
  const part = () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('')
  return `${part()}-${part()}-${part()}`
}

/**
 * A ready account for someone in a shop, a crew or a supplier. The password is given back once,
 * kept only as a hash, and works only to choose their own at the first sign-in.
 */
export function addMember(
  shopId: string,
  login: string,
  role: 'owner' | 'staff',
  now = Date.now(),
): { user: User; password: string } | 'taken' | 'missing' {
  const password = makePassword()
  const hashed = hashPassword(password)
  return changeAccounts((accounts) => {
    if (!accounts.shops.some((s) => s.id === shopId)) return 'missing'
    if (accounts.users.some((u) => u.email === login)) return 'taken'
    const user: User = {
      id: newId(),
      email: login,
      name: login.split('@')[0]!,
      shopId,
      role,
      password: hashed,
      createdAt: new Date(now).toISOString(),
      lastLoginAt: null,
      disabled: false,
      version: 1,
      mustChange: true,
    }
    accounts.users.push(user)
    return { user, password }
  })
}

/**
 * A new password for someone in this shop; whatever they have open is signed out, and they choose
 * their own at the next sign-in.
 */
export function resetMember(
  shopId: string,
  userId: string,
): { user: User; password: string } | 'missing' {
  const password = makePassword()
  const hashed = hashPassword(password)
  return changeAccounts((accounts) => {
    const user = accounts.users.find(
      (u) => u.id === userId && u.shopId === shopId && u.role !== 'admin',
    )
    if (!user) return 'missing'
    user.password = hashed
    user.version++
    user.mustChange = true
    return { user, password }
  })
}

export type MemberChange = { disabled?: boolean; role?: 'owner' | 'staff'; remove?: boolean }
/** Never across shops, and never so that a shop is left without a working owner. */
export function changeMember(
  shopId: string,
  userId: string,
  change: MemberChange,
): 'ok' | 'missing' | 'last_owner' {
  return changeAccounts((accounts) => {
    const user = accounts.users.find(
      (u) => u.id === userId && u.shopId === shopId && u.role !== 'admin',
    )
    if (!user) return 'missing'
    const losesOwner =
      user.role === 'owner' &&
      !user.disabled &&
      (change.remove || change.disabled === true || change.role === 'staff')
    const others = accounts.users.some(
      (u) => u.shopId === shopId && u.id !== userId && u.role !== 'staff' && !u.disabled,
    )
    if (losesOwner && !others) return 'last_owner'
    if (change.remove) {
      accounts.users = accounts.users.filter((u) => u !== user)
      accounts.invites = accounts.invites.filter((i) => i.userId !== userId)
      return 'ok'
    }
    if (change.disabled !== undefined) user.disabled = change.disabled
    if (change.role) user.role = change.role
    // Access changed, so whatever is open somewhere has to sign in again.
    user.version++
    return 'ok'
  })
}

export function shopDataDir(shopId: string): string {
  if (!SHOP_ID.test(shopId)) throw new Error('Invalid shop id')
  return join(/*turbopackIgnore: true*/ rootDataDir(), 'shops', shopId)
}
