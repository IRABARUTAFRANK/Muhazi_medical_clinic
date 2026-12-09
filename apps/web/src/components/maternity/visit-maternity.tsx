import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Baby as BabyIcon, HeartPulse, Pencil, Plus, Printer, Receipt, Stamp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime, type StaffUser } from '@mmc/shared'
import { OpenFileLink } from '@/components/clinical/file-panel'
import type { TransferPatient } from '@/components/clinical/transfer'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import {
  PREGNANCY_ENDS,
  useMaternityActions,
  useVisitMaternity,
  type AncContact,
  type Baby,
  type Birth,
  type CheckKind,
  type LabourExam,
  type PostnatalCheck,
  type Pregnancy,
  type PregnancyEnd,
  type SampleWho,
} from '@/lib/api/maternity'
import { maternityKnown, useCan } from '@/lib/api/permissions'
import { openPrintWindow } from '@/lib/doc-style'
import {
  babyMarks,
  nextContact,
  nowKigali,
  readingMarks,
  todayKigali,
  visitsAfter,
  visitToWrite,
  weeksOn,
} from '@/lib/maternity'
import { buildBirthCertificateHtml, buildBirthSummaryHtml } from '@/lib/maternity-docs'
import { matLines, toMatValues, type MatFormId, type MatValues } from '@/lib/maternity-forms'
import { useLetterhead } from '@/lib/report-parts'
import { cn } from '@/lib/utils'
import { MatFormPanel } from './mat-fields'
import { useMatSay } from './use-mat-say'

/*
 * 0265 + 0266 + 0267 · Maternity on a visit (Frank, 2026-12-09).
 *
 * - MaternityButton: on a woman's open visit with nothing yet, "Pregnancy or birth": follow this
 *   pregnancy, or admit her for the birth.
 * - MaternityCard: what the visit holds of maternity, each part folded:
 *     the pregnancy followed (weeks today, expected date, contacts done and due; write a contact);
 *     the birth of this visit (admission, labour line by line with its chart, the birth, each baby
 *     with its marks, rounds, leaving checks; the birth paper and the birth summary to print; the
 *     lines of the mother's bill that are for a baby; the civil registry's number);
 *     a birth of the last ten weeks (the visits after birth of the mother and of her babies);
 *     for a baby born at the clinic: its birth, its mother, its visits after birth.
 * For whoever has "Record a pregnancy, a birth and a newborn" and the manager; while the birth's
 * visit is open (afterwards the manager corrects).
 */

type Done = (message: string) => void
type Panel =
  | { kind: 'start' }
  | { kind: 'pregnancy'; current?: Pregnancy }
  | { kind: 'endPregnancy'; pregnancy: Pregnancy }
  | { kind: 'contact'; pregnancy: Pregnancy; current?: AncContact }
  | { kind: 'admission'; birth?: Birth; pregnancy?: Pregnancy | null }
  | { kind: 'labour'; birth: Birth; current?: LabourExam }
  | { kind: 'delivery'; birth: Birth }
  | { kind: 'newborn'; birth: Birth; current?: Baby }
  | {
      kind: 'check'
      birth: Birth
      baby: Baby | null
      check: CheckKind
      current?: PostnatalCheck
      visitNo?: number
    }
  | { kind: 'registry'; baby: Baby }
  | { kind: 'bill'; birth: Birth; baby: Baby }

const STATUS_TONE = { labour: 'orange', delivered: 'green', closed: 'grey' } as const
const LEFT_TONE = { home: 'green', transferred: 'orange', died: 'red' } as const
const VISIT_TONE = { done: 'green', due: 'orange', late: 'red', later: 'grey' } as const
const STILL_HIDDEN = [
  'childName',
  'apgar1',
  'apgar5',
  'apgar10',
  'criedAtOnce',
  'resuscitation',
  'skinToSkin',
  'cordClamp',
  'breastfedHour',
  'vitaminK',
  'eyeOintment',
  'nameBand',
  'vaccines',
  'vaccineLots',
]

const useWhen = () => (iso: string | null | undefined) =>
  iso ? `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}` : ''
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v))

const sampleWho = (patient: TransferPatient, user: StaffUser): SampleWho => ({
  patientId: patient.patientId,
  patient: patient.name,
  fileNumber: patient.fileNumber,
  sex: patient.doc?.sex ?? patient.sex,
  birthDate: patient.doc?.birthDate ?? patient.birthDate ?? null,
  phone: patient.doc?.phone ?? null,
  by: user.name,
})

const useMayRecord = (user: StaffUser) => {
  const can = useCan(user)
  return maternityKnown() && (user.role === 'manager' || can('maternity.write'))
}

// ---------------------------------------------------------------- small panels
function SmallPanel({
  icon,
  title,
  subtitle,
  saveLabel,
  onClose,
  onSave,
  children,
}: {
  icon: typeof Stamp
  title: string
  subtitle?: string
  saveLabel: string
  onClose: () => void
  onSave: () => Promise<void>
  children: ReactNode
}) {
  const { t } = useTranslation()
  const formId = useId()
  const say = useMatSay()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onSave()
      onClose()
    } catch (e2) {
      setError(say(e2))
    } finally {
      setBusy(false)
    }
  }
  return (
    <SidePanel
      open
      onClose={onClose}
      hue="teal"
      icon={icon}
      title={title}
      subtitle={subtitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-3">
        {children}
        {error && <Flash tone="error">{error}</Flash>}
      </form>
    </SidePanel>
  )
}

