import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BedDouble,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  HeartPulse,
  ListTodo,
  MessageSquare,
  RefreshCw,
  Search,
  Siren,
  Syringe,
  Stethoscope,
  UserPlus,
  UserRoundCheck,
  Users,
  Workflow,
  Wrench,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSearchPeriod } from '@/lib/period'
import type { DashboardRange } from '@/lib/api/dashboard'
import { PeriodCustom, PeriodSeg } from '@/components/dash/period-filter'
import { formatTime, type StaffUser } from '@mmc/shared'
import { DoctorCalendarsSection } from '@/components/calendar/doctor-calendars-section'
import { IdentityBanner } from '@/components/dash/identity-banner'
import { Empty, Hint, Kpi, ListRows, Panel, Pill, SectionTitle } from '@/components/dash/kit'
import { NoticesPanel } from '@/components/dash/notices-panel'
import { AccessApprovalsPanel } from '@/components/privacy/approvals'
import { periodSearch, useAnalyticsLink } from '@/components/dash/analytics-links'
import { HandoverPanel } from './handover-panel'
import { greetingFor, triageIcon, type Tint } from '@/components/dash/kit-style'
import { Button, actionLink, buttonVariants } from '@/components/ui/button'
import { ShownList } from '@/components/ui/list-tools'
import { StaffLink } from '@/components/staff/staff-link'
import { StaffShell } from '@/components/staff/staff-shell'
import { useDeskSummary, type DeskSummary } from '@/lib/api/desk'
import { useMySummary, type MySummary } from '@/lib/api/my'
import {
  AppointmentsPanel,
  BedsPanel,
  FilesToCompletePanel,
  InquiriesPanel,
  TasksPanel,
} from './desk-panels'
import { onePerPool, openItems, type QueueItem } from '@/lib/api/visits'
import { navForUser } from '@/lib/nav'
import { isLive } from '@/lib/supabase'
import { useCan, useSwitchedOff } from '@/lib/api/permissions'
import { NotAllowedNotice } from '@/components/clinical/perm-gate'
import { cn } from '@/lib/utils'
import { CallsPanel } from './calls-panel'
import { OverduePanel } from './overdue-panel'
import { useOverdueNotices } from '@/lib/api/desk-ops'
import { useDeskOrders } from '@/lib/api/lab'
import { visitBlocks } from '@/lib/visit-blocks'
import { LabVisitBlock } from '../lab/lab-visit-block'
import { ErrorBox, ToAcceptSection } from './role-panels'
import { useNow } from '@/lib/hooks'
import { TREATING_DESKS } from '@/lib/api/desks'
import { DeskBlocks } from './home-desks'
import { useHomeDesks } from './home-desks-rules'
import { MyWorkPanel, WaitingForMePanel } from './my-panels'
import { useState } from 'react'
import { dueAtOf, useMyNurseOrders, type NurseOrder } from '@/lib/api/nurse-orders'
import { kigaliDayOf } from '@/lib/order-plan'
import { NurseOrderRow } from '@/components/clinical/nurse-order-row'
import { useHanded } from '@/pages/stock/pharmacy/handed'
import { HandedStrip } from '@/pages/stock/pharmacy/parts'
import { Flash } from '@/components/ui/flash'
import { WORK_OF, type LinkFn } from './my-work'

export type DeskRole = 'receptionist' | 'nurse'

/**
 * Front-desk and nursing dashboards, in the manager dashboard's design (same kit, same
 * motion), and personal since 0120: the tiles and lists are the signed-in person's own.
 * First "Waiting for me" (the patients sent to me by name, then my desks' queue), then "My
 * work" (what I did in the period, each with Details), then my calls, notices and approvals,
 * then the tools of my desk (reception: the day's bookings and inquiries, the files to
 * complete; the nurse: the nursing requests, beds and tasks). The clinic's totals are not
 * here: they belong to the manager dashboard.
 */
