import { useState, type CSSProperties, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Ambulance,
  ArrowRightLeft,
  ChevronDown,
  Eye,
  FileInput,
  FolderOpen,
  Printer,
  Stethoscope,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatRwf, formatTime, type StaffUser } from '@mmc/shared'
import { EmptyNote } from '@/components/clinical/empty-note'
import { OpenFileLink } from '@/components/clinical/file-panel'
import { BannerChip, PageBanner } from '@/components/dash/page-banner'
import { StaffLink } from '@/components/staff/staff-link'
import { StaffShell } from '@/components/staff/staff-shell'
import { Badge } from '@/components/ui/badge'
import { Loading } from '@/components/ui/busy'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardBody } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { ListBar, ShownList } from '@/components/ui/list-tools'
import { Seg } from '@/components/ui/seg'
import { Select } from '@/components/ui/select'
import {
  fetchIncomingReferrals,
  fetchVisitReferral,
  type IncomingReferral,
} from '@/lib/api/incoming-referrals'
import {
  fetchInsideTransfers,
  fetchVisitInsideTransfers,
  type InsideTransfer,
} from '@/lib/api/inside-transfers'
import {
  transferFormsKnown,
  transferMoreKnown,
  transferSwitchKnown,
  useCan,
} from '@/lib/api/permissions'
import {
  fetchTransfers,
  fetchVisitTransfer,
  referringServiceName,
  type Transfer,
} from '@/lib/api/transfers'
import { disabilityWords } from '@/lib/disability'
import { openPrintWindow } from '@/lib/doc-style'
import { buildInsideTransferHtml, serviceWord } from '@/lib/inside-transfer-doc'
import { todayKigali } from '@/lib/maternity'
import { navForUser } from '@/lib/nav'
import { buildReferralFeedbackHtml } from '@/lib/referral-feedback-doc'
import { useLetterhead } from '@/lib/report-parts'
import { buildTransferHtml } from '@/lib/transfer-doc'
import {
  BOOK_PERIODS,
  finds,
  periodDays,
  readByYears,
  type BookKind,
  type BookPeriod,
} from '@/lib/transfers-book'
import { cn } from '@/lib/utils'

/**
 * 0274 · "Transfers" (Frank: "a part where you may access all the transfers that were made and
 * their reports and associated patient and all details regarding that transfer"). Every transfer
 * is kept by the database from the day it is written; this page is where it is found again:
 * the notes written for another facility, the forms between two services of the clinic, and the
 * forms patients arrived with. A line opens what the transfer says and its paper, to read or to
 * print again, with the patient's file and the visit one press away.
 *
 * Who sees what is what the three registers already decide (the database checks again): a list
 * for who may read its register, the clinical words and the paper for who may read the record.
 */
const URGENCY_TONE = {
  emergency: 'red',
  urgent: 'orange',
  routine: 'grey',
  follow_up: 'blue',
} as const
const OUTCOME_TONE = {
  cured: 'green',
  follow_up: 'blue',
  referred_higher: 'orange',
  escaped: 'grey',
  died: 'red',
} as const
const KIND_ICON = { out: Ambulance, inside: ArrowRightLeft, received: FileInput } as const
type Shown = 'all' | 'open' | 'closed'
const SHOWN: readonly Shown[] = ['all', 'open', 'closed']

/** What a line of the page says, whatever its kind. */
interface Line {
  id: string
  number: string
  at: string
  encounterId: string
  patientId: string
  patient: string
  fileNumber: string
  /** Where from or where to, in a few words. */
  where: string
  why: string | null
  who: string | null
  /** The answer is in, or the patient was received. */
  closed: boolean
  canRead: boolean
  badges: ReactNode
  says: (string | null | undefined)[]
}

const when = (iso: string) => `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}`
const day = (d: string | null | undefined) => (d ? formatDate(new Date(`${d}T12:00:00`)) : null)

