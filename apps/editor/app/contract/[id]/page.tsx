import { notFound } from 'next/navigation'
import { ContractSheet } from '@/components/kitchen/contract-sheet'
import { PROJECT_ID, readOptions, visiblePriceBook } from '@/lib/kitchen-store'
import { promisedProposal } from '@/lib/proposal-store'
import { getSceneOperations } from '@/lib/scene-store-server'
import '../../documents.css'

export const dynamic = 'force-dynamic'

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!PROJECT_ID.test(id)) notFound()
  const scene = await (await getSceneOperations()).loadStoredScene(id)
  if (!scene) notFound()
  const [book, options, promised] = await Promise.all([
    visiblePriceBook(),
    readOptions(id),
    promisedProposal(id),
  ])
  return (
    <ContractSheet
      company={book.company}
      customer={options.customer}
      id={id}
      promised={promised}
      terms={book.contract}
      today={new Date().toISOString()}
    />
  )
}
