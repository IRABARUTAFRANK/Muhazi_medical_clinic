import { useQueryClient } from '@tanstack/react-query'
import { labResultDetailKey, labResultDetailOptions } from '@/lib/api/lab-results'
import { ageSpan, numText, patientAge, sexText } from '@/lib/lab-catalogue'
import {
  colourPads,
  flagTone,
  inkOn,
  isCritical,
  isOutside,
  rangeBar,
  type LabResultDetail,
} from '@/lib/lab-result'
import type { ReportExam, ReportTest } from '@/lib/medical-report'
import { CircleCheck, Clock, FlaskConical, Hourglass, Siren, TestTube } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime } from '@mmc/shared'
import type { Tint } from '@/components/dash/kit-style'
import { labReportOrders, type LabOrder, type ReportAsk, type TestStatus } from '@/lib/api/lab'
import { allergiesForDoc } from '@/lib/api/patients'
import { registrationText } from '@/lib/api/staff'
import { openMedicalReport } from '@/lib/medical-report'
import { useLetterhead, useMedicalReportLabels, usePrintedBy } from '@/lib/report-parts'
import { useLabWords } from '@/lib/lab-words'

/* What a test's row and the block of a patient's tests share: the look of a state, the age, the
 * wait, and the result report (one test, or several results of one visit on one report). */

export const STATUS_LOOK: Record<TestStatus, { tint: Tint; icon: LucideIcon }> = {
  ordered: { tint: 'amber', icon: Hourglass },
  collected: { tint: 'teal', icon: TestTube },
  in_process: { tint: 'violet', icon: FlaskConical },
  resulted: { tint: 'navy', icon: Clock },
  verified: { tint: 'mint', icon: CircleCheck },
  cancelled: { tint: 'coral', icon: Siren },
}

/** The states in the order of the work, for "3 tests · Waiting for sample: 2 · To verify: 1". */
export const STATUS_ORDER: readonly TestStatus[] = [
  'ordered',
  'collected',
  'in_process',
  'resulted',
  'verified',
  'cancelled',
]

export const ageOf = (birth: string | null) => {
  if (!birth) return ''
  const b = new Date(birth)
  const now = new Date()
  let y = now.getFullYear() - b.getFullYear()
  if (now < new Date(now.getFullYear(), b.getMonth(), b.getDate())) y -= 1
  return String(y)
}
export const sexLetterOf = (o: Pick<LabOrder, 'sex'>) =>
  o.sex === 'female' ? 'F' : o.sex === 'male' ? 'M' : ''
export const minutesSince = (iso: string, now: number) =>
  Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000))

/**
 * The result report the patient (or the doctor) takes away: of one test, or of several results of
 * one visit signed by the same person, on one report. Gives false when the browser blocked the
 * new window. `desk`: an order done at another desk (Nursing, Dental…) is that desk's report.
 */
