import type { ReactNode } from 'react'
import {
  ArrowRight,
  FolderLock,
  IdCard,
  KeyRound,
  Languages,
  Lock,
  LogOut,
  type LucideIcon,
  Moon,
  Printer,
  Type,
  UserRound,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { StaffUser, Theme } from '@mmc/shared'
import { usePlacement } from '@/components/dash/identity-banner'
import { card } from '@/components/dash/kit-style'
import { PageBanner } from '@/components/dash/page-banner'
import { LangSwitch } from '@/components/public/lang-switch'
import { PrintChoicesList } from '@/components/staff/print-choices-panel'
import { StaffShell } from '@/components/staff/staff-shell'
import { TextSizeControl } from '@/components/staff/text-size-control'
import { Avatar } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Seg } from '@/components/ui/seg'
import { navForUser } from '@/lib/nav'
import { roleLabel } from '@/lib/roles'
import { useUserActions } from '@/lib/user-actions'
import { cn } from '@/lib/utils'
import { usePrefs } from '@/store/prefs'
import { useSession } from '@/store/session'

/**
 * "My account" (0249): the page the signed-in person's name opens, at the bottom left of the
 * sidebar (PC) or at the top right (tablet, phone). Frank: no pop-up there; one page where
 * every one of those choices is made. Who is signed in, then four blocks: how the screens look
 * on this computer (text size, language, theme), security (lock, PIN, sign out), the person's
 * own profile and papers, and the paper each document prints on. Nothing here is new: each
 * action is the one the person's menu had (lib/user-actions.ts).
 */
