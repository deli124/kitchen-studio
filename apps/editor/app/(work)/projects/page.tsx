import { ProjectList } from '@/components/work/project-list'
import { shopProjects } from '@/lib/shop-projects'

export const dynamic = 'force-dynamic'

export default async function ProjectsPage() {
  return <ProjectList projects={await shopProjects()} />
}
