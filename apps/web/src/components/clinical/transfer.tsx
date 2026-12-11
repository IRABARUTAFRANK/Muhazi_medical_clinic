import { useId, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Ambulance, FileText, MailCheck, Pencil, Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatRwf, formatTime, type StaffUser } from '@mmc/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, labelClass } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { SearchSelect, type SearchOption } from '@/components/ui/search-select'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import { ApiError } from '@/lib/api/errors'
import { fetchPatientFile, type DocPatient } from '@/lib/api/patients'
import {
  transferFormsKnown,
  transferMoreKnown,
  transferServiceKnown,
  transferSwitchKnown,
  useCan,
} from '@/lib/api/permissions'
import {
  FEEDBACK_OUTCOMES,
  REFERRING_SERVICES,
  TRANSFER_CONDITIONS,
  TRANSFER_KINDS,
  TRANSFER_TRANSPORTS,
  detailsOf,
  feedbackOf,
  fromDetails,
  useTransferActions,
  useVisitTransfer,
  type FeedbackDetails,
  type FeedbackOutcome,
  type Transfer,
  type TransferBill,
  type TransferCondition,
  type TransferDetails,
  type TransferTransport,
  type TransferUrgency,
} from '@/lib/api/transfers'
import { useConfirm } from '@/lib/confirm'
import { useLetterhead } from '@/lib/report-parts'
import { openPrintWindow } from '@/lib/doc-style'
import { patientOnPaper } from '@/lib/patient-paper'
import { buildTransferHtml } from '@/lib/transfer-doc'
import { TRANSFER_FORMS, type TransferForm } from '@/lib/transfer-forms'
import { useUnpricedGuard } from '@/lib/unpriced-guard'
import { FacilityPicker } from './facility-picker'
import { StaffPicker } from './staff-picker'
import { DisabilityField } from './disability-field'
import { DxTicks, TransferExtraFields, VisitTicks } from './transfer-extra'
import type { Sex } from '@/lib/api/visits'
import { cn } from '@/lib/utils'

/*
 * 0255 · Transfer of a patient to another facility (Frank, 2026-12-08: "a document to give, sign
 * and write the transfer, so that it is an official operation, and we record it in our system
 * and mark the patient as left and his bill followed up or finished").
 *
 * - TransferButton: on the visit, beside "Patient has left", for who holds "Transfer a patient to
 *   another facility" (the doctors and the manager at first). It opens the note as a form.
 * - Saving records the note (TRF-…), closes the visit as the bill choice says and opens the paper
 *   to print and sign.
 * - TransferBanner: on a transferred visit, where the patient went, with "Print the transfer
 *   note" and "Correct" (its writer or the manager). A transfer is never undone.
 *
 * 0258 · The note carries what the Ministry of Health's External Transfer Form asks: the type of
 * transfer (emergency, not an emergency, follow-up), the staff contacted with their telephone
 * and the time of the call, the times of the ambulance, the caregiver, a disability. And the
 * receiving facility's answer (the form's "Referral feedback" and "Counter-referral") is typed
 * in from the paper that comes back: FeedbackPanel, opened from the banner.
 *
 * 0260 · The facility is picked from a list (the Ministry's hospitals and the names used before)
 * or written; the note starts with what the visit knows (the confirmed diagnoses as ticks, the
 * tests, the treatment, what was found), every part free to change.
 * 0261 · The note is written on one of the Ministry's three forms: the general one, the newborn
 * one, or the pregnancy, delivery and after birth one, with that form's own parts.
 * 0269 · The writer chooses what of the visit goes on the note: its vital signs, its tests and
 * its treatments stand as ticks under their boxes (VisitTicks), and who accompanies the patient
 * is picked from the clinic's staff.
 * 0271 · The service of the clinic that refers is chosen from the services the clinic offers (it
 * was the department of who wrote the note: "LEADERSHIP" for the manager). The time the ambulance
 * was called is asked only for a patient who goes by ambulance; "Other" says which transport.
 * 0273 · "Paper to fill in by hand": the same form printed with lines to write on, with the parts
 * ticked already printed from what the form holds. Nothing is saved.
 */

