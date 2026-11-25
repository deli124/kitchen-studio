import { notFound } from 'next/navigation'
import { PartLabels } from '@/components/kitchen/part-labels'
import { loadKitchenProject } from '@/lib/kitchen-project'

export const dynamic = 'force-dynamic'

export default async function LabelsPage({ params }: { params: Promise<{ id: string }> }) {
  const project = await loadKitchenProject((await params).id)
  if (!project) notFound()
  return <PartLabels project={project} />
}