export function DeskDashboard({ user, role }: { user: StaffUser; role: DeskRole }) {
  const { t } = useTranslation()
  const now = new Date()
  // the figures of the chosen period (today by default; lists of what waits now stay "now")
  const period = useSearchPeriod('today')
  const days = period.range === 'today' ? null : { from: period.from, to: period.to }
  const periodWord = t(`dashboard.period.${period.range}`)
  // my own figures: my queue, my work (0120)
  const { data: my, error, isFetching, refetch, dataUpdatedAt } = useMySummary(days)
  // the desk's own tools (the day's bookings, the inquiries to answer, the beds): no clinic
  // total of it is shown
  const { data: desk } = useDeskSummary(days)
  // the figures open their detailed view on the Analytics page: my own views (0102), or a
  // head's and the manager's "Who did what"
  const link = useAnalyticsLink(periodSearch(period))
  const can = useCan(user)
  // 0153: reception is told of the requests and bookings past their time while home is open
  useOverdueNotices(can('appointment.approve'))
  // the desk's own work the manager has switched off: said once, at the top
  const switchedOff = useSwitchedOff(user)
  // the desks the person works at (their departments decide, 0085): each block of a desk shows
  // only to those who work there
  const { has } = useHomeDesks(user)
  const myRows = my ? onePerPool(openItems(my.waiting)) : []

  const greeting = greetingFor(user.name, t)
  const nurse = role === 'nurse'
  // a desk counts here with the manager's switch for its work (vital signs, starting visits)
  const triage = has('triage') && can('vitals.write')
  const reception = has('reception') && can('visit.start')
  const nursing = has('nursing')
  // the primary button: vitals at triage (nurse), registering at reception
  const primary = nurse ? triage : reception
  const kind = nurse ? 'nurse' : 'reception'
  // the kinds of my work this home lists first (a nurse who also registers: her registrations)
  const kinds = [...WORK_OF[kind], ...(nurse && has('reception') ? ['registered'] : [])]

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="home">
      <main className="pc:p-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        {/* WHO IS SIGNED IN */}
        <IdentityBanner
          user={user}
          greeting={greeting}
          action={
            <>
              {primary && (
                <StaffLink
                  to={nurse ? '/app/vitals' : '/app/register'}
                  className={buttonVariants({ variant: 'primary', size: 'md' })}
                >
                  {nurse ? (
                    <HeartPulse size={16} aria-hidden="true" />
                  ) : (
                    <UserPlus size={16} aria-hidden="true" />
                  )}
                  {t(nurse ? 'desk.nurse.takeVitals' : 'dashboard.registerPatient')}
                </StaffLink>
              )}
            </>
          }
        />

        {/* TOOLBAR */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-ink-2 flex min-w-[min(240px,100%)] flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <ClipboardCheck size={16} aria-hidden="true" className="text-primary" />
              {t(`desk.${role}.subtitle`)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={15} aria-hidden="true" className="text-ink-3" />
              {t('dashboard.subtitleUpdated', {
                time: formatTime(dataUpdatedAt ? new Date(dataUpdatedAt) : now),
              })}
            </span>
            {!isLive && <span className="text-ink-3">{t('dashboard.sampleData')}</span>}
          </div>
          <StaffLink
            to="/app/patients"
            className="border-border bg-surface text-ink-3 hover:bg-hover wide:flex hidden h-9 w-[260px] items-center gap-2 rounded-full border px-3 text-[14px] no-underline"
          >
            <Search size={16} aria-hidden="true" />
            <span className="min-w-0 truncate">{t('common.searchPatient')}</span>
          </StaffLink>
          <PeriodSeg period={period}>
            <Button
              variant="tint-grey"
              size="icon"
              onClick={() => void refetch()}
              loading={isFetching}
              aria-label={t('dashboard.refresh')}
              title={t('dashboard.refresh')}
            >
              {!isFetching && <RefreshCw size={16} aria-hidden="true" />}
            </Button>
          </PeriodSeg>
          {nurse && reception && (
            <StaffLink to="/app/register" className={buttonVariants({ size: 'md' })}>
              <UserPlus size={16} aria-hidden="true" />
              {t('dashboard.registerPatient')}
            </StaffLink>
          )}
          <PeriodCustom period={period} className="basis-full" />
        </div>

        {error && <ErrorBox>{t('dashboard.loadFailed', { message: error.message })}</ErrorBox>}

        {role === 'nurse' && switchedOff('vitals.write') && (
          <NotAllowedNotice feature="vitals.write" compact />
        )}
        {switchedOff('visit.start') && <NotAllowedNotice feature="visit.start" compact />}

        {!my && !error && (
          <div
            className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(230px,1fr))] sm:gap-3"
            aria-busy="true"
          >
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="skeleton h-[130px] rounded-md" />
            ))}
          </div>
        )}

        {my && (
          <div className="flex flex-col gap-4">
            {nurse ? (
              <NurseTiles
                my={my}
                rows={myRows}
                desk={desk}
                range={period.range}
                link={link}
                triage={triage}
                nursing={nursing}
              />
            ) : (
              <ReceptionTiles my={my} desk={desk} range={period.range} link={link} />
            )}

            {/* a nurse keeps a calendar (0094): the bookings made with them, to accept, under the
                tiles while there is something to answer */}
            {nurse && <ToAcceptSection />}

            {/* Patients a colleague hands over to me (Take / Decline), and mine waiting (0088) */}
            {nurse && <HandoverPanel />}

            {/* 0127: the doctors' orders to carry out (acts, drugs to give), mine first */}
            {nurse && (
              <NurseOrdersSection
                nursing={nursing}
                canAct={can('clinical.write')}
                myId={user.id}
                isManager={user.role === 'manager'}
              />
            )}

            {/* WAITING FOR ME: sent to me by name first, then my desks' queue */}
            <section className="flex flex-col gap-3">
              <SectionTitle icon={UserRoundCheck}>{t('my.section')}</SectionTitle>
              <div className="pc:grid-cols-[minmax(0,1.4fr)_minmax(min(20rem,45%),1fr)] grid grid-cols-1 gap-4">
                <WaitingForMePanel
                  summary={my}
                  rowAction={nurse ? 'call' : 'open'}
                  done={nurse ? (my.work.vitals ?? 0) : (my.work.visitsStarted ?? 0)}
                />
                {nurse ? <UrgentPanel rows={myRows} /> : <FilesToCompletePanel i={2} />}
              </div>
            </section>

            {/* MY WORK in the period, then what is addressed to me */}
            <section className="flex flex-col gap-3">
              <SectionTitle icon={ListTodo}>{t('my.work', { period: periodWord })}</SectionTitle>
              <div className="pc:grid-cols-[minmax(0,1.4fr)_minmax(min(20rem,45%),1fr)] grid grid-cols-1 gap-4">
                <MyWorkPanel
                  summary={my}
                  periodWord={periodWord}
                  kinds={kinds}
                  link={link}
                  user={user}
                  i={1}
                />
                <div className="flex min-w-0 flex-col gap-4">
                  {/* Colleagues calling for the next patient, help requests */}
                  <CallsPanel user={user} />
                  <AccessApprovalsPanel user={user} />
                  <NoticesPanel limit={4} />
                </div>
              </div>
            </section>

            {/* THE TOOLS OF MY DESK */}
            <section className="@container flex flex-col gap-3">
              <SectionTitle icon={Wrench}>{t('my.tools')}</SectionTitle>
              {/* the nurse's three panels sit side by side only when the section itself is
                  1024 px wide (each keeps about 330 px); before that two in a row and the beds
                  under them on the whole width (the bed cards need the room) */}
              <div
                className={cn(
                  'grid grid-cols-1 gap-4',
                  nurse ? 'pc:grid-cols-2 @5xl:grid-cols-3' : 'pc:grid-cols-2',
                )}
              >
                {nurse ? (
                  <>
                    {/* the orders done at Nursing (a dressing, an injection course…) */}
                    {has(TREATING_DESKS) && <NursingOrdersPanel />}
                    {nursing && (
                      <>
                        <BedsPanel
                          userRole={user.role}
                          className={
                            has(TREATING_DESKS)
                              ? 'pc:order-last pc:col-span-2 @5xl:order-none @5xl:col-span-1'
                              : 'pc:col-span-2'
                          }
                          canAct={can('clinical.write')}
                        />
                        <TasksPanel
                          canAct={can('clinical.write')}
                          className={
                            has(TREATING_DESKS) ? undefined : 'pc:col-span-2 @5xl:col-span-1'
                          }
                        />
                      </>
                    )}
                    {!nursing && !has(TREATING_DESKS) && (
                      <Panel i={1} icon={Workflow} tint="teal" title={t('my.tools')}>
                        <Empty>{t('my.noTools')}</Empty>
                      </Panel>
                    )}
                  </>
                ) : (
                  <>
                    <AppointmentsPanel
                      canAct={can('appointment.approve')}
                      canArrive={can('visit.start')}
                      limit={6}
                      footer={
                        <StaffLink
                          to="/app/appointments"
                          className={cn(actionLink, 'self-start text-[13px]')}
                        >
                          {t('ops.appts.all')}
                          <ArrowRight size={14} aria-hidden="true" />
                        </StaffLink>
                      }
                    />
                    {/* 0153: shown only when a booking or a request is past its time */}
                    <OverduePanel
                      i={2}
                      canAct={can('appointment.approve')}
                      canArrive={can('visit.start')}
                      hideWhenEmpty
                    />
                    <InquiriesPanel canAct={can('appointment.approve')} />
                  </>
                )}
              </div>
            </section>
          </div>
        )}
        {/* the desks the person's departments give besides this one (the lab, the pharmacy…) */}
        <DeskBlocks user={user} kind={nurse ? 'nurse' : 'reception'} />
        <DoctorCalendarsSection user={user} />
      </main>
    </StaffShell>
  )
}