/** 0269 · What the visit holds for the boxes of the note, piece by piece. */
export interface TransferPicks {
  vitals?: readonly string[]
  tests?: readonly string[]
  treatment?: readonly string[]
}

export interface TransferPatient {
  patientId: string
  name: string
  fileNumber: string
  ageSex: string
  birthDate?: string | null
  sex?: Sex
  /** What the visit knows for its papers (allergies, phone, insurer), when the reader has it. */
  doc?: Partial<DocPatient> | null
}

const EMPTY: TransferDetails = {
  facility: '',
  department: '',
  urgency: 'routine',
  reason: '',
  diagnosis: '',
  findings: '',
  vitals: '',
  tests: '',
  treatment: '',
  condition: '',
  transport: '',
  escort: '',
  contact: '',
  contactPhone: '',
  calledAt: '',
  ambulanceAt: '',
  departedAt: '',
  caregiver: '',
  caregiverPhone: '',
  disability: '',
  fromUnit: '',
  transportNote: '',
  form: 'general',
  extra: {},
}

/** 0273 · The parts a paper to fill in by hand may carry already printed. */
const PAPER_PARTS = ['patient', 'clinic', 'receiving', 'clinical', 'signer'] as const
type PaperPart = (typeof PAPER_PARTS)[number]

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

/** Opens the transfer note to print, as every paper of the system opens (false: blocked). */
function useTransferPaper(user: StaffUser, patient: TransferPatient) {
  const letterhead = useLetterhead()
  return (x: Transfer): boolean => {
    // the sample clinic and an older note carry no patient details: the visit's own
    const transfer: Transfer = x.patientDoc
      ? x
      : {
          ...x,
          patientDoc: patient.doc ?? { birthDate: patient.birthDate ?? null, sex: patient.sex },
        }
    return openPrintWindow(
      buildTransferHtml(
        { transfer, clinic: letterhead, ageSex: patient.ageSex, printedBy: user.name },
        {},
        { autoPrint: true },
      ),
    )
  }
}

function Area({
  label,
  value,
  onChange,
  rows = 2,
  required,
  placeholder,
}: {
  label: ReactNode
  value: string
  onChange: (v: string) => void
  rows?: number
  required?: boolean
  placeholder?: string
}) {
  return (
    <label className={cn(labelClass, 'min-w-0 sm:col-span-2')}>
      {label}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={rows}
        required={required}
        maxLength={2000}
        placeholder={placeholder}
        className="border-border bg-card text-ink focus:border-primary focus:ring-primary/20 rounded-md border px-3 py-2 text-[14px] font-normal outline-none focus:ring-2"
      />
    </label>
  )
}

