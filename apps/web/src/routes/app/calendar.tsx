import { createFileRoute, redirect } from '@tanstack/react-router'
import { CalendarPage } from '@/pages/calendar/calendar-page'
import { useSession } from '@/store/session'

/** The own calendar of who can be booked (doctor, sonographer, nurse, midwife); the manager
 *  keeps anyone's. */
export const Route = createFileRoute('/app/calendar')({
  // ?user= opens that doctor's calendar (the manager, from the calendars board)
  validateSearch: (search: Record<string, unknown>): { user?: string } => ({
    user: typeof search.user === 'string' ? search.user : undefined,
  }),
  // for whoever the menu offers "Calendar" to (0255: a nurse or a midwife was sent back to Home
  // by a list of roles kept here, though her menu showed the page and the database took her hours)
  beforeLoad: async () => {
    const user = useSession.getState().user
    if (!user || !(await (await import('@/lib/nav')).menuAllows(user, '/app/calendar')))
      throw redirect({ to: '/app' })
  },
  component: Page,
})

function Page() {
  const user = useSession((s) => s.user)
  const { user: whose } = Route.useSearch()
  if (!user) return null
  return <CalendarPage key={whose ?? 'me'} user={user} initialUser={whose} />
}
