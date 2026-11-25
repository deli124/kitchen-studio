import { notFound } from 'next/navigation'
import { CompareSheet } from '@/components/kitchen/compare-sheet'
import { loadKitchenProject } from '@/lib/kitchen-project'

export const dynamic = 'force-dynamic'

export default async function ComparePage({ params }: { params: Promise<{ id: string }> }) {
  const project = await loadKitchenProject((await params).id)
  if (!project) notFound()
  return <CompareSheet project={project} />
}
