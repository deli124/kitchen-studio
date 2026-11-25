import { notFound } from 'next/navigation'
import { DrawingSheet } from '@/components/kitchen/drawing-sheet'
import { loadKitchenProject } from '@/lib/kitchen-project'

export const dynamic = 'force-dynamic'

export default async function DrawingsPage({ params }: { params: Promise<{ id: string }> }) {
  const project = await loadKitchenProject((await params).id)
  if (!project) notFound()
  return <DrawingSheet project={project} today={new Date().toISOString()} />
}
