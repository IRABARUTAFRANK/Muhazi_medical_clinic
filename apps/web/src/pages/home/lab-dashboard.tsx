import { useState } from 'react'
import {
  Ban,
  CircleCheck,
  ClipboardList,
  Clock,
  FlaskConical,
  Hourglass,
  ListOrdered,
  RefreshCw,
  Siren,
  TestTube,
  Timer,
  Warehouse,
  Workflow,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { periodHref, useSearchPeriod } from '@/lib/period'
import { PeriodCustom, PeriodSeg } from '@/components/dash/period-filter'
import { formatDuration } from '@/lib/duration'
import { formatDate, formatNumber, formatTime, type StaffUser } from '@mmc/shared'
import { DoctorCalendarsSection } from '@/components/calendar/doctor-calendars-section'
import { IdentityBanner } from '@/components/dash/identity-banner'
import { Empty, Kpi, ListRows, Panel, Pill, SectionTitle } from '@/components/dash/kit'
import { greetingFor } from '@/components/dash/kit-style'
import { periodSearch, useAnalyticsLink } from '@/components/dash/analytics-links'
import { NoticesPanel } from '@/components/dash/notices-panel'
import { AccessApprovalsPanel } from '@/components/privacy/approvals'
import { Button, buttonVariants } from '@/components/ui/button'
import { ListBar, ShownList } from '@/components/ui/list-tools'
import { StaffLink } from '@/components/staff/staff-link'
import { DashLink } from '@/components/dash/dash-link'
import { StaffShell } from '@/components/staff/staff-shell'
import { useLabDone, useLabSummary, useLabWorklist } from '@/lib/api/lab'
import { useStockAlerts, useStockOverview } from '@/lib/api/stock'
import { stationFor } from '@/lib/api/visits'
import { useMySummary } from '@/lib/api/my'
import { useNow } from '@/lib/hooks'
import { navForUser } from '@/lib/nav'
import { matches } from '@/lib/paging'
import { isLive } from '@/lib/supabase'
import { visitBlocks } from '@/lib/visit-blocks'
import { LabVisitBlock } from '../lab/lab-visit-block'
import { ErrorBox, ToAcceptPanel } from './role-panels'
import { MyWorkPanel, WaitingForMePanel } from './my-panels'
import { WORK_OF } from './my-work'
import { useHomeSummary } from '@/lib/api/home'
import { CallsPanel } from './calls-panel'
import { DeskBlocks } from './home-desks'
import { NotAllowedNotice } from '@/components/clinical/perm-gate'
import { useSwitchedOff } from '@/lib/api/permissions'
import { useHomeDesks } from './home-desks-rules'
import { useLabWords } from '@/lib/lab-words'

/**
 * Laboratory dashboard (lab technicians; sonographers for imaging): the bench in the manager
 * design. The bench's figures (the samples waiting, in process, to verify: the desk's own
 * queue), the results I gave (0120: mine, with my work), the worklist (urgent first: sample
 * taken → result → verify), the patients waiting for me, what is most ordered and the results
 * the bench gave.
 */
export function LabDashboard({ user }: { user: StaffUser }) {
  const { t } = useTranslation()
  const lw = useLabWords()
  // samples and results follow the manager's switch; the worklist stays readable
  const switchedOff = useSwitchedOff(user)
  const now = useNow()
  // the figures of the chosen period (today by default; lists of what waits now stay "now")
  const period = useSearchPeriod('today')
  const days = period.range === 'today' ? null : { from: period.from, to: period.to }
  const periodWord = t(`dashboard.period.${period.range}`)
  // the laboratory figures open the Analytics page (the manager, a head whose department has the
  // laboratory); for anyone else they stay plain
  const link = useAnalyticsLink(periodSearch(period))
  // the laboratory's own analytics (0102): tests, turnaround, verification, by test
  const labLink = (own: 'tests' | 'turnaround' | 'verification' | 'byTest') =>
    link('lab') ?? link(own)
  const { data: s, refetch, isFetching, dataUpdatedAt } = useLabSummary(days)
  // my own queue and my own work (0120)
  const { data: my, refetch: refetchMine } = useMySummary(days)
  const { data: open = [] } = useLabWorklist('open')
  // the results given in the period (today by default)
  const { data: doneGot } = useLabDone(days)
  const done = doneGot?.rows ?? []
  // an older database gives today's results only
  const doneWord = doneGot?.todayOnly ? t('dashboard.period.today') : periodWord
  // the lab's queue, or the ultrasound queue for sonographers; someone else working here (a
  // doctor or nurse whose department is the Laboratory or Ultrasound) sees the queue of that desk
  const { has } = useHomeDesks(user)
  const desk =
    user.role === 'lab_tech' ? stationFor(user) : has('laboratory') ? 'laboratory' : 'ultrasound'
  // the laboratory's shelves go with the laboratory desk (not ultrasound)
  const labDesk = user.dbRole !== 'sonographer' && has('laboratory')
  const [query, setQuery] = useState('')
  // a sonographer keeps a calendar: the bookings made with them wait for their answer
  const { data: home } = useHomeSummary()
  const [bookingError, setBookingError] = useState<string | null>(null)
  // the tests of one patient's visit stand together (as on the worklist); the search keeps a
  // block when one of its tests matches and points out which
  const bench = visitBlocks(open, (o) =>
    matches(query, o.patient, o.test, lw.test(o.test), o.fileNumber, o.ticket),
  )
  const doneBlocks = visitBlocks(done)
  // the laboratory's own shelves (reagents, supplies): low or expiring soon
  const { data: stock } = useStockOverview()
  const labStores = (stock?.locations ?? []).filter((l) => l.type === 'lab').map((l) => l.id)
  // judged by the laboratory's own stores (their minimum), not by the pharmacy's reorder level
  const { data: alerts } = useStockAlerts()
  const labLow = new Set(
    (alerts?.roomLow ?? []).filter((r) => labStores.includes(r.storeId)).map((r) => r.itemId),
  )
  const labQty = (i: {
    byLocation: Record<string, number>
    byLocationUsable?: Record<string, number>
  }) => labStores.reduce((n, id) => n + (i.byLocationUsable?.[id] ?? i.byLocation[id] ?? 0), 0)
  const watch = (stock?.items ?? [])
    .filter((i) => i.active && labStores.some((id) => (i.byLocation[id] ?? 0) > 0))
    .filter(
      (i) =>
        labLow.has(i.id) ||
        (i.earliestExpiry && new Date(i.earliestExpiry).getTime() < now + 60 * 86_400_000),
    )

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="home">
      <main className="pc:p-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <IdentityBanner
          user={user}
          greeting={greetingFor(user.name, t)}
          action={
            <>
              {/* the worklist's "Done" opens on the same period */}
              <DashLink
                href={periodHref('/app/lab', period)}
                className={buttonVariants({ variant: 'primary', size: 'md' })}
              >
                <ClipboardList size={16} aria-hidden="true" />
                {t('lab.openWorklist')}
              </DashLink>
            </>
          }
        />
        {switchedOff('orders.write') && <NotAllowedNotice feature="orders.write" compact />}

        <div className="flex flex-wrap items-center gap-3">
          <div className="text-ink-2 flex min-w-[min(240px,100%)] flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <FlaskConical size={16} aria-hidden="true" className="text-primary" />
              {t('lab.bench')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={15} aria-hidden="true" className="text-ink-3" />
              {t('dashboard.subtitleUpdated', {
                time: formatTime(dataUpdatedAt ? new Date(dataUpdatedAt) : new Date(now)),
              })}
            </span>
            {!isLive && <span className="text-ink-3">{t('dashboard.sampleData')}</span>}
          </div>
          <PeriodSeg period={period}>
            <Button
              variant="tint-grey"
              size="icon"
              onClick={() => {
                void refetch()
                void refetchMine()
              }}
              loading={isFetching}
              aria-label={t('dashboard.refresh')}
              title={t('dashboard.refresh')}
            >
              {!isFetching && <RefreshCw size={16} aria-hidden="true" />}
            </Button>
          </PeriodSeg>
          {labDesk && (
            <StaffLink
              to="/app/stock"
              className={buttonVariants({ variant: 'tint-violet', size: 'md' })}
            >
              <Warehouse size={16} aria-hidden="true" />
              {t('lab.stock')}
            </StaffLink>
          )}
          <PeriodCustom period={period} className="basis-full" />
        </div>

        {s && (
          <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(230px,1fr))] sm:gap-3">
            <Kpi
              i={0}
              icon={Hourglass}
              tint="amber"
              label={t('lab.tiles.waiting')}
              value={s.waiting}
              unit={t('lab.units.sample')}
              to={labLink('tests')}
            />
            <Kpi
              i={1}
              icon={TestTube}
              tint="teal"
              label={t('lab.tiles.inProcess')}
              value={s.inProcess}
              unit={t('dashboard.units.now')}
              to={labLink('verification')}
            />
            <Kpi
              i={2}
              icon={Clock}
              tint="navy"
              label={t('lab.tiles.toVerify')}
              value={s.toVerify}
              unit={t('lab.units.results')}
              delta={
                s.toVerify > 0 ? { text: t('lab.verifySoon'), good: false, up: null } : undefined
              }
              to={labLink('verification')}
            />
            <Kpi
              i={3}
              icon={CircleCheck}
              tint="mint"
              label={t('my.tiles.resultsByMe')}
              value={my?.work.results ?? 0}
              unit={periodWord}
              delta={
                my && (my.work.results ?? 0) !== (my.workPrev.results ?? 0)
                  ? {
                      text: t('desk.vsBefore', {
                        change: `${(my.work.results ?? 0) > (my.workPrev.results ?? 0) ? '+' : '−'}${Math.abs((my.work.results ?? 0) - (my.workPrev.results ?? 0))}`,
                      }),
                      good: null,
                      up: (my.work.results ?? 0) > (my.workPrev.results ?? 0),
                    }
                  : undefined
              }
              to={link('staff', { person: user.id, kind: 'results' }) ?? labLink('verification')}
            />
            <Kpi
              i={4}
              icon={Siren}
              tint="coral"
              label={t('lab.tiles.urgent')}
              value={s.urgent}
              unit={t('dashboard.units.now')}
              delta={s.urgent > 0 ? { text: t('desk.seeFirst'), good: false, up: null } : undefined}
              to={labLink('tests')}
            />
            <Kpi
              i={5}
              icon={Timer}
              tint="violet"
              label={t('lab.tiles.turnaround')}
              value={s.turnaroundMin}
              text={formatDuration(s.turnaroundMin, t)}
              unit=""
              to={labLink('turnaround')}
            />
          </div>
        )}

        {/* Calling the next patient, help requests */}
        <CallsPanel user={user} />

        <section className="flex flex-col gap-3">
          <SectionTitle icon={Workflow}>{t('lab.section')}</SectionTitle>
          <div className="pc:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] grid grid-cols-1 gap-4">
            <Panel
              i={1}
              icon={ClipboardList}
              tint="coral"
              title={t('lab.worklist')}
              right={t('lab.openCount', { count: open.length })}
            >
              <ListBar query={query} onQuery={setQuery} placeholderKey="lab.search" />
              {bench.length === 0 ? (
                <Empty icon={FlaskConical}>{t('lab.empty')}</Empty>
              ) : (
                <ShownList items={bench} step={6}>
                  {(shown) => (
                    <div className="flex flex-col">
                      {shown.map((b, i) => (
                        <LabVisitBlock key={b.key} block={b} i={i} now={now} />
                      ))}
                    </div>
                  )}
                </ShownList>
              )}
            </Panel>
            <div className="flex min-w-0 flex-col gap-4">
              {/* the patients waiting for me: sent to me by name, then the bench's queue (0120) */}
              <WaitingForMePanel
                summary={my}
                rowAction="call"
                title={desk === 'ultrasound' ? t('lab.queueUltrasound') : t('lab.queue')}
                done={my?.work.results ?? s?.served ?? 0}
              />
              <MyWorkPanel
                summary={my}
                periodWord={periodWord}
                kinds={WORK_OF.lab}
                link={link}
                user={user}
                i={2}
              />
              {s && (
                <Panel
                  i={3}
                  icon={ListOrdered}
                  tint="violet"
                  title={t('lab.mostOrdered')}
                  toLabel={t('analytics.views.byTest', { defaultValue: 'By test' })}
                  right={t('lab.orderedToday', { count: s.orderedToday, period: periodWord })}
                  to={link('lab')}
                >
                  {s.byTest.length === 0 && (
                    <Empty>{t('lab.nothingToday', { period: periodWord })}</Empty>
                  )}
                  <ListRows
                    rows={s.byTest.map((b, i) => ({
                      key: b.test,
                      pill: <Pill tint={i === 0 ? 'amber' : 'teal'}>{i + 1}</Pill>,
                      label: lw.test(b.test),
                      value: String(b.count),
                    }))}
                  />
                </Panel>
              )}
              {user.dbRole === 'sonographer' && home && (
                <>
                  {bookingError && <ErrorBox>{bookingError}</ErrorBox>}
                  <ToAcceptPanel items={home.toAccept} onError={setBookingError} />
                </>
              )}
              {labDesk && labStores.length > 0 && (
                <Panel
                  i={4}
                  icon={Warehouse}
                  tint="amber"
                  title={t('lab.stockWatch')}
                  right={String(watch.length)}
                >
                  {watch.length === 0 ? (
                    <Empty>{t('lab.stockFine')}</Empty>
                  ) : (
                    <ListRows
                      rows={watch.map((i) => ({
                        key: i.id,
                        pill: (
                          <Pill tint={labLow.has(i.id) ? 'coral' : 'amber'}>
                            {formatNumber(labQty(i))}
                          </Pill>
                        ),
                        label: i.name,
                        value: labLow.has(i.id)
                          ? t('stock.low')
                          : t('lab.expiresOn', { date: formatDate(new Date(i.earliestExpiry!)) }),
                      }))}
                    />
                  )}
                </Panel>
              )}
              <AccessApprovalsPanel user={user} />
              <NoticesPanel limit={4} />
            </div>
          </div>
        </section>

        {(s?.notDone ?? []).length > 0 && (
          <Panel
            i={2}
            icon={Ban}
            tint="coral"
            title={t('lab.notDoneToday', { period: periodWord })}
            right={String(s!.notDone!.length)}
            to={labLink('verification')}
          >
            <ListRows
              rows={s!.notDone!.map((x) => ({
                key: x.id,
                label: `${lw.test(x.test)} · ${x.patient}`,
                value: [formatTime(new Date(x.at)), x.reason].filter(Boolean).join(' · '),
              }))}
            />
          </Panel>
        )}

        <section className="flex flex-col gap-3">
          <SectionTitle icon={CircleCheck}>
            {t('lab.tabs.doneIn', { period: doneWord })}
          </SectionTitle>
          <Panel
            i={1}
            icon={CircleCheck}
            tint="mint"
            title={t('lab.resultsGivenIn', { period: doneWord })}
            right={String(done.length)}
            to={link('staff', { kind: 'results' })}
          >
            {done.length === 0 ? (
              <Empty>{t('lab.noneDoneIn', { period: doneWord })}</Empty>
            ) : (
              <ShownList items={doneBlocks} step={5}>
                {(shown) => (
                  <div className="flex flex-col">
                    {shown.map((b, i) => (
                      <LabVisitBlock key={b.key} block={b} i={i} now={now} />
                    ))}
                  </div>
                )}
              </ShownList>
            )}
          </Panel>
        </section>
        {/* the desks the person's departments give besides this one */}
        <DeskBlocks user={user} kind="lab" />
        <DoctorCalendarsSection user={user} />
      </main>
    </StaffShell>
  )
}
