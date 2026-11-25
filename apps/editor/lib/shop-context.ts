import { join } from 'node:path'
import { headers } from 'next/headers'
import {
  accountsEnabled,
  cookieValue,
  readSession,
  rootDataDir,
  SESSION_COOKIE,
  type Session,
  shopDataDir,
} from './accounts'

/** Thrown when code that needs a shop runs for someone who has none. Never falls back to another shop. */
export class NoShopError extends Error {
  constructor() {
    super('No shop for this request')
  }
}

/**
 * Who is asking, from the session cookie itself rather than from a header the proxy set, so a
 * request that somehow skipped the proxy still has no access.
 */
export async function currentSession(): Promise<Session | null> {
  if (!accountsEnabled()) return null
  // Read exactly as the API guard reads it, so two cookies of one name cannot mean two people.
  return readSession(cookieValue((await headers()).get('cookie'), SESSION_COOKIE))
}

export async function currentDataDir(): Promise<string> {
  if (!accountsEnabled()) return rootDataDir()
  const session = await currentSession()
  if (!session) throw new NoShopError()
  return shopDataDir(session.shop.id)
}

export async function currentDatabasePath(): Promise<string> {
  return join(/*turbopackIgnore: true*/ await currentDataDir(), 'pascal.db')
}

/** Without accounts the one person at the computer may do everything. */
export async function isOwner(): Promise<boolean> {
  if (!accountsEnabled()) return true
  const session = await currentSession()
  return session !== null && session.user.role !== 'staff'
}
