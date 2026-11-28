import type { Metadata } from 'next'
import { headers } from 'next/headers'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppCard } from '@/components/app-shell'
import { AccountLogin } from '@/components/kitchen/account-forms'
import { LangPicker } from '@/components/kitchen/lang'
import { accountsEnabled } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'
import { resolvePublicUrl } from '@/lib/public-url'
import { safeNextPath } from '@/lib/safe-next-path'
import { currentSession } from '@/lib/shop-context'
import { LoginForm } from './login-form'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Kitchen Studio' }

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const origin = resolvePublicUrl(
    new Request('http://localhost/login', { headers: await headers() }),
  )
  if (accountsEnabled()) {
    const { t } = await serverT()
    if (await currentSession()) redirect('/')
    return (
      <AppCard>
        <div className="mt-4 flex items-center justify-between gap-3">
          <h1 className="font-semibold text-lg">{t('signInTitle')}</h1>
          <LangPicker />
        </div>
        <AccountLogin next={safeNextPath(next, origin)} />
        <p className="mt-5 text-center text-muted-foreground text-xs">
          <Link className="underline-offset-2 hover:underline" href="/partners">
            {t('m_becomePartner')}
          </Link>
          {' · '}
          <Link className="underline-offset-2 hover:underline" href="/welcome">
            {t('l_about')}
          </Link>
        </p>
        <Legal terms={t('b_terms')} privacy={t('b_privacy')} />
      </AppCard>
    )
  }
  const { t } = await serverT()
  return (
    <AppCard>
      <h1 className="mt-6 font-semibold text-lg">Sign in to this editor</h1>
      <p className="mt-1 text-muted-foreground text-sm">
        Enter the admin password set for this instance.
      </p>
      <LoginForm next={safeNextPath(next, origin)} />
      <Legal terms={t('b_terms')} privacy={t('b_privacy')} />
    </AppCard>
  )
}

function Legal({ terms, privacy }: { terms: string; privacy: string }) {
  return (
    <p
      className="mt-3 flex justify-center gap-4 text-muted-foreground text-xs"
      data-testid="legal-links"
    >
      <Link className="underline-offset-2 hover:underline" href="/terms">
        {terms}
      </Link>
      <Link className="underline-offset-2 hover:underline" href="/privacy">
        {privacy}
      </Link>
    </p>
  )
}
