import { createFileRoute, redirect } from '@tanstack/react-router'
import { TransfersPage } from '@/pages/transfers/transfers-page'
import { useSession } from '@/store/session'

/** 0274: every transfer the clinic keeps, found again with its form, its patient and its visit. */
export const Route = createFileRoute('/app/transfers')({
  // only for people whose menu offers it (who may read one of the three registers of transfers)
  beforeLoad: async () => {
    const user = useSession.getState().user
    if (!user || !(await (await import('@/lib/nav')).menuAllows(user, '/app/transfers')))
      throw redirect({ to: '/app' })
  },
  component: TransfersRoute,
})

function TransfersRoute() {
  const user = useSession((s) => s.user)
  if (!user) return null
  return <TransfersPage user={user} />
}