/* ---------------------------------------------------------------- tiles */

/* No average waiting time on these tiles: the waiting times (completed waits, median and 90th
   percentile) are on the Analytics page, Waiting times. */

/** "+2 vs yesterday" / "same as the period before", for a count of my work. */
function useVsBefore(range: DashboardRange) {
  const { t } = useTranslation()
  const before = range === 'today' ? 'Yesterday' : 'Before'
  return (now: number, prev: number, upIsGood: boolean | null = null) => {
    const diff = now - prev
    return {
      text:
        diff === 0
          ? t(`desk.sameAs${before}`)
          : t(`desk.vs${before}`, { change: `${diff > 0 ? '+' : '−'}${Math.abs(diff)}` }),
      good: upIsGood === null || diff === 0 ? null : upIsGood ? diff > 0 : diff < 0,
      up: diff === 0 ? null : diff > 0,
    }
  }
}

function ReceptionTiles({
  my,
  desk,
  range,
  link,
}: {
  my: MySummary
  desk: DeskSummary | undefined
  range: DashboardRange
  link: LinkFn
}) {
  const { t } = useTranslation()
  const vs = useVsBefore(range)
  const today = t(`dashboard.period.${range}`)
  const w = my.work
  const p = my.workPrev
  const waiting = my.counts.sentToMe + my.counts.atMyDesks
  return (
    <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))] sm:gap-3">
      <Kpi
        i={0}
        icon={Users}
        tint="amber"
        label={t('my.tiles.waitingForMe')}
        value={waiting}
        unit={t('dashboard.units.now')}
        delta={
          my.counts.sentToMe > 0
            ? { text: t('my.sentToMe', { count: my.counts.sentToMe }), good: null, up: null }
            : undefined
        }
        to={link('waitingNow')}
      />
      <Kpi
        i={1}
        icon={UserPlus}
        tint="teal"
        label={t('my.tiles.registeredByMe')}
        value={w.registered ?? 0}
        unit={today}
        delta={vs(w.registered ?? 0, p.registered ?? 0)}
        to={link('registrations')}
      />
      <Kpi
        i={2}
        icon={Stethoscope}
        tint="mint"
        label={t('my.tiles.visitsByMe')}
        value={w.visitsStarted ?? 0}
        unit={today}
        delta={vs(w.visitsStarted ?? 0, p.visitsStarted ?? 0)}
        to={link('arrivals')}
      />
      <Kpi
        i={3}
        icon={CalendarCheck}
        tint="violet"
        label={t('desk.tiles.appointments')}
        value={desk?.tiles.apptsToday ?? 0}
        unit={today}
        to={link('bookings')}
      />
      <Kpi
        i={4}
        icon={MessageSquare}
        tint="teal"
        label={t('desk.tiles.inquiries')}
        value={desk?.tiles.inquiriesPending ?? 0}
        unit={t('desk.units.toAnswer')}
        delta={
          (desk?.tiles.inquiriesPending ?? 0) > 0
            ? { text: t('desk.answerSoon'), good: false, up: null }
            : undefined
        }
        to={link('bookings')}
      />
    </div>
  )
}

