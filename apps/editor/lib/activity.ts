import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { kitchenDataDir, PROJECT_ID, readOptions } from './kitchen-store'
import { listProposals } from './proposal-store'

/** What customers did with the proposals they were sent. */
export type ActivityEvent = {
  kind: 'viewed' | 'accepted'
  at: string
  project: string
  customer: string
  version: number
  views: number
  total: number
  currency: string
}

/** Newest first. */
export async function shopActivity(limit = 12): Promise<ActivityEvent[]> {
  const folder = join(/*turbopackIgnore: true*/ await kitchenDataDir(), 'proposals')
  const projects = (await readdir(folder).catch(() => [])).filter((id) => PROJECT_ID.test(id))
  const events = await Promise.all(
    projects.map(async (project) => {
      const [proposals, options] = await Promise.all([
        // One damaged file must not hide what every other customer did.
        listProposals(project).catch(() => []),
        readOptions(project).catch(() => null),
      ])
      return proposals.flatMap((p): ActivityEvent[] => {
        const base = {
          project,
          customer: p.accepted?.name || options?.customer.name || '',
          version: p.version,
          views: p.views,
          total: p.total,
          currency: p.currency,
        }
        return [
          ...(p.accepted ? [{ ...base, kind: 'accepted' as const, at: p.accepted.at }] : []),
          ...(p.viewedAt && !p.accepted
            ? [{ ...base, kind: 'viewed' as const, at: p.viewedAt }]
            : []),
        ]
      })
    }),
  )
  return events
    .flat()
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit)
}
