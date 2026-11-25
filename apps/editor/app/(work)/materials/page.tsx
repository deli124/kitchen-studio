import { MaterialLibrary } from '@/components/work/material-library'
import { readHiddenFinishes } from '@/lib/kitchen-store'
import { isOwner } from '@/lib/shop-context'

export const dynamic = 'force-dynamic'

export default async function MaterialsPage() {
  const [hidden, owner] = await Promise.all([readHiddenFinishes(), isOwner()])
  return <MaterialLibrary canEdit={owner} hidden={hidden} />
}
