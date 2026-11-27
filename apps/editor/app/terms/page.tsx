import type { Metadata } from 'next'
import { LegalPage } from '@/components/legal-page'
import { serverT } from '@/lib/kitchen-server-lang'
import { TERMS } from '@/lib/legal-text'

export const dynamic = 'force-dynamic'

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await serverT()
  return { title: `${t('b_terms')} · Kitchen Studio` }
}

export default function TermsPage() {
  return <LegalPage docs={TERMS} other="privacy" />
}
