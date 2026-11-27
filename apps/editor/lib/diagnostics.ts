import { join } from 'node:path'
import { z } from 'zod'
import { accountsEnabled, readAccounts, rootDataDir, type Session, shopDataDir } from './accounts'
import { inOrder, readJson, writeJson } from './kitchen-store'

/**
 * What the platform administrator needs to keep shops going: what broke in their browsers, how far
 * each shop gets with a design, and what people wrote back. Nothing about customers or designs:
 * a page's path without its query, a browser's name, the first lines of an error, a count per day.
 *
 * Each shop's lists live in its own folder (`diagnostics/`); errors from pages nobody is signed in
 * to, and everything when accounts are off, go to the same folder in the root of the data.
 */
export const MAX_ERRORS = 200
export const MAX_FEEDBACK = 200
export const STEP_DAYS = 60
export const FEEDBACK_CHARS = 1000

export const ERROR_KINDS = ['error', 'rejection', 'gpu'] as const
export type ErrorKind = (typeof ERROR_KINDS)[number]
export type ErrorEntry = {
  at: string
  kind: ErrorKind
  page: string
  browser: string
  message: string
  stack: string
}
export const STEPS = ['project', 'plan', 'proposal', 'sent'] as const
export type Step = (typeof STEPS)[number]
/** Only these are said by the browser; the others are counted where the server does the work. */
export const BROWSER_STEPS = ['plan', 'sent'] as const
export type StepDays = Record<string, Partial<Record<Step, number>>>
export type FeedbackEntry = { at: string; who: string; text: string; page: string }

export const ErrorReportSchema = z.object({
  kind: z.enum(ERROR_KINDS),
  message: z.string().max(4000),
  stack: z.string().max(8000).optional(),
  path: z.string().max(2000),
})
export const FeedbackSchema = z.object({
  text: z.string().trim().min(1).max(FEEDBACK_CHARS),
  path: z.string().max(2000).optional(),
})
export const StepReportSchema = z.object({ step: z.enum(BROWSER_STEPS) })

const folder = (dir: string) => join(/*turbopackIgnore: true*/ dir, 'diagnostics')
const fileIn = (dir: string, name: string) =>
  join(/*turbopackIgnore: true*/ folder(dir), `${name}.json`)

/** Where a person's shop keeps its lists; the root of the data without accounts. */
export function sessionDir(session: Session | null): string | null {
  if (!accountsEnabled()) return rootDataDir()
  return session ? shopDataDir(session.shop.id) : null
}

// ── Cleaning what comes in ──

/** A random key looks like this; a long function name has no digits, or no capitals. */
const looksLikeKey = (word: string) =>
  word.length >= 20 &&
  /^[A-Za-z0-9_-]+$/.test(word) &&
  /\d/.test(word) &&
  /[a-z]/.test(word) &&
  /[A-Z]/.test(word)

/**
 * The path without its query, with the key of a customer's or an invited person's link left out:
 * `/p/<token>` becomes `/p/…`. The token is given back separately so the shop can be found.
 */
export function cleanPath(raw: string): { page: string; token: string | null } {
  let path = raw
  try {
    path = new URL(raw, 'http://x').pathname
  } catch {
    path = '/'
  }
  const parts = path.split('/').slice(1, 8)
  const token = parts[0] === 'p' && parts[1] ? parts[1] : null
  const page = `/${parts
    .map((part, index) =>
      (index === 1 && ['p', 'po', 'ar', 'join'].includes(parts[0]!)) || looksLikeKey(part)
        ? '…'
        : part.slice(0, 40),
    )
    .join('/')}`
  return { page: page.slice(0, 200), token }
}

/** Addresses, phone numbers and link keys an error message may have picked up. */
export function scrub(text: string): string {
  return text
    .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, '[email]')
    .replace(/\+?\d[\d ()-]{7,}\d/g, '[number]')
    .replace(/\/(p|po|ar|join)\/[A-Za-z0-9_-]+/g, '/$1/…')
    .replace(/[A-Za-z0-9_-]{20,}/g, (word) => (looksLikeKey(word) ? '…' : word))
}

export function shortMessage(text: string): string {
  return scrub(text.replace(/\s+/g, ' ').trim()).slice(0, 300)
}

/** The first frames, without the site's address in front of every file. */
export function shortStack(text: string): string {
  return text
    .split('\n')
    .map((line) => scrub(line.trim().replace(/https?:\/\/[^/\s)]+/g, '')))
    .filter(Boolean)
    .slice(0, 8)
    .join('\n')
    .slice(0, 1200)
}

