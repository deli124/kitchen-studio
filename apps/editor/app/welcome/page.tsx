import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { AppShell, PascalMark, PRIMARY_PILL, SECONDARY_PILL } from '@/components/app-shell'
import { LangPicker } from '@/components/kitchen/lang'
import { TrialForm } from '@/components/landing/trial-form'
import { TRIAL_DAYS } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'
import { resolvePublicUrl } from '@/lib/public-url'
import { whatsappOf } from '@/lib/trials'

export const dynamic = 'force-dynamic'

/** The pictures are screenshots of the product itself, made by `e2e` on a sample project. */
const SHOTS = [
  { src: '/landing/plan.jpg', caption: 'l_shotPlan', w: 1440, h: 860 },
  { src: '/landing/editor.jpg', caption: 'l_shotEditor', w: 1440, h: 860 },
  { src: '/landing/proposal.jpg', caption: 'l_shotProposal', w: 1440, h: 860 },
  { src: '/landing/purchase.jpg', caption: 'l_shotPurchase', w: 1440, h: 860 },
] as const

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await serverT()
  const origin = resolvePublicUrl(new Request('http://localhost/', { headers: await headers() }))
  const title = `${t('appName')} — ${t('l_metaTitle')}`
  const description = t('l_metaDescription')
  return {
    metadataBase: new URL(origin),
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      images: [{ url: '/landing/og.jpg', width: 1200, height: 630 }],
    },
    twitter: { card: 'summary_large_image', title, description, images: ['/landing/og.jpg'] },
  }
}

/** The public page: what this is, who it is for, and where each of them starts. */
export default async function WelcomePage() {
  const { t } = await serverT()
  const whatsapp = whatsappOf(process.env.KS_WHATSAPP ?? '')
  const ask = whatsapp ? `${whatsapp}?text=${encodeURIComponent(t('l_waText'))}` : null
  const doors = [
    { id: 'shop', title: 'l_doorShop', text: 'l_doorShopText', href: '#trial', cta: 'l_ctaTrial' },
    {
      id: 'supplier',
      title: 'l_doorSupplier',
      text: 'l_doorSupplierText',
      href: '/partners?kind=supplier',
      cta: 'm_join',
    },
    {
      id: 'crew',
      title: 'l_doorCrew',
      text: 'l_doorCrewText',
      href: '/partners?kind=crew',
      cta: 'm_join',
    },
  ] as const
  return (
    <AppShell className="overflow-x-hidden">
      <header className="border-border/50 border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <span className="inline-flex items-center gap-2 font-semibold text-base">
            <PascalMark />
            Kitchen Studio
          </span>
          <div className="flex items-center gap-2">
            <LangPicker />
            <Link className={SECONDARY_PILL} data-testid="landing-signin" href="/login">
              {t('signInTitle')}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-16 px-4 py-10 sm:px-6 sm:py-16">
        <section className="flex max-w-3xl flex-col gap-5" data-testid="landing-hero">
          <h1 className="font-semibold text-3xl leading-tight sm:text-4xl">{t('l_headline')}</h1>
          <p className="text-lg text-muted-foreground">{t('l_lead')}</p>
          <p className="font-medium text-emerald-300" data-testid="landing-trial-days">
            {t('l_trialFree', { n: TRIAL_DAYS })}
          </p>
          <div className="flex flex-wrap gap-3">
            <a className={`${PRIMARY_PILL} h-11 px-5 text-base`} href="#trial">
              {t('l_ctaTrial')}
            </a>
            {ask && (
              <a
                className={`${SECONDARY_PILL} h-11 px-5 text-base`}
                data-testid="landing-whatsapp"
                href={ask}
                rel="noreferrer"
                target="_blank"
              >
                {t('l_whatsapp')}
              </a>
            )}
          </div>
        </section>

        <section aria-label={t('l_shotsTitle')} className="grid gap-6 sm:grid-cols-2">
          {SHOTS.map((shot) => (
            <figure className="flex flex-col gap-2" key={shot.src}>
              <img
                alt={t(shot.caption)}
                className="w-full rounded-xl border border-border/60 bg-background"
                height={shot.h}
                loading="lazy"
                src={shot.src}
                width={shot.w}
              />
              <figcaption className="text-muted-foreground text-sm">{t(shot.caption)}</figcaption>
            </figure>
          ))}
        </section>

        <section className="flex flex-col gap-5">
          <h2 className="font-semibold text-2xl">{t('l_doorsTitle')}</h2>
          <ul className="grid gap-4 md:grid-cols-3">
            {doors.map((door) => (
              <li
                className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-background p-5"
                data-door={door.id}
                key={door.id}
              >
                <h3 className="font-semibold text-lg">{t(door.title)}</h3>
                <p className="flex-1 text-muted-foreground text-sm">{t(door.text)}</p>
                <a className={door.id === 'shop' ? PRIMARY_PILL : SECONDARY_PILL} href={door.href}>
                  {t(door.cta)}
                </a>
              </li>
            ))}
          </ul>
        </section>

        <section
          className="mx-auto flex w-full max-w-lg scroll-mt-6 flex-col gap-4 rounded-2xl border border-border/60 bg-background p-5 sm:p-6"
          id="trial"
        >
          <h2 className="font-semibold text-xl">{t('l_formTitle')}</h2>
          <p className="text-muted-foreground text-sm">{t('l_formLead', { n: TRIAL_DAYS })}</p>
          <TrialForm />
        </section>
      </main>

      <footer className="border-border/50 border-t">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 gap-y-2 px-4 py-6 text-muted-foreground text-xs sm:px-6">
          <Link className="underline-offset-2 hover:underline" href="/terms">
            {t('b_terms')}
          </Link>
          <Link className="underline-offset-2 hover:underline" href="/privacy">
            {t('b_privacy')}
          </Link>
          <Link className="underline-offset-2 hover:underline" href="/partners">
            {t('m_becomePartner')}
          </Link>
        </div>
      </footer>
    </AppShell>
  )
}
