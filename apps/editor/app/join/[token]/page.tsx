import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { AppCard } from '@/components/app-shell'
import { JoinForm } from '@/components/kitchen/account-forms'
import { LangPicker } from '@/components/kitchen/lang'
import { accountsEnabled, findInvite, readAccounts } from '@/lib/accounts'
import { serverT } from '@/lib/kitchen-server-lang'

export const dynamic = 'force-dynamic'
// The address is the key, so it must not leak through a referrer or a search engine.
export const metadata: Metadata = { robots: { index: false }, referrer: 'no-referrer' }

export default async function JoinPage({ params }: { params: Promise<{ token: string }> }) {
  if (!accountsEnabled()) notFound()
  const { t } = await serverT()
  const { token } = await params
  const invite = findInvite(token)
  const shop = invite?.shopId ? readAccounts().shops.find((s) => s.id === invite.shopId) : null
  return (
    <AppCard>
      <div className="mt-4 flex justify-end">
        <LangPicker />
      </div>
      {invite ? (
        <>
          <h1 className="mt-2 font-semibold text-lg">
            {t(invite.userId ? 'setNewPassword' : 'joinTitle')}
          </h1>
          {shop && <p className="mt-1 text-muted-foreground text-sm">{shop.name}</p>}
          <JoinForm email={invite.email} reset={invite.userId !== null} token={token} />
        </>
      ) : (
        <p className="mt-4 text-sm">{t('e_expired')}</p>
      )}
    </AppCard>
  )
}