/** "Chrome 131 · Windows": enough to know which browser to try, not who it was. */
export function browserOf(agent: string): string {
  const os = /iPhone|iPad|iPod/.test(agent)
    ? 'iOS'
    : /Android/.test(agent)
      ? 'Android'
      : /Windows/.test(agent)
        ? 'Windows'
        : /Mac OS X|Macintosh/.test(agent)
          ? 'macOS'
          : /CrOS/.test(agent)
            ? 'ChromeOS'
            : /Linux/.test(agent)
              ? 'Linux'
              : '?'
  const named: [RegExp, string][] = [
    [/WhatsApp/, 'WhatsApp'],
    [/Instagram/, 'Instagram'],
    [/Telegram/, 'Telegram'],
    [/YaBrowser\/(\d+)/, 'Yandex'],
    [/Edg\w*\/(\d+)/, 'Edge'],
    [/OPR\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung'],
    [/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
    [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[.\d]* (?:Mobile\/\S+ )?Safari/, 'Safari'],
  ]
  for (const [pattern, name] of named) {
    const found = pattern.exec(agent)
    if (found) return `${name}${found[1] ? ` ${found[1]}` : ''} · ${os}`
  }
  return `? · ${os}`
}

/** The day in Kazakhstan, the same day the dates on the pages show. */
export function dayOf(now: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Almaty',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

// ── Keeping ──

async function list<T>(file: string): Promise<T[]> {
  const stored = await readJson(file).catch(() => null)
  return Array.isArray(stored) ? (stored as T[]) : []
}

async function append<T>(file: string, entry: T, keep: number) {
  await inOrder(file, async () => {
    await writeJson(file, [...(await list<T>(file)), entry].slice(-keep))
  })
}

export function recordError(dir: string, entry: ErrorEntry) {
  return append(fileIn(dir, 'errors'), entry, MAX_ERRORS)
}

export function recordFeedback(dir: string, entry: FeedbackEntry) {
  return append(fileIn(dir, 'feedback'), entry, MAX_FEEDBACK)
}

async function stepDays(file: string): Promise<StepDays> {
  const stored = await readJson(file).catch(() => null)
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as StepDays) : {}
}

export function recordStep(dir: string, step: Step, now = Date.now()) {
  const file = fileIn(dir, 'steps')
  return inOrder(file, async () => {
    const days = await stepDays(file)
    const day = dayOf(now)
    const counts = days[day] ?? {}
    counts[step] = (counts[step] ?? 0) + 1
    days[day] = counts
    const kept = Object.keys(days).sort().slice(-STEP_DAYS)
    await writeJson(file, Object.fromEntries(kept.map((key) => [key, days[key]])))
  })
}

/** Counted from inside a route; a count that fails must never fail the work it counts. */
export async function countStep(session: Session | null, step: Step) {
  try {
    const dir = sessionDir(session)
    if (dir) await recordStep(dir, step)
  } catch (error) {
    console.error('[diagnostics] step not counted', error)
  }
}

// ── Reading, for the administrator ──

export type Place = { shopId: string | null; shop: string; dir: string }

/** Every shop's folder and the root, with the names the administrator knows them by. */
export function places(): Place[] {
  const root: Place = { shopId: null, shop: '', dir: rootDataDir() }
  if (!accountsEnabled()) return [root]
  return [
    ...readAccounts().shops.map((shop) => ({
      shopId: shop.id,
      shop: shop.name,
      dir: shopDataDir(shop.id),
    })),
    root,
  ]
}

export async function recentErrors(count = 100) {
  const all = await Promise.all(
    places().map(async (place) =>
      (await list<ErrorEntry>(fileIn(place.dir, 'errors'))).map((entry) => ({
        ...entry,
        shop: place.shop,
      })),
    ),
  )
  return all
    .flat()
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, count)
}

export async function recentFeedback(count = 100) {
  const all = await Promise.all(
    places().map(async (place) =>
      (await list<FeedbackEntry>(fileIn(place.dir, 'feedback'))).map((entry) => ({
        ...entry,
        shop: place.shop,
      })),
    ),
  )
  return all
    .flat()
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, count)
}

export type StepRow = { day: string; shop: string } & Record<Step, number>

/** The last days, newest first, one row for each shop that did anything that day. */
export async function recentSteps(days = 14, now = Date.now()): Promise<StepRow[]> {
  const wanted = new Set(
    Array.from({ length: days }, (_, index) => dayOf(now - index * 24 * 60 * 60 * 1000)),
  )
  const rows: StepRow[] = []
  for (const place of places()) {
    const counts = await stepDays(fileIn(place.dir, 'steps'))
    for (const [day, count] of Object.entries(counts))
      if (wanted.has(day))
        rows.push({
          day,
          shop: place.shop,
          ...(Object.fromEntries(STEPS.map((step) => [step, count[step] ?? 0])) as Record<
            Step,
            number
          >),
        })
  }
  return rows.sort((a, b) => b.day.localeCompare(a.day) || a.shop.localeCompare(b.shop))
}
