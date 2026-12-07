import { useTranslation } from 'react-i18next'
import type { NavItem, StaffUser } from '@mmc/shared'
import { Avatar } from '@/components/ui/avatar'
import { navCountOf, navLinkLabel, useNavCounts } from '@/lib/api/nav-counts'
import { groupNav } from '@/lib/nav'
import { roleLabel } from '@/lib/roles'
import { StaffLink } from './staff-link'
import { CountPill, NavIcon } from './nav-icon'

interface RailProps {
  nav: NavItem[]
  activeId?: string
  /** "Thu 15/10/2026 · 12:45" */
  clock: string
  /** The signed-in person, shown at the bottom (left out: only the clock). */
  user?: StaffUser
}

/**
 * PC sidebar (0246, the clinic's Figma design): deep navy, 220 px and 248 px from a 1536 px
 * screen, over the whole height of the screen. The clinic block at the top (60 px, the height of the top bar) carries the logo on a
 * white rounded tile, the clinic's name in white and the system's line under it. Then the menu
 * in groups (Work, Patients, Finance, Stock, Management, Inbox): a plain label per group (11 px
 * uppercase, the one place uppercase is allowed) and 40 px items with icon and label in a soft
 * blue-grey; the open page is white on a lighter navy with a 3 px mint line at its left (the
 * colours fade in over 160 ms). No coloured blocks: the groups are told apart by their labels
 * and the space between them; a group with nothing for this person is not drawn. The menu
 * scrolls inside itself when the screen is short; the signed-in person and the clock stay at
 * the bottom under a faint rule. An entry with something in it carries its count at the end of
 * the row (0121): a red pill for what waits for the person (My queue, the worklist…), a
 * translucent one for information (In the clinic, bookings…).
 */
export function Rail({ nav, activeId, clock, user }: RailProps) {
  const { t } = useTranslation()
  const groups = groupNav(nav)
  const { data: counts } = useNavCounts()
  return (
    <nav
      aria-label={t('common.mainNav')}
      className="pc:flex bg-rail hidden w-[220px] flex-none flex-col 2xl:w-[248px]"
    >
      <StaffLink
        to="/app"
        aria-label={t('app.staffHome')}
        className="border-rail-line flex min-h-15 flex-none items-center gap-3 border-b px-4 py-2 text-white no-underline"
      >
        <img
          src="/logo.jpg"
          alt=""
          className="size-9 flex-none rounded-[10px] bg-white object-cover"
        />
        <span className="flex min-w-0 flex-col leading-[1.2]">
          {/* the name is never cut: on the 220 px sidebar it takes two lines and the
              system's line under it waits for the wide sidebar */}
          <span className="text-[15px] font-bold tracking-[-0.01em] [text-wrap:balance]">
            {t('app.clinicName')}
          </span>
          <span className="text-rail-label hidden truncate text-[12px] 2xl:block">
            {t('app.shortPlace')}
          </span>
        </span>
      </StaffLink>
      <div className="rail-scroll flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 py-4">
        {groups.map((g) => (
          <div key={g.id} role="group" aria-labelledby={`rail-group-${g.id}`}>
            <div
              id={`rail-group-${g.id}`}
              className="rail-label mb-1.5 px-3 text-[11px] font-bold tracking-[0.12em] uppercase"
            >
              {t(g.labelKey)}
            </div>
            <div className="flex flex-col gap-0.5">
              {g.items.map((n) => {
                const active = n.id === activeId
                const count = navCountOf(n, counts)
                return (
                  <StaffLink
                    key={n.id}
                    to={n.to}
                    aria-current={active ? 'page' : undefined}
                    aria-label={navLinkLabel(t, t(n.labelKey), count)}
                    className="rail-item flex min-h-10 items-center gap-3 rounded-md px-3 py-1.5 text-[14px] leading-tight font-medium no-underline"
                  >
                    <NavIcon id={n.id} name={n.icon} size={18} ring="ring-rail" />
                    {/* a long label (Kinyarwanda) wraps by word instead of being cut */}
                    <span className="min-w-0 [overflow-wrap:normal]">{t(n.labelKey)}</span>
                    {count && <CountPill count={count} />}
                  </StaffLink>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="border-rail-line flex flex-none flex-col gap-2 border-t px-4 py-3">
        {user && (
          <span className="flex min-w-0 items-center gap-2.5">
            <Avatar name={user.name} size="md" className="border-white/15 bg-white/10 text-white" />
            <span className="flex min-w-0 flex-col leading-[1.25]">
              <span className="truncate text-[14px] font-semibold text-white">{user.name}</span>
              <span className="text-rail-label truncate text-[12px]">{roleLabel(user, t)}</span>
            </span>
          </span>
        )}
        <span className="text-rail-label text-[12px] tabular-nums">{clock}</span>
      </div>
    </nav>
  )
}