function NurseTiles({
  my,
  rows,
  desk,
  range,
  link,
  triage,
  nursing,
}: {
  my: MySummary
  /** My waiting rows (one per shared patient). */
  rows: QueueItem[]
  desk: DeskSummary | undefined
  range: DashboardRange
  link: LinkFn
  /** Works at triage with "Record vital signs": the triage and vital-sign tiles. */
  triage: boolean
  /** Works at Nursing: the beds. */
  nursing: boolean
}) {
  const { t } = useTranslation()
  const vs = useVsBefore(range)
  const w = my.work
  const p = my.workPrev
  const waiting = my.counts.sentToMe + my.counts.atMyDesks
  // among MY waiting patients: those still without any measurement, the red ones
  const toMeasure = rows.filter((r) => !r.vitalsAt && !r.startedAt).length
  const red = rows.filter((r) => r.triage === 'red' && !r.startedAt).length
  return (
    <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(230px,1fr))] sm:gap-3">
      <Kpi
        i={0}
        icon={Users}
        tint="amber"
        label={t('my.tiles.waitingForMe')}
        value={waiting}
        unit={t('dashboard.units.now')}
        delta={
          my.counts.sentToMe > 0
            ? { text: t('my.sentToMe', { count: my.counts.sentToMe }), good: null, up: null }
            : undefined
        }
        to={link('waitingNow')}
      />
      {triage && (
        <>
          <Kpi
            i={1}
            icon={Activity}
            tint="teal"
            label={t('my.tiles.toMeasure')}
            value={toMeasure}
            unit={t('dashboard.units.now')}
            to={link('waitingNow')}
          />
          <Kpi
            i={2}
            icon={AlertTriangle}
            tint="coral"
            label={t('my.tiles.redMine')}
            value={red}
            unit={t('dashboard.units.now')}
            delta={red > 0 ? { text: t('desk.seeFirst'), good: false, up: null } : undefined}
            to={link('waitingNow')}
          />
          <Kpi
            i={3}
            icon={HeartPulse}
            tint="mint"
            label={t('my.tiles.vitalsByMe')}
            value={w.vitals ?? 0}
            unit={t(`dashboard.period.${range}`)}
            delta={vs(w.vitals ?? 0, p.vitals ?? 0)}
            to={link('vitals')}
          />
        </>
      )}
      {nursing && (
        <Kpi
          i={4}
          icon={BedDouble}
          tint="navy"
          label={t('dashboard.tiles.beds')}
          value={desk?.tiles.bedsOccupied ?? 0}
          unit={`/ ${desk?.tiles.bedsTotal ?? 0} ${t('dashboard.units.beds')}`}
        />
      )}
    </div>
  )
}

