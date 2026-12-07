import { useTranslation } from 'react-i18next'
import type { StaffUser, SyncState } from '@mmc/shared'
import { LangSwitch } from '@/components/public/lang-switch'
import { Logo } from '@/components/public/logo'
import { GlobalSearch } from './global-search'
import { NotificationBell } from './notification-bell'
import { SyncBadge } from './sync-badge'
import { UserMenu } from './user-menu'

interface TopBarProps {
  user: StaffUser
  sync: SyncState
  onOpenSheet: () => void
  /** The open page's name, after the clinic's in the breadcrumb ("Clinic / Patients / History"). */
  title?: string
  /** The sidebar group the page belongs to, between the clinic and the page. */
  group?: string
}

/**
 * Top bar on every staff screen (0246, the design's): 60 px on a PC (the height of the
 * sidebar's clinic block), white at 94 % with a 14 px blur (.topbar), a 1 px bottom border. On a PC the sidebar
 * carries the logo, so the bar starts with the search field, then (wide screens) "Group / Page", then the
 * search field, sync state, bell, user menu and the language switch. Tablets and phones have
 * no sidebar: the logo comes first, and the search gets a second row.
 */
export function TopBar({ user, sync, onOpenSheet, title, group }: TopBarProps) {
  const { t } = useTranslation()
  return (
    <header className="topbar border-border relative z-[6] flex-none border-b">
      {/* PC: one 60 px row */}
      <div className="pc:flex hidden h-15 items-center gap-3 px-5 xl:px-6">
        {/* the search comes first, as in the design, and gives its room back when the row is
            short */}
        <GlobalSearch user={user} className="max-w-[440px] min-w-[180px] flex-[0_1_440px]" />
        {/* where the person is ("Group / Page"): on a wide screen only (1600 px). The sidebar
            marks the open page and the page carries its own large title, so a laptop keeps the
            row for the search and the person */}
        <span className="text-ink-3 wide:flex hidden min-w-0 flex-1 items-center gap-1.5 text-[14px]">
          {group && group !== title && (
            <>
              <span className="max-w-[40%] flex-none truncate">{group}</span>
              <span className="text-ink-4" aria-hidden="true">
                /
              </span>
            </>
          )}
          {title && (
            // a long page name (Répertoire des examens de laboratoire) takes a second line of
            // the row instead of being cut
            <span
              className="text-ink line-clamp-2 min-w-0 leading-[1.15] font-medium [text-wrap:balance]"
              title={title}
            >
              {title}
            </span>
          )}
        </span>
        <span className="ml-auto flex flex-none items-center gap-3">
          <SyncBadge state={sync} />
          <NotificationBell user={user} />
          <UserMenu user={user} />
          <span className="hidden flex-none xl:inline-flex">
            <LangSwitch size="sm" />
          </span>
        </span>
      </div>
      {/* Tablet and phone: two rows. Phones keep only the logo, bell and person on the first
          row (sync state and language live in the "More" sheet) and the search on the second. */}
      <div className="pc:hidden flex flex-col gap-1.5 px-3 py-1.5 sm:px-4">
        <div className="flex h-10 items-center gap-2 sm:gap-3">
          <Logo
            to="/app"
            size="md"
            compact
            subtitle={t('app.shortPlace')}
            ariaLabel={t('app.staffHome')}
            className="min-w-0 [&_img]:size-7 [&_span>span:first-child]:text-[14px] [&_span>span:first-child]:font-semibold"
          />
          <span className="flex-1" />
          <span className="hidden md:inline-flex">
            <SyncBadge state={sync} />
          </span>
          <NotificationBell user={user} />
          <span className="hidden lg:inline-flex">
            <LangSwitch size="sm" />
          </span>
          <UserMenu user={user} onOpenSheet={onOpenSheet} />
        </div>
        <GlobalSearch user={user} />
      </div>
    </header>
  )
}
