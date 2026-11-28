import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { AppCard } from '@/components/app-shell'
import { PasswordForm } from '@/components/kitchen/account-forms'
import { LangPicker } from '@/components/kitchen/lang'
import { serverT } from '@/lib/kitchen-server-lang'
import { resolvePublicUrl } from '@/lib/public-url'
import { safeNextPath } from '@/lib/safe-next-path'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Kitchen Studio' }

/**
 * The first sign-in with a password someone else handed over: nothing else opens until the person
 * chooses their own, and the one they were given stops working then.
 */
export default async function FirstPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>
}) {
  const { next } = await searchParams
  const origin = resolvePublicUrl(
    new Request('http://localhost/password', { headers: await headers() }),
  )
  const to = safeNextPath(next, origin)
  const session = await currentSession()
  if (!session) redirect('/login')
  if (!session.user.mustChange) redirect(to)
  const { t } = await serverT()
  return (
    <AppCard>
      <div className="mt-4 flex items-center justify-between gap-3">
        <h1 className="font-semibold text-lg">{t('pw_firstTitle')}</h1>
        <LangPicker />
      </div>
      <p className="mt-2 mb-5 text-muted-foreground text-sm">
        {t('pw_firstHint', { l: session.user.email })}
      </p>
      <PasswordForm first={to} />
      <form action="/api/auth/logout" className="mt-6" method="post">
        <button
          className="text-muted-foreground text-xs underline-offset-2 hover:underline"
          type="submit"
        >
          {t('signOut')}
        </button>
      </form>
    </AppCard>
  )
}