export function AccountPage({ user }: { user: StaffUser }) {
  const { t } = useTranslation()
  const actions = useUserActions()
  const idleHours = useSession((s) => s.sessionHours)
  const theme = usePrefs((s) => s.theme)
  const setTheme = usePrefs((s) => s.setTheme)
  // as what and where the person works: the role, each department (with the position held
  // there) and the desk, each said once
  const { data: placement } = usePlacement(user)
  const specialty = placement?.specialty?.trim() || null
  const role = roleLabel(user, t, specialty)
  const places = placement?.departments.length
    ? placement.departments.map((d) =>
        d.position !== 'member' ? `${d.name} (${t(`staff.positions.${d.position}`)})` : d.name,
      )
    : [placement?.department ?? user.headOf].filter((x): x is string => !!x)
  const where = [...places, user.station].filter(
    (x, i, all): x is string => !!x && all.indexOf(x) === i && !role.includes(x),
  )
  const themes: { value: Theme; label: string }[] = [
    { value: 'light', label: t('account.light') },
    { value: 'dim', label: t('account.dark') },
  ]

  return (
    <StaffShell user={user} nav={navForUser(user)}>
      <main className="pc:p-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <PageBanner
          icon={UserRound}
          tint="teal"
          title={t('account.title')}
          lead={t('account.lead')}
        />

        <div className="grid max-w-[1180px] grid-cols-1 gap-4 xl:grid-cols-2">
          {/* WHO IS SIGNED IN */}
          <section
            aria-label={t('identity.aria', { name: user.name })}
            className={cn(
              card,
              'anim-enter flex-row flex-wrap items-center gap-4 p-5 xl:col-span-2',
            )}
          >
            <Avatar name={user.name} size="xl" />
            <div className="min-w-0 flex-[1_1_220px]">
              <div className="text-ink text-[20px] leading-7 font-bold tracking-[-0.02em] break-words">
                {user.name}
              </div>
              <div className="text-ink-2 text-[14px] leading-snug">
                {[role, ...where].join(' · ')}
              </div>
              <div className="text-ink-3 mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[13px] tabular-nums">
                <IdCard size={14} aria-hidden="true" className="flex-none" />
                {user.staffId ? `${user.staffId} · ` : ''}
                {user.username}
              </div>
            </div>
            <p className="text-ink-3 m-0 max-w-full text-[13px] leading-snug">
              {t('session.rule', { count: idleHours })}
            </p>
          </section>

          {/* HOW THE SCREENS LOOK ON THIS COMPUTER */}
          <Block title={t('account.display')}>
            <Row icon={Type} title={t('textSize.title')}>
              <TextSizeControl />
            </Row>
            <Row icon={Languages} title={t('lang.label')}>
              <LangSwitch size="sm" />
            </Row>
            <Row icon={Moon} title={t('account.theme')} hint={t('common.nightUse')}>
              <Seg
                options={themes}
                value={theme}
                onChange={setTheme}
                label={t('account.theme')}
                size="sm"
              />
            </Row>
          </Block>

          {/* SECURITY */}
          <Block title={t('account.security')}>
            <Row icon={Lock} title={t('common.lockNow')} hint={t('common.lockNowHint')}>
              <Button variant="tint-grey" size="md" onClick={actions.lock}>
                <Lock size={16} aria-hidden="true" />
                {t('account.lock')}
              </Button>
            </Row>
            <Row icon={KeyRound} title={t('common.changePin')} hint={t('common.changePinHint')}>
              <Open onClick={actions.changePin} />
            </Row>
            <Row icon={LogOut} title={t('common.signOut')} hint={t('common.backToSite')}>
              <Button variant="danger" size="md" onClick={() => void actions.signOut()}>
                <LogOut size={16} aria-hidden="true" />
                {t('common.signOut')}
              </Button>
            </Row>
          </Block>

          {/* THE PERSON'S OWN PROFILE AND PAPERS */}
          <Block title={t('account.papers')} className="xl:col-span-2">
            <Row icon={UserRound} title={t('common.myProfile')} hint={t('common.myProfileHint')}>
              <Open onClick={actions.myProfile} />
            </Row>
            <Row
              icon={FolderLock}
              title={t('common.myDocuments')}
              hint={t('common.myDocumentsHint')}
            >
              <Open onClick={actions.myDocuments} />
            </Row>
          </Block>

          {/* THE PAPER EACH DOCUMENT PRINTS ON (0207), here instead of a side panel */}
          <Block
            title={t('doc.paper.panel.menu')}
            icon={Printer}
            className="xl:col-span-2"
            id="printing"
          >
            <div className="pt-2">
              <PrintChoicesList />
            </div>
          </Block>
        </div>
      </main>
    </StaffShell>
  )
}

/** One block of the page: a white card with its title. */
function Block({
  title,
  icon: IconC,
  children,
  className,
  id,
}: {
  title: string
  icon?: LucideIcon
  children: ReactNode
  className?: string
  id?: string
}) {
  return (
    <section id={id} className={cn(card, 'anim-enter scroll-mt-4 gap-0 px-5 pt-4 pb-3', className)}>
      <h2 className="text-ink m-0 flex items-center gap-2 text-[16px] leading-6 font-semibold tracking-[-0.015em]">
        {IconC && <IconC size={18} aria-hidden="true" className="text-primary flex-none" />}
        {title}
      </h2>
      {children}
    </section>
  )
}

/** One choice or action: its icon, its name and one grey line, the control at the right
 *  (under the words when the row is short of room). */
function Row({
  icon: IconC,
  title,
  hint,
  children,
}: {
  icon: LucideIcon
  title: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="border-grid flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3 last:border-b-0">
      <span className="bg-primary-tint text-primary inline-flex size-9 flex-none items-center justify-center rounded-[10px]">
        <IconC size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-[1_1_140px]">
        <div className="text-ink text-[14px] leading-snug font-semibold">{title}</div>
        {hint && <div className="text-ink-3 text-[13px] leading-snug">{hint}</div>}
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

/** "Open →": goes to the page where the action is done. */
function Open({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <Button variant="tint-grey" size="md" onClick={onClick}>
      {t('account.open')}
      <ArrowRight size={16} aria-hidden="true" />
    </Button>
  )
}
