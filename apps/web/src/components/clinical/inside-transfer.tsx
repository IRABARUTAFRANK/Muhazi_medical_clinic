import { useId, useState, type FormEvent } from 'react'
import { ArrowRightLeft, Check, Pencil, Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime, type StaffUser } from '@mmc/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { labelClass } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { SidePanel } from '@/components/ui/side-panel'
import { ApiError } from '@/lib/api/errors'
import {
  insideDetailsOf,
  useInsideTransferActions,
  useVisitInsideTransfers,
  type InsideDetails,
  type InsideTransfer,
} from '@/lib/api/inside-transfers'
import type { DocPatient } from '@/lib/api/patients'
import { transferFormsKnown } from '@/lib/api/permissions'
import type { Sex } from '@/lib/api/visits'
import { openPrintWindow } from '@/lib/doc-style'
import { buildInsideTransferHtml, serviceWord } from '@/lib/inside-transfer-doc'
import { useLetterhead } from '@/lib/report-parts'
import { cn } from '@/lib/utils'
import { DisabilityField } from './disability-field'
import { DxTicks, VisitTicks } from './transfer-extra'

/*
 * 0259 · The internal transfer (the Ministry of Health's Internal Transfer Form; Frank,
 * 2026-12-08: "you may establish it so that in our system we may have something like this
 * working really well").
 *
 * - InsideTransferFields: the form's own parts (why, the condition before the transfer, a
 *   disability, the diagnosis, the treatments going on). "Where next" shows them when the
 *   clinician ticks "Write an internal transfer form" for a service that treats.
 * - InsideTransfersList: on the visit, each internal transfer of the visit: from which service to
 *   which, why, who wrote it, who received the patient and when; "I have received the patient"
 *   for who works in the receiving service; the form to print; "Correct" for its writer.
 */

/** The services that treat: an internal transfer form goes with a patient sent to one of them. */
export const TREATING_SERVICES: readonly string[] = [
  'consultation',
  'dental',
  'physio',
  'surgery',
  'circ',
  'nursing',
  'fp',
]

export const EMPTY_INSIDE: InsideDetails = {
  reason: '',
  condition: '',
  disability: '',
  diagnosis: '',
  treatments: '',
}

const areaClass =
  'border-border bg-card text-ink focus:border-primary focus:ring-primary/20 rounded-md border px-3 py-2 text-[14px] font-normal outline-none focus:ring-2'

/**
 * 0277 · What the visit holds for the form besides its confirmed diagnoses: the possible
 * diagnoses still open and the treatments given or planned, each a tick under its box.
 */
export interface InsidePicks {
  possible?: readonly string[]
  treatments?: readonly string[]
}

/** The parts of the internal transfer form: typed, chosen, or ticked from the visit. */
export function InsideTransferFields({
  value,
  onChange,
  confirmed = [],
  picks,
}: {
  value: InsideDetails
  onChange: (v: InsideDetails) => void
  /** 0260: the visit's confirmed diagnoses, as ticks under the diagnosis. */
  confirmed?: readonly string[]
  /** 0277: what else the visit holds, to tick onto the form. */
  picks?: InsidePicks
}) {
  const { t } = useTranslation()
  const set = <K extends keyof InsideDetails>(k: K, v: InsideDetails[K]) =>
    onChange({ ...value, [k]: v })
  const area = (k: 'reason' | 'condition' | 'diagnosis' | 'treatments', required = false) => (
    <label className={cn(labelClass, 'min-w-0')}>
      {t(`insideTransfer.${k}`)}
      <textarea
        value={value[k]}
        onChange={(e) => set(k, e.target.value)}
        rows={2}
        required={required}
        maxLength={2000}
        className={areaClass}
      />
    </label>
  )
  return (
    <div className="grid min-w-0 gap-3">
      {area('reason', true)}
      {area('condition')}
      <DisabilityField
        label={t('insideTransfer.disability')}
        value={value.disability}
        onChange={(v) => set('disability', v)}
      />
      {area('diagnosis')}
      <DxTicks options={confirmed} value={value.diagnosis} onChange={(v) => set('diagnosis', v)} />
      <VisitTicks
        label={t('transferFill.possible')}
        options={picks?.possible ?? []}
        value={value.diagnosis}
        onChange={(v) => set('diagnosis', v)}
      />
      {area('treatments')}
      <VisitTicks
        label={t('transferFill.fromVisit')}
        options={picks?.treatments ?? []}
        value={value.treatments}
        onChange={(v) => set('treatments', v)}
      />
    </div>
  )
}

export interface InsidePatient {
  patientId: string
  name: string
  fileNumber: string
  ageSex: string
  birthDate?: string | null
  sex?: Sex
  doc?: Partial<DocPatient> | null
}

