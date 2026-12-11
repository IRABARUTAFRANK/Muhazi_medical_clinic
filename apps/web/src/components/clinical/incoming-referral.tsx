import { useId, useMemo, useState, type FormEvent } from 'react'
import { FileInput, MailCheck, Pencil, Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime, type StaffUser } from '@mmc/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, labelClass } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { SearchSelect, type SearchOption } from '@/components/ui/search-select'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import { ApiError } from '@/lib/api/errors'
import {
  EMPTY_REFERRAL,
  REFERRAL_KINDS,
  referralAnswerOf,
  referralDetailsOf,
  useReferralActions,
  useVisitReferral,
  type IncomingReferral,
  type ReferralAnswer,
  type ReferralDetails,
  type ReferralKind,
} from '@/lib/api/incoming-referrals'
import { transferMoreKnown, useCan } from '@/lib/api/permissions'
import {
  FEEDBACK_OUTCOMES,
  REFERRING_SERVICES,
  referringServiceName,
  type FeedbackOutcome,
} from '@/lib/api/transfers'
import { openPrintWindow } from '@/lib/doc-style'
import { buildReferralFeedbackHtml } from '@/lib/referral-feedback-doc'
import { useLetterhead } from '@/lib/report-parts'
import type { VisitKnows } from '@/lib/transfer-prefill'
import { cn } from '@/lib/utils'
import { FacilityPicker } from './facility-picker'
import type { TransferPatient } from './transfer'
import { DxTicks } from './transfer-extra'

/*
 * 0262 · A patient who arrives with another facility's transfer form (Frank, 2026-12-08).
 *
 * - IncomingReferralButton: on an open visit, "Came with a transfer form", for reception, who
 *   treats and the manager. It opens what the paper says as a form (only the facility is asked).
 * - IncomingReferralLine: on the visit, who sent the patient and why; "Write the feedback" for who
 *   treats: the clinic's answer, started with what the visit knows (the confirmed diagnoses, the
 *   tests, the treatment), printed to send back; "Correct" for a mistake in what was typed.
 */

const KIND_TONE = { emergency: 'red', routine: 'grey', follow_up: 'blue' } as const
const OUTCOME_TONE = {
  cured: 'green',
  follow_up: 'blue',
  referred_higher: 'orange',
  escaped: 'grey',
  died: 'red',
} as const
const areaClass =
  'border-border bg-card text-ink focus:border-primary focus:ring-primary/20 rounded-md border px-3 py-2 text-[14px] font-normal outline-none focus:ring-2'

function Area({
  label,
  value,
  onChange,
  rows = 2,
}: {
  label: string
  value: string
  onChange: (v: string) => void
  rows?: number
}) {
  return (
    <label className={cn(labelClass, 'min-w-0 sm:col-span-2')}>
      {label}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        maxLength={2000}
        className={areaClass}
      />
    </label>
  )
}

const useSay = () => {
  const { t, i18n } = useTranslation()
  return (e: unknown) => {
    const hint = e instanceof ApiError ? e.hint : null
    if (hint && i18n.exists(`incomingReferral.err.${hint}`))
      return t(`incomingReferral.err.${hint}`)
    if (hint && i18n.exists(`patientTransfer.err.${hint}`)) return t(`patientTransfer.err.${hint}`)
    return e instanceof Error ? e.message : String(e)
  }
}

