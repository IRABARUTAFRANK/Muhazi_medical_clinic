import { useTranslation } from 'react-i18next'
import type { NavItem, StaffUser } from '@mmc/shared'
import { navCountOf, navLinkLabel, useNavCounts } from '@/lib/api/nav-counts'
import { groupNav } from '@/lib/nav'
import { roleLabel } from '@/lib/roles'
import { StaffLink } from './staff-link'
import { CountPill, NavIcon } from './nav-icon'

interface RailProps {
  nav: NavItem[]
  activeId?: string
  /** Kept for callers: the sidebar no longer shows the clock (0249). */
  clock?: string
  /** The signed-in person, shown at the bottom. */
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
 * scrolls inside itself when the screen is short. 0249: the signed-in person stands at the
 * bottom left under a faint rule, as the design places them: the name and the role only, in as
 * little room as they need (Frank: nothing else there, no Settings line, no clock, no picture);
 * a click on them opens the "My account" page (theme, text size, PIN, profile, sign out):
 * a page, not a pop-up, as Frank asked. An entry
 * with something in it carries its count at the end of
 * the row (0121): a red pill for what waits for the person (My queue, the worklist…), a
 * translucent one for information (In the clinic, bookings…).
 */
export function Rail({ nav, activeId, user }: RailProps) {
  const { t } = useTranslation()
  const groups = groupNav(nav)
  // "Muhazi" large, "Medical Clinic" small under it, as the design writes the name
  const [nameTop, ...nameRest] = t('app.clinicName').split(' ')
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
          <span className="text-[16px] font-bold tracking-[0.01em]">{nameTop}</span>
          {nameRest.length > 0 && (
            <span className="text-rail-label text-[12px]">{nameRest.join(' ')}</span>
          )}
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
      {user && (
        <div className="border-rail-line flex-none border-t px-3 py-1.5">
          <StaffLink
            to="/app/account"
            title={t('account.title')}
            className="rail-item flex flex-col rounded-md px-3 py-1.5 leading-[1.3] no-underline"
          >
            {/* the name and the role, nothing else: they wrap by word, never cut */}
            <span className="text-[14px] font-semibold text-white">{user.name}</span>
            <span className="text-rail-label text-[12px]">{roleLabel(user, t)}</span>
          </StaffLink>
        </div>
      )}
    </nav>
  )
}