export function TransfersPage({ user }: { user: StaffUser }) {
  const { t } = useTranslation()
  const can = useCan(user)
  const manager = user.role === 'manager' || user.dashboard === 'manager'
  const kinds: BookKind[] = [
    transferSwitchKnown() && (manager || can('visit.transfer')) ? ('out' as const) : null,
    transferFormsKnown() && (manager || can('clinical.write')) ? ('inside' as const) : null,
    transferMoreKnown() && (manager || can('clinical.write') || can('visit.start'))
      ? ('received' as const)
      : null,
  ].filter((k): k is BookKind => k !== null)
  const [picked, setPicked] = useState<BookKind | null>(null)
  const kind: BookKind | null = picked && kinds.includes(picked) ? picked : (kinds[0] ?? null)
  const [period, setPeriod] = useState<BookPeriod>('all')
  const today = todayKigali()
  const [chosen, setChosen] = useState({ from: `${today.slice(0, 8)}01`, to: today })
  const { from, to } = periodDays(period, today, chosen)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState<Shown>('all')
  const [open, setOpen] = useState<string | null>(null)

  const { data, isLoading, error } = useQuery({
    queryKey: ['transfers-book', kind, from, to],
    enabled: kind !== null,
    staleTime: 30_000,
    queryFn: async () =>
      kind === 'out'
        ? { kind: 'out' as const, rows: await readByYears(fetchTransfers, from, to) }
        : kind === 'inside'
          ? { kind: 'inside' as const, rows: await readByYears(fetchInsideTransfers, from, to) }
          : {
              kind: 'received' as const,
              rows: await readByYears(fetchIncomingReferrals, from, to),
            },
  })

  function outLine(x: Transfer): Line {
    const where = [x.facility, x.department].filter(Boolean).join(' · ')
    return {
      id: x.id,
      number: x.number,
      at: x.at,
      encounterId: x.encounterId,
      patientId: x.patientId,
      patient: x.patient,
      fileNumber: x.fileNumber,
      where: t('transfersPage.to', { where }),
      why: x.reason ?? null,
      who: x.by?.name ?? null,
      closed: x.answered === true,
      canRead: x.canRead !== false,
      badges: (
        <>
          <Badge tone={URGENCY_TONE[x.urgency] ?? 'grey'}>
            {t(`patientTransfer.urgencies.${x.urgency}`)}
          </Badge>
          {x.form && x.form !== 'general' && (
            <Badge tone="blue" dot={false}>
              {t(`transferForm.short.${x.form}`)}
            </Badge>
          )}
          <Badge tone={x.answered ? 'green' : 'orange'}>
            {t(x.answered ? 'reports.pat.tr.answerYes' : 'reports.pat.tr.answerNo')}
          </Badge>
          {x.outcome && (
            <Badge tone={OUTCOME_TONE[x.outcome] ?? 'grey'}>
              {t(`patientTransfer.outcomes.${x.outcome}`)}
            </Badge>
          )}
        </>
      ),
      says: [x.patient, x.fileNumber, x.number, x.facility, x.department, x.by?.name, x.reason],
    }
  }
  function insideLine(x: InsideTransfer): Line {
    const fromS = serviceWord(t, null, x.fromStation)
    const toS = serviceWord(t, x.toService, x.toStation)
    return {
      id: x.id,
      number: x.number,
      at: x.at,
      encounterId: x.encounterId,
      patientId: x.patientId,
      patient: x.patient,
      fileNumber: x.fileNumber,
      where: `${fromS} → ${toS}`,
      why: x.reason || null,
      who: x.by?.name ?? null,
      closed: !!x.receivedAt,
      canRead: x.canRead !== false,
      badges: (
        <Badge tone={x.receivedAt ? 'green' : 'orange'}>
          {t(x.receivedAt ? 'insideTransfer.receivedBadge' : 'insideTransfer.waiting')}
        </Badge>
      ),
      says: [x.patient, x.fileNumber, x.number, fromS, toS, x.by?.name, x.toUser, x.reason],
    }
  }
  function receivedLine(x: IncomingReferral): Line {
    const unit = referringServiceName(t, x.unit)
    const where = [x.facility, unit].filter(Boolean).join(' · ')
    return {
      id: x.id,
      number: x.number,
      at: x.at,
      encounterId: x.encounterId,
      patientId: x.patientId,
      patient: x.patient,
      fileNumber: x.fileNumber,
      where: t('transfersPage.from', { where }),
      why: x.reason ?? null,
      who: x.recordedBy,
      closed: x.answered,
      canRead: x.canRead !== false,
      badges: (
        <>
          <Badge tone={URGENCY_TONE[x.kind] ?? 'grey'}>
            {t(`patientTransfer.urgencies.${x.kind}`)}
          </Badge>
          <Badge tone={x.answered ? 'green' : 'orange'}>
            {t(`transfersPage.shown.received.${x.answered ? 'closed' : 'open'}`)}
          </Badge>
          {x.outcome && (
            <Badge tone={OUTCOME_TONE[x.outcome] ?? 'grey'}>
              {t(`patientTransfer.outcomes.${x.outcome}`)}
            </Badge>
          )}
        </>
      ),
      says: [x.patient, x.fileNumber, x.number, x.theirNumber, x.facility, unit, x.reason],
    }
  }

  const all: Line[] = !data
    ? []
    : data.kind === 'out'
      ? data.rows.map(outLine)
      : data.kind === 'inside'
        ? data.rows.map(insideLine)
        : data.rows.map(receivedLine)
  const list = all.filter(
    (r) => (shown === 'all' || (shown === 'closed') === r.closed) && finds(r.says, query),
  )
  const Icon = kind ? KIND_ICON[kind] : Ambulance

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="transfers">
      <main className="pc:px-6 pc:pb-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <PageBanner
          icon={Ambulance}
          tint="navy"
          title={t('transfersPage.title')}
          lead={t('transfersPage.lead')}
          meta={
            data ? <BannerChip>{t('transfersPage.kept', { n: all.length })}</BannerChip> : undefined
          }
        />
        {kind === null ? (
          <Card>
            <CardBody>
              <EmptyNote>{t('transfersPage.noRight')}</EmptyNote>
            </CardBody>
          </Card>
        ) : (
          <>
            <div className="flex min-w-0 flex-col gap-3">
              {kinds.length > 1 && (
                <Seg
                  className="self-start"
                  label={t('transfersPage.kind')}
                  value={kind}
                  onChange={(k) => {
                    setPicked(k)
                    setOpen(null)
                    setShown('all')
                  }}
                  options={kinds.map((k) => ({ value: k, label: t(`transfersPage.kinds.${k}`) }))}
                />
              )}
              <div className="flex min-w-0 flex-wrap items-end gap-3">
                <Select
                  label={t('transfersPage.period')}
                  value={period}
                  onChange={(e) => setPeriod(e.target.value as BookPeriod)}
                  wrapperClassName="min-w-0 flex-[1_1_11rem] sm:max-w-[15rem]"
                >
                  {BOOK_PERIODS.map((p) => (
                    <option key={p} value={p}>
                      {t(`transfersPage.periods.${p}`)}
                    </option>
                  ))}
                </Select>
                {period === 'dates' && (
                  <>
                    <Field
                      type="date"
                      label={t('transfersPage.dateFrom')}
                      value={chosen.from}
                      max={today}
                      onChange={(e) => setChosen((c) => ({ ...c, from: e.target.value }))}
                      wrapperClassName="min-w-0 flex-[1_1_9rem] sm:max-w-[11rem]"
                    />
                    <Field
                      type="date"
                      label={t('transfersPage.dateTo')}
                      value={chosen.to}
                      max={today}
                      onChange={(e) => setChosen((c) => ({ ...c, to: e.target.value }))}
                      wrapperClassName="min-w-0 flex-[1_1_9rem] sm:max-w-[11rem]"
                    />
                  </>
                )}
                <Select
                  label={t('transfersPage.show')}
                  value={shown}
                  onChange={(e) => setShown(e.target.value as Shown)}
                  wrapperClassName="min-w-0 flex-[1_1_11rem] sm:max-w-[15rem]"
                >
                  {SHOWN.map((s) => (
                    <option key={s} value={s}>
                      {s === 'all'
                        ? t('transfersPage.shown.all')
                        : t(`transfersPage.shown.${kind}.${s}`)}
                    </option>
                  ))}
                </Select>
              </div>
              <ListBar query={query} onQuery={setQuery} placeholderKey="transfersPage.find" />
            </div>

            {error && (
              <p
                role="alert"
                className="bg-red-bg text-red border-red/30 m-0 rounded-md border px-3 py-2 text-[13px] font-semibold"
              >
                {error.message}
              </p>
            )}

            <Card className="anim-enter">
              {isLoading ? (
                <CardBody>
                  <Loading block />
                </CardBody>
              ) : list.length === 0 ? (
                <CardBody>
                  <EmptyNote icon={Icon}>
                    {t(all.length === 0 ? 'transfersPage.none' : 'transfersPage.noneFound')}
                  </EmptyNote>
                </CardBody>
              ) : (
                <ShownList items={list} step={20} footerClassName="px-4 pb-3">
                  {(visible) =>
                    visible.map((r, k) => (
                      <LineRow
                        key={r.id}
                        i={k}
                        line={r}
                        icon={Icon}
                        open={open === r.id}
                        onToggle={() => setOpen(open === r.id ? null : r.id)}
                      >
                        {kind === 'out' ? (
                          <OutDetails line={r} user={user} />
                        ) : kind === 'inside' ? (
                          <InsideDetails line={r} user={user} />
                        ) : (
                          <ReceivedDetails line={r} user={user} />
                        )}
                      </LineRow>
                    ))
                  }
                </ShownList>
              )}
            </Card>
            {!isLoading && all.length > 0 && (
              <p className="text-ink-3 m-0 text-xs">
                {t('transfersPage.shownCount', { n: list.length, of: all.length })}
              </p>
            )}
          </>
        )}
      </main>
    </StaffShell>
  )
}

