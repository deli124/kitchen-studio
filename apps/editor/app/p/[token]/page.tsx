import { whatsappNumber } from '@kitchen/quote/proposal'
import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { ProposalView } from '@/components/kitchen/proposal-view'
import { serverT } from '@/lib/kitchen-server-lang'
import { proposalForCustomer } from '@/lib/proposal-store'
import { resolvePublicUrl } from '@/lib/public-url'
import '../proposal.css'

export const dynamic = 'force-dynamic'
type Props = { params: Promise<{ token: string }> }

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [{ t }, proposal, sent] = await Promise.all([
    serverT(),
    params.then((p) => proposalForCustomer(p.token)),
    headers(),
  ])
  const base = resolvePublicUrl(new Request('http://localhost', { headers: new Headers(sent) }))
  const title = proposal
    ? `${proposal.company.name || t('appName')}: ${proposal.projectName}`
    : t('appName')
  return {
    title,
    // The address is the key, so it must not reach a search engine or another site.
    robots: { index: false, follow: false },
    referrer: 'same-origin',
    openGraph: { title, images: proposal?.images[0] ? [`${base}${proposal.images[0]}`] : [] },
  }
}

export default async function ProposalPage({ params }: Props) {
  const { token } = await params
  const [{ t }, proposal] = await Promise.all([serverT(), proposalForCustomer(token)])
  if (!proposal) return <main className="kp kp-gone">{t('proposalGone')}</main>
  const number = whatsappNumber(proposal.phone)
  return (
    <ProposalView
      chat={
        number
          ? `https://wa.me/${number}?text=${encodeURIComponent(`${proposal.projectName} (${t('version', { n: proposal.version })})`)}`
          : null
      }
      proposal={proposal}
      token={token}
    />
  )
}