/** What the other facility's paper says, typed in (new) or corrected. */
function ReferralPanel({
  encounterId,
  patient,
  user,
  current,
  onClose,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  current?: IncomingReferral
  onClose: () => void
  onDone?: (message: string) => void
}) {
  const { t } = useTranslation()
  const formId = useId()
  const say = useSay()
  const { record, correct } = useReferralActions(encounterId)
  const [d, setD] = useState<ReferralDetails>(() =>
    current ? referralDetailsOf(current) : EMPTY_REFERRAL,
  )
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof ReferralDetails>(k: K, v: ReferralDetails[K]) =>
    setD((old) => ({ ...old, [k]: v }))
  const busy = record.isPending || correct.isPending
  const today = new Date().toISOString().slice(0, 10)
  // 0276: the unit that referred is picked from the services the clinic knows (kept by their
  // key, read in the reader's language); a unit the clinic does not have is written
  const unitOptions = useMemo((): SearchOption[] => {
    const rows: SearchOption[] = REFERRING_SERVICES.map((s) => ({
      value: s,
      label: t(`categories.${s}`),
    }))
    const typed = d.unit.trim()
    if (typed && !rows.some((o) => o.value === typed))
      rows.unshift({ value: typed, label: typed, sub: t('facilityPick.written') })
    return rows
  }, [d.unit, t])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError(null)
    if (d.facility.trim().length < 2) return setError(t('incomingReferral.err.referral_facility'))
    try {
      if (current) {
        await correct.mutateAsync({ id: current.id, details: d, by: user.name })
        onDone?.(t('incomingReferral.corrected'))
      } else {
        const x = await record.mutateAsync({
          details: d,
          sample: {
            patientId: patient.patientId,
            patient: patient.name,
            fileNumber: patient.fileNumber,
            by: user.name,
          },
        })
        onDone?.(t('incomingReferral.done', { facility: x.facility, number: x.number }))
      }
      onClose()
    } catch (e2) {
      setError(say(e2))
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="teal"
      icon={FileInput}
      title={t(current ? 'incomingReferral.correctTitle' : 'incomingReferral.title')}
      subtitle={current ? current.number : `${patient.name} · ${patient.fileNumber}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {t(current ? 'patientTransfer.saveCorrect' : 'incomingReferral.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => void submit(e)}
        className="grid min-w-0 gap-3 sm:grid-cols-2"
      >
        <p className="text-ink-2 m-0 text-[13px] sm:col-span-2">{t('incomingReferral.lead')}</p>
        <FacilityPicker
          label={t('incomingReferral.facility')}
          value={d.facility}
          onChange={(name) => set('facility', name)}
          required
        />
        <SearchSelect
          label={t('incomingReferral.unit')}
          value={d.unit.trim()}
          onChange={(v) => set('unit', v)}
          options={unitOptions}
          emptyLabel={t('patientTransfer.fromUnitChoose')}
          wrapperClassName="min-w-0"
          onWrite={(text) => set('unit', text.slice(0, 200))}
          writeLabel={(text) => t('facilityPick.write', { name: text })}
        />
        <Field
          label={t('incomingReferral.theirNumber')}
          value={d.theirNumber}
          onChange={(e) => set('theirNumber', e.target.value)}
          maxLength={60}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('incomingReferral.decidedOn')}
          value={d.decidedOn}
          onChange={(e) => set('decidedOn', e.target.value)}
          type="date"
          max={today}
          wrapperClassName="min-w-0"
        />
        <Select
          label={t('patientTransfer.urgency')}
          value={d.kind}
          onChange={(e) => set('kind', e.target.value as ReferralKind)}
          wrapperClassName="min-w-0"
        >
          {REFERRAL_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`patientTransfer.urgencies.${k}`)}
            </option>
          ))}
        </Select>
        <Area
          label={t('incomingReferral.reason')}
          value={d.reason}
          onChange={(v) => set('reason', v)}
        />
        <Area
          label={t('incomingReferral.findings')}
          value={d.findings}
          onChange={(v) => set('findings', v)}
        />
        <Area
          label={t('incomingReferral.diagnosis')}
          value={d.diagnosis}
          onChange={(v) => set('diagnosis', v)}
        />
        <Area
          label={t('incomingReferral.treatment')}
          value={d.treatment}
          onChange={(v) => set('treatment', v)}
        />
        <Field
          label={t('incomingReferral.provider')}
          value={d.provider}
          onChange={(e) => set('provider', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('patientTransfer.answer.qualification')}
          value={d.qualification}
          onChange={(e) => set('qualification', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('incomingReferral.phone')}
          value={d.phone}
          onChange={(e) => set('phone', e.target.value)}
          type="tel"
          inputMode="tel"
          maxLength={40}
          wrapperClassName="min-w-0"
        />
        {error && (
          <Flash tone="error" className="sm:col-span-2" onClose={() => setError(null)}>
            {error}
          </Flash>
        )}
      </form>
    </SidePanel>
  )
}

/** The clinic's answer to the facility that referred, started with what the visit knows. */
function AnswerPanel({
  encounterId,
  current,
  user,
  knows,
  onClose,
  onSaved,
}: {
  encounterId: string
  current: IncomingReferral
  user: StaffUser
  knows?: VisitKnows
  onClose: () => void
  /** The saved referral, to print its paper. */
  onSaved: (x: IncomingReferral) => void
}) {
  const { t } = useTranslation()
  const formId = useId()
  const say = useSay()
  const { answer } = useReferralActions(encounterId)
  const today = new Date().toISOString().slice(0, 10)
  const [f, setF] = useState<ReferralAnswer>(() =>
    current.feedback
      ? referralAnswerOf(current.feedback)
      : {
          // a new answer starts with what the visit knows; every part stays free to change
          seenOn: (current.arrivedAt ?? current.at).slice(0, 10),
          dischargedOn: current.closedAt ? current.closedAt.slice(0, 10) : '',
          diagnosis: knows?.diagnosis ?? '',
          treatment: [knows?.tests, knows?.treatment].filter(Boolean).join('\n').slice(0, 2000),
          outcome: '',
          recommendations: '',
          referBackTo: current.facility,
          contact: user.name,
        },
  )
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof ReferralAnswer>(k: K, v: ReferralAnswer[K]) =>
    setF((old) => ({ ...old, [k]: v }))

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (answer.isPending) return
    setError(null)
    if (!(f.diagnosis.trim() || f.treatment.trim() || f.outcome || f.recommendations.trim()))
      return setError(t('patientTransfer.err.feedback_empty'))
    try {
      onSaved(await answer.mutateAsync({ id: current.id, answer: f }))
      onClose()
    } catch (e2) {
      setError(say(e2))
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="teal"
      icon={MailCheck}
      title={t('incomingReferral.answer.title')}
      subtitle={`${current.number} · ${current.facility}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={answer.isPending}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={answer.isPending}>
            <Printer size={16} aria-hidden="true" />
            {t('incomingReferral.answer.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => void submit(e)}
        className="grid min-w-0 gap-3 sm:grid-cols-2"
      >
        <p className="text-ink-2 m-0 text-[13px] sm:col-span-2">
          {t('incomingReferral.answer.lead')}
        </p>
        <Field
          label={t('patientTransfer.answer.seenOn')}
          value={f.seenOn}
          onChange={(e) => set('seenOn', e.target.value)}
          type="date"
          max={today}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('patientTransfer.answer.dischargedOn')}
          value={f.dischargedOn}
          onChange={(e) => set('dischargedOn', e.target.value)}
          type="date"
          min={f.seenOn || undefined}
          max={today}
          wrapperClassName="min-w-0"
        />
        <Area
          label={t('patientTransfer.answer.diagnosis')}
          value={f.diagnosis}
          onChange={(v) => set('diagnosis', v)}
        />
        <DxTicks
          options={knows?.diagnoses ?? []}
          value={f.diagnosis}
          onChange={(v) => set('diagnosis', v)}
          className="sm:col-span-2"
        />
        <Area
          label={t('patientTransfer.answer.treatment')}
          value={f.treatment}
          onChange={(v) => set('treatment', v)}
          rows={4}
        />
        <Select
          label={t('patientTransfer.answer.outcome')}
          value={f.outcome}
          onChange={(e) => set('outcome', e.target.value as FeedbackOutcome | '')}
          wrapperClassName="min-w-0 sm:col-span-2"
        >
          <option value="">{t('patientTransfer.notSaid')}</option>
          {FEEDBACK_OUTCOMES.map((o) => (
            <option key={o} value={o}>
              {t(`patientTransfer.outcomes.${o}`)}
            </option>
          ))}
        </Select>
        <Area
          label={t('patientTransfer.answer.recommendations')}
          value={f.recommendations}
          onChange={(v) => set('recommendations', v)}
          rows={3}
        />
        <FacilityPicker
          label={t('patientTransfer.answer.referBackTo')}
          value={f.referBackTo}
          onChange={(name) => set('referBackTo', name)}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('patientTransfer.answer.contact')}
          value={f.contact}
          onChange={(e) => set('contact', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        {error && (
          <Flash tone="error" className="sm:col-span-2" onClose={() => setError(null)}>
            {error}
          </Flash>
        )}
      </form>
    </SidePanel>
  )
}

/** "Came with a transfer form", among the visit's buttons while the visit is open. */
export function IncomingReferralButton({
  encounterId,
  patient,
  user,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  onDone?: (message: string) => void
}) {
  const { t } = useTranslation()
  const can = useCan(user)
  const known = transferMoreKnown()
  const may = user.role === 'manager' || can('visit.start') || can('clinical.write')
  const { data: existing } = useVisitReferral(encounterId, known && may)
  const [open, setOpen] = useState(false)
  // one per visit: once typed in, the visit's line shows it
  if (!known || !may || existing) return null
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        title={t('incomingReferral.hint')}
      >
        <FileInput size={14} aria-hidden="true" />
        {t('incomingReferral.button')}
      </Button>
      {open && (
        <ReferralPanel
          encounterId={encounterId}
          patient={patient}
          user={user}
          onClose={() => setOpen(false)}
          onDone={onDone}
        />
      )}
    </>
  )
}

/** Who referred the patient to the clinic, with the clinic's answer to write, print or change. */
export function IncomingReferralLine({
  encounterId,
  patient,
  user,
  knows,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  /** What the visit knows, to start the answer. */
  knows?: VisitKnows
  onDone?: (message: string) => void
}) {
  const { t } = useTranslation()
  const can = useCan(user)
  const letterhead = useLetterhead()
  const { data: x } = useVisitReferral(encounterId, transferMoreKnown())
  const [correcting, setCorrecting] = useState(false)
  const [answering, setAnswering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!x) return null
  // the database decides; the sample clinic follows the same rule
  const treats = user.role === 'manager' || can('clinical.write')
  const mayAnswer = x.full && x.mayAnswer && treats
  const mayCorrect = x.full && x.mayCorrect && (treats || can('visit.start'))
  const fb = x.feedback
  const when = (iso: string) => `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}`
  const print = (r: IncomingReferral) => {
    // the sample clinic and an older row carry no patient details: the visit's own
    const referral: IncomingReferral = r.patientDoc
      ? r
      : {
          ...r,
          patientDoc: patient.doc ?? { birthDate: patient.birthDate ?? null, sex: patient.sex },
        }
    const ok = openPrintWindow(
      buildReferralFeedbackHtml(
        { referral, clinic: letterhead, ageSex: patient.ageSex, printedBy: user.name },
        {},
        { autoPrint: true },
      ),
    )
    setError(ok ? null : t('report.popupBlocked'))
  }
  return (
    <div className="border-border bg-card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2.5">
      <FileInput size={18} aria-hidden="true" className="text-primary flex-none" />
      <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-0.5">
        <p className="text-ink m-0 flex flex-wrap items-center gap-2 text-[14px] font-semibold [overflow-wrap:anywhere]">
          <span className="min-w-0">
            {t('incomingReferral.banner', { facility: x.facility })}
            {x.unit ? ` · ${referringServiceName(t, x.unit)}` : ''}
          </span>
          <Badge tone={KIND_TONE[x.kind] ?? 'grey'}>
            {t(`patientTransfer.urgencies.${x.kind}`)}
          </Badge>
        </p>
        <p className="text-ink-2 m-0 text-[13px] [overflow-wrap:anywhere]">
          {[
            x.number,
            x.theirNumber ? t('incomingReferral.theirs', { number: x.theirNumber }) : null,
            t('incomingReferral.typedBy', { when: when(x.at), who: x.recordedBy ?? '' }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {x.reason && (
          <p className="text-ink-2 m-0 text-[13px] [overflow-wrap:anywhere]">“{x.reason}”</p>
        )}
        {x.correctedAt && (
          <p className="text-ink-3 m-0 text-xs [overflow-wrap:anywhere]">
            {t('patientTransfer.correctedLine', {
              when: when(x.correctedAt),
              who: x.correctedBy ?? '',
            })}
          </p>
        )}
        {x.full && (
          <p className="text-ink-2 m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] [overflow-wrap:anywhere]">
            <span className="font-semibold">
              {fb
                ? t('incomingReferral.answer.written', {
                    when: when(fb.at),
                    who: fb.by?.name ?? '',
                  })
                : t('incomingReferral.answer.notYet')}
            </span>
            {fb?.outcome && (
              <Badge tone={OUTCOME_TONE[fb.outcome] ?? 'grey'}>
                {t(`patientTransfer.outcomes.${fb.outcome}`)}
              </Badge>
            )}
          </p>
        )}
      </div>
      {mayAnswer && (
        <Button size="sm" variant="tint-teal" onClick={() => setAnswering(true)}>
          <MailCheck size={14} aria-hidden="true" />
          {t(fb ? 'incomingReferral.answer.change' : 'incomingReferral.answer.button')}
        </Button>
      )}
      {x.full && fb && (
        <Button size="sm" variant="tint-grey" onClick={() => print(x)}>
          <Printer size={14} aria-hidden="true" />
          {t('incomingReferral.answer.print')}
        </Button>
      )}
      {mayCorrect && (
        <Button size="sm" variant="tint-teal" onClick={() => setCorrecting(true)}>
          <Pencil size={14} aria-hidden="true" />
          {t('patientTransfer.correct')}
        </Button>
      )}
      {error && (
        <span role="alert" className="text-red basis-full text-xs font-semibold">
          {error}
        </span>
      )}
      {answering && (
        <AnswerPanel
          encounterId={encounterId}
          current={x}
          user={user}
          knows={knows}
          onClose={() => setAnswering(false)}
          onSaved={(saved) => {
            // the paper to sign and send back; it prints again from this line
            print(saved)
            onDone?.(t('incomingReferral.answer.saved'))
          }}
        />
      )}
      {correcting && (
        <ReferralPanel
          encounterId={encounterId}
          patient={patient}
          user={user}
          current={x}
          onClose={() => setCorrecting(false)}
          onDone={onDone}
        />
      )}
    </div>
  )
}