/** Every maternity panel of a visit, opened from the button or from the card. */
function Panels({
  panel,
  setPanel,
  encounterId,
  patient,
  onDone,
}: {
  panel: Panel | null
  setPanel: (p: Panel | null) => void
  encounterId: string
  patient: TransferPatient
  onDone?: Done
}) {
  const { t } = useTranslation()
  const a = useMaternityActions(encounterId)
  const close = () => setPanel(null)
  const who = `${patient.name} · ${patient.fileNumber}`
  const [end, setEnd] = useState<{ reason: PregnancyEnd; on: string }>({
    reason: 'born_elsewhere',
    on: todayKigali(),
  })
  const [reg, setReg] = useState<{ number: string; on: string } | null>(null)
  const [ticked, setTicked] = useState<string[] | null>(null)
  if (!panel) return null
  const form = (
    id: MatFormId,
    title: string,
    initial: MatValues,
    save: (v: MatValues) => Promise<void>,
    o: { subtitle?: string; lead?: string; hide?: (v: MatValues) => readonly string[] } = {},
  ) => (
    <MatFormPanel
      key={`${panel.kind}-${id}`}
      form={id}
      icon={id === 'labour' ? HeartPulse : BabyIcon}
      title={title}
      subtitle={o.subtitle ?? who}
      lead={o.lead}
      initial={initial}
      saveLabel={t('maternity.save')}
      hide={o.hide}
      onSave={save}
      onClose={close}
    />
  )

  switch (panel.kind) {
    case 'start':
      return (
        <SidePanel
          open
          onClose={close}
          hue="teal"
          icon={BabyIcon}
          title={t('maternity.start.title')}
          subtitle={who}
        >
          <div className="flex min-w-0 flex-col gap-3">
            {(['follow', 'admit'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() =>
                  setPanel(k === 'follow' ? { kind: 'pregnancy' } : { kind: 'admission' })
                }
                className="border-border bg-card hover:border-primary hover:bg-primary-tint flex min-w-0 cursor-pointer flex-col gap-0.5 rounded-md border px-3 py-3 text-left"
              >
                <span className="text-ink text-[15px] font-semibold">
                  {t(`maternity.start.${k}`)}
                </span>
                <span className="text-ink-2 text-[13px]">{t(`maternity.start.${k}Hint`)}</span>
              </button>
            ))}
          </div>
        </SidePanel>
      )
    case 'pregnancy': {
      const g = panel.current
      return form(
        'pregnancy',
        t(g ? 'maternity.form.pregnancyEdit' : 'maternity.form.pregnancy'),
        g ? { ...toMatValues(g.details), lmp: g.lmp ?? '', edd: g.edd ?? '' } : {},
        async (v) => {
          const x = await a.savePregnancy.mutateAsync({
            patientId: g?.patientId ?? patient.patientId,
            id: g?.id ?? null,
            details: v,
          })
          onDone?.(t(g ? 'maternity.done.saved' : 'maternity.done.pregnancy', { number: x.number }))
        },
        { subtitle: g ? `${g.number} · ${who}` : who, lead: t('maternity.lead.pregnancy') },
      )
    }
    case 'endPregnancy':
      return (
        <SmallPanel
          icon={BabyIcon}
          title={t('maternity.end.title')}
          subtitle={`${panel.pregnancy.number} · ${who}`}
          saveLabel={t('maternity.save')}
          onClose={close}
          onSave={async () => {
            await a.endPregnancy.mutateAsync({
              id: panel.pregnancy.id,
              reason: end.reason,
              on: end.on || null,
            })
            onDone?.(t('maternity.done.saved'))
          }}
        >
          <Select
            label={t('maternity.end.reason')}
            value={end.reason}
            onChange={(e) => setEnd({ ...end, reason: e.target.value as PregnancyEnd })}
            wrapperClassName="min-w-0"
          >
            {PREGNANCY_ENDS.map((r) => (
              <option key={r} value={r}>
                {t(`maternity.end.reasons.${r}`)}
              </option>
            ))}
          </Select>
          <Field
            label={t('maternity.end.on')}
            type="date"
            max={todayKigali()}
            value={end.on}
            onChange={(e) => setEnd({ ...end, on: e.target.value })}
            wrapperClassName="min-w-0"
          />
        </SmallPanel>
      )
    case 'contact': {
      const c = panel.current
      return form(
        'contact',
        t(c ? 'maternity.form.contactEdit' : 'maternity.form.contact', {
          no: c?.no ?? panel.pregnancy.contacts.length + 1,
        }),
        c
          ? {
              ...toMatValues(c.details),
              at: c.atLocal,
              weeks: str(c.weeks),
              nextOn: c.nextOn ?? '',
            }
          : { at: nowKigali() },
        async (v) => {
          await a.saveContact.mutateAsync({
            pregnancyId: panel.pregnancy.id,
            id: c?.id ?? null,
            details: v,
          })
          onDone?.(t('maternity.done.saved'))
        },
        { subtitle: `${panel.pregnancy.number} · ${who}`, lead: t('maternity.lead.contact') },
      )
    }
    case 'admission': {
      const b = panel.birth
      const g = panel.pregnancy
      const w = g ? weeksOn(g.lmp, todayKigali()) : null
      const start: MatValues = { admittedAt: nowKigali() }
      if (g) {
        for (const k of ['gravida', 'parity', 'bloodGroup', 'hiv', 'syphilis', 'hepB'])
          if (g.details[k] !== undefined) start[k] = g.details[k]!
        if (w) start.weeks = String(w.weeks)
        start.ancCount = String(g.contacts.length)
      }
      return form(
        'admission',
        t(b ? 'maternity.form.admissionEdit' : 'maternity.form.admission'),
        b ? { ...toMatValues(b.admission), admittedAt: b.admittedLocal } : start,
        async (v) => {
          if (b) {
            await a.saveBirth.mutateAsync({ id: b.id, admission: v })
            onDone?.(t('maternity.done.saved'))
          } else {
            const x = await a.openBirth.mutateAsync({ details: v })
            onDone?.(t('maternity.done.admitted', { number: x.number }))
          }
        },
        { subtitle: b ? `${b.number} · ${who}` : who },
      )
    }
    case 'labour': {
      const x = panel.current
      return form(
        'labour',
        t(x ? 'maternity.form.labourEdit' : 'maternity.form.labour'),
        x ? { ...toMatValues(x.details), at: x.atLocal } : { at: nowKigali() },
        async (v) => {
          await a.saveExam.mutateAsync({ birthId: panel.birth.id, id: x?.id ?? null, details: v })
          onDone?.(t('maternity.done.saved'))
        },
        { subtitle: `${panel.birth.number} · ${who}` },
      )
    }
    case 'delivery': {
      const b = panel.birth
      return form(
        'delivery',
        t(b.deliveredAt ? 'maternity.form.deliveryEdit' : 'maternity.form.delivery'),
        b.deliveredAt
          ? {
              ...toMatValues(b.delivery),
              deliveredAt: b.deliveredLocal ?? '',
              mode: b.mode ?? '',
              attendantId: b.attendantId ?? '',
            }
          : { deliveredAt: nowKigali() },
        async (v) => {
          await a.saveBirth.mutateAsync({ id: b.id, delivery: v })
          onDone?.(t('maternity.done.saved'))
        },
        {
          subtitle: `${b.number} · ${who}`,
          hide: (v) => (!v.mode || v.mode === 'svd' ? ['csReason'] : []),
        },
      )
    }
    case 'newborn': {
      const k = panel.current
      const b = panel.birth
      return form(
        'newborn',
        t(k ? 'maternity.form.newbornEdit' : 'maternity.form.newborn', {
          n: k?.seq ?? b.babies.length + 1,
        }),
        k
          ? {
              ...toMatValues(k.details),
              bornAt: k.bornLocal,
              outcome: k.outcome,
              sex: k.sex,
              weightG: str(k.weightG),
              lengthCm: str(k.lengthCm),
              headCm: str(k.headCm),
              apgar1: str(k.apgar1),
              apgar5: str(k.apgar5),
              apgar10: str(k.apgar10),
            }
          : { bornAt: b.deliveredLocal ?? nowKigali(), outcome: 'alive' },
        async (v) => {
          const x = await a.saveNewborn.mutateAsync({
            birthId: b.id,
            id: k?.id ?? null,
            details: v,
          })
          const baby = k ? null : x.babies[x.babies.length - 1]
          onDone?.(
            baby
              ? t(baby.fileNumber ? 'maternity.done.babyFile' : 'maternity.done.baby', {
                  number: baby.number,
                  file: baby.fileNumber ?? '',
                })
              : t('maternity.done.saved'),
          )
        },
        {
          subtitle: `${b.number} · ${who}`,
          lead: k ? undefined : t('maternity.lead.newborn'),
          hide: (v) => (v.outcome && v.outcome !== 'alive' ? STILL_HIDDEN : []),
        },
      )
    }
    case 'check': {
      const { birth: b, baby, check, current: c } = panel
      const id: MatFormId =
        check === 'round'
          ? baby
            ? 'roundBaby'
            : 'roundMother'
          : check === 'leaving'
            ? baby
              ? 'leavingBaby'
              : 'leavingMother'
            : baby
              ? 'visitBaby'
              : 'visitMother'
      const about = baby ? (baby.name ?? t('maternity.baby.n', { n: baby.seq })) : b.mother
      return form(
        id,
        t(`maternity.form.${id}`),
        c
          ? { ...toMatValues(c.details), at: c.atLocal, visitNo: str(c.visitNo) }
          : {
              at: nowKigali(),
              ...(check === 'visit' ? { visitNo: String(panel.visitNo ?? 1) } : {}),
            },
        async (v) => {
          await a.saveCheck.mutateAsync({
            birthId: b.id,
            newbornId: baby?.id ?? null,
            id: c?.id ?? null,
            kind: check,
            details: v,
          })
          onDone?.(t('maternity.done.saved'))
        },
        {
          subtitle: `${b.number} · ${about}`,
          hide: (v) => (v.leftAs === 'died' ? [] : ['deathCause']),
        },
      )
    }
    case 'registry': {
      const k = panel.baby
      const r = reg ?? { number: k.regNo ?? '', on: k.regOn ?? todayKigali() }
      return (
        <SmallPanel
          icon={Stamp}
          title={t('maternity.registry.title')}
          subtitle={`${k.number} · ${k.name ?? ''}`}
          saveLabel={t('maternity.save')}
          onClose={() => {
            setReg(null)
            close()
          }}
          onSave={async () => {
            await a.setRegistration.mutateAsync({
              newbornId: k.id,
              number: r.number,
              on: r.on || null,
            })
            setReg(null)
            onDone?.(t('maternity.done.saved'))
          }}
        >
          <p className="text-ink-2 m-0 text-[13px]">{t('maternity.registry.lead')}</p>
          <Field
            label={t('maternity.registry.number')}
            value={r.number}
            maxLength={40}
            onChange={(e) => setReg({ ...r, number: e.target.value })}
            wrapperClassName="min-w-0"
          />
          <Field
            label={t('maternity.registry.on')}
            type="date"
            max={todayKigali()}
            value={r.on}
            onChange={(e) => setReg({ ...r, on: e.target.value })}
            wrapperClassName="min-w-0"
          />
        </SmallPanel>
      )
    }
    case 'bill': {
      const { birth: b, baby: k } = panel
      const on = ticked ?? b.billLines.filter((l) => l.forNewbornId === k.id).map((l) => l.id)
      return (
        <SmallPanel
          icon={Receipt}
          title={t('maternity.bill.title')}
          subtitle={`${k.number} · ${k.name ?? ''}`}
          saveLabel={t('maternity.save')}
          onClose={() => {
            setTicked(null)
            close()
          }}
          onSave={async () => {
            await a.setBillLines.mutateAsync({ newbornId: k.id, lineIds: on })
            setTicked(null)
            onDone?.(t('maternity.done.saved'))
          }}
        >
          <p className="text-ink-2 m-0 text-[13px]">{t('maternity.bill.lead')}</p>
          {b.billLines.length === 0 && (
            <p className="text-ink-3 m-0 text-[13px]">{t('maternity.bill.none')}</p>
          )}
          {b.billLines.map((l) => {
            const other = l.forNewbornId && l.forNewbornId !== k.id
            return (
              <label
                key={l.id}
                className={cn(
                  'border-border text-ink flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-[14px]',
                  on.includes(l.id) && 'border-primary bg-primary-tint',
                )}
              >
                <input
                  type="checkbox"
                  className="accent-primary mt-1 flex-none"
                  checked={on.includes(l.id)}
                  onChange={(e) =>
                    setTicked(e.target.checked ? [...on, l.id] : on.filter((x) => x !== l.id))
                  }
                />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {l.description}
                  {Number(l.quantity) !== 1 && (
                    <span className="text-ink-3 tabular-nums"> × {Number(l.quantity)}</span>
                  )}
                  {other && (
                    <span className="text-ink-3 block text-xs">{t('maternity.bill.other')}</span>
                  )}
                </span>
              </label>
            )
          })}
        </SmallPanel>
      )
    }
  }
}

