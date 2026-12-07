import { useState, type FormEvent } from 'react'
import {
  Activity,
  ALargeSmall,
  BedDouble,
  Building2,
  CalendarClock,
  Check,
  CircleAlert,
  ClipboardList,
  Clock,
  KeyRound,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Settings,
  ShieldCheck,
  type LucideIcon,
  UserPlus,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { DAY_KEYS, type ClinicHours, type DayKey, type StaffUser, type TimeSpan } from '@mmc/shared'
import { IconChip } from '@/components/dash/kit'
import { card, tintClass, type Tint } from '@/components/dash/kit-style'
import { PageBanner } from '@/components/dash/page-banner'
import { TextSizeControl } from '@/components/staff/text-size-control'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { controlClass, Field } from '@/components/ui/field'
import { StaffLink } from '@/components/staff/staff-link'
import { StaffShell } from '@/components/staff/staff-shell'
import { useClinicSettings, useSaveClinicSettings, type ClinicSettings } from '@/lib/api/settings'
import { useConfirm } from '@/lib/confirm'
import { useDayNames } from '@/lib/hooks'
import { navForUser } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { BedsCard } from './beds-card'
import { DisplayScreensCard } from './display-screens-card'
import { VoiceClipsCard } from './voice-clips-card'
import { FlowCard } from './flow-card'
import { InsuranceCard } from './insurance-card'
import { PatientFieldsCard } from './patient-fields-card'
import { PermissionsCard } from './permissions-card'
import { PrintFontsCard } from './print-fonts-card'
import { SessionCard } from './session-card'
import { VitalsCard } from './vitals-card'

const WIDE_KEY = 'mmc.settings.wide'
const readWide = (): boolean => {
  try {
    return localStorage.getItem(WIDE_KEY) === '1'
  } catch {
    return false
  }
}
/** The settings are split into sections; one is shown at a time (remembered on this device). */
type SectionId = 'clinic' | 'hours' | 'beds' | 'security' | 'access' | 'patient' | 'display'
const SECTIONS: { id: SectionId; icon: LucideIcon; tint: Tint }[] = [
  { id: 'clinic', icon: Building2, tint: 'teal' },
  { id: 'hours', icon: Clock, tint: 'amber' },
  { id: 'beds', icon: BedDouble, tint: 'navy' },
  { id: 'security', icon: ShieldCheck, tint: 'coral' },
  { id: 'access', icon: KeyRound, tint: 'violet' },
  { id: 'patient', icon: ClipboardList, tint: 'violet' },
  { id: 'display', icon: ALargeSmall, tint: 'mint' },
]
/** The menu's title and hint of a section ("patient" also holds the vital signs, 0108). */
const sectionKey = (id: SectionId) =>
  id === 'patient' ? 'settings.patientSection' : `settings.sections.${id}`
const SECTION_KEY = 'mmc.settings.section'
const readSection = (): SectionId => {
  try {
    const v = localStorage.getItem(SECTION_KEY) as SectionId | null
    return v && SECTIONS.some((x) => x.id === v) ? v : 'clinic'
  } catch {
    return 'clinic'
  }
}

type DayMode = 'closed' | 'allDay' | 'custom'
const modeOf = (span?: TimeSpan): DayMode =>
  !span ? 'closed' : span[0] === '00:00' && span[1] === '24:00' ? 'allDay' : 'custom'

const PROFILE_FIELDS = [
  'name',
  'tagline',
  'phone',
  'whatsapp',
  'email',
  'sector',
  'district',
  'province',
  'country',
  'tin',
  'moh_licence',
  'fda_licence',
] as const
type ProfileField = (typeof PROFILE_FIELDS)[number]

/** The 38 px control of the hours rows (full width of its grid cell). */
const control = cn(controlClass, 'w-full')
const errorBox =
  'border-red/30 bg-red-bg text-red m-0 flex items-start gap-2 rounded-md border px-3 py-2 text-[14px] font-medium'

/**
 * Clinic settings (manager), in sections chosen from a menu so the page stays short: identity
 * and contacts, opening hours, beds and the price of a night, security (sign-out after hours
 * without activity), patient file fields, and display (text size) with shortcuts.
 */
export function SettingsPage({ user }: { user: StaffUser }) {
  const { t } = useTranslation()
  const dayNames = useDayNames()
  const { data, isLoading, error } = useClinicSettings()
  const save = useSaveClinicSettings()
  const confirm = useConfirm()
  const [draft, setDraft] = useState<ClinicSettings | null>(null)
  const [seededFrom, setSeededFrom] = useState<ClinicSettings | null>(null)
  const [saved, setSaved] = useState(false)
  const [section, setSection] = useState<SectionId>(readSection)
  // 0142: the wide view — the menu as a row on top, the section across the whole page (for the
  // tables: who may do what, the hours); remembered on this device
  const [wide, setWide] = useState<boolean>(readWide)
  const toggleWide = () => {
    setWide((w) => {
      try {
        localStorage.setItem(WIDE_KEY, w ? '0' : '1')
      } catch {
        /* private window: not remembered */
      }
      return !w
    })
  }
  const choose = (id: SectionId) => {
    setSection(id)
    setSaved(false)
    try {
      localStorage.setItem(SECTION_KEY, id)
    } catch {
      /* private window: not remembered */
    }
  }

  // Seed the editable draft from the loaded settings (state derived during render, no effect).
  if (data && seededFrom !== data && draft === null) {
    setSeededFrom(data)
    setDraft(structuredClone(data))
  }

  const setProfile = (k: ProfileField, v: string) =>
    setDraft((d) => (d ? { ...d, profile: { ...d.profile, [k]: v } } : d))
  const setDay = (day: DayKey | 'lab', mode: DayMode, span?: TimeSpan) =>
    setDraft((d) => {
      if (!d) return d
      const hours: ClinicHours = { ...d.hours, days: { ...d.hours.days } }
      const next: TimeSpan | undefined =
        mode === 'closed'
          ? undefined
          : mode === 'allDay'
            ? ['00:00', '24:00']
            : (span ?? ['08:00', '17:00'])
      if (day === 'lab') hours.lab = next
      else if (next) hours.days[day] = next
      else delete hours.days[day]
      return { ...d, hours }
    })

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!draft) return
    // the opening hours, or the clinic's name and contacts (each section has its own form)
    const k = section === 'hours' ? 'confirm.settings.hours' : 'confirm.settings.profile'
    if (
      !(await confirm({
        title: t(`${k}.title`, { name: draft.profile.name ?? '' }),
        body: t(`${k}.body`),
        confirmLabel: t('confirm.settings.saveYes'),
      }))
    )
      return
    setSaved(false)
    await save.mutateAsync(draft)
    setSaved(true)
  }

  const dayLabel = (k: DayKey) => dayNames.long[Number(k)] ?? k

  const saveBar = (
    <>
      {save.error && (
        <p role="alert" className={errorBox}>
          <CircleAlert size={16} aria-hidden="true" className="mt-0.5 flex-none" />
          {t('settings.saveFailed', { message: save.error.message })}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" disabled={save.isPending}>
          <Check size={16} aria-hidden="true" />
          {save.isPending ? t('settings.saving') : t('settings.save')}
        </Button>
        {saved && !save.isPending && (
          <span className="text-green inline-flex items-center gap-1 text-[14px] font-semibold">
            <Check size={16} aria-hidden="true" />
            {t('settings.savedNote')}
          </span>
        )}
      </div>
    </>
  )

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="settings">
      <main className="pc:px-8 pc:pb-10 flex min-h-0 flex-1 flex-col gap-5 overflow-auto p-4">
        <PageBanner
          icon={Settings}
          tint="navy"
          title={t('settings.title')}
          lead={t('settings.leadShort')}
        />

        {error && (
          <p role="alert" className={errorBox}>
            <CircleAlert size={16} aria-hidden="true" className="mt-0.5 flex-none" />
            {t('settings.loadFailed', { message: error.message })}
          </p>
        )}

        <div
          className={cn(
            'grid grid-cols-1 items-start gap-5',
            !wide && 'pc:grid-cols-[280px_minmax(0,1fr)]',
          )}
        >
          {/* Section menu: a column on PC (a row of tabs in the wide view), a row on tablets */}
          <nav
            aria-label={t('settings.title')}
            className={cn(
              card,
              'flex-row flex-wrap gap-1 p-2',
              !wide && 'pc:sticky pc:top-0 pc:flex-col pc:flex-nowrap',
            )}
          >
            {/* the wide view toggle first (PC only): the menu as a row and the section across the page */}
            <button
              type="button"
              onClick={toggleWide}
              aria-pressed={wide}
              className="text-ink-2 hover:bg-hover pc:flex border-border hidden items-center gap-3 rounded-md border border-dashed px-3 py-2 text-left text-[13px] font-semibold transition-colors duration-120"
            >
              <span className="bg-hover inline-flex size-9 flex-none items-center justify-center rounded-md">
                {wide ? (
                  <Minimize2 size={18} aria-hidden="true" />
                ) : (
                  <Maximize2 size={18} aria-hidden="true" />
                )}
              </span>
              {t(wide ? 'settings.narrowView' : 'settings.wideView')}
            </button>
            {SECTIONS.map((sec) => {
              const on = section === sec.id
              return (
                <button
                  key={sec.id}
                  type="button"
                  aria-current={on ? 'page' : undefined}
                  onClick={() => choose(sec.id)}
                  className={cn(
                    // wide enough for a title on one line: two per row on a tablet, one on a phone
                    'flex flex-[1_1_15rem] items-center gap-3 rounded-md px-3 py-2 text-left transition-colors duration-120',
                    !wide && 'pc:flex-none',
                    on ? 'bg-primary-tint text-primary' : 'text-ink hover:bg-hover',
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex size-9 flex-none items-center justify-center rounded-md',
                      tintClass[sec.tint],
                    )}
                  >
                    <sec.icon size={18} aria-hidden="true" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold">
                      {t(`${sectionKey(sec.id)}.title`)}
                    </span>
                    <span
                      className={cn(
                        'hidden text-[12px] leading-snug',
                        !wide && 'pc:block',
                        on ? 'text-primary' : 'text-ink-3',
                      )}
                    >
                      {t(`${sectionKey(sec.id)}.hint`)}
                    </span>
                  </span>
                </button>
              )
            })}
          </nav>

          {/* a container: what is inside folds by the room it really has (the menu beside it and
              the text size make the window's width a poor guide) */}
          <div className="@container flex min-w-0 flex-col gap-4">
            {section === 'clinic' && draft && (
              <form onSubmit={submit} className="flex flex-col gap-4">
                <Card className="anim-enter">
                  <CardHeader hue="grey">
                    <span className="flex items-center gap-2.5">
                      <IconChip icon={Building2} tint="teal" />
                      {t('settings.profile.title')}
                    </span>
                    <span className="text-ink-3 text-xs">{isLoading ? '…' : ''}</span>
                  </CardHeader>
                  <CardBody className="gap-3">
                    <p className="text-ink-2 m-0 text-[14px]">{t('settings.profile.lead')}</p>
                    <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3">
                      {PROFILE_FIELDS.map((k) => (
                        <Field
                          key={k}
                          label={t(`settings.profile.fields.${k}`)}
                          value={String(draft.profile[k] ?? '')}
                          onChange={(e) => setProfile(k, e.target.value)}
                          type={
                            k === 'email'
                              ? 'email'
                              : k === 'phone' || k === 'whatsapp'
                                ? 'tel'
                                : 'text'
                          }
                          required={k === 'name' || k === 'phone'}
                        />
                      ))}
                    </div>
                    {saveBar}
                  </CardBody>
                </Card>
              </form>
            )}
            {/* the clinic works with insurers (0115) */}
            {section === 'clinic' && <InsuranceCard />}
            {/* the typeface of the printed papers (0253) */}
            {section === 'clinic' && <PrintFontsCard />}

            {section === 'hours' && draft && (
              <form onSubmit={submit} className="flex flex-col gap-4">
                <Card className="anim-enter">
                  <CardHeader>
                    <span className="flex items-center gap-2.5">
                      <IconChip icon={Clock} tint="amber" />
                      {t('settings.hours.title')}
                    </span>
                    <span className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="tint-amber"
                        onClick={() => {
                          for (const k of DAY_KEYS) setDay(k, 'allDay')
                          setDay('lab', 'allDay')
                        }}
                      >
                        <Clock size={16} aria-hidden="true" />
                        {t('settings.hours.all247')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="tint-amber"
                        onClick={() => {
                          for (const k of DAY_KEYS)
                            setDay(k, k === '0' ? 'closed' : 'custom', ['08:00', '17:00'])
                          setDay('lab', 'custom', ['08:00', '17:00'])
                        }}
                      >
                        <CalendarClock size={16} aria-hidden="true" />
                        {t('settings.hours.officeHours')}
                      </Button>
                    </span>
                  </CardHeader>
                  <CardBody className="gap-3">
                    <p className="text-ink-2 m-0 text-[14px]">{t('settings.hours.lead')}</p>
                    <div className="flex flex-col">
                      <div className="text-ink-3 border-border hidden min-h-10 grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(96px,1fr)_minmax(96px,1fr)] items-center gap-2 border-b text-[12px] font-normal @lg:grid">
                        <span>{t('settings.hours.day')}</span>
                        <span>{t('settings.hours.mode')}</span>
                        <span>{t('settings.hours.open')}</span>
                        <span>{t('settings.hours.close')}</span>
                      </div>
                      {(['1', '2', '3', '4', '5', '6', '0'] as DayKey[]).map((k) => (
                        <HoursRow
                          key={k}
                          label={dayLabel(k)}
                          span={draft.hours.days[k]}
                          onChange={(mode, span) => setDay(k, mode, span)}
                        />
                      ))}
                      <HoursRow
                        label={t('settings.hours.lab')}
                        span={draft.hours.lab}
                        onChange={(mode, span) => setDay('lab', mode, span)}
                      />
                    </div>
                    {saveBar}
                  </CardBody>
                </Card>
              </form>
            )}

            {section === 'beds' && <BedsCard />}
            {section === 'hours' && <FlowCard />}

            {section === 'security' && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <SessionCard />
              </div>
            )}

            {section === 'access' && <PermissionsCard />}
            {section === 'patient' && <PatientFieldsCard />}
            {/* the vital signs the forms show: with what the patient file records (0108) */}
            {section === 'patient' && <VitalsCard />}

            {section === 'display' && (
              <>
                <Card className="anim-enter">
                  <CardHeader hue="grey">
                    <span className="flex items-center gap-2.5">
                      <IconChip icon={ALargeSmall} tint="violet" />
                      {t('textSize.title')}
                    </span>
                  </CardHeader>
                  <CardBody className="gap-3">
                    <p className="text-ink-2 m-0 text-[14px]">{t('textSize.leadSynced')}</p>
                    <div className="max-w-[520px]">
                      <TextSizeControl full />
                    </div>
                  </CardBody>
                </Card>
                <Card className="anim-enter">
                  <CardHeader hue="grey">
                    <span className="flex items-center gap-2.5">
                      <IconChip icon={LayoutDashboard} tint="teal" />
                      {t('settings.manage.title')}
                    </span>
                  </CardHeader>
                  <CardBody className="grid grid-cols-1 gap-2 @sm:grid-cols-2 @3xl:grid-cols-4">
                    <Shortcut
                      to="/app/dashboard"
                      icon={<LayoutDashboard size={18} />}
                      label={t('nav.dashboard')}
                    />
                    <Shortcut
                      to="/app/register"
                      icon={<UserPlus size={18} />}
                      label={t('register.title')}
                    />
                    <Shortcut
                      to="/app/vitals"
                      icon={<Activity size={18} />}
                      label={t('triage.title')}
                    />
                    <Shortcut to="/app/staff" icon={<Users size={18} />} label={t('staff.title')} />
                  </CardBody>
                </Card>
                {/* the TVs at the waiting side (0114) */}
                <DisplayScreensCard />
                <VoiceClipsCard />
              </>
            )}

            <p className="text-ink-3 m-0 text-xs">
              {t('settings.you', { id: user.staffId ?? '—', name: user.name })}
            </p>
          </div>
        </div>
      </main>
    </StaffShell>
  )
}

