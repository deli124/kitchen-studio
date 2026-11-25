import { notFound } from 'next/navigation'
import { CutList } from '@/components/kitchen/cut-list'
import { loadKitchenProject } from '@/lib/kitchen-project'

export const dynamic = 'force-dynamic'

export default async function CutListPage({ params }: { params: Promise<{ id: string }> }) {
  const project = await loadKitchenProject((await params).id)
  if (!project) notFound()
  return <CutList project={project} />
}
