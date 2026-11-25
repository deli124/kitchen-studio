import { notFound } from 'next/navigation'
import { PasswordForm, SignOutEverywhere } from '@/components/kitchen/account-forms'
import { serverT } from '@/lib/kitchen-server-lang'
import { currentSession } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export default async function AccountPage() {
  const [{ t }, session] = await Promise.all([serverT(), currentSession()])
  if (!session) notFound()
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="font-semibold text-lg">{t('account')}</h1>
      <p className="mt-1 mb-6 text-muted-foreground text-sm">{session.user.email}</p>
      <PasswordForm />
      <div className="mt-8 border-border border-t pt-6">
        <SignOutEverywhere />
      </div>
    </div>
  )
}