function Shortcut({ to, icon, label }: { to: string; icon: React.ReactNode; label: string }) {
  return (
    <StaffLink
      to={to}
      className={cn(
        buttonVariants({ variant: 'default' }),
        'min-h-14 justify-start gap-2 px-3 text-left',
      )}
    >
      {icon}
      <span className="min-w-0 leading-tight">{label}</span>
    </StaffLink>
  )
}

/** One compact row per day: name, mode, and the hours when they are custom. */
function HoursRow({
  label,
  span,
  onChange,
}: {
  label: string
  span?: TimeSpan
  onChange: (mode: DayMode, span?: TimeSpan) => void
}) {
  const { t } = useTranslation()
  const mode = modeOf(span)
  return (
    <div className="border-grid hover:bg-hover grid min-h-10 grid-cols-[110px_minmax(0,1fr)] items-center gap-2 border-b py-1.5 transition-colors duration-120 last:border-b-0 @lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(96px,1fr)_minmax(96px,1fr)]">
      <span className="text-[14px] font-medium">{label}</span>
      <select
        aria-label={`${label} · ${t('settings.hours.mode')}`}
        className={control}
        value={mode}
        onChange={(e) => {
          const next = e.target.value as DayMode
          // Keep real custom hours; coming from "24 hours" or "closed" start from office hours.
          onChange(next, next === 'custom' && mode === 'custom' ? span : undefined)
        }}
      >
        <option value="allDay">{t('settings.hours.allDay')}</option>
        <option value="custom">{t('settings.hours.custom')}</option>
        <option value="closed">{t('settings.hours.closed')}</option>
      </select>
      {mode === 'custom' && span ? (
        <>
          <input
            type="time"
            aria-label={`${label} · ${t('settings.hours.open')}`}
            className={cn(control, 'col-start-2 @lg:col-start-auto')}
            value={span[0]}
            onChange={(e) => onChange('custom', [e.target.value, span[1]])}
          />
          <input
            type="time"
            aria-label={`${label} · ${t('settings.hours.close')}`}
            className={cn(control, 'col-start-2 @lg:col-start-auto')}
            value={span[1]}
            onChange={(e) => onChange('custom', [span[0], e.target.value])}
          />
        </>
      ) : (
        <span className="text-ink-3 hidden text-[13px] @lg:col-span-2 @lg:block">
          {mode === 'allDay' ? '00:00 – 24:00' : '—'}
        </span>
      )}
    </div>
  )
}
