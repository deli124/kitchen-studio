import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { AppShell, PascalMark } from '@/components/app-shell'
import { LangPicker } from '@/components/kitchen/lang'
import { TrialForm } from '@/components/landing/trial-form'
import { serverT } from '@/lib/kitchen-server-lang'
import { resolvePublicUrl } from '@/lib/public-url'
import { whatsappOf } from '@/lib/trials'
import './landing.css'

export const dynamic = 'force-dynamic'

/** The pictures are screenshots of the product itself, made by `e2e` (`shots`) on a sample project. */
/**
 * A traced picture of the sample flat (`e2e` `heroRender`), with a smaller one for phones, and the
 * editor with its price as a small window over its corner.
 */
const EDITOR = { src: '/landing/editor.jpg', caption: 'l_shotEditor', w: 1440, h: 860 } as const
const HERO = {
  src: '/landing/render.jpg',
  small: '/landing/render-960.jpg',
  caption: 'l_shotRender',
  w: 1600,
  h: 900,
} as const
const FEATURES = [
  { src: '/landing/plan.jpg', caption: 'l_shotPlan', w: 1440, h: 860 },
  { src: '/landing/ceiling.jpg', caption: 'l_shotCeiling', w: 1440, h: 860 },
  { src: '/landing/proposal.jpg', caption: 'l_shotProposal', w: 900, h: 900 },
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

/**
 * The public page: what this is, who it is for, and where each of them starts. One thing a screen:
 * the promise and a picture of what it makes, three numbers, four things it does, three doors,
 * the form.
 */
export default async function WelcomePage() {
  const { t } = await serverT()
  const whatsapp = whatsappOf(process.env.KS_WHATSAPP ?? '')
  const ask = whatsapp ? `${whatsapp}?text=${encodeURIComponent(t('l_waText'))}` : null
  const doors = [
    {
      id: 'shop',
      title: 'l_doorShop',
      text: 'l_doorShopText',
      links: [{ href: '#trial', label: 'l_cta', main: true }],
    },
    {
      id: 'designer',
      title: 'l_doorDesigner',
      text: 'l_doorDesignerText',
      links: [{ href: '?kind=designer#trial', label: 'l_doorDesignerCta', main: false }],
    },
    {
      id: 'partners',
      title: 'l_doorPartners',
      text: 'l_doorPartnersText',
      links: [
        { href: '/partners?kind=supplier', label: 'l_doorSupplier', main: false },
        { href: '/partners?kind=crew', label: 'l_doorCrew', main: false },
      ],
    },
  ] as const
  const stats = [
    { value: '0 ₸', label: 'l_statFree' },
    { value: '4', label: 'l_statLangs' },
    { value: '100+', label: 'l_statLibrary' },
  ] as const
  return (
    <AppShell className="overflow-x-hidden">
      <div className="lp">
        <header className="lp-wrap lp-top">
          <span className="lp-brand">
            <PascalMark />
            Kitchen Studio
          </span>
          <div className="lp-top-actions">
            <LangPicker />
            <Link
              className="lp-btn lp-btn-ghost lp-btn-small"
              data-testid="landing-signin"
              href="/login"
            >
              {t('signInTitle')}
            </Link>
          </div>
        </header>

        <main>
          <section className="lp-wrap lp-hero" data-testid="landing-hero">
            <h1 className="lp-rise">{t('l_headline')}</h1>
            <p className="lp-lead lp-rise lp-rise-2">{t('l_lead')}</p>
            <p className="lp-free lp-rise lp-rise-3" data-testid="landing-free">
              {t('l_free')}
            </p>
            <div className="lp-actions lp-rise lp-rise-4">
              <a className="lp-btn lp-btn-main" href="#trial">
                {t('l_cta')}
              </a>
              {ask && (
                <a
                  className="lp-btn lp-btn-ghost"
                  data-testid="landing-whatsapp"
                  href={ask}
                  rel="noreferrer"
                  target="_blank"
                >
                  {t('l_whatsapp')}
                </a>
              )}
            </div>
            <figure className="lp-shot-wide lp-rise lp-rise-4">
              <div className="lp-hero-pic">
                <img
                  alt={t(HERO.caption)}
                  className="lp-frame"
                  fetchPriority="high"
                  height={HERO.h}
                  sizes="(max-width: 1280px) 100vw, 1200px"
                  src={HERO.src}
                  srcSet={`${HERO.small} 960w, ${HERO.src} 1600w`}
                  width={HERO.w}
                />
                <img
                  alt={t(EDITOR.caption)}
                  className="lp-frame lp-inset"
                  height={EDITOR.h}
                  loading="lazy"
                  src={EDITOR.src}
                  width={EDITOR.w}
                />
              </div>
              <figcaption>
                {t(HERO.caption)} · {t(EDITOR.caption)}
              </figcaption>
            </figure>
          </section>

          <section aria-label={t('l_shotsTitle')} className="lp-wrap">
            <dl className="lp-stats lp-reveal">
              {stats.map((stat) => (
                <div className="lp-stat" key={stat.label}>
                  <dt className="sr-only">{t(stat.label)}</dt>
                  <dd className="m-0">
                    <strong>{stat.value}</strong>
                    <span>{t(stat.label)}</span>
                  </dd>
                </div>
              ))}
            </dl>
            {FEATURES.map((shot, index) => (
              <figure className="lp-feature lp-reveal" key={shot.src}>
                <img
                  alt={t(shot.caption)}
                  className="lp-frame"
                  height={shot.h}
                  loading="lazy"
                  src={shot.src}
                  width={shot.w}
                />
                <figcaption className="lp-feature-text">
                  <span className="lp-feature-num">{String(index + 1).padStart(2, '0')}</span>
                  <h3>{t(shot.caption)}</h3>
                </figcaption>
              </figure>
            ))}
          </section>

          <section className="lp-wrap lp-section">
            <h2>{t('l_doorsTitle')}</h2>
            <ul className="lp-doors">
              {doors.map((door) => (
                <li className="lp-glass lp-door lp-reveal" data-door={door.id} key={door.id}>
                  <h3>{t(door.title)}</h3>
                  <p>{t(door.text)}</p>
                  <div className="lp-door-actions">
                    {door.links.map((link) => (
                      <a
                        className={`lp-btn ${link.main ? 'lp-btn-main' : 'lp-btn-ghost'}`}
                        href={link.href}
                        key={link.href}
                      >
                        {t(link.label)}
                      </a>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="lp-wrap">
            <div className="lp-glass lp-trial" id="trial">
              <h2>{t('l_formTitle')}</h2>
              <p>{t('l_formLead')}</p>
              <TrialForm />
            </div>
          </section>
        </main>

        <footer className="lp-foot">
          <div className="lp-wrap">
            <Link href="/terms">{t('b_terms')}</Link>
            <Link href="/privacy">{t('b_privacy')}</Link>
            <Link href="/partners">{t('m_becomePartner')}</Link>
          </div>
        </footer>
      </div>
    </AppShell>
  )
}
