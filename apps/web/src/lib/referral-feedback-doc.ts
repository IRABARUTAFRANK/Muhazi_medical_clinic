import { said } from '@/lib/present'
import i18next from 'i18next'
import type { IncomingReferral } from '@/lib/api/incoming-referrals'
import { registrationText } from '@/lib/api/staff'
import { FEEDBACK_OUTCOMES, referringServiceName } from '@/lib/api/transfers'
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
import { HAND_CSS, handBlock, handCircles, handLines } from './transfer-doc'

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
  /**
   * 0275 · A paper to fill in by hand: what the record holds is printed, every other part is a
   * line to write on and the outcome is circles to tick.
   */
  blank?: boolean
}

const KIND_TONE: Record<string, ChipTone> = {
  emergency: 'alert',
  routine: 'muted',
  follow_up: 'info',
}

const CSS = `${HAND_CSS}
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
  const blank = d.blank === true
  const printedAt = opts.printedAt ?? new Date()
  const title = w('title')

  const sex = p.sex && p.sex !== 'unknown' ? t(`register.sexes.${p.sex}`) : null
  const left: Field[] = [
    { label: dl.name, value: x.patient || null, blank: true },
    {
      label: dl.dateOfBirth,
      value:
        dobWithAge(p.birthDate ?? null, dl, x.at ? new Date(x.at) : printedAt) || d.ageSex || null,
      blank,
    },
    blank && !sex
      ? {
          label: dl.sex,
          value: handCircles([t('register.sexes.female'), t('register.sexes.male')]),
          html: true,
        }
      : { label: dl.sex, value: sex },
  ]
  const right: Field[] = [
    { label: dl.fileNo, value: x.fileNumber || null, blank },
    // 0280: what was typed only to fill a box ("xxxx") is not a telephone
    { label: dl.phone, value: said(p.phone), blank },
    { label: dl.insurer, value: p.insurer ?? null },
  ]
  // the form this paper answers
  const from: Field[] = [
    { label: tw('fromFacility'), value: x.facility || null, blank },
    { label: tw('fromUnit'), value: referringServiceName(t, x.unit), blank },
    { label: w('theirNumber'), value: x.theirNumber, blank },
  ]
  const their: Field[] = [
    { label: w('decidedOn'), value: x.decidedOn ? docDate(x.decidedOn) : null, blank },
    {
      label: tw('by'),
      value: [x.provider, x.qualification].filter(Boolean).join(' · ') || null,
      blank,
    },
    { label: dl.phone, value: x.phone, blank },
  ]
  const by = f?.by ?? null
  /** A part of the answer: its words, or lines to write on (a paper to fill in by hand). */
  const part = (label: string, text: string | null | undefined, lines: number) =>
    text?.trim() || !blank ? runInHtml(label, text) : handBlock(label, lines)
  const outcome = f?.outcome
    ? runInHtml(tw('fbOutcome'), t(`patientTransfer.outcomes.${f.outcome}`))
    : blank
      ? `<p class="hand-k">${esc(tw('fbOutcome'))}:</p><p style="margin:0 0 8pt">${handCircles(
          FEEDBACK_OUTCOMES.map((o) => t(`patientTransfer.outcomes.${o}`)),
        )}</p>`
      : ''

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('number'), x.number || null],
        [dl.date, f?.at || x.at ? docDate(f?.at ?? x.at) : null],
        x.visitReference ? [tw('visit'), x.visitReference] : null,
      ],
      badges: blank
        ? null
        : chipHtml(t(`patientTransfer.urgencies.${x.kind}`), KIND_TONE[x.kind] ?? 'muted'),
    }),
    identityHtml(left, right),
    `<h2 class="rf-h">${esc(w('fromTitle'))}</h2>`,
    identityHtml(from, their),
    part(tw('reasonTitle'), x.reason, 2),
    `<h2 class="rf-h">${esc(tw('feedbackTitle'))}</h2>`,
    part(tw('fbSeen'), f?.seenOn ? docDate(f.seenOn) : null, 1),
    part(tw('fbDischarged'), f?.dischargedOn ? docDate(f.dischargedOn) : null, 1),
    part(tw('fbDiagnosis'), f?.diagnosis ?? null, 2),
    part(tw('fbTreatment'), f?.treatment ?? null, 3),
    outcome,
    blank || f?.recommendations || f?.referBackTo || f?.contact
      ? `<h2 class="rf-h">${esc(tw('counterTitle'))}</h2>`
      : '',
    f?.recommendations
      ? `<p class="rf-reason">${escLines(f.recommendations)}</p>`
      : blank
        ? handLines(3)
        : '',
    part(tw('fbReferBack'), f?.referBackTo ?? null, 1),
    part(tw('fbContact'), f?.contact ?? null, 1),
    signatureHtml(
      [
        {
          heading: w('by'),
          name: by?.name ?? null,
          qualification: by
            ? by.specialty?.trim() || t(`staff.roles.${by.role}`, { defaultValue: by.role })
            : null,
          registrationNo: registrationText(by),
          phone: f?.byPhone?.trim() || (blank ? null : d.clinic.phone || undefined),
          date: f?.at ? docDateTime(f.at) : blank ? null : undefined,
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
      docNo: x.number || null,
      clinicName: d.clinic.legalName,
      printedBy: d.printedBy ?? null,
      printedAt,
      medical: true,
      identity: x.patient
        ? {
            name: x.patient,
            fileNo: x.fileNumber,
            dob: docDate(p.birthDate ?? null) || null,
          }
        : null,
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
