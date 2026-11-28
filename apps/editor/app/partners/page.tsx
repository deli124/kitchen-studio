import type { Metadata } from 'next'
import Link from 'next/link'
import { AppCard } from '@/components/app-shell'
import { LangPicker } from '@/components/kitchen/lang'
import { JoinForm } from '@/components/market/join-form'
import { serverT } from '@/lib/kitchen-server-lang'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Kitchen Studio' }

/** Open to everyone: a renovation crew or a supplier of materials asks to join. */
export default async function PartnersPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string }>
}) {
  const [{ t }, { kind }] = await Promise.all([serverT(), searchParams])
  return (
    <AppCard className="max-w-lg">
      <div className="mt-4 flex items-center justify-between gap-3">
        <h1 className="font-semibold text-lg">{t('m_join')}</h1>
        <LangPicker />
      </div>
      <p className="mt-2 text-muted-foreground text-sm">{t('m_joinHint')}</p>
      <JoinForm initial={kind === 'supplier' ? 'supplier' : 'crew'} />
      <p className="mt-5 text-center text-muted-foreground text-xs">
        <Link className="underline-offset-2 hover:underline" href="/login">
          {t('signInTitle')}
        </Link>
        {' · '}
        <Link className="underline-offset-2 hover:underline" href="/welcome">
          {t('l_about')}
        </Link>
      </p>
    </AppCard>
  )
}