function TransferPanel({
  encounterId,
  patient,
  user,
  current,
  prefill,
  confirmed = [],
  picks,
  due,
  onClose,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  /** 0269 · the visit's vital signs, tests and treatments, offered as ticks under their boxes. */
  picks?: TransferPicks
  /** The saved note, to correct it; none: a new transfer. */
  current?: Transfer
  prefill?: Partial<TransferDetails>
  /** 0260 · the visit's confirmed diagnoses, offered as ticks under the diagnosis. */
  confirmed?: readonly string[]
  /** What the patient owes now (RWF). */
  due?: number
  onClose: () => void
  onDone?: (message: string) => void
}) {
  const { t, i18n } = useTranslation()
  const formId = useId()
  const confirm = useConfirm()
  const unpricedGuard = useUnpricedGuard(encounterId)
  const { transfer, correct } = useTransferActions(encounterId)
  const paper = useTransferPaper(user, patient)
  const [d, setD] = useState<TransferDetails>(() =>
    current ? detailsOf(current) : { ...EMPTY, ...prefill },
  )
  const [bill, setBill] = useState<TransferBill>('pay')
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof TransferDetails>(k: K, v: TransferDetails[K]) =>
    setD((old) => ({ ...old, [k]: v }))
  const busy = transfer.isPending || correct.isPending
  // 0258: the parts of the Ministry's form, on a database that knows them
  const moh = transferFormsKnown()
  // an older note keeps the word it was written with ("Urgent")
  const kinds: readonly TransferUrgency[] = !moh
    ? ['emergency', 'urgent', 'routine']
    : d.urgency === 'urgent'
      ? ['emergency', 'urgent', 'routine', 'follow_up']
      : TRANSFER_KINDS
  // 0271: asked for a patient who goes by ambulance (it was asked for every emergency, also one
  // who goes by their own means)
  const byAmbulance = d.transport === 'ambulance'
  const service = transferServiceKnown()
  const serviceOptions = useMemo((): SearchOption[] => {
    const rows: SearchOption[] = REFERRING_SERVICES.map((s) => ({
      value: s,
      label: t(`categories.${s}`),
    }))
    // words written by hand, or the department an older note kept
    const typed = d.fromUnit.trim()
    if (typed && !rows.some((o) => o.value === typed))
      rows.unshift({ value: typed, label: typed, sub: t('facilityPick.written') })
    return rows
  }, [d.fromUnit, t])
  // 0261: the three forms, on a database that keeps the special ones
  const more = transferMoreKnown()

  const say = (e: unknown) => {
    const hint = e instanceof ApiError ? e.hint : null
    if (hint && i18n.exists(`patientTransfer.err.${hint}`)) return t(`patientTransfer.err.${hint}`)
    return e instanceof Error ? e.message : String(e)
  }

  // 0273: the paper to fill in by hand, with the parts ticked printed from this form
  const letterhead = useLetterhead()
  const [paperOpen, setPaperOpen] = useState(false)
  const [parts, setParts] = useState<Record<PaperPart, boolean>>({
    patient: true,
    clinic: true,
    receiving: false,
    clinical: false,
    signer: true,
  })
  // 0278: the paper also carries what the patient's file holds (where the patient lives, the
  // next of kin), read when the paper is opened
  const { data: file, isLoading: readingFile } = useQuery({
    queryKey: ['patients', 'file', patient.patientId],
    queryFn: () => fetchPatientFile(patient.patientId),
    enabled: paperOpen && parts.patient,
    retry: false,
  })
  const printPaper = () => {
    const all = fromDetails(d)
    const on = parts
    const known = patientOnPaper(
      file,
      patient.doc ?? { birthDate: patient.birthDate ?? null, sex: patient.sex },
    )
    const x: Transfer = {
      id: '',
      number: '',
      encounterId,
      patientId: patient.patientId,
      patient: on.patient ? patient.name : '',
      fileNumber: on.patient ? patient.fileNumber : '',
      visitReference: null,
      // no date: the paper is dated by hand
      at: on.clinic ? new Date().toISOString() : '',
      arrivedAt: null,
      fromUnit: on.clinic ? all.fromUnit : null,
      facility: on.receiving ? all.facility : '',
      department: on.receiving ? all.department : null,
      urgency: all.urgency,
      transport: on.receiving ? all.transport : null,
      transportNote: on.receiving ? all.transportNote : null,
      escort: on.receiving ? all.escort : null,
      contact: on.receiving ? all.contact : null,
      contactPhone: on.receiving ? all.contactPhone : null,
      calledAt: on.receiving ? all.calledAt : null,
      ambulanceAt: on.receiving ? all.ambulanceAt : null,
      departedAt: on.receiving ? all.departedAt : null,
      // written on the form, else the next of kin of the patient's file
      caregiver: on.patient ? (all.caregiver ?? known.kin) : null,
      caregiverPhone: on.patient
        ? all.caregiver
          ? all.caregiverPhone
          : (all.caregiverPhone ?? known.kinPhone)
        : null,
      form: all.form,
      extra: on.clinical ? all.extra : {},
      bill: 'pay',
      due: 0,
      by: on.signer
        ? {
            id: user.id,
            name: user.name,
            role: user.dbRole ?? user.role,
            specialty: null,
            registrationNo: null,
            registrationBody: null,
          }
        : null,
      correctedAt: null,
      correctedBy: null,
      full: true,
      reason: on.clinical ? all.reason : null,
      diagnosis: on.clinical ? all.diagnosis : null,
      findings: on.clinical ? all.findings : null,
      vitals: on.clinical ? all.vitals : null,
      tests: on.clinical ? all.tests : null,
      treatment: on.clinical ? all.treatment : null,
      condition: on.clinical ? all.condition : null,
      disability: on.clinical ? all.disability : null,
      address: on.patient ? known.address : null,
      patientDoc: on.patient ? known.doc : null,
    }
    const opened = openPrintWindow(
      buildTransferHtml(
        {
          transfer: x,
          clinic: letterhead,
          ageSex: on.patient ? patient.ageSex : null,
          printedBy: user.name,
          blank: true,
          kindChosen: on.receiving,
        },
        {},
        { autoPrint: true },
      ),
    )
    setError(opened ? null : t('report.popupBlocked'))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError(null)
    if (d.facility.trim().length < 2) return setError(t('patientTransfer.err.transfer_facility'))
    if (d.reason.trim().length < 3) return setError(t('patientTransfer.err.transfer_reason'))
    if (current) {
      try {
        await correct.mutateAsync({ id: current.id, details: d })
        onDone?.(t('patientTransfer.corrected'))
        onClose()
      } catch (e2) {
        setError(say(e2))
      }
      return
    }
    // 0235: asked first while a test of the visit has no price
    if (!(await unpricedGuard(bill === 'pay' ? 'finish' : 'left'))) return
    if (
      !(await confirm({
        title: t('patientTransfer.confirm', { name: patient.name, facility: d.facility.trim() }),
        body: t(`patientTransfer.confirmBody.${bill}`),
        confirmLabel: t('patientTransfer.confirmYes'),
        tone: 'danger',
      }))
    )
      return
    try {
      const x = await transfer.mutateAsync({
        details: d,
        bill,
        sample: {
          patientId: patient.patientId,
          patient: patient.name,
          fileNumber: patient.fileNumber,
          due: due ?? 0,
        },
      })
      // the paper to sign; it prints again from the visit's line
      paper(x)
      onDone?.(
        t('patientTransfer.done', { name: patient.name, facility: x.facility, number: x.number }),
      )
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
      icon={Ambulance}
      title={
        current
          ? t('patientTransfer.correctTitle')
          : t('patientTransfer.title', { name: patient.name })
      }
      subtitle={current ? current.number : `${patient.fileNumber} · ${patient.ageSex}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {current ? null : <Printer size={16} aria-hidden="true" />}
            {t(current ? 'patientTransfer.saveCorrect' : 'patientTransfer.save')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        onSubmit={(e) => void submit(e)}
        className="grid min-w-0 gap-3 sm:grid-cols-2"
      >
        {!current && (
          <div className="flex min-w-0 flex-col gap-2 sm:col-span-2">
            <Button
              size="sm"
              variant="tint-grey"
              className="self-start"
              aria-expanded={paperOpen}
              onClick={() => setPaperOpen((v) => !v)}
            >
              <FileText size={14} aria-hidden="true" />
              {t('patientTransfer.blank.button')}
            </Button>
            {paperOpen && (
              <fieldset className="border-border m-0 flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2.5">
                <legend className="sr-only">{t('patientTransfer.blank.button')}</legend>
                <p className="text-ink-2 m-0 text-[13px]">{t('patientTransfer.blank.lead')}</p>
                <div className="flex min-w-0 flex-wrap gap-1.5">
                  {PAPER_PARTS.map((k) => (
                    <label
                      key={k}
                      className={cn(
                        'border-border text-ink flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-[13px]',
                        parts[k] && 'border-primary bg-primary-tint',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="accent-primary mt-0.5 flex-none"
                        checked={parts[k]}
                        onChange={(e) => setParts((old) => ({ ...old, [k]: e.target.checked }))}
                      />
                      <span className="min-w-0">{t(`patientTransfer.blank.${k}`)}</span>
                    </label>
                  ))}
                </div>
                <Button
                  size="sm"
                  variant="tint-teal"
                  className="self-start"
                  onClick={printPaper}
                  loading={parts.patient && readingFile}
                  disabled={parts.patient && readingFile}
                >
                  <Printer size={14} aria-hidden="true" />
                  {t('patientTransfer.blank.print')}
                </Button>
              </fieldset>
            )}
          </div>
        )}
        {more && (
          // a correction keeps the form the note was written on
          <Select
            label={t('transferForm.which')}
            value={d.form}
            onChange={(e) => set('form', e.target.value as TransferForm)}
            disabled={!!current}
            wrapperClassName="min-w-0 sm:col-span-2"
          >
            {TRANSFER_FORMS.map((f) => (
              <option key={f} value={f}>
                {t(`transferForm.forms.${f}`)}
              </option>
            ))}
          </Select>
        )}
        <FacilityPicker
          label={t('patientTransfer.facility')}
          value={d.facility}
          onChange={(name) => set('facility', name)}
          placeholder={t('patientTransfer.facilityPh')}
          required
        />
        <Field
          label={t('patientTransfer.department')}
          value={d.department}
          onChange={(e) => set('department', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        <Select
          label={t('patientTransfer.urgency')}
          value={d.urgency}
          onChange={(e) => set('urgency', e.target.value as TransferUrgency)}
          wrapperClassName="min-w-0"
        >
          {kinds.map((u) => (
            <option key={u} value={u}>
              {t(`patientTransfer.urgencies.${u}`)}
            </option>
          ))}
        </Select>
        {service && (
          <SearchSelect
            label={t('patientTransfer.fromUnit')}
            value={d.fromUnit.trim()}
            onChange={(v) => set('fromUnit', v)}
            options={serviceOptions}
            emptyLabel={t('patientTransfer.fromUnitChoose')}
            wrapperClassName="min-w-0"
            onWrite={(text) => set('fromUnit', text.slice(0, 200))}
            writeLabel={(text) => t('facilityPick.write', { name: text })}
          />
        )}
        <Area
          label={t('patientTransfer.reason')}
          value={d.reason}
          onChange={(v) => set('reason', v)}
          placeholder={t('patientTransfer.reasonPh')}
          required
        />
        <Area
          label={t('patientTransfer.diagnosis')}
          value={d.diagnosis}
          onChange={(v) => set('diagnosis', v)}
        />
        <DxTicks
          options={confirmed}
          value={d.diagnosis}
          onChange={(v) => set('diagnosis', v)}
          className="sm:col-span-2"
        />
        <Area
          label={t('patientTransfer.findings')}
          value={d.findings}
          onChange={(v) => set('findings', v)}
          rows={3}
        />
        {moh && (
          <DisabilityField
            label={t('patientTransfer.disability')}
            value={d.disability}
            onChange={(v) => set('disability', v)}
            className="sm:col-span-2"
          />
        )}
        <Area
          label={t('patientTransfer.vitals')}
          value={d.vitals}
          onChange={(v) => set('vitals', v)}
        />
        <VisitTicks
          label={t('transferFill.fromVisit')}
          options={picks?.vitals ?? []}
          value={d.vitals}
          onChange={(v) => set('vitals', v)}
          mode="dots"
          className="sm:col-span-2"
        />
        <Area
          label={t('patientTransfer.tests')}
          value={d.tests}
          onChange={(v) => set('tests', v)}
          rows={3}
        />
        <VisitTicks
          label={t('transferFill.fromVisit')}
          options={picks?.tests ?? []}
          value={d.tests}
          onChange={(v) => set('tests', v)}
          className="sm:col-span-2"
        />
        <Area
          label={t('patientTransfer.treatment')}
          value={d.treatment}
          onChange={(v) => set('treatment', v)}
          rows={3}
        />
        <VisitTicks
          label={t('transferFill.fromVisit')}
          options={picks?.treatment ?? []}
          value={d.treatment}
          onChange={(v) => set('treatment', v)}
          className="sm:col-span-2"
        />
        <Select
          label={t('patientTransfer.condition')}
          value={d.condition}
          onChange={(e) => set('condition', e.target.value as TransferCondition | '')}
          wrapperClassName="min-w-0"
        >
          <option value="">{t('patientTransfer.notSaid')}</option>
          {TRANSFER_CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {t(`patientTransfer.conditions.${c}`)}
            </option>
          ))}
        </Select>
        <Select
          label={t('patientTransfer.transport')}
          value={d.transport}
          onChange={(e) => set('transport', e.target.value as TransferTransport | '')}
          wrapperClassName="min-w-0"
        >
          <option value="">{t('patientTransfer.notSaid')}</option>
          {TRANSFER_TRANSPORTS.map((c) => (
            <option key={c} value={c}>
              {t(`patientTransfer.transports.${c}`)}
            </option>
          ))}
        </Select>
        {service && d.transport === 'other' && (
          <Field
            label={t('patientTransfer.transportNote')}
            value={d.transportNote}
            onChange={(e) => set('transportNote', e.target.value)}
            placeholder={t('patientTransfer.transportNotePh')}
            maxLength={200}
            wrapperClassName="min-w-0"
          />
        )}
        <StaffPicker
          label={t('patientTransfer.escort')}
          value={d.escort}
          onChange={(name) => set('escort', name)}
        />
        <Field
          label={t('patientTransfer.contact')}
          value={d.contact}
          onChange={(e) => set('contact', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        {moh && (
          <>
            <Field
              label={t('patientTransfer.contactPhone')}
              value={d.contactPhone}
              onChange={(e) => set('contactPhone', e.target.value)}
              type="tel"
              inputMode="tel"
              maxLength={40}
              wrapperClassName="min-w-0"
            />
            <Field
              label={t('patientTransfer.calledAt')}
              value={d.calledAt}
              onChange={(e) => set('calledAt', e.target.value)}
              type="time"
              wrapperClassName="min-w-0"
            />
            {byAmbulance && (
              <Field
                label={t('patientTransfer.ambulanceAt')}
                value={d.ambulanceAt}
                onChange={(e) => set('ambulanceAt', e.target.value)}
                type="time"
                wrapperClassName="min-w-0"
              />
            )}
            <Field
              label={t('patientTransfer.departedAt')}
              value={d.departedAt}
              onChange={(e) => set('departedAt', e.target.value)}
              type="time"
              wrapperClassName="min-w-0"
            />
            <Field
              label={t('patientTransfer.caregiver')}
              value={d.caregiver}
              onChange={(e) => set('caregiver', e.target.value)}
              placeholder={t('patientTransfer.caregiverPh')}
              maxLength={200}
              wrapperClassName="min-w-0"
            />
            <Field
              label={t('patientTransfer.caregiverPhone')}
              value={d.caregiverPhone}
              onChange={(e) => set('caregiverPhone', e.target.value)}
              type="tel"
              inputMode="tel"
              maxLength={40}
              wrapperClassName="min-w-0"
            />
          </>
        )}
        {more && d.form !== 'general' && (
          <TransferExtraFields form={d.form} value={d.extra} onChange={(v) => set('extra', v)} />
        )}
        {!current && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0 sm:col-span-2">
            <legend className="text-ink-2 mb-1 p-0 text-[13px] font-medium">
              {t('patientTransfer.billTitle')}
              {' · '}
              <span className="text-ink font-semibold">
                {(due ?? 0) > 0
                  ? t('patientTransfer.dueNow', { amount: formatRwf(due ?? 0) })
                  : t('patientTransfer.nothingDue')}
              </span>
            </legend>
            {(['pay', 'owe'] as const).map((b) => (
              <label
                key={b}
                className={cn(
                  'border-border text-ink flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-3 py-2 text-[14px]',
                  bill === b && 'border-primary bg-primary-tint',
                )}
              >
                <input
                  type="radio"
                  name={`${formId}-bill`}
                  className="accent-primary mt-0.5 flex-none"
                  checked={bill === b}
                  onChange={() => setBill(b)}
                />
                <span className="min-w-0">{t(`patientTransfer.bills.${b}`)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {error && (
          <Flash tone="error" className="sm:col-span-2" onClose={() => setError(null)}>
            {error}
          </Flash>
        )}
      </form>
    </SidePanel>
  )
}

/** 0258 · The receiving facility's answer, typed in from the paper that came back. */
function FeedbackPanel({
  encounterId,
  current,
  onClose,
  onDone,
}: {
  encounterId: string
  current: Transfer
  onClose: () => void
  onDone?: (message: string) => void
}) {
  const { t, i18n } = useTranslation()
  const formId = useId()
  const { answer } = useTransferActions(encounterId)
  const [f, setF] = useState<FeedbackDetails>(() => feedbackOf(current.feedback))
  const [error, setError] = useState<string | null>(null)
  const set = <K extends keyof FeedbackDetails>(k: K, v: FeedbackDetails[K]) =>
    setF((old) => ({ ...old, [k]: v }))
  const today = new Date().toISOString().slice(0, 10)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (answer.isPending) return
    setError(null)
    if (!(f.diagnosis.trim() || f.treatment.trim() || f.outcome || f.recommendations.trim()))
      return setError(t('patientTransfer.err.feedback_empty'))
    try {
      await answer.mutateAsync({ id: current.id, feedback: f })
      onDone?.(t('patientTransfer.answer.saved'))
      onClose()
    } catch (e2) {
      const hint = e2 instanceof ApiError ? e2.hint : null
      setError(
        hint && i18n.exists(`patientTransfer.err.${hint}`)
          ? t(`patientTransfer.err.${hint}`)
          : e2 instanceof Error
            ? e2.message
            : String(e2),
      )
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="teal"
      icon={MailCheck}
      title={t('patientTransfer.answer.title')}
      subtitle={`${current.number} · ${current.facility}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={answer.isPending}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={answer.isPending}>
            {t('patientTransfer.answer.save')}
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
          {t('patientTransfer.answer.lead')}
        </p>
        <Field
          label={t('patientTransfer.answer.seenOn')}
          value={f.seenOn}
          onChange={(e) => set('seenOn', e.target.value)}
          type="date"
          max={today}
          autoFocus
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
        <Area
          label={t('patientTransfer.answer.treatment')}
          value={f.treatment}
          onChange={(v) => set('treatment', v)}
          rows={3}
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
        <Field
          label={t('patientTransfer.answer.referBackTo')}
          value={f.referBackTo}
          onChange={(e) => set('referBackTo', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('patientTransfer.answer.contact')}
          value={f.contact}
          onChange={(e) => set('contact', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('patientTransfer.answer.provider')}
          value={f.provider}
          onChange={(e) => set('provider', e.target.value)}
          maxLength={200}
          wrapperClassName="min-w-0"
        />
        <Field
          label={t('patientTransfer.answer.qualification')}
          value={f.qualification}
          onChange={(e) => set('qualification', e.target.value)}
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

/** "Transfer to another facility", beside "Patient has left" on an open visit. */
export function TransferButton({
  encounterId,
  patient,
  user,
  prefill,
  confirmed,
  picks,
  due,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  /** What the visit already knows (diagnosis, vital signs), to start the note. */
  prefill?: Partial<TransferDetails>
  confirmed?: readonly string[]
  picks?: TransferPicks
  due?: number
  onDone?: (message: string) => void
}) {
  const { t } = useTranslation()
  const can = useCan(user)
  const known = transferSwitchKnown()
  const { data: existing } = useVisitTransfer(encounterId, known)
  const [open, setOpen] = useState(false)
  // one note per visit: once written, the visit's line shows it
  if (!known || !can('visit.transfer') || existing) return null
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => setOpen(true)}
        title={`${t('patientTransfer.button')} · ${t('patientTransfer.hint')}`}
      >
        <Ambulance size={14} aria-hidden="true" />
        {t('patientTransfer.button')}
      </Button>
      {open && (
        <TransferPanel
          encounterId={encounterId}
          patient={patient}
          user={user}
          prefill={prefill}
          confirmed={confirmed}
          picks={picks}
          due={due}
          onClose={() => setOpen(false)}
          onDone={onDone}
        />
      )}
    </>
  )
}

/** Where a transferred patient went, with the note to print again or to correct. */
export function TransferBanner({
  encounterId,
  patient,
  user,
  confirmed,
  picks,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  confirmed?: readonly string[]
  picks?: TransferPicks
  onDone?: (message: string) => void
}) {
  const { t } = useTranslation()
  const { data: x } = useVisitTransfer(encounterId, transferSwitchKnown())
  const paper = useTransferPaper(user, patient)
  const can = useCan(user)
  const [correcting, setCorrecting] = useState(false)
  const [answering, setAnswering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!x) return null
  // the note's words are for who reads the record; the others learn where the patient went
  const mayCorrect = x.full && (user.role === 'manager' || x.by?.id === user.id)
  // 0258: the answer of the receiving facility, typed in by who wrote the note, who may transfer
  // or the manager (the database checks again)
  const mayAnswer =
    transferFormsKnown() &&
    x.full &&
    (user.role === 'manager' || x.by?.id === user.id || can('visit.transfer'))
  const fb = x.feedback
  const when = (iso: string) => `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}`
  const print = () => {
    setError(paper(x) ? null : t('report.popupBlocked'))
  }
  return (
    <div className="border-border bg-card flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2.5">
      <Ambulance size={18} aria-hidden="true" className="text-primary flex-none" />
      {/* with three buttons beside them the words were left a narrow column: they keep 28rem,
          and the buttons go under them on a screen that cannot give both */}
      <div className="flex min-w-0 flex-[1_1_28rem] flex-col gap-0.5">
        <p className="text-ink m-0 flex flex-wrap items-center gap-2 text-[14px] font-semibold [overflow-wrap:anywhere]">
          <span className="min-w-0">
            {t('patientTransfer.banner', { facility: x.facility })}
            {x.department ? ` · ${x.department}` : ''}
          </span>
          <Badge tone={URGENCY_TONE[x.urgency] ?? 'grey'}>
            {t(`patientTransfer.urgencies.${x.urgency}`)}
          </Badge>
          {x.form && x.form !== 'general' && (
            <Badge tone="blue" dot={false}>
              {t(`transferForm.short.${x.form}`)}
            </Badge>
          )}
        </p>
        <p className="text-ink-2 m-0 text-[13px] [overflow-wrap:anywhere]">
          {t('patientTransfer.bannerLine', {
            number: x.number,
            when: when(x.at),
            who: x.by?.name ?? '',
          })}
          {' · '}
          {x.bill === 'pay'
            ? t('patientTransfer.bannerBill.pay')
            : x.due > 0
              ? t('patientTransfer.bannerBill.owe', { amount: formatRwf(x.due) })
              : t('patientTransfer.bannerBill.oweNothing')}
        </p>
        {x.correctedAt && (
          <p className="text-ink-3 m-0 text-xs [overflow-wrap:anywhere]">
            {t('patientTransfer.correctedLine', {
              when: when(x.correctedAt),
              who: x.correctedBy ?? '',
            })}
          </p>
        )}
        {/* 0258: what the receiving facility answered, or that nothing came back yet */}
        {transferFormsKnown() && (
          <p className="text-ink-2 m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] [overflow-wrap:anywhere]">
            <span className="font-semibold">
              {t(x.answered ? 'patientTransfer.answer.received' : 'patientTransfer.answer.awaited')}
            </span>
            {fb?.outcome && (
              <Badge tone={OUTCOME_TONE[fb.outcome] ?? 'grey'}>
                {t(`patientTransfer.outcomes.${fb.outcome}`)}
              </Badge>
            )}
            {fb?.diagnosis && <span className="min-w-0">{fb.diagnosis}</span>}
          </p>
        )}
        {fb?.recommendations && (
          <p className="text-ink-2 m-0 text-[13px] [overflow-wrap:anywhere]">
            <span className="font-semibold">{t('patientTransfer.answer.recommendations')}: </span>
            {fb.recommendations}
          </p>
        )}
      </div>
      {x.full && (
        <Button size="sm" variant="tint-grey" onClick={print}>
          <Printer size={14} aria-hidden="true" />
          {t('patientTransfer.print')}
        </Button>
      )}
      {mayCorrect && (
        <Button size="sm" variant="tint-teal" onClick={() => setCorrecting(true)}>
          <Pencil size={14} aria-hidden="true" />
          {t('patientTransfer.correct')}
        </Button>
      )}
      {mayAnswer && (
        <Button size="sm" variant="tint-teal" onClick={() => setAnswering(true)}>
          <MailCheck size={14} aria-hidden="true" />
          {t(x.answered ? 'patientTransfer.answer.change' : 'patientTransfer.answer.button')}
        </Button>
      )}
      {error && (
        <span role="alert" className="text-red basis-full text-xs font-semibold">
          {error}
        </span>
      )}
      {answering && (
        <FeedbackPanel
          encounterId={encounterId}
          current={x}
          onClose={() => setAnswering(false)}
          onDone={onDone}
        />
      )}
      {correcting && (
        <TransferPanel
          encounterId={encounterId}
          patient={patient}
          user={user}
          current={x}
          confirmed={confirmed}
          picks={picks}
          onClose={() => setCorrecting(false)}
          onDone={onDone}
        />
      )}
    </div>
  )
}
