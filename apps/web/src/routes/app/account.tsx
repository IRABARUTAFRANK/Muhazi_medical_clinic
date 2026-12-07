import { createFileRoute } from '@tanstack/react-router'
import { AccountPage } from '@/pages/account/account-page'
import { useSession } from '@/store/session'

/** "My account" (0249): the signed-in person's own choices and actions, on one page. */
export const Route = createFileRoute('/app/account')({
  component: AccountRoute,
})

function AccountRoute() {
  const user = useSession((s) => s.user)
  if (!user) return null
  return <AccountPage user={user} />
}
