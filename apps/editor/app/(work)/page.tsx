import { formatDate, formatMoney } from '@kitchen/quote/messages'
import Link from 'next/link'
import { SceneCard } from '@/components/scene-card'
import { ActivityFeed } from '@/components/work/activity'
import { StartGallery } from '@/components/work/start-gallery'
import { shopActivity } from '@/lib/activity'
import { serverT } from '@/lib/kitchen-server-lang'
import { shopProjects } from '@/lib/shop-projects'

export const dynamic = 'force-dynamic'

const DAY = 86_400_000

export default async function HomePage() {
  const [{ lang, t }, projects, events] = await Promise.all([
    serverT(),
    shopProjects(),
    shopActivity(6),
  ])
  const open = projects.filter((p) => !['done', 'lost'].includes(p.order.status))
  const currency = projects.find((p) => p.order.total > 0)?.order.currency ?? 'KZT'
  const unpaid = open
    .filter(
      (p) =>
        ['accepted', 'deposit', 'production', 'install'].includes(p.order.status) &&
        p.order.currency === currency,
    )
    .reduce((sum, p) => sum + Math.max(0, p.order.total - p.order.paid), 0)
  const now = Date.now()
  const due = open.filter(
    (p) => p.order.due && new Date(p.order.due).getTime() - now < 7 * DAY,
  ).length
  const stats: [string, string, string][] = [
    [t('statProjects'), String(projects.length), '/projects'],
    [t('statOpen'), String(open.length), '/orders'],
    [
      t('statAccepted'),
      String(projects.filter((p) => p.order.status === 'accepted').length),
      '/orders',
    ],
    [t('statDue'), String(due), '/orders'],
    [t('statUnpaid'), formatMoney(lang, unpaid, currency), '/orders'],
  ]
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-9">
      {projects.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {stats.map(([label, value, href]) => (
            <li key={label}>
              <Link
                className="block h-full rounded-xl border border-border/50 bg-background p-4 transition-colors hover:bg-accent"
                href={href}
              >
                <span className="block text-muted-foreground text-xs">{label}</span>
                <span className="mt-1 block font-semibold text-xl tabular-nums">{value}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {events.length > 0 && (
        <ActivityFeed
          events={events.map((event) => ({ ...event, when: formatDate(lang, new Date(event.at)) }))}
        />
      )}
      <StartGallery nextNumber={projects.length + 1} />
      {projects.length > 0 && (
        <section>
          <div className="mb-3 flex items-baseline justify-between gap-4">
            <h2 className="font-semibold text-lg">{t('recent')}</h2>
            <Link
              className="text-muted-foreground text-sm hover:text-foreground hover:underline"
              href="/projects"
            >
              {t('allProjects')}
            </Link>
          </div>
          <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {projects.slice(0, 8).map((project) => (
              <SceneCard key={project.id} scene={project} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
