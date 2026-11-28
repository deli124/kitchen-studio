import { join } from 'node:path'
import { formatDate } from '@kitchen/quote/messages'
import type { SceneGraphLike } from '@kitchen/quote/types'
import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { CrewJob } from '@/components/market/crew-job'
import { kindOf, readAccounts, rootDataDir, shopDataDir } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'
import { PROJECT_ID, readOptions } from '@/lib/kitchen-store'
import { agreedJob, partnerOfShop } from '@/lib/market'
import { getSceneOperations, sceneOperationsOfShop } from '@/lib/scene-store-server'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Kitchen Studio', robots: { index: false } }

/**
 * A crew's read-only drawings and quantities for a job it agreed on with a shop's customer. Only
 * the crew of that deal, only once agreed; the scene is read from the shop's own store, and no
 * price list, purchase price or margin of the shop leaves the server.
 */
export default async function CrewJobPage({ params }: { params: Promise<{ deal: string }> }) {
  const session = await currentSession()
  if (!session) redirect('/login')
  if (kindOf(session.shop) !== 'crew') notFound()
  const partner = await partnerOfShop(session.shop.id)
  if (partner?.status !== 'approved' || partner.kind !== 'crew') notFound()
  const found = await agreedJob(partner.id, (await params).deal)
  if (!found) notFound()
  const { deal, job } = found
  const { lang, t } = await serverT()
  const gone = (
    <main className="mx-auto max-w-lg p-8 text-sm" data-testid="crew-job-gone">
      <p>{t('m_jobGone')}</p>
      <a className="mt-4 inline-block underline" href="/partner">
        {t('m_desk')}
      </a>
    </main>
  )
  if (!PROJECT_ID.test(job.project)) return gone
  // The shop has to still be there, and not paused.
  if (job.shop && !readAccounts().shops.some((s) => s.id === job.shop && !s.suspended)) return gone
  const operations = job.shop ? await sceneOperationsOfShop(job.shop) : await getSceneOperations()
  const scene = await operations.loadStoredScene(job.project).catch(() => null)
  if (!scene) return gone
  const options = await readOptions(
    job.project,
    join(/*turbopackIgnore: true*/ job.shop ? shopDataDir(job.shop) : rootDataDir(), 'kitchen'),
  )
  return (
    <CrewJob
      job={{
        dealId: deal.id,
        projectName: deal.projectName,
        shopName: deal.shopName || readAccounts().shops.find((s) => s.id === job.shop)?.name || '',
        customerName: deal.customerName,
        graph: scene.graph as unknown as SceneGraphLike,
        site: options.site,
        drawerSystem: options.drawerSystem,
      }}
      today={formatDate(lang, new Date())}
    />
  )
}