/** One transfer: who, where and when on the line; what it says under it once opened. */
function LineRow({
  line,
  icon: Icon,
  i,
  open,
  onToggle,
  children,
}: {
  line: Line
  icon: typeof Ambulance
  i: number
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const panel = `transfer-${line.id}`
  return (
    <div
      className="border-grid flex min-w-0 flex-col border-b last:border-b-0"
      style={{ '--i': i } as CSSProperties}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={onToggle}
        className="hover:bg-hover focus-visible:ring-primary/30 flex w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1.5 border-0 bg-transparent px-4 py-3 text-left outline-none focus-visible:ring-2"
      >
        <Icon size={18} aria-hidden="true" className="text-primary flex-none" />
        <span className="flex min-w-0 flex-[1_1_16rem] flex-col gap-0.5">
          <span className="text-ink flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-semibold">
            <span className="min-w-0 [overflow-wrap:anywhere]">{line.patient}</span>
            <span className="text-ink-3 text-xs font-medium">{line.fileNumber}</span>
          </span>
          <span className="text-ink-2 min-w-0 text-[13px] [overflow-wrap:anywhere]">
            {line.where}
          </span>
          <span className="text-ink-3 min-w-0 text-xs [overflow-wrap:anywhere]">
            {[line.number, when(line.at), line.who].filter(Boolean).join(' · ')}
          </span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">{line.badges}</span>
        <span className="text-ink-2 inline-flex flex-none items-center gap-1 text-[13px] font-semibold">
          {t(open ? 'transfersPage.hide' : 'transfersPage.details')}
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn('transition-transform', open && 'rotate-180')}
          />
        </span>
      </button>
      {open && (
        <div
          id={panel}
          className="border-border bg-surface flex min-w-0 flex-col gap-3 border-t px-4 py-3"
        >
          {children}
        </div>
      )}
    </div>
  )
}

