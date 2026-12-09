import { createFileRoute, redirect } from '@tanstack/react-router'
import { MaternityPage } from '@/pages/maternity/maternity-page'
import { useSession } from '@/store/session'

/** 0265: the pregnancies followed, the women in labour, the babies born at the clinic. */
export const Route = createFileRoute('/app/maternity')({
  // only for people whose menu offers it (whoever records births, and the manager)
  beforeLoad: async () => {
    const user = useSession.getState().user
    if (!user || !(await (await import('@/lib/nav')).menuAllows(user, '/app/maternity')))
      throw redirect({ to: '/app' })
  },
  component: MaternityRoute,
})

function MaternityRoute() {
  const user = useSession((s) => s.user)
  if (!user) return null
  return <MaternityPage user={user} />
}
