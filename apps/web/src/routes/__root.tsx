import { Outlet, createRootRoute } from '@tanstack/react-router'
import { ConfirmProvider } from '@/components/ui/confirm-dialog'
import { ActivityBar } from '@/components/ui/busy'
import { PrintAsk } from '@/components/ui/print-ask'

export const Route = createRootRoute({
  // every screen can ask "Are you sure?" before an action (useConfirm)
  component: () => (
    <ConfirmProvider>
      <ActivityBar />
      <PrintAsk />
      <Outlet />
    </ConfirmProvider>
  ),
})
