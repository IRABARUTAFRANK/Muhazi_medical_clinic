import { createFileRoute } from '@tanstack/react-router'
import { LabCataloguePage } from '@/pages/lab/lab-catalogue-page'
import { useSession } from '@/store/session'

/** The lab catalogue (0223): read by anyone signed in; the database decides who may change it. */
export const Route = createFileRoute('/app/lab-catalogue')({
  component: LabCatalogueRoute,
})

function LabCatalogueRoute() {
  const user = useSession((s) => s.user)
  if (!user) return null
  return <LabCataloguePage user={user} />
}
