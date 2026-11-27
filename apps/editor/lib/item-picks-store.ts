import { join } from 'node:path'
import { accountsEnabled, rootDataDir, type Session, shopDataDir } from './accounts'
import { applyPick, cleanPicks, type PickChange, type Picks } from './item-picks'
import { inOrder, readJson, writeJson } from './kitchen-store'

/** A user's id as accounts make it; anything else never names a file. */
const PERSON = /^[a-z0-9]{12}$/

/**
 * Where a person's picks are kept: a file of their own in their shop's data, so another shop never
 * reads it and neither does another person of the same shop. Without accounts there is one person,
 * the one at this computer. Null for nobody signed in.
 */
export function picksFile(session: Session | null): string | null {
  if (!accountsEnabled())
    return join(/*turbopackIgnore: true*/ rootDataDir(), 'kitchen', 'picks', 'local.json')
  if (!(session && PERSON.test(session.user.id))) return null
  return join(
    /*turbopackIgnore: true*/ shopDataDir(session.shop.id),
    'kitchen',
    'picks',
    `${session.user.id}.json`,
  )
}

export async function readPicks(file: string): Promise<Picks> {
  try {
    return cleanPicks(await readJson(file))
  } catch (error) {
    // A file cut short is a list to start again, not a page that fails.
    if (error instanceof SyntaxError) return cleanPicks(null)
    throw error
  }
}

/** One change after another, so two windows starring at once both count. */
export function changePicks(file: string, change: PickChange): Promise<Picks> {
  return inOrder(file, async () => {
    const next = applyPick(await readPicks(file), change)
    await writeJson(file, next)
    return next
  })
}

/**
 * Its own count, not the scene API's: a star or a placement must not use up what saving a project
 * needs, nor fail because a whole shop behind one address is busy saving.
 */
const PER_MINUTE = 120
const counts = new Map<string, { count: number; until: number }>()
export function allowPicks(who: string, now = Date.now()): boolean {
  for (const [key, entry] of counts) if (entry.until <= now) counts.delete(key)
  const entry = counts.get(who) ?? { count: 0, until: now + 60_000 }
  entry.count++
  counts.set(who, entry)
  return entry.count <= PER_MINUTE
}