/* ---------------------------------------------------------------- panels */

/** My waiting patients by urgency (the triage colours of MY rows, not the clinic's). */
function UrgentPanel({ rows }: { rows: QueueItem[] }) {
  const { t } = useTranslation()
  const open = rows.filter((r) => !r.startedAt)
  const n = (c: string) => open.filter((r) => r.triage === c).length
  const none = open.filter((r) => !r.vitalsAt && r.triage === 'green').length
  const list = [
    { key: 'red', tint: 'coral' as Tint, label: t('desk.urgency.red'), n: n('red') },
    { key: 'yellow', tint: 'amber' as Tint, label: t('desk.urgency.yellow'), n: n('yellow') },
    { key: 'green', tint: 'mint' as Tint, label: t('desk.urgency.green'), n: n('green') - none },
    { key: 'none', tint: 'navy' as Tint, label: t('desk.urgency.none'), n: none },
  ]
  return (
    <Panel
      i={2}
      icon={Siren}
      tint="coral"
      title={t('my.urgency')}
      right={t('visits.count', { count: open.length })}
    >
      <ListRows
        rows={list.map((r) => ({
          key: r.key,
          icon: triageIcon[r.key],
          tint: r.tint,
          pill: <Pill tint={r.tint}>{r.n}</Pill>,
          label: r.label,
          value: '',
        }))}
      />
      <Hint>{t('desk.nurse.urgencyHint')}</Hint>
    </Panel>
  )
}