// ---------------------------------------------------------------- pieces of the card
function Block({ children }: { children: ReactNode }) {
  return (
    <section className="border-border bg-card flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2.5">
      {children}
    </section>
  )
}
function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <p className="text-ink m-0 flex min-w-0 flex-wrap items-center gap-2 text-[14px] font-semibold">
      <BabyIcon size={18} aria-hidden="true" className="text-primary flex-none" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{title}</span>
      {children}
    </p>
  )
}
const Facts = ({ parts }: { parts: (string | null | false | undefined)[] }) => {
  const shown = parts.filter(Boolean)
  return shown.length ? (
    <p className="text-ink-2 m-0 text-[13px] [overflow-wrap:anywhere]">{shown.join(' · ')}</p>
  ) : null
}
const Actions = ({ children }: { children: ReactNode }) => (
  <div className="flex min-w-0 flex-wrap items-center gap-2">{children}</div>
)
const foldClass = 'text-ink-2 cursor-pointer text-[13px] font-semibold'

/** The opening of the cervix hour by hour, as the labour lines give it. */
export function LabourChart({ exams }: { exams: LabourExam[] }) {
  const { t } = useTranslation()
  const withValue = exams
    .filter((x) => str(x.details.dilation).trim() !== '')
    .map((x) => ({
      at: new Date(x.at).getTime(),
      cm: Number(str(x.details.dilation).replace(',', '.')),
    }))
    .filter((p) => !Number.isNaN(p.cm) && p.cm >= 0 && p.cm <= 10)
  if (withValue.length < 2) return null
  const t0 = withValue[0]!.at
  const hours = Math.max(1, Math.ceil((withValue[withValue.length - 1]!.at - t0) / 3_600_000))
  const W = 320
  const H = 150
  const L = 26
  const B = 22
  const x = (ms: number) => L + ((ms - t0) / (hours * 3_600_000)) * (W - L - 8)
  const y = (cmv: number) => 8 + (1 - cmv / 10) * (H - B - 8)
  const step = hours > 12 ? 4 : hours > 6 ? 2 : 1
  return (
    <figure className="m-0 flex min-w-0 flex-col gap-1">
      <figcaption className="text-ink-3 text-xs">{t('maternity.chart.title')}</figcaption>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={t('maternity.chart.title')}
        className="h-auto w-full max-w-[420px]"
      >
        {[0, 2, 4, 6, 8, 10].map((c) => (
          <g key={c}>
            <line x1={L} x2={W - 8} y1={y(c)} y2={y(c)} className="stroke-border" strokeWidth={1} />
            <text x={L - 5} y={y(c) + 3} textAnchor="end" className="fill-ink-3" fontSize={11}>
              {c}
            </text>
          </g>
        ))}
        {Array.from({ length: Math.floor(hours / step) + 1 }, (_, i) => i * step).map((h) => (
          <text
            key={h}
            x={x(t0 + h * 3_600_000)}
            y={H - 7}
            // the first and the last label stay inside the drawing
            textAnchor={h === 0 ? 'start' : h + step > hours ? 'end' : 'middle'}
            className="fill-ink-3"
            fontSize={11}
          >
            {t('maternity.chart.hour', { h })}
          </text>
        ))}
        <polyline
          fill="none"
          className="stroke-primary"
          strokeWidth={2}
          strokeLinejoin="round"
          points={withValue.map((p) => `${x(p.at).toFixed(1)},${y(p.cm).toFixed(1)}`).join(' ')}
        />
        {withValue.map((p) => (
          <circle key={p.at} cx={x(p.at)} cy={y(p.cm)} r={3} className="fill-primary" />
        ))}
      </svg>
    </figure>
  )
}

