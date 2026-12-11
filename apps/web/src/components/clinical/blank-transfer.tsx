import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Printer, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { StaffUser } from '@mmc/shared'
import { FacilityPicker } from '@/components/clinical/facility-picker'
import { TREATING_SERVICES } from '@/components/clinical/inside-transfer'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import type { IncomingReferral } from '@/lib/api/incoming-referrals'
import type { InsideTransfer } from '@/lib/api/inside-transfers'
import { fetchPatientFile, type DocPatient, type DocPerson } from '@/lib/api/patients'
import {
  REFERRING_SERVICES,
  TRANSFER_KINDS,
  type Transfer,
  type TransferUrgency,
} from '@/lib/api/transfers'
import { useFindPatients, type PatientHit, type Station } from '@/lib/api/visits'
import { openPrintWindow } from '@/lib/doc-style'
import { buildInsideTransferHtml } from '@/lib/inside-transfer-doc'
import { patientOnPaper } from '@/lib/patient-paper'
import { buildReferralFeedbackHtml } from '@/lib/referral-feedback-doc'
import { useLetterhead } from '@/lib/report-parts'
import { buildTransferHtml } from '@/lib/transfer-doc'
import { TRANSFER_FORMS, type TransferForm } from '@/lib/transfer-forms'

/**
 * 0275 · The transfer papers printed to fill in by hand, from the report centre (Frank: "they
 * are not always printed when the patient is there, they may be printed and kept"): the
 * Ministry's External Transfer Form (general, newborn, pregnancy), the internal transfer form
 * and the clinic's referral feedback. Nothing is read from a visit and nothing is saved. A few
 * parts may be chosen to come already printed: a patient, the service that refers, where the
 * patient goes, the name of who prints at the signature. Everything else is a line to write on.
 */
export type BlankTransferKind = 'external' | 'inside' | 'feedback'