/* ---------------------------------------------------------------- nursing orders */
/** Orders done at Nursing (a dressing, an injection course…): what was done, or "Cannot do". */
function NursingOrdersPanel() {
  const { t } = useTranslation()
  const now = useNow()
  const { data: orders = [] } = useDeskOrders('nursing')
  return (
    <Panel
      i={1}
      icon={ClipboardList}
      tint="violet"
      title={t('desk.nurse.orders')}
      right={t('lab.openCount', { count: orders.length })}
    >
      {orders.length === 0 ? (
        <Empty>{t('desk.nurse.ordersEmpty')}</Empty>
      ) : (
        // several orders for one patient's visit stand together, the patient named once
        <ShownList items={visitBlocks(orders)} step={5}>
          {(shown) => (
            <div className="flex flex-col">
              {shown.map((b, i) => (
                <LabVisitBlock key={b.key} block={b} i={i} now={now} desk />
              ))}
            </div>
          )}
        </ShownList>
      )}
    </Panel>
  )
}

/**
 * 0127: the orders of the doctors to carry out (step 6 of the visit): a medical act or a medicine,
 * sent to this nurse by name or to all the nurses of the nursing desk. Since 0193 each is carried
 * out with one press (Given / Handed over / Done) or Will not be done with the reason; the visit
 * opens beside it. A medicine handed over to take home keeps its label on the strip above the list
 * for the day (print, reprint), after the order has left the list. Shown at the nursing desk, or
 * whenever an order is sent to the nurse by name. 0198: ordered by time, in three groups — due now
 * and late, later today, tomorrow and after — each with the patient's bed when in one.
 */
