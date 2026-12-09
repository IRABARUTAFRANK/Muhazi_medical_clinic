import { useMemo, useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Baby as BabyIcon,
  CalendarHeart,
  FileText,
  FolderOpen,
  HeartPulse,
  Scissors,
  Users,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime, type StaffUser } from '@mmc/shared'
import { EmptyNote } from '@/components/clinical/empty-note'
import { OpenFileLink } from '@/components/clinical/file-panel'
import { DashLink } from '@/components/dash/dash-link'
import { Kpi } from '@/components/dash/kit'
import { BannerChip, PageBanner } from '@/components/dash/page-banner'
import { StaffLink } from '@/components/staff/staff-link'
import { StaffShell } from '@/components/staff/staff-shell'
import { Badge } from '@/components/ui/badge'
import { Loading } from '@/components/ui/busy'
import { buttonVariants } from '@/components/ui/button'
import { Card, CardBody, CardHeader, Row } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { fetchBirths, useMaternityBoard } from '@/lib/api/maternity'
import { birthFigures, nextContact, todayKigali, visitsAfter, weeksOn } from '@/lib/maternity'
import { navForUser } from '@/lib/nav'
import { cn } from '@/lib/utils'

/**
 * 0265 + 0266 + 0267 · "Maternity": who is in labour or has just given birth, the pregnancies
 * followed (weeks today, expected date, the next contact), the babies born in the last ten weeks
 * with their visits after birth, this month's figures, and the registers in the report centre.
 * A pregnancy or a birth is started from the woman's visit; this page shows where everyone is.
 */
const STATUS_TONE = { labour: 'orange', delivered: 'green', closed: 'grey' } as const
const VISIT_TONE = { done: 'green', due: 'orange', late: 'red', later: 'grey' } as const
const REGISTERS = ['babies', 'births', 'contacts', 'followUp'] as const