export function useLabReport(desk = false) {
  const { t } = useTranslation()
  const letterhead = useLetterhead()
  const labels = useMedicalReportLabels()
  // 0242: the report is printed in the person's language, like its headings
  const w = useLabWords()
  const printedBy = usePrintedBy()
  const qc = useQueryClient()
  return (list: LabOrder[]): boolean => {
    const o = list[0]
    if (!o) return true
    const requested = list.map((x) => x.orderedAt).sort()[0] ?? o.orderedAt
    const reported =
      list
        .map((x) => x.resultAt)
        .filter((x): x is string => !!x)
        .sort()
        .pop() ?? o.resultAt
    const allVerified = list.every((x) => x.verified)
    const reasons = [...new Set(list.map((x) => x.reason).filter((x): x is string => !!x))]
    // 0244: the sample the exam is done on, where the result was typed into the form of its exam
    const specimens = [
      ...new Set(
        list
          .map((x) => qc.getQueryData<LabResultDetail | null>(labResultDetailKey(x.id))?.specimen)
          .filter((x): x is string => !!x)
          .map((x) => w(x)),
      ),
    ]
    // who entered (or validated) the result, with title and registration (0084; absent before)
    const person = o.resultByPerson ?? null
    // An order done at another desk (Nursing, Dental…) is that desk's report, signed with the
    // role of whoever wrote it; the bench title is only the fallback for an older row.
    const deskName =
      desk && o.station ? t(`register.stations.${o.station}`, { defaultValue: o.station }) : null
    const benchTitle =
      deskName ??
      (o.category === 'imaging' ? t('staff.roles.sonographer') : t('staff.roles.lab_tech'))
    const personTitle = person
      ? person.specialty?.trim() || t(`staff.roles.${person.role}`, { defaultValue: benchTitle })
      : benchTitle
    return openMedicalReport(
      {
        kind: 'visit',
        title: deskName
          ? t('lab.slipTitleDesk', { desk: deskName })
          : o.category === 'imaging'
            ? t('lab.slipTitleImaging')
            : t('lab.slipTitle'),
        clinic: letterhead,
        patient: {
          name: o.patient,
          fileNumber: o.fileNumber,
          // only read when the birth date and sex are missing
          ageSex: [ageOf(o.birthDate), sexLetterOf(o)].filter(Boolean).join(' '),
          birthDate: o.birthDate,
          sex: t(`register.sexes.${o.sex}`),
          phone: o.phone ?? null,
          insurer: o.insurer ?? null,
          memberNo: o.memberNo ?? null,
          weightKg: o.weightKg ?? null,
          allergies: allergiesForDoc(o),
          bloodGroup: o.bloodGroup ?? null,
        },
        visits: [
          {
            date: formatDate(new Date(o.visitAt ?? o.orderedAt)),
            at: o.visitAt ?? null,
            reference: o.visitReference ?? null,
            // "Requested by" on the result report
            doctor: o.orderedBy,
            vitals: [],
            notes: reasons,
            diagnoses: [],
            // 0224: a result made from the catalogue prints value by value (its unit, the normal
            // values used, its mark); its free-text findings and comment follow as text
            tests: list.flatMap((x): ReportTest[] => {
              const d = qc.getQueryData<LabResultDetail | null>(labResultDetailKey(x.id))
              if (!d || d.findings.length === 0)
                return [
                  {
                    name: w.test(x.test),
                    findings: w.text(x.findings) || null,
                    impression: w.impression(x.impression) || null,
                    verified: x.verified,
                  },
                ]
              // 0245: every finding in the order of the screen, drawn as the screen draws it: the
              // value and its mark in their colour, who the normal values are for, the bar with
              // its marker or the colours read by colour; a finding in words stays in its place
              return d.findings.map((f): ReportTest => {
                const base = {
                  name: w.name(f.name, f.nameFr),
                  impression: null,
                  verified: x.verified,
                  panel: w.test(x.test),
                  group: x.id,
                }
                if (f.scale === 'NAR') return { ...base, findings: f.raw }
                const pads = colourPads(f, w).map((p) => ({ ...p, ink: inkOn(p.color) }))
                return {
                  ...base,
                  findings: null,
                  value: f.scale === 'ORD' || f.scale === 'NOM' ? w(f.raw) : f.raw,
                  unit: f.unit,
                  range:
                    f.scale === 'QN'
                      ? f.range
                        ? f.range.low != null && f.range.high != null
                          ? `${numText(f.range.low, f.decimals ?? 0)} – ${numText(f.range.high, f.decimals ?? 0)}`
                          : f.range.low != null
                            ? `≥ ${numText(f.range.low, f.decimals ?? 0)}`
                            : f.range.high != null
                              ? `≤ ${numText(f.range.high, f.decimals ?? 0)}`
                              : null
                        : null
                      : (f.normalOptions ?? []).map((o) => w(o)).join(', ') || null,
                  rangeFor:
                    f.scale === 'QN'
                      ? f.range
                        ? `${sexText(t, f.range.sex)}, ${ageSpan(t, f.range)}${f.range.note ? ` · ${w(f.range.note)}` : ''}`
                        : t('labRes.noRange')
                      : null,
                  flag:
                    f.flag === 'LL' || f.flag === 'HH'
                      ? 'CRIT'
                      : f.flag === 'L' || f.flag === 'H' || f.flag === 'A'
                        ? f.flag
                        : null,
                  tone: flagTone(f.flag),
                  mark:
                    f.flag === 'INFO'
                      ? null
                      : {
                          word: t(`labRes.flag.${f.flag}`),
                          signs: [
                            ...(f.flag === 'L' || f.flag === 'LL' ? (['down'] as const) : []),
                            ...(f.flag === 'H' || f.flag === 'HH' ? (['up'] as const) : []),
                            ...(f.flag === 'N' ? (['ok'] as const) : []),
                            ...(isCritical(f.flag) ? (['alert'] as const) : []),
                          ],
                        },
                  pads: pads.length ? pads : null,
                  bar:
                    pads.length === 0 && f.scale === 'QN' && f.value != null && f.range
                      ? rangeBar(f.value, f.range)
                      : null,
                }
              })
            }),
            treatments: [],
            medicines: [],
          },
        ],
        author: {
          name: person?.name ?? o.resultBy ?? '',
          title: personTitle,
          registrationNo: registrationText(person),
        },
        printedBy: printedBy || null,
        lab: {
          reason: reasons.join(' · ') || null,
          specimen: specimens.join(', ') || null,
          requestedAt: requested,
          reportedAt: reported,
          performedAt: reported,
          // a result not verified yet prints as preliminary, with "Validated by" left blank
          validatedBy:
            allVerified && (person || o.resultBy)
              ? {
                  name: person?.name ?? o.resultBy ?? '',
                  title: personTitle,
                  registrationNo: registrationText(person),
                }
              : null,
          validatedAt: allVerified ? reported : null,
          // a verified result corrected afterwards prints with the "Amended report" banner (the
          // worklist says only that it was corrected, not when the first report was issued)
          amended: list.some((x) => x.corrected === true),
          // 0245: what the screen says of each exam around its values: how many are critical,
          // outside normal, normal; who the normal values are for; the critical ones by name;
          // the comment; each correction with the values before it
          exams: list.flatMap((x): ReportExam[] => {
            const d = qc.getQueryData<LabResultDetail | null>(labResultDetailKey(x.id))
            if (!d || d.findings.length === 0) return []
            const critical = d.findings.filter((f) => isCritical(f.flag))
            const outside = d.findings.filter((f) => isOutside(f.flag) && !isCritical(f.flag))
            const normal = d.findings.filter((f) => f.flag === 'N').length
            const who = [
              d.sex ? sexText(t, d.sex) : null,
              d.ageDays != null ? patientAge(t, d.ageDays) : null,
            ]
              .filter(Boolean)
              .join(', ')
            const chips: ReportExam['chips'] = []
            if (critical.length)
              chips.push({
                text: t('labRes.sum.critical', { count: critical.length }),
                tone: 'crit',
              })
            if (outside.length)
              chips.push({ text: t('labRes.sum.outside', { count: outside.length }), tone: 'warn' })
            if (normal) chips.push({ text: t('labRes.sum.normal', { count: normal }), tone: 'ok' })
            return [
              {
                group: x.id,
                chips,
                rangesFor: who ? t('labRes.rangesFor', { who }) : null,
                critical: critical.length
                  ? `${t('labRes.criticalLead', { count: critical.length })} ${critical
                      .map(
                        (f) => `${w.name(f.name, f.nameFr)} ${f.raw}${f.unit ? ` ${f.unit}` : ''}`,
                      )
                      .join(' · ')}`
                  : null,
                comment: d.comment ? { label: t('labRes.comment'), text: d.comment } : null,
                amended: d.amended.map((a) => ({
                  lead: t('labRes.amended'),
                  text: `${formatDate(new Date(a.at))} ${formatTime(new Date(a.at))}${a.by ? ` · ${a.by}` : ''} — ${a.reason}`,
                  before: a.before.length
                    ? `${t('labRes.before')}: ${a.before
                        .map((b) => `${w.name(b.name)} ${w(b.raw)}${b.unit ? ` ${b.unit}` : ''}`)
                        .join(' · ')}`
                    : null,
                })),
              },
            ]
          }),
          legend: [
            { text: t('labRes.flag.N'), zone: 'N' },
            { text: `${t('labRes.flag.L')} / ${t('labRes.flag.H')}`, zone: 'L' },
            { text: `${t('labRes.flag.LL')} / ${t('labRes.flag.HH')}`, zone: 'LL' },
          ],
        },
      },
      labels,
    )
  }
}

/**
 * 0244 · The result report of tests known by their id, from any screen that shows a result (the
 * visit, the doctor's results, the wide view): reads what the report prints, the values of each
 * result, then opens the report. 'none': the person may not print this result, or the test has
 * no result; 'blocked': the browser refused the window.
 */
export function usePrintResults() {
  const openReport = useLabReportDrawn(true)
  return async (asks: ReportAsk[]): Promise<'ok' | 'blocked' | 'none'> => {
    const rows = await labReportOrders(asks)
    if (rows.length === 0) return 'none'
    return (await openReport(rows)) ? 'ok' : 'blocked'
  }
}

/**
 * 0245 · The result report once the values of each result are read, so that it draws them as
 * the screen does (colours, bars, marks) whether or not the result was opened on this screen.
 * Gives false when the browser blocked the window.
 */
export function useLabReportDrawn(desk = false) {
  const openReport = useLabReport(desk)
  const qc = useQueryClient()
  return async (list: LabOrder[]): Promise<boolean> => {
    await Promise.all(
      list
        .filter((r) => r.category === 'lab' && !r.station)
        .map((r) => qc.ensureQueryData(labResultDetailOptions(r.id)).catch(() => null)),
    )
    return openReport(list)
  }
}
