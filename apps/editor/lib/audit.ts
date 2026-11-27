import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { accountsEnabled, shopDataDir } from './accounts'
import { currentSession } from './shop-context'

export type AuditAction =
  | 'login'
  | 'prices'
  | 'project_deleted'
  | 'invited'
  | 'member_disabled'
  | 'member_enabled'
  | 'member_removed'
  | 'member_role'
  | 'password_link'
  | 'proposal_sent'
  | 'proposal_accepted'
  | 'proposal_revoked'
  // Purchase orders: made, given a supplier, thrown away, sent, taken back, confirmed, arrived.
  | 'po_made'
  | 'po_assigned'
  | 'po_discarded'
  | 'po_sent'
  | 'po_withdrawn'
  | 'po_confirmed'
  | 'po_arrived'
  | 'po_unarrived'
  | 'po_relinked'
  | 'po_cancelled'
export type AuditEntry = { at: string; who: string; action: AuditAction; what: string }

const file = (shopId: string) => join(/*turbopackIgnore: true*/ shopDataDir(shopId), 'audit.jsonl')

export async function auditFor(shopId: string, who: string, action: AuditAction, what = '') {
  const entry: AuditEntry = { at: new Date().toISOString(), who, action, what: what.slice(0, 200) }
  await mkdir(dirname(file(shopId)), { recursive: true })
  await appendFile(file(shopId), `${JSON.stringify(entry)}\n`, { mode: 0o600 })
}

/** What a person in a shop did. Silent when accounts are off. */
export async function audit(action: AuditAction, what = '') {
  if (!accountsEnabled()) return
  const session = await currentSession()
  if (session) await auditFor(session.shop.id, session.user.name, action, what)
}

export async function recentAudit(shopId: string, count = 60): Promise<AuditEntry[]> {
  const text = await readFile(file(shopId), 'utf8').catch(() => '')
  return text
    .trim()
    .split('\n')
    .slice(-count)
    .reverse()
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as AuditEntry]
      } catch {
        return []
      }
    })
}
