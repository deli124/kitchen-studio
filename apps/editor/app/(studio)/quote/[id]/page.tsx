import { notFound } from 'next/navigation'
import { QuoteSheet } from '@/components/kitchen/quote-sheet'
import { loadKitchenProject } from '@/lib/kitchen-project'

export const dynamic = 'force-dynamic'

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  const project = await loadKitchenProject((await params).id)
  if (!project) notFound()
  // The date is fixed on the server so the page does not change between server and browser.
  return <QuoteSheet project={project} today={new Date().toISOString()} />
}