export function BlankTransferSheet({ kind, user }: { kind: BlankTransferKind; user: StaffUser }) {
  const { t } = useTranslation()
  const letterhead = useLetterhead()
  const [form, setForm] = useState<TransferForm>('general')
  const [search, setSearch] = useState('')
  const [who, setWho] = useState<PatientHit | null>(null)
  const { data: hits = [] } = useFindPatients(who ? '' : search)
  // 0278: the chosen patient's file, for what the search does not carry
  const { data: file, isLoading: reading } = useQuery({
    queryKey: ['patients', 'file', who?.id ?? ''],
    queryFn: () => fetchPatientFile(who!.id),
    enabled: !!who,
    retry: false,
  })
  const [fromUnit, setFromUnit] = useState('')
  const [toService, setToService] = useState('')
  const [facility, setFacility] = useState('')
  const [urgency, setUrgency] = useState<TransferUrgency | ''>('')
  const [signer, setSigner] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const print = () => {
    const me: DocPerson | null = signer
      ? {
          id: user.id,
          name: user.name,
          role: user.dbRole ?? user.role,
          specialty: null,
          registrationNo: null,
          registrationBody: null,
        }
      : null
    const patient = who ? `${who.surname} ${who.givenNames}` : ''
    const fileNumber = who?.fileNumber ?? ''
    // 0278: everything the patient's file holds for the paper (address, next of kin, telephone,
    // insurance, allergies); what the search knows when the file could not be read
    const known = who
      ? patientOnPaper(file, { birthDate: who.birthDate, sex: who.sex, phone: who.phone })
      : null
    const patientDoc: Partial<DocPatient> | null = known?.doc ?? null
    const common = {
      id: '',
      number: '',
      encounterId: '',
      patientId: who?.id ?? '',
      patient,
      fileNumber,
      visitReference: null,
      at: '',
      correctedAt: null,
      correctedBy: null,
      full: true,
      patientDoc,
    }
    const base = { clinic: letterhead, printedBy: user.name, blank: true }
    let html: string
    if (kind === 'external') {
      const transfer: Transfer = {
        ...common,
        address: known?.address ?? null,
        caregiver: known?.kin ?? null,
        caregiverPhone: known?.kinPhone ?? null,
        arrivedAt: null,
        fromUnit: fromUnit || null,
        facility: facility.trim(),
        department: null,
        urgency: urgency || 'routine',
        transport: null,
        escort: null,
        contact: null,
        form,
        extra: {},
        bill: 'pay',
        due: 0,
        by: me,
      }
      html = buildTransferHtml(
        { ...base, transfer, kindChosen: !!urgency },
        {},
        { autoPrint: true },
      )
    } else if (kind === 'inside') {
      const transfer: InsideTransfer = {
        ...common,
        address: known?.address ?? null,
        kin: known?.kin ?? null,
        kinPhone: known?.kinPhone ?? null,
        // a blank form names no desk: the services are the words chosen here, or lines
        fromStation: '' as Station,
        fromUnit: null,
        toStation: '' as Station,
        toService: null,
        toUser: null,
        reason: '',
        by: me,
        receivedBy: null,
        receivedAt: null,
        mayReceive: false,
        mayCorrect: false,
      }
      html = buildInsideTransferHtml(
        {
          ...base,
          transfer,
          fromWord: fromUnit ? t(`categories.${fromUnit}`) : null,
          toWord: toService ? t(`categories.${toService}`) : null,
        },
        {},
        { autoPrint: true },
      )
    } else {
      const referral: IncomingReferral = {
        ...common,
        facility: facility.trim(),
        unit: null,
        theirNumber: null,
        decidedOn: null,
        kind: 'routine',
        recordedBy: null,
        answered: false,
        mayCorrect: false,
        mayAnswer: false,
        // the answer is written by hand; only who signs may come printed
        feedback: me
          ? {
              seenOn: null,
              dischargedOn: null,
              diagnosis: null,
              treatment: null,
              outcome: null,
              recommendations: null,
              referBackTo: null,
              contact: null,
              by: me,
              at: '',
            }
          : null,
      }
      html = buildReferralFeedbackHtml({ ...base, referral }, {}, { autoPrint: true })
    }
    setError(openPrintWindow(html) ? null : t('report.popupBlocked'))
  }

  const half = 'min-w-0 flex-[1_1_14rem] sm:max-w-[22rem]'
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <p className="text-ink-2 m-0 max-w-[760px] text-[13px] leading-snug">{t('blankForm.lead')}</p>
      <div className="flex min-w-0 flex-wrap items-end gap-3">
        {kind === 'external' && (
          <Select
            label={t('transferForm.which')}
            value={form}
            onChange={(e) => setForm(e.target.value as TransferForm)}
            wrapperClassName={half}
          >
            {TRANSFER_FORMS.map((f) => (
              <option key={f} value={f}>
                {t(`transferForm.forms.${f}`)}
              </option>
            ))}
          </Select>
        )}
        {kind !== 'feedback' && (
          <Select
            label={t('patientTransfer.fromUnit')}
            value={fromUnit}
            onChange={(e) => setFromUnit(e.target.value)}
            wrapperClassName={half}
          >
            <option value="">{t('blankForm.toWrite')}</option>
            {(kind === 'inside' ? TREATING_SERVICES : REFERRING_SERVICES).map((s) => (
              <option key={s} value={s}>
                {t(`categories.${s}`)}
              </option>
            ))}
          </Select>
        )}
        {kind === 'inside' && (
          <Select
            label={t('reports.pat.it.to')}
            value={toService}
            onChange={(e) => setToService(e.target.value)}
            wrapperClassName={half}
          >
            <option value="">{t('blankForm.toWrite')}</option>
            {TREATING_SERVICES.map((s) => (
              <option key={s} value={s}>
                {t(`categories.${s}`)}
              </option>
            ))}
          </Select>
        )}
        {kind === 'external' && (
          <Select
            label={t('patientTransfer.urgency')}
            value={urgency}
            onChange={(e) => setUrgency(e.target.value as TransferUrgency | '')}
            wrapperClassName={half}
          >
            <option value="">{t('blankForm.toTick')}</option>
            {TRANSFER_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`patientTransfer.urgencies.${k}`)}
              </option>
            ))}
          </Select>
        )}
      </div>
      {kind !== 'inside' && (
        <FacilityPicker
          label={t(kind === 'external' ? 'patientTransfer.facility' : 'incomingReferral.facility')}
          value={facility}
          onChange={setFacility}
          placeholder={t('blankForm.toWrite')}
          wrapperClassName="min-w-0 max-w-[46rem]"
        />
      )}

      <div className="flex max-w-[46rem] min-w-0 flex-col gap-1.5">
        <span className="text-ink-2 text-[13px] font-semibold">{t('rxDoc.blank.patient')}</span>
        {who ? (
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="border-green/25 bg-green-bg text-green inline-flex min-h-5 max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] leading-tight font-medium wrap-anywhere">
              {who.fileNumber} · {who.surname} {who.givenNames}
            </span>
            <Button type="button" size="sm" variant="tint-grey" onClick={() => setWho(null)}>
              <UserRound size={14} aria-hidden="true" />
              {t('ops.inquiries.otherFile')}
            </Button>
          </span>
        ) : (
          <>
            <Field
              label={t('ops.inquiries.searchFile')}
              value={search}
              placeholder={t('ops.inquiries.searchPh')}
              onChange={(e) => setSearch(e.target.value)}
            />
            {hits.length > 0 && (
              <div className="border-card-border bg-card shadow-card rounded-lg2 flex flex-col border">
                {hits.slice(0, 6).map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    className="border-grid hover:bg-hover flex flex-wrap items-center gap-x-2 gap-y-0.5 border-b px-3 py-2 text-left text-[13px] last:border-b-0"
                    onClick={() => {
                      setWho(h)
                      setSearch('')
                    }}
                  >
                    <span className="text-primary font-semibold tabular-nums">{h.fileNumber}</span>
                    <span className="min-w-0 flex-[1_1_8rem] font-semibold">
                      {h.surname} {h.givenNames}
                    </span>
                    <span className="text-ink-3">{h.phone ?? ''}</span>
                  </button>
                ))}
              </div>
            )}
            <span className="text-ink-3 text-[12px]">{t('rxDoc.blank.noPatient')}</span>
          </>
        )}
      </div>

      <label className="text-ink flex min-h-8 cursor-pointer items-start gap-2 self-start text-[14px] leading-snug">
        <input
          type="checkbox"
          className="accent-primary mt-0.5 size-4 flex-none"
          checked={signer}
          onChange={(e) => setSigner(e.target.checked)}
        />
        <span className="min-w-0">{t('patientTransfer.blank.signer')}</span>
      </label>

      <Button
        type="button"
        variant="primary"
        className="self-start"
        onClick={print}
        // the chosen patient's file is being read: the paper waits for it
        loading={!!who && reading}
        disabled={!!who && reading}
      >
        <Printer size={16} aria-hidden="true" />
        {t('patientTransfer.blank.print')}
      </Button>
      {error && (
        <p
          role="alert"
          className="bg-red-bg text-red m-0 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold"
        >
          {error}
        </p>
      )}
    </div>
  )
}