function VisitChips({ bornAt, done }: { bornAt: string; done: readonly number[] }) {
  const { t } = useTranslation()
  const today = todayKigali()
  const bornOn = todayKigali(new Date(bornAt))
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1.5">
      {visitsAfter(bornOn, done, today).map((v) => (
        <Badge key={v.no} tone={VISIT_TONE[v.state]}>
          {t('maternity.visit.chip', {
            no: v.no,
            state:
              v.state === 'later'
                ? t('maternity.visit.from', { date: formatDate(new Date(`${v.dueOn}T12:00:00`)) })
                : t(`maternity.visit.state.${v.state}`),
          })}
        </Badge>
      ))}
    </span>
  )
}

const motherVisits = (b: Birth) =>
  b.checks.filter((c) => c.kind === 'visit' && !c.newbornId && c.visitNo).map((c) => c.visitNo!)

// ---------------------------------------------------------------- the button and the card
/** On a woman's open visit that holds nothing of maternity yet: "Pregnancy or birth". */
export function MaternityButton({
  encounterId,
  patient,
  user,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  onDone?: Done
}) {
  const { t } = useTranslation()
  const may = useMayRecord(user)
  const { data } = useVisitMaternity(encounterId, may, sampleWho(patient, user))
  const [panel, setPanel] = useState<Panel | null>(null)
  if (!may || !data) return null
  const sex = data.sex !== 'unknown' ? data.sex : (patient.doc?.sex ?? patient.sex)
  const nothing = !data.pregnancy && !data.birth && !data.bornHere
  return (
    <>
      {sex === 'female' && nothing && (
        <Button size="sm" variant="tint-teal" onClick={() => setPanel({ kind: 'start' })}>
          <BabyIcon size={14} aria-hidden="true" />
          {t('maternity.button')}
        </Button>
      )}
      <Panels
        panel={panel}
        setPanel={setPanel}
        encounterId={encounterId}
        patient={patient}
        onDone={onDone}
      />
    </>
  )
}