export function MaternityPage({ user }: { user: StaffUser }) {
  const { t } = useTranslation()
  const { data: board, isLoading, error } = useMaternityBoard()
  const today = todayKigali()
  const monthStart = `${today.slice(0, 8)}01`
  const { data: month = [] } = useQuery({
    queryKey: ['maternity', 'month', monthStart, today],
    queryFn: () => fetchBirths(monthStart, today),
    staleTime: 60_000,
  })
  const figures = useMemo(() => birthFigures(month), [month])
  const [find, setFind] = useState('')
  const when = (iso: string) => `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}`
  const day = (d: string | null | undefined) => (d ? formatDate(new Date(`${d}T12:00:00`)) : '')
  const births = board?.births ?? []
  const q = find.trim().toLowerCase()
  const pregnancies = (board?.pregnancies ?? []).filter(
    (g) => !q || `${g.patient} ${g.fileNumber} ${g.phone ?? ''}`.toLowerCase().includes(q),
  )
  const babies = board?.babies ?? []
  const report = (id: string) => `/app/reports?r=maternity.${id}`

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="maternity">
      <main className="pc:px-6 pc:pb-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <PageBanner
          icon={BabyIcon}
          tint="teal"
          title={t('maternity.page.title')}
          lead={t('maternity.page.lead')}
          meta={
            <>
              <BannerChip icon={HeartPulse}>
                {t('maternity.page.inLabour', { count: births.length })}
              </BannerChip>
              <BannerChip>
                {t('maternity.page.followed', { count: board?.pregnancies.length ?? 0 })}
              </BannerChip>
            </>
          }
        />
        {error && (
          <p
            role="alert"
            className="bg-red-bg text-red border-red/30 m-0 rounded-md border px-3 py-2 text-[13px] font-semibold"
          >
            {error.message}
          </p>
        )}

        {/* this month, each figure opening its register */}
        <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
          <Kpi
            i={0}
            icon={BabyIcon}
            tint="teal"
            label={t('maternity.page.bornMonth')}
            value={figures.alive}
            unit=""
            to={report('babies')}
          />
          <Kpi
            i={1}
            icon={Users}
            tint="navy"
            label={t('maternity.page.birthsMonth')}
            value={figures.births}
            unit=""
            to={report('births')}
          />
          <Kpi
            i={2}
            icon={Scissors}
            tint="violet"
            label={t('maternity.page.caesareanMonth')}
            value={figures.caesarean}
            unit=""
            to={report('births')}
          />
          <Kpi
            i={3}
            icon={CalendarHeart}
            tint="mint"
            label={t('maternity.page.smallMonth')}
            value={figures.small}
            unit=""
            to={report('babies')}
          />
        </div>

        <Card className="anim-enter">
          <CardHeader>
            <span className="inline-flex items-center gap-2">
              <HeartPulse size={16} aria-hidden="true" />
              {t('maternity.page.now')}
            </span>
          </CardHeader>
          {isLoading ? (
            <CardBody>
              <Loading block />
            </CardBody>
          ) : births.length === 0 ? (
            <CardBody>
              <EmptyNote>{t('maternity.page.nowNone')}</EmptyNote>
            </CardBody>
          ) : (
            births.map((b, k) => (
              <Row
                key={b.id}
                className="flex-wrap items-center gap-x-3 gap-y-1.5 py-3"
                style={{ '--i': k } as CSSProperties}
              >
                <span className="min-w-0 flex-1 basis-56">
                  <span className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
                    <span className="min-w-0 break-words">{b.mother}</span>
                    <Badge tone={STATUS_TONE[b.status]}>{t(`maternity.status.${b.status}`)}</Badge>
                  </span>
                  <span className="text-ink-3 block text-xs break-words">
                    {[
                      b.fileNumber,
                      b.number,
                      t('maternity.birth.admitted', { when: when(b.admittedAt) }),
                      b.deliveredAt && t('maternity.page.babies', { count: b.babies.length }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <StaffLink
                  to="/app/visit"
                  search={{ encounter: b.encounterId }}
                  className={buttonVariants({ size: 'sm', variant: 'primary' })}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                  {t('visits.openVisit')}
                </StaffLink>
              </Row>
            ))
          )}
        </Card>

        <Card className="anim-enter">
          <CardHeader>
            <span className="inline-flex items-center gap-2">
              <CalendarHeart size={16} aria-hidden="true" />
              {t('maternity.page.pregnancies')}
            </span>
            <span className="text-ink-3 text-xs">{t('maternity.page.pregnanciesHint')}</span>
          </CardHeader>
          {(board?.pregnancies.length ?? 0) > 6 && (
            <CardBody className="pb-0">
              <Field
                label={t('maternity.page.find')}
                value={find}
                onChange={(e) => setFind(e.target.value)}
                wrapperClassName="min-w-0 max-w-sm"
              />
            </CardBody>
          )}
          {!isLoading && pregnancies.length === 0 ? (
            <CardBody>
              <EmptyNote>{t('maternity.page.pregnanciesNone')}</EmptyNote>
            </CardBody>
          ) : (
            pregnancies.map((g, k) => {
              const w = weeksOn(g.lmp, today)
              const next = nextContact(g.lmp, g.contacts.length, today)
              return (
                <Row
                  key={g.id}
                  className="flex-wrap items-center gap-x-3 gap-y-1.5 py-3"
                  style={{ '--i': k } as CSSProperties}
                >
                  <span className="min-w-0 flex-1 basis-56">
                    <span className="flex min-w-0 flex-wrap items-center gap-2 font-semibold">
                      <span className="min-w-0 break-words">{g.patient}</span>
                      {w && <Badge tone="blue">{t('maternity.preg.weeks', w)}</Badge>}
                      {next?.late && (
                        <Badge tone="red">{t('maternity.preg.nextLate', { no: next.no })}</Badge>
                      )}
                    </span>
                    <span className="text-ink-3 block text-xs break-words">
                      {[
                        g.fileNumber,
                        g.phone,
                        g.edd && t('maternity.preg.expected', { date: day(g.edd) }),
                        t('maternity.preg.contacts', { n: g.contacts.length }),
                        next &&
                          !next.late &&
                          t('maternity.preg.next', { no: next.no, date: day(next.dueOn) }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  </span>
                  <OpenFileLink
                    patientId={g.patientId}
                    className={buttonVariants({ size: 'sm', variant: 'tint-teal' })}
                  >
                    <FolderOpen size={14} aria-hidden="true" />
                    {t('visit.patientFile')}
                  </OpenFileLink>
                </Row>
              )
            })
          )}
        </Card>

        <Card className="anim-enter">
          <CardHeader>
            <span className="inline-flex items-center gap-2">
              <BabyIcon size={16} aria-hidden="true" />
              {t('maternity.page.babiesTitle')}
            </span>
            <span className="text-ink-3 text-xs">{t('maternity.page.babiesHint')}</span>
          </CardHeader>
          {!isLoading && babies.length === 0 ? (
            <CardBody>
              <EmptyNote>{t('maternity.page.babiesNone')}</EmptyNote>
            </CardBody>
          ) : (
            babies.map((k, i) => (
              <Row
                key={k.newbornId}
                className="flex-wrap items-center gap-x-3 gap-y-1.5 py-3"
                style={{ '--i': i } as CSSProperties}
              >
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block font-semibold break-words">{k.name}</span>
                  <span className="text-ink-3 block text-xs break-words">
                    {[
                      k.fileNumber,
                      day(todayKigali(new Date(k.bornAt))),
                      k.weightG != null && `${k.weightG.toLocaleString('en-US')} g`,
                      t('maternity.born.mother', { name: k.mother }),
                      k.phone,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                  {visitsAfter(todayKigali(new Date(k.bornAt)), k.visits, today).map((v) => (
                    <Badge key={v.no} tone={VISIT_TONE[v.state]}>
                      {t('maternity.visit.chip', {
                        no: v.no,
                        state:
                          v.state === 'later'
                            ? t('maternity.visit.from', { date: day(v.dueOn) })
                            : t(`maternity.visit.state.${v.state}`),
                      })}
                    </Badge>
                  ))}
                </span>
                <OpenFileLink
                  patientId={k.patientId}
                  className={buttonVariants({ size: 'sm', variant: 'tint-teal' })}
                  aria-label={t('visit.patientFile')}
                  title={t('visit.patientFile')}
                >
                  <FolderOpen size={14} aria-hidden="true" />
                </OpenFileLink>
              </Row>
            ))
          )}
        </Card>

        <Card className="anim-enter">
          <CardHeader>
            <span className="inline-flex items-center gap-2">
              <FileText size={16} aria-hidden="true" />
              {t('maternity.page.registers')}
            </span>
          </CardHeader>
          <CardBody>
            <div className="flex min-w-0 flex-wrap gap-2">
              {REGISTERS.map((id) => (
                <DashLink
                  key={id}
                  href={report(id)}
                  className={cn(
                    buttonVariants({ size: 'md', variant: 'tint-teal' }),
                    'h-auto min-h-[38px] py-1.5 whitespace-normal',
                  )}
                >
                  <FileText size={16} aria-hidden="true" />
                  {t(`reports.mat.${id}.title`)}
                </DashLink>
              ))}
            </div>
          </CardBody>
        </Card>
      </main>
    </StaffShell>
  )
}
