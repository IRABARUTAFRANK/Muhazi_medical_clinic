import i18next from 'i18next'
import type { IncomingReferral } from '@/lib/api/incoming-referrals'
import { registrationText } from '@/lib/api/staff'
import {
  chipHtml,
  dobWithAge,
  docDate,
  docDateTime,
  documentHtml,
  esc,
  escLines,
  identityHtml,
  letterheadHtml,
  makeDocLabels,
  runInHtml,
  signatureHtml,
  titleBlockHtml,
  type ChipTone,
  type Field,
  type FontUrls,
  type Letterhead,
  type TFn,
} from './doc-style'

/**
 * 0262 · The clinic's answer to a facility that referred a patient to it: the two parts the
 * Ministry of Health's External Transfer Form leaves to the receiving facility, "Referral
 * feedback" (when the patient was seen and discharged, the diagnosis, the treatment, how the
 * patient left) and "Counter-referral" (what to go on with, where the patient is sent back, who to
 * contact), signed and stamped by who treated the patient. It names the form it answers (the
 * facility, its number, its date, why the patient was sent). An A4 sheet in the look of every
 * other paper (lib/doc-style.ts).
 */
export interface ReferralFeedbackDoc {
  referral: IncomingReferral
  clinic: Letterhead
  /** The age and sex as the screens say them, when the referral has no date of birth. */
  ageSex?: string | null
  printedBy?: string | null
}

const KIND_TONE: Record<string, ChipTone> = {
  emergency: 'alert',
  routine: 'muted',
  follow_up: 'info',
}

const CSS = `
.rf-h { margin-top: 10pt; }
.rf-reason { margin: 0 0 6pt; font-weight: 600; }
`

/** The feedback paper's full HTML (A4 portrait), ready to print. */
export function buildReferralFeedbackHtml(
  d: ReferralFeedbackDoc,
  l: { t?: TFn; lang?: string } = {},
  opts: { autoPrint?: boolean; printedAt?: Date; fonts?: FontUrls } = {},
): string {
  const t: TFn = l.t ?? ((key, vars) => i18next.t(key, vars ?? {}) as string)
  const lang = l.lang ?? i18next.resolvedLanguage ?? i18next.language ?? 'en'
  const dl = makeDocLabels(t)
  const w = (key: string, vars: Record<string, unknown> = {}) =>
    t(`incomingReferral.doc.${key}`, vars)
  const tw = (key: string) => t(`patientTransfer.doc.${key}`)
  const x = d.referral
  const p = x.patientDoc ?? {}
  const f = x.feedback
  const printedAt = opts.printedAt ?? new Date()
  const title = w('title')

  const sex = p.sex && p.sex !== 'unknown' ? t(`register.sexes.${p.sex}`) : null
  const left: Field[] = [
    { label: dl.name, value: x.patient || null, blank: true },
    {
      label: dl.dateOfBirth,
      value: dobWithAge(p.birthDate ?? null, dl, new Date(x.at)) || d.ageSex || null,
    },
    { label: dl.sex, value: sex },
  ]
  const right: Field[] = [
    { label: dl.fileNo, value: x.fileNumber || null },
    { label: dl.phone, value: p.phone ?? null },
    { label: dl.insurer, value: p.insurer ?? null },
  ]
  // the form this paper answers
  const from: Field[] = [
    { label: tw('fromFacility'), value: x.facility },
    { label: tw('fromUnit'), value: x.unit },
    { label: w('theirNumber'), value: x.theirNumber },
  ]
  const their: Field[] = [
    { label: w('decidedOn'), value: x.decidedOn ? docDate(x.decidedOn) : null },
    {
      label: tw('by'),
      value: [x.provider, x.qualification].filter(Boolean).join(' · ') || null,
    },
    { label: dl.phone, value: x.phone },
  ]
  const by = f?.by ?? null

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('number'), x.number],
        [dl.date, docDate(f?.at ?? x.at)],
        x.visitReference ? [tw('visit'), x.visitReference] : null,
      ],
      badges: chipHtml(t(`patientTransfer.urgencies.${x.kind}`), KIND_TONE[x.kind] ?? 'muted'),
    }),
    identityHtml(left, right),
    `<h2 class="rf-h">${esc(w('fromTitle'))}</h2>`,
    identityHtml(from, their),
    x.reason ? runInHtml(tw('reasonTitle'), x.reason) : '',
    `<h2 class="rf-h">${esc(tw('feedbackTitle'))}</h2>`,
    runInHtml(tw('fbSeen'), f?.seenOn ? docDate(f.seenOn) : null),
    runInHtml(tw('fbDischarged'), f?.dischargedOn ? docDate(f.dischargedOn) : null),
    runInHtml(tw('fbDiagnosis'), f?.diagnosis ?? null),
    runInHtml(tw('fbTreatment'), f?.treatment ?? null),
    runInHtml(tw('fbOutcome'), f?.outcome ? t(`patientTransfer.outcomes.${f.outcome}`) : null),
    f?.recommendations || f?.referBackTo || f?.contact
      ? `<h2 class="rf-h">${esc(tw('counterTitle'))}</h2>`
      : '',
    f?.recommendations ? `<p class="rf-reason">${escLines(f.recommendations)}</p>` : '',
    runInHtml(tw('fbReferBack'), f?.referBackTo ?? null),
    runInHtml(tw('fbContact'), f?.contact ?? null),
    signatureHtml(
      [
        {
          heading: w('by'),
          name: by?.name ?? null,
          qualification: by
            ? by.specialty?.trim() || t(`staff.roles.${by.role}`, { defaultValue: by.role })
            : null,
          registrationNo: registrationText(by),
          phone: f?.byPhone?.trim() || d.clinic.phone || undefined,
          date: f ? docDateTime(f.at) : undefined,
        },
      ],
      dl,
      { stamp: true, clinicName: d.clinic.legalName },
    ),
  ].join('')

  return documentHtml({
    base: {
      page: 'a4',
      title,
      docNo: x.number,
      clinicName: d.clinic.legalName,
      printedBy: d.printedBy ?? null,
      printedAt,
      medical: true,
      identity: {
        name: x.patient,
        fileNo: x.fileNumber,
        dob: docDate(p.birthDate ?? null) || null,
      },
      labels: dl,
      fonts: opts.fonts,
    },
    css: CSS,
    body,
    lang,
    autoPrint: opts.autoPrint,
    kind: 'medicalReport',
  })
}