type Fact = [label: string, value: ReactNode | null | undefined, wide?: boolean]

/** A group of the transfer's parts: only what is filled in; long words take the whole width. */
function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  const filled = facts.filter(([, v]) => v !== null && v !== undefined && v !== '')
  if (filled.length === 0) return null
  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <h3 className="text-ink m-0 text-[13px] font-semibold">{title}</h3>
      <dl className="m-0 grid min-w-0 grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">
        {filled.map(([label, value, wide]) => (
          <div key={label} className={cn('min-w-0', wide && 'sm:col-span-2 xl:col-span-3')}>
            <dt className="text-ink-3 text-xs">{label}</dt>
            <dd className="text-ink m-0 text-[14px] [overflow-wrap:anywhere] whitespace-pre-line">
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** The paper to read or to print again, the visit and the patient's file. */
function Actions({
  line,
  paper,
  viewKey,
  printKey,
  note,
}: {
  line: Line
  /** Builds the paper; null: nothing to open (no right, or not written yet). */
  paper: ((autoPrint: boolean) => string) | null
  viewKey: string
  printKey: string
  note?: string | null
}) {
  const { t } = useTranslation()
  const [blocked, setBlocked] = useState(false)
  const show = (autoPrint: boolean) => {
    if (paper) setBlocked(!openPrintWindow(paper(autoPrint)))
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {paper && (
          <>
            <Button size="sm" variant="tint-teal" onClick={() => show(false)}>
              <Eye size={14} aria-hidden="true" />
              {t(viewKey)}
            </Button>
            <Button size="sm" variant="tint-grey" onClick={() => show(true)}>
              <Printer size={14} aria-hidden="true" />
              {t(printKey)}
            </Button>
          </>
        )}
        <StaffLink
          to="/app/visit"
          search={{ encounter: line.encounterId }}
          className={buttonVariants({ size: 'sm', variant: 'tint-grey' })}
        >
          <Stethoscope size={14} aria-hidden="true" />
          {t('transfersPage.openVisit')}
        </StaffLink>
        <OpenFileLink
          patientId={line.patientId}
          className={buttonVariants({ size: 'sm', variant: 'tint-grey' })}
        >
          <FolderOpen size={14} aria-hidden="true" />
          {t('visit.patientFile')}
        </OpenFileLink>
      </div>
      {note && <p className="text-ink-3 m-0 text-xs">{note}</p>}
      {blocked && (
        <p role="alert" className="text-red m-0 text-xs font-semibold">
          {t('report.popupBlocked')}
        </p>
      )}
    </div>
  )
}

/** Reads the whole record of the line once it is opened. */
function useWhole<T>(kind: BookKind, line: Line, read: () => Promise<T | null>) {
  return useQuery({
    queryKey: ['transfers-book', 'one', kind, line.id],
    staleTime: 30_000,
    queryFn: read,
  })
}

function Waiting({ loading, error }: { loading: boolean; error: Error | null }) {
  if (loading) return <Loading />
  if (error)
    return (
      <p role="alert" className="text-red m-0 text-[13px] font-semibold">
        {error.message}
      </p>
    )
  return null
}

/** A note written for another facility (TRF-…), with the answer that came back. */
function OutDetails({ line, user }: { line: Line; user: StaffUser }) {
  const { t } = useTranslation()
  const letterhead = useLetterhead()
  const {
    data: x,
    isLoading,
    error,
  } = useWhole('out', line, () => fetchVisitTransfer(line.encounterId))
  if (isLoading || error) return <Waiting loading={isLoading} error={error} />
  const full = !!x?.full
  const fb = x?.feedback
  const transport = x?.transport
    ? `${t(`patientTransfer.transports.${x.transport}`)}${
        x.transport === 'other' && x.transportNote ? `: ${x.transportNote}` : ''
      }`
    : null
  return (
    <>
      <Actions
        line={line}
        viewKey="transfersPage.view"
        printKey="transfersPage.print"
        note={full ? null : t('transfersPage.closedWords')}
        paper={
          x && full
            ? (autoPrint) =>
                buildTransferHtml(
                  { transfer: x, clinic: letterhead, printedBy: user.name },
                  {},
                  { autoPrint },
                )
            : null
        }
      />
      {x && (
        <>
          <Facts
            title={t('transfersPage.parts.transfer')}
            facts={[
              [t('reports.pat.tr.number'), x.number],
              [t('reports.pat.tr.at'), when(x.at)],
              [t('reports.pat.tr.by'), x.by?.name],
              [t('patientTransfer.fromUnit'), referringServiceName(t, x.fromUnit)],
              [t('patientTransfer.urgency'), t(`patientTransfer.urgencies.${x.urgency}`)],
              [t('transferForm.which'), t(`transferForm.short.${x.form ?? 'general'}`)],
              [t('insideTransfer.doc.visit'), x.visitReference],
              [
                t('transfersPage.corrected'),
                x.correctedAt
                  ? t('patientTransfer.correctedLine', {
                      when: when(x.correctedAt),
                      who: x.correctedBy ?? '',
                    })
                  : null,
              ],
            ]}
          />
          <Facts
            title={t('patientTransfer.doc.receives')}
            facts={[
              [t('patientTransfer.facility'), x.facility],
              [t('patientTransfer.department'), x.department],
              [t('patientTransfer.contact'), x.contact],
              [t('patientTransfer.contactPhone'), x.contactPhone],
              [t('patientTransfer.calledAt'), x.calledAt],
            ]}
          />
          <Facts
            title={t('patientTransfer.doc.journey')}
            facts={[
              [t('patientTransfer.transport'), transport],
              [t('patientTransfer.escort'), x.escort],
              [t('patientTransfer.ambulanceAt'), x.ambulanceAt],
              [t('patientTransfer.departedAt'), x.departedAt],
              [t('patientTransfer.caregiver'), x.caregiver],
              [t('patientTransfer.caregiverPhone'), x.caregiver ? x.caregiverPhone : null],
            ]}
          />
          <Facts
            title={t('transfersPage.parts.clinical')}
            facts={[
              [t('patientTransfer.reason'), x.reason ?? line.why, true],
              [t('patientTransfer.findings'), x.findings, true],
              [t('patientTransfer.disability'), disabilityWords(t, x.disability), true],
              [t('patientTransfer.vitals'), x.vitals, true],
              [t('patientTransfer.tests'), x.tests, true],
              [t('patientTransfer.diagnosis'), x.diagnosis, true],
              [t('patientTransfer.treatment'), x.treatment, true],
              [
                t('patientTransfer.condition'),
                x.condition ? t(`patientTransfer.conditions.${x.condition}`) : null,
              ],
            ]}
          />
          <Facts
            title={t('patientTransfer.billTitle')}
            facts={[
              [
                t('reports.pat.tr.bill'),
                t(x.bill === 'pay' ? 'reports.pat.tr.pay' : 'reports.pat.tr.owe'),
              ],
              [t('reports.pat.tr.due'), formatRwf(x.due)],
            ]}
          />
          {transferFormsKnown() &&
            (fb ? (
              <Facts
                title={t('patientTransfer.answer.title')}
                facts={[
                  [t('patientTransfer.answer.seenOn'), day(fb.seenOn)],
                  [t('patientTransfer.answer.dischargedOn'), day(fb.dischargedOn)],
                  [
                    t('patientTransfer.answer.outcome'),
                    fb.outcome ? t(`patientTransfer.outcomes.${fb.outcome}`) : null,
                  ],
                  [t('patientTransfer.answer.diagnosis'), fb.diagnosis, true],
                  [t('patientTransfer.answer.treatment'), fb.treatment, true],
                  [t('patientTransfer.answer.recommendations'), fb.recommendations, true],
                  [t('patientTransfer.answer.referBackTo'), fb.referBackTo],
                  [t('patientTransfer.answer.contact'), fb.contact],
                  [t('patientTransfer.answer.provider'), fb.provider],
                  [t('patientTransfer.answer.qualification'), fb.qualification],
                  [
                    t('transfersPage.typedIn'),
                    [when(fb.recordedAt), fb.recordedBy].filter(Boolean).join(' · '),
                  ],
                ]}
              />
            ) : (
              <p className="text-ink-2 m-0 text-[13px] font-semibold">
                {t(
                  x.answered ? 'patientTransfer.answer.received' : 'patientTransfer.answer.awaited',
                )}
              </p>
            ))}
        </>
      )}
    </>
  )
}

/** A form between two services of the clinic (ITF-…). */
function InsideDetails({ line, user }: { line: Line; user: StaffUser }) {
  const { t } = useTranslation()
  const letterhead = useLetterhead()
  const {
    data: x,
    isLoading,
    error,
  } = useWhole(
    'inside',
    line,
    async () =>
      (await fetchVisitInsideTransfers(line.encounterId)).find((r) => r.id === line.id) ?? null,
  )
  if (isLoading || error) return <Waiting loading={isLoading} error={error} />
  const full = !!x?.full
  return (
    <>
      <Actions
        line={line}
        viewKey="transfersPage.view"
        printKey="transfersPage.print"
        note={full ? null : t('transfersPage.closedWords')}
        paper={
          x && full
            ? (autoPrint) =>
                buildInsideTransferHtml(
                  { transfer: x, clinic: letterhead, printedBy: user.name },
                  {},
                  { autoPrint },
                )
            : null
        }
      />
      {x && (
        <>
          <Facts
            title={t('transfersPage.parts.transfer')}
            facts={[
              [t('reports.pat.it.number'), x.number],
              [t('reports.pat.tr.at'), when(x.at)],
              [t('reports.pat.it.from'), serviceWord(t, null, x.fromStation)],
              [t('reports.pat.it.to'), serviceWord(t, x.toService, x.toStation)],
              [t('reports.pat.it.toUser'), x.toUser],
              [t('reports.pat.it.by'), x.by?.name],
              [t('reports.pat.it.receivedBy'), x.receivedBy?.name],
              [t('reports.pat.it.receivedAt'), x.receivedAt ? when(x.receivedAt) : null],
              [t('insideTransfer.doc.visit'), x.visitReference],
              [
                t('transfersPage.corrected'),
                x.correctedAt
                  ? t('patientTransfer.correctedLine', {
                      when: when(x.correctedAt),
                      who: x.correctedBy ?? '',
                    })
                  : null,
              ],
            ]}
          />
          <Facts
            title={t('transfersPage.parts.clinical')}
            facts={[
              [t('insideTransfer.reason'), x.reason, true],
              [t('insideTransfer.condition'), x.condition, true],
              [t('insideTransfer.disability'), disabilityWords(t, x.disability), true],
              [t('insideTransfer.diagnosis'), x.diagnosis, true],
              [t('insideTransfer.treatments'), x.treatments, true],
            ]}
          />
        </>
      )}
    </>
  )
}

/** The form a patient arrived with (REF-…) and the clinic's answer to it. */
function ReceivedDetails({ line, user }: { line: Line; user: StaffUser }) {
  const { t } = useTranslation()
  const letterhead = useLetterhead()
  const {
    data: x,
    isLoading,
    error,
  } = useWhole('received', line, () => fetchVisitReferral(line.encounterId))
  if (isLoading || error) return <Waiting loading={isLoading} error={error} />
  const full = !!x?.full
  const fb = x?.feedback
  return (
    <>
      <Actions
        line={line}
        viewKey="transfersPage.viewAnswer"
        printKey="incomingReferral.answer.print"
        note={
          !full ? t('transfersPage.closedWords') : fb ? null : t('incomingReferral.answer.notYet')
        }
        paper={
          x && full && fb
            ? (autoPrint) =>
                buildReferralFeedbackHtml(
                  { referral: x, clinic: letterhead, printedBy: user.name },
                  {},
                  { autoPrint },
                )
            : null
        }
      />
      {x && (
        <>
          <Facts
            title={t('incomingReferral.title')}
            facts={[
              [t('incomingReferral.doc.number'), x.number],
              [t('incomingReferral.facility'), x.facility],
              [t('incomingReferral.unit'), referringServiceName(t, x.unit)],
              [t('incomingReferral.theirNumber'), x.theirNumber],
              [t('incomingReferral.decidedOn'), day(x.decidedOn)],
              [t('patientTransfer.urgency'), t(`patientTransfer.urgencies.${x.kind}`)],
              [t('incomingReferral.provider'), x.provider],
              [t('patientTransfer.answer.qualification'), x.qualification],
              [t('incomingReferral.phone'), x.phone],
              [t('transfersPage.typedIn'), [when(x.at), x.recordedBy].filter(Boolean).join(' · ')],
              [t('insideTransfer.doc.visit'), x.visitReference],
              [
                t('transfersPage.corrected'),
                x.correctedAt
                  ? t('patientTransfer.correctedLine', {
                      when: when(x.correctedAt),
                      who: x.correctedBy ?? '',
                    })
                  : null,
              ],
              [t('incomingReferral.reason'), x.reason ?? line.why, true],
              [t('incomingReferral.findings'), x.findings, true],
              [t('incomingReferral.diagnosis'), x.diagnosis, true],
              [t('incomingReferral.treatment'), x.treatment, true],
            ]}
          />
          {fb && (
            <Facts
              title={t('incomingReferral.answer.title')}
              facts={[
                [
                  t('transfersPage.writtenBy'),
                  [when(fb.at), fb.by?.name].filter(Boolean).join(' · '),
                ],
                [t('patientTransfer.answer.seenOn'), day(fb.seenOn)],
                [t('patientTransfer.answer.dischargedOn'), day(fb.dischargedOn)],
                [
                  t('patientTransfer.answer.outcome'),
                  fb.outcome ? t(`patientTransfer.outcomes.${fb.outcome}`) : null,
                ],
                [t('patientTransfer.answer.diagnosis'), fb.diagnosis, true],
                [t('patientTransfer.answer.treatment'), fb.treatment, true],
                [t('patientTransfer.answer.recommendations'), fb.recommendations, true],
                [t('patientTransfer.answer.referBackTo'), fb.referBackTo],
                [t('patientTransfer.answer.contact'), fb.contact],
              ]}
            />
          )}
        </>
      )}
    </>
  )
}