function CorrectPanel({
  encounterId,
  current,
  confirmed,
  picks,
  onClose,
  onDone,
}: {
  encounterId: string
  current: InsideTransfer
  confirmed?: readonly string[]
  picks?: InsidePicks
  onClose: () => void
  onDone?: (message: string) => void
}) {
  const { t, i18n } = useTranslation()
  const formId = useId()
  const { correct } = useInsideTransferActions(encounterId)
  const [d, setD] = useState<InsideDetails>(() => insideDetailsOf(current))
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (correct.isPending) return
    setError(null)
    if (d.reason.trim().length < 3) return setError(t('insideTransfer.err.inside_reason'))
    try {
      await correct.mutateAsync({ id: current.id, details: d })
      onDone?.(t('insideTransfer.corrected'))
      onClose()
    } catch (e2) {
      const hint = e2 instanceof ApiError ? e2.hint : null
      setError(
        hint && i18n.exists(`insideTransfer.err.${hint}`)
          ? t(`insideTransfer.err.${hint}`)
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
      icon={ArrowRightLeft}
      title={t('insideTransfer.correctTitle')}
      subtitle={current.number}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={correct.isPending}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={correct.isPending}>
            {t('patientTransfer.saveCorrect')}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="grid min-w-0 gap-3">
        <InsideTransferFields value={d} onChange={setD} confirmed={confirmed} picks={picks} />
        {error && (
          <Flash tone="error" onClose={() => setError(null)}>
            {error}
          </Flash>
        )}
      </form>
    </SidePanel>
  )
}

/** The internal transfers of a visit: who passed the patient to which service, and who received. */
export function InsideTransfersList({
  encounterId,
  patient,
  user,
  closed = false,
  confirmed,
  picks,
  onDone,
}: {
  encounterId: string
  patient: InsidePatient
  user: StaffUser
  confirmed?: readonly string[]
  picks?: InsidePicks
  /** A finished visit: nobody receives any more. */
  closed?: boolean
  onDone?: (message: string) => void
}) {
  const { t, i18n } = useTranslation()
  const letterhead = useLetterhead()
  const { data: rows = [] } = useVisitInsideTransfers(encounterId, transferFormsKnown())
  const { receive } = useInsideTransferActions(encounterId)
  const [correcting, setCorrecting] = useState<InsideTransfer | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (rows.length === 0) return null
  const when = (iso: string) => `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}`
  const say = (e: unknown) => {
    const hint = e instanceof ApiError ? e.hint : null
    if (hint && i18n.exists(`insideTransfer.err.${hint}`)) return t(`insideTransfer.err.${hint}`)
    return e instanceof Error ? e.message : String(e)
  }
  const print = (x: InsideTransfer) => {
    // the sample clinic and a reader without the patient's details: the visit's own
    const transfer: InsideTransfer = x.patientDoc
      ? x
      : {
          ...x,
          patientDoc: patient.doc ?? { birthDate: patient.birthDate ?? null, sex: patient.sex },
        }
    const ok = openPrintWindow(
      buildInsideTransferHtml(
        { transfer, clinic: letterhead, ageSex: patient.ageSex, printedBy: user.name },
        {},
        { autoPrint: true },
      ),
    )
    setError(ok ? null : t('report.popupBlocked'))
  }
  const doReceive = async (x: InsideTransfer) => {
    setError(null)
    try {
      await receive.mutateAsync(x.id)
      onDone?.(t('insideTransfer.receivedDone'))
    } catch (e) {
      setError(say(e))
    }
  }
  return (
    <section
      aria-label={t('insideTransfer.title')}
      className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2.5"
    >
      <h3 className="text-ink m-0 flex items-center gap-2 text-[14px] font-semibold">
        <ArrowRightLeft size={16} aria-hidden="true" className="text-primary flex-none" />
        {t('insideTransfer.title')}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((x) => (
          <li
            key={x.id}
            className="border-border flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-t pt-2 first:border-t-0 first:pt-0"
          >
            <div className="flex min-w-0 flex-[1_1_14rem] flex-col gap-0.5">
              <p className="text-ink m-0 flex flex-wrap items-center gap-2 text-[14px] font-semibold [overflow-wrap:anywhere]">
                <span className="min-w-0">
                  {serviceWord(t, null, x.fromStation)} → {serviceWord(t, x.toService, x.toStation)}
                  {x.toUser ? ` · ${x.toUser}` : ''}
                </span>
                <Badge tone={x.receivedAt ? 'green' : 'orange'}>
                  {t(x.receivedAt ? 'insideTransfer.receivedBadge' : 'insideTransfer.waiting')}
                </Badge>
              </p>
              <p className="text-ink-2 m-0 text-[13px] [overflow-wrap:anywhere]">“{x.reason}”</p>
              <p className="text-ink-3 m-0 text-xs [overflow-wrap:anywhere]">
                {t('patientTransfer.bannerLine', {
                  number: x.number,
                  when: when(x.at),
                  who: x.by?.name ?? '',
                })}
                {x.receivedAt &&
                  ` · ${t('insideTransfer.received', {
                    who: x.receivedBy?.name ?? '',
                    when: when(x.receivedAt),
                  })}`}
                {x.correctedAt &&
                  ` · ${t('patientTransfer.correctedLine', {
                    when: when(x.correctedAt),
                    who: x.correctedBy ?? '',
                  })}`}
              </p>
            </div>
            {x.mayReceive && !closed && (
              <Button
                size="sm"
                variant="success"
                loading={receive.isPending && receive.variables === x.id}
                onClick={() => void doReceive(x)}
              >
                <Check size={14} aria-hidden="true" />
                {t('insideTransfer.receive')}
              </Button>
            )}
            {x.full && (
              <Button size="sm" variant="tint-grey" onClick={() => print(x)}>
                <Printer size={14} aria-hidden="true" />
                {t('insideTransfer.print')}
              </Button>
            )}
            {x.full && x.mayCorrect && (
              <Button size="sm" variant="tint-teal" onClick={() => setCorrecting(x)}>
                <Pencil size={14} aria-hidden="true" />
                {t('patientTransfer.correct')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <span role="alert" className="text-red text-xs font-semibold">
          {error}
        </span>
      )}
      {correcting && (
        <CorrectPanel
          encounterId={encounterId}
          current={correcting}
          confirmed={confirmed}
          picks={picks}
          onClose={() => setCorrecting(null)}
          onDone={onDone}
        />
      )}
    </section>
  )
}