/** What the visit holds of maternity. */
export function MaternityCard({
  encounterId,
  patient,
  user,
  closed,
  onDone,
}: {
  encounterId: string
  patient: TransferPatient
  user: StaffUser
  /** The visit is closed. */
  closed: boolean
  onDone?: Done
}) {
  const { t } = useTranslation()
  const when = useWhen()
  const may = useMayRecord(user)
  const letterhead = useLetterhead()
  const { data } = useVisitMaternity(encounterId, may, sampleWho(patient, user))
  const [panel, setPanel] = useState<Panel | null>(null)
  const [error, setError] = useState<string | null>(null)
  if (!may || !data) return null
  const { pregnancy: g, birth: b, recent, bornHere } = data
  if (!g && !b && !recent && !bornHere) return null
  const today = todayKigali()
  const open = !closed
  const isManager = user.role === 'manager'
  const day = (d: string | null | undefined) => (d ? formatDate(new Date(`${d}T12:00:00`)) : '')

  const printPaper = (birth: Birth, baby: Baby) =>
    setError(
      openPrintWindow(
        buildBirthCertificateHtml(
          { birth, baby, clinic: letterhead, printedBy: user.name },
          {},
          { autoPrint: true },
        ),
      )
        ? null
        : t('report.popupBlocked'),
    )
  const printSummary = (birth: Birth) =>
    setError(
      openPrintWindow(
        buildBirthSummaryHtml(
          { birth, clinic: letterhead, printedBy: user.name },
          {},
          { autoPrint: true },
        ),
      )
        ? null
        : t('report.popupBlocked'),
    )

  const babyLine = (birth: Birth, k: Baby, edit: boolean, visits: boolean) => {
    const marks = babyMarks(k, birth.weeks)
    const forBaby = birth.billLines.filter((l) => l.forNewbornId === k.id).length
    const due = visitToWrite(todayKigali(new Date(k.bornAt)), k.visits, today)
    return (
      <div
        key={k.id}
        className="border-border flex min-w-0 flex-col gap-1.5 border-t pt-2 first:border-t-0 first:pt-0"
      >
        <p className="text-ink m-0 flex min-w-0 flex-wrap items-center gap-2 text-[14px] font-semibold">
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {k.name ?? t('maternity.baby.n', { n: k.seq })}
          </span>
          {k.outcome !== 'alive' && (
            <Badge tone="red">{t(`maternity.o.outcome.${k.outcome}`)}</Badge>
          )}
          {marks.map((m) => (
            <Badge key={m} tone="orange">
              {t(`maternity.marks.${m}`)}
            </Badge>
          ))}
          {k.leftAs && (
            <Badge tone={LEFT_TONE[k.leftAs]}>{t(`maternity.o.leftAs.${k.leftAs}`)}</Badge>
          )}
        </p>
        <Facts
          parts={[
            k.number,
            k.sex !== 'unknown' && t(`register.sexes.${k.sex}`),
            k.weightG != null && `${k.weightG.toLocaleString('en-US')} g`,
            [k.apgar1, k.apgar5, k.apgar10].some((x) => x != null) &&
              t('maternity.baby.score', {
                a: [k.apgar1, k.apgar5, k.apgar10].map((x) => x ?? '–').join(' / '),
              }),
            when(k.bornAt),
            k.regNo && t('maternity.baby.registered', { number: k.regNo }),
            forBaby > 0 && t('maternity.baby.billFor', { count: forBaby }),
          ]}
        />
        {visits && k.outcome === 'alive' && <VisitChips bornAt={k.bornAt} done={k.visits} />}
        <Actions>
          {edit && (
            <Button
              size="sm"
              variant="tint-teal"
              onClick={() => setPanel({ kind: 'newborn', birth, current: k })}
            >
              <Pencil size={14} aria-hidden="true" />
              {t('maternity.correct')}
            </Button>
          )}
          {edit && k.outcome === 'alive' && !k.leftAs && (
            <>
              <Button
                size="sm"
                variant="tint-teal"
                onClick={() => setPanel({ kind: 'check', birth, baby: k, check: 'round' })}
              >
                {t('maternity.baby.round')}
              </Button>
              <Button
                size="sm"
                variant="tint-teal"
                onClick={() => setPanel({ kind: 'check', birth, baby: k, check: 'leaving' })}
              >
                {t('maternity.baby.leaving')}
              </Button>
            </>
          )}
          {visits && open && k.outcome === 'alive' && k.leftAs !== 'died' && (
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                setPanel({ kind: 'check', birth, baby: k, check: 'visit', visitNo: due })
              }
            >
              {t('maternity.born.visit')}
            </Button>
          )}
          {edit && k.patientId && (
            <Button
              size="sm"
              variant="tint-grey"
              onClick={() => setPanel({ kind: 'bill', birth, baby: k })}
            >
              <Receipt size={14} aria-hidden="true" />
              {t('maternity.baby.bill')}
            </Button>
          )}
          {k.outcome === 'alive' && (
            <>
              <Button size="sm" variant="tint-grey" onClick={() => printPaper(birth, k)}>
                <Printer size={14} aria-hidden="true" />
                {t('maternity.baby.paper')}
              </Button>
              <Button
                size="sm"
                variant="tint-grey"
                onClick={() => setPanel({ kind: 'registry', baby: k })}
              >
                <Stamp size={14} aria-hidden="true" />
                {t('maternity.baby.registry')}
              </Button>
            </>
          )}
          {k.patientId && k.patientId !== patient.patientId && (
            <OpenFileLink patientId={k.patientId}>
              {k.fileNumber ?? t('visit.patientFile')}
            </OpenFileLink>
          )}
        </Actions>
      </div>
    )
  }

  const checkLines = (birth: Birth, edit: boolean) =>
    birth.checks.length > 0 && (
      <details className="min-w-0">
        <summary className={foldClass}>
          {t('maternity.birth.after', { count: birth.checks.length })}
        </summary>
        <div className="mt-1.5 flex min-w-0 flex-col gap-1.5">
          {birth.checks.map((c) => {
            const k = birth.babies.find((x) => x.id === c.newbornId) ?? null
            const formId: MatFormId =
              c.kind === 'round'
                ? k
                  ? 'roundBaby'
                  : 'roundMother'
                : c.kind === 'leaving'
                  ? k
                    ? 'leavingBaby'
                    : 'leavingMother'
                  : k
                    ? 'visitBaby'
                    : 'visitMother'
            const marks = k ? readingMarks(c.details) : []
            return (
              <div
                key={c.id}
                className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px]"
              >
                <span className="text-ink font-semibold [overflow-wrap:anywhere]">
                  {when(c.at)} ·{' '}
                  {k ? (k.name ?? t('maternity.baby.n', { n: k.seq })) : t('maternity.doc.mother')}{' '}
                  ·{' '}
                  {c.kind === 'visit'
                    ? t('maternity.check.visitNo', { n: c.visitNo ?? '' })
                    : t(`maternity.check.${c.kind}`)}
                </span>
                {marks.map((m) => (
                  <Badge key={m} tone="red">
                    {t(`maternity.readings.${m}`)}
                  </Badge>
                ))}
                <span className="text-ink-2 min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">
                  {matLines(t, formId, c.details)
                    .map(([label, words]) => `${label}: ${words}`)
                    .join(' · ')}
                  {c.by ? ` · ${c.by}` : ''}
                </span>
                {(edit || (c.kind === 'visit' && c.encounterId === encounterId && open)) && (
                  <button
                    type="button"
                    className="text-primary cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold underline"
                    onClick={() =>
                      setPanel({ kind: 'check', birth, baby: k, check: c.kind, current: c })
                    }
                  >
                    {t('maternity.correct')}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </details>
    )

  const w = g ? weeksOn(g.lmp, today) : null
  const next = g ? nextContact(g.lmp, g.contacts.length, today) : null
  const edit = !!b && ((b.visitOpen && open) || isManager)
  const labourCols = ['dilation', 'contractions', 'fhr', 'pulse', 'temp'] as const

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {error && (
        <span role="alert" className="text-red text-xs font-semibold">
          {error}
        </span>
      )}

      {g && (
        <Block>
          <Head title={t('maternity.preg.title')}>
            {w && <Badge tone="blue">{t('maternity.preg.weeks', w)}</Badge>}
            {next?.late && (
              <Badge tone="red">{t('maternity.preg.nextLate', { no: next.no })}</Badge>
            )}
          </Head>
          <Facts
            parts={[
              g.number,
              g.edd && t('maternity.preg.expected', { date: day(g.edd) }),
              t('maternity.preg.contacts', { n: g.contacts.length }),
              next &&
                !next.late &&
                t('maternity.preg.next', { no: next.no, date: day(next.dueOn) }),
            ]}
          />
          {Array.isArray(g.details.risks) && g.details.risks.length > 0 && (
            <p className="m-0 flex min-w-0 flex-wrap gap-1.5">
              {g.details.risks.map((r) => (
                <Badge key={r} tone="orange">
                  {t(`maternity.o.risks.${r}`)}
                </Badge>
              ))}
            </p>
          )}
          <Actions>
            {open && (
              <Button
                size="sm"
                variant={b ? 'tint-teal' : 'primary'}
                onClick={() => setPanel({ kind: 'contact', pregnancy: g })}
              >
                <Plus size={14} aria-hidden="true" />
                {t('maternity.preg.contact')}
              </Button>
            )}
            {open && !b && (
              <Button
                size="sm"
                variant="tint-teal"
                onClick={() => setPanel({ kind: 'admission', pregnancy: g })}
              >
                {t('maternity.start.admit')}
              </Button>
            )}
            <Button
              size="sm"
              variant="tint-teal"
              onClick={() => setPanel({ kind: 'pregnancy', current: g })}
            >
              <Pencil size={14} aria-hidden="true" />
              {t('maternity.preg.details')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setPanel({ kind: 'endPregnancy', pregnancy: g })}
            >
              {t('maternity.preg.over')}
            </Button>
          </Actions>
          {g.contacts.length > 0 && (
            <details className="min-w-0">
              <summary className={foldClass}>
                {t('maternity.preg.showContacts', { count: g.contacts.length })}
              </summary>
              <div className="mt-1.5 flex min-w-0 flex-col gap-1.5">
                {g.contacts.map((c) => (
                  <div
                    key={c.id}
                    className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[13px]"
                  >
                    <span className="text-ink font-semibold [overflow-wrap:anywhere]">
                      {t('maternity.preg.contactLine', { no: c.no })} · {when(c.at)}
                      {c.weeks != null
                        ? ` · ${t('maternity.birth.weeks', { n: Math.floor(c.weeks) })}`
                        : ''}
                    </span>
                    <span className="text-ink-2 min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">
                      {matLines(t, 'contact', c.details)
                        .map(([label, words]) => `${label}: ${words}`)
                        .join(' · ')}
                      {c.by ? ` · ${c.by}` : ''}
                    </span>
                    <button
                      type="button"
                      className="text-primary cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold underline"
                      onClick={() => setPanel({ kind: 'contact', pregnancy: g, current: c })}
                    >
                      {t('maternity.correct')}
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </Block>
      )}

      {b && (
        <Block>
          <Head title={`${t('maternity.birth.title')} · ${b.number}`}>
            <Badge tone={STATUS_TONE[b.status]}>{t(`maternity.status.${b.status}`)}</Badge>
            {b.motherLeft && (
              <Badge tone={LEFT_TONE[b.motherLeft]}>
                {t('maternity.birth.motherLeft', { how: t(`maternity.o.leftAs.${b.motherLeft}`) })}
              </Badge>
            )}
          </Head>
          <Facts
            parts={[
              t('maternity.birth.admitted', { when: when(b.admittedAt) }),
              b.weeks != null && t('maternity.birth.weeks', { n: b.weeks }),
              b.deliveredAt &&
                t('maternity.birth.bornLine', {
                  when: when(b.deliveredAt),
                  mode: b.mode ? t(`maternity.o.mode.${b.mode}`) : '',
                  who: b.attendant?.name ?? '',
                }),
            ]}
          />
          {!edit && !isManager && closed && (
            <p className="text-ink-3 m-0 text-xs">{t('maternity.birth.closedNote')}</p>
          )}
          <Actions>
            {edit && !b.deliveredAt && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => setPanel({ kind: 'delivery', birth: b })}
              >
                {t('maternity.birth.write')}
              </Button>
            )}
            {edit && (
              <Button
                size="sm"
                variant="tint-teal"
                onClick={() => setPanel({ kind: 'labour', birth: b })}
              >
                <Plus size={14} aria-hidden="true" />
                {t('maternity.birth.addLine')}
              </Button>
            )}
            {edit && b.deliveredAt && (
              <Button
                size="sm"
                variant={b.status === 'closed' ? 'tint-teal' : 'primary'}
                onClick={() => setPanel({ kind: 'newborn', birth: b })}
              >
                <Plus size={14} aria-hidden="true" />
                {t('maternity.birth.addBaby')}
              </Button>
            )}
            {edit && (
              <Button
                size="sm"
                variant="tint-teal"
                onClick={() => setPanel({ kind: 'admission', birth: b })}
              >
                <Pencil size={14} aria-hidden="true" />
                {t('maternity.birth.admission')}
              </Button>
            )}
            {edit && b.deliveredAt && (
              <>
                <Button
                  size="sm"
                  variant="tint-teal"
                  onClick={() => setPanel({ kind: 'delivery', birth: b })}
                >
                  <Pencil size={14} aria-hidden="true" />
                  {t('maternity.birth.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="tint-teal"
                  onClick={() => setPanel({ kind: 'check', birth: b, baby: null, check: 'round' })}
                >
                  {t('maternity.birth.motherRound')}
                </Button>
                <Button
                  size="sm"
                  variant="tint-teal"
                  onClick={() =>
                    setPanel({ kind: 'check', birth: b, baby: null, check: 'leaving' })
                  }
                >
                  {t('maternity.birth.motherLeaving')}
                </Button>
              </>
            )}
            <Button size="sm" variant="tint-grey" onClick={() => printSummary(b)}>
              <Printer size={14} aria-hidden="true" />
              {t('maternity.birth.summary')}
            </Button>
          </Actions>
          {b.babies.length > 0 && (
            <div className="border-border flex min-w-0 flex-col gap-2 border-t pt-2">
              {b.babies.map((k) => babyLine(b, k, edit, false))}
            </div>
          )}
          {b.exams.length > 0 && (
            <details className="min-w-0">
              <summary className={foldClass}>
                {t('maternity.birth.labour', { count: b.exams.length })}
              </summary>
              <div className="mt-1.5 flex min-w-0 flex-col gap-2">
                <LabourChart exams={b.exams} />
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full min-w-[52rem] border-collapse text-[13px]">
                    <thead>
                      <tr className="text-ink-3 text-left text-xs">
                        <th className="py-1 pr-2 font-medium">{t('maternity.col.time')}</th>
                        {labourCols.map((c) => (
                          <th key={c} className="min-w-[6rem] py-1 pr-2 font-medium">
                            {t([`maternity.col.${c}`, `maternity.f.${c}`])}
                          </th>
                        ))}
                        <th className="py-1 pr-2 font-medium">{t('maternity.col.bp')}</th>
                        <th className="py-1 pr-2 font-medium">{t('maternity.col.by')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {b.exams.map((x) => (
                        <tr key={x.id} className="border-border border-t align-top">
                          <td className="py-1 pr-2 whitespace-nowrap tabular-nums">{when(x.at)}</td>
                          {labourCols.map((c) => (
                            <td key={c} className="py-1 pr-2 tabular-nums">
                              {str(x.details[c]) || '–'}
                            </td>
                          ))}
                          <td className="py-1 pr-2 tabular-nums">
                            {x.details.bpSys
                              ? `${str(x.details.bpSys)}/${str(x.details.bpDia)}`
                              : '–'}
                          </td>
                          <td className="min-w-[8rem] py-1 pr-2">{x.by ?? ''}</td>
                          <td className="py-1 text-right">
                            {edit && (
                              <button
                                type="button"
                                className="text-primary cursor-pointer border-0 bg-transparent p-0 text-xs font-semibold underline"
                                onClick={() => setPanel({ kind: 'labour', birth: b, current: x })}
                              >
                                {t('maternity.correct')}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>
          )}
          {checkLines(b, edit)}
        </Block>
      )}

      {recent && !b && (
        <Block>
          <Head
            title={`${t('maternity.recent.title', { date: day(todayKigali(new Date(recent.deliveredAt ?? recent.admittedAt))) })} · ${recent.number}`}
          />
          <VisitChips
            bornAt={recent.deliveredAt ?? recent.admittedAt}
            done={motherVisits(recent)}
          />
          <Actions>
            {open && (
              <Button
                size="sm"
                variant="primary"
                onClick={() =>
                  setPanel({
                    kind: 'check',
                    birth: recent,
                    baby: null,
                    check: 'visit',
                    visitNo: visitToWrite(
                      todayKigali(new Date(recent.deliveredAt ?? recent.admittedAt)),
                      motherVisits(recent),
                      today,
                    ),
                  })
                }
              >
                {t('maternity.recent.visitMother')}
              </Button>
            )}
            <Button size="sm" variant="tint-grey" onClick={() => printSummary(recent)}>
              <Printer size={14} aria-hidden="true" />
              {t('maternity.birth.summary')}
            </Button>
          </Actions>
          {recent.babies.length > 0 && (
            <div className="border-border flex min-w-0 flex-col gap-2 border-t pt-2">
              {recent.babies.map((k) => babyLine(recent, k, false, true))}
            </div>
          )}
          {checkLines(recent, false)}
        </Block>
      )}

      {bornHere &&
        (() => {
          const birth = bornHere.birth
          const k = birth.babies.find((x) => x.id === bornHere.newbornId)
          if (!k) return null
          return (
            <Block>
              <Head
                title={t('maternity.born.title', { date: day(todayKigali(new Date(k.bornAt))) })}
              />
              <p className="text-ink-2 m-0 flex min-w-0 flex-wrap items-center gap-x-2 text-[13px]">
                <span className="[overflow-wrap:anywhere]">
                  {t('maternity.born.mother', { name: birth.mother })}
                </span>
                <OpenFileLink patientId={birth.motherId}>{birth.fileNumber}</OpenFileLink>
              </p>
              {babyLine(birth, k, false, true)}
              {checkLines(birth, false)}
            </Block>
          )
        })()}

      <Panels
        panel={panel}
        setPanel={setPanel}
        encounterId={encounterId}
        patient={patient}
        onDone={onDone}
      />
    </div>
  )
}