function NurseOrdersSection({
  nursing,
  canAct,
  myId,
  isManager,
}: {
  nursing: boolean
  canAct: boolean
  myId: string
  isManager: boolean
}) {
  const { t } = useTranslation()
  const { data: orders = [] } = useMyNurseOrders()
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const addHanded = useHanded((s) => s.add)
  // 0193: its own kind, so the pharmacy's hand-overs (a nurse may also keep the pharmacy) stay apart
  const handedToday = useHanded((s) => s.groups.some((g) => g.kind === 'order'))
  const now = useNow(60_000)
  if (!nursing && orders.length === 0 && !handedToday) return null
  // 0198: by the time each is due (an order without a time is due since it was written)
  const groups = orderGroups(orders, now)
  const row = (o: NurseOrder) => (
    <div key={o.id} className="flex flex-col gap-1.5">
      <NurseOrderRow
        order={o}
        carryOut={canAct}
        showPatient
        myId={myId}
        isManager={isManager}
        onDone={(m) => {
          setError(null)
          setMessage(m)
        }}
        onError={setError}
        onHanded={(_, label) =>
          addHanded(
            {
              key: `order:${o.encounterId}`,
              kind: 'order',
              patient: { name: o.patient ?? '', fileNumber: o.fileNumber ?? '' },
            },
            label,
            undefined,
            o.id,
          )
        }
      />
      <StaffLink
        to="/app/visit"
        search={{ encounter: o.encounterId }}
        className={cn(actionLink, 'self-start text-[13px]')}
      >
        {t('nurseOrders.openVisit')}
        <ArrowRight size={14} aria-hidden="true" />
      </StaffLink>
    </div>
  )
  return (
    <section className="flex flex-col gap-3">
      <SectionTitle icon={Syringe}>{t('nurseOrders.homeTitle')}</SectionTitle>
      <Panel
        i={1}
        id="home-nurse-orders"
        icon={Syringe}
        tint="violet"
        title={t('nurseOrders.homePanel')}
        right={t('nurseOrders.openCount', { count: orders.length })}
      >
        {error && <ErrorBox>{error}</ErrorBox>}
        {message && !error && <Flash onClose={() => setMessage(null)}>{message}</Flash>}
        {/* 0193: the labels of the medicines handed over to take home today (print, reprint) */}
        <HandedStrip kind="order" onBlocked={() => setError(t('report.popupBlocked'))} />
        {orders.length === 0 ? (
          <Empty>{t('nurseOrders.homeEmpty')}</Empty>
        ) : (
          groups.map((g) => (
            <div key={g.key} className="flex flex-col gap-2">
              {/* the groups are named once any order is planned for later */}
              {groups.length > 1 || g.key !== 'due' ? (
                <span
                  className={cn(
                    'flex items-center gap-1.5 text-[13px] font-semibold',
                    g.key === 'due' ? 'text-ink' : 'text-ink-2',
                  )}
                >
                  <Clock size={14} aria-hidden="true" />
                  {t(GROUP_WORD[g.key])} ({g.items.length})
                </span>
              ) : null}
              <ShownList items={g.items} step={5}>
                {(shown) => <div className="flex flex-col gap-2">{shown.map(row)}</div>}
              </ShownList>
            </div>
          ))
        )}
        <Hint>{t('nurseOrders.homeHint')}</Hint>
      </Panel>
    </section>
  )
}

const GROUP_WORD = {
  due: 'nurseOrders.groupDue',
  today: 'nurseOrders.groupToday',
  later: 'nurseOrders.groupLater',
} as const
/**
 * 0198: the nurse's orders by time: due now and late (from 30 minutes before), later today,
 * tomorrow and after — each group in the order of its times (the database's order is kept).
 */
function orderGroups(orders: NurseOrder[], now: number) {
  const today = kigaliDayOf(now)
  const out: { key: keyof typeof GROUP_WORD; items: NurseOrder[] }[] = [
    { key: 'due', items: [] },
    { key: 'today', items: [] },
    { key: 'later', items: [] },
  ]
  for (const o of orders) {
    const ms = Date.parse(dueAtOf(o))
    const k = ms - now <= 30 * 60_000 ? 0 : kigaliDayOf(ms) === today ? 1 : 2
    out[k]!.items.push(o)
  }
  return out.filter((g) => g.items.length > 0)
}
