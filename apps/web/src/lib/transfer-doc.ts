import i18next from 'i18next'
import { FEEDBACK_OUTCOMES, type Transfer, type TransferAddress } from '@/lib/api/transfers'
import { registrationText } from '@/lib/api/staff'
import { filledSections } from '@/lib/transfer-forms'
import {
  allergyHtml,
  allergyList,
  chipHtml,
  dobWithAge,
  docDate,
  docDateTime,
  docNumber,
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
 * 0255 · The patient transfer note: the paper given with a patient sent to another facility
 * (Frank: "a document to give, sign and write the transfer, so that it is an official
 * operation").
 *
 * 0258 · Drawn after the Ministry of Health's EXTERNAL TRANSFER FORM (Facility transfer forms,
 * 2020), part by part and in its order: who refers and who receives, the client, the dates and
 * times, the type of transfer, the reason, the significant findings (clinical presentation,
 * disability, vital signs, laboratory, diagnosis, procedures and treatments), the transport, the
 * insurance, the referring provider with signature and stamp; then the two parts the receiving
 * facility fills in and sends back: "Referral feedback" and "Counter-referral". Once the clinic
 * has typed that answer in, the paper prints it instead of the blanks. An A4 sheet in the look of
 * every other paper (lib/doc-style.ts).
 *
 * 0261 · A note written on the Ministry's NEONATAL TRANSFER FORM or on its ANC, DELIVERY AND PNC
 * EXTERNAL TRANSFER FORM carries that form's title and, after the significant findings, that
 * form's own sections in its order (lib/transfer-forms.ts): only the parts that were filled in.
 */
export interface TransferDoc {
  transfer: Transfer
  clinic: Letterhead
  /** The age and sex as the screens say them, when the note has no date of birth. */
  ageSex?: string | null
  printedBy?: string | null
}

const URGENCY_TONE: Record<string, ChipTone> = {
  emergency: 'alert',
  urgent: 'warn',
  routine: 'muted',
  follow_up: 'info',
}

const CSS = `
.tr-h { margin-top: 10pt; }
.tr-reason { margin: 0 0 6pt; font-weight: 600; }
.tr-sec { break-inside: avoid; page-break-inside: avoid; }
.tr-sec h3 { margin: 7pt 0 2pt; font-size: inherit; font-weight: 700; color: var(--ink); }
.tr-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 1pt 14pt; }
.tr-grid > p.runin { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.tr-grid > p.wide { grid-column: 1 / -1; }
html:is(.pw-xs, .pw-s) .tr-grid { grid-template-columns: 1fr; }
.tr-back { margin-top: 12pt; padding: 8pt 10pt 10pt; border: 0.75pt dashed var(--line); border-radius: 3pt; break-inside: avoid; page-break-inside: avoid; }
.tr-back h2 { margin-top: 0; }
.tr-back h2 + h2, .tr-back .tr-h2 { margin-top: 10pt; }
.tr-back p { margin: 0 0 5pt; color: var(--ink-2); font-size: var(--fs-small); }
.tr-back p.runin { color: var(--ink); font-size: inherit; }
.tr-back .row { display: flex; flex-wrap: wrap; gap: 4pt 14pt; margin-top: 7pt; }
.tr-back .row > span { display: inline-flex; align-items: flex-end; gap: 4pt; min-width: 0; flex: 1 1 60mm; }
.tr-back .k { font-weight: 600; white-space: nowrap; }
.tr-back .ln { flex: 1 1 20mm; min-width: 20mm; border-bottom: 0.5pt solid var(--rule); height: 1.2em; }
.tr-back .wide { display: block; border-bottom: 0.5pt solid var(--rule); height: 7mm; }
.tr-back .opts { display: flex; flex-wrap: wrap; align-items: center; gap: 3pt 12pt; margin-top: 7pt; }
.tr-back .opt { display: inline-flex; align-items: center; gap: 4pt; }
.tr-back .o { display: inline-block; width: 3.2mm; height: 3.2mm; border: 0.6pt solid var(--ink-2); border-radius: 50%; flex: none; }
html:is(.pw-xs, .pw-s) .tr-back .row > span { flex-basis: 100%; }
`

/** "Gatsibo, Kiramuruzi, Akabuga, Gakoni": the parts of the address that are known, in the form's order. */
export const addressLine = (a: TransferAddress | null | undefined): string | null => {
  const parts = [a?.district, a?.sector, a?.cell, a?.village]
    .map((s) => (s ?? '').trim())
    .filter(Boolean)
  return parts.length > 0 ? parts.join(', ') : null
}

/** The transfer note's full HTML (A4 portrait), ready to print. */
export function buildTransferHtml(
  d: TransferDoc,
  l: { t?: TFn; lang?: string } = {},
  opts: { autoPrint?: boolean; printedAt?: Date; fonts?: FontUrls } = {},
): string {
  const t: TFn = l.t ?? ((key, vars) => i18next.t(key, vars ?? {}) as string)
  const lang = l.lang ?? i18next.resolvedLanguage ?? i18next.language ?? 'en'
  const dl = makeDocLabels(t)
  const w = (key: string, vars: Record<string, unknown> = {}) =>
    t(`patientTransfer.doc.${key}`, vars)
  const x = d.transfer
  const p = x.patientDoc ?? {}
  const printedAt = opts.printedAt ?? new Date()
  const form = x.form ?? 'general'
  const title = form === 'general' ? w('title') : t(`transferForm.doc.${form}`)
  // 0261: the special form's own sections, those that hold an answer
  const special = filledSections(form, x.extra, t)
    .map(
      (s) =>
        `<section class="tr-sec"><h3>${esc(s.title)}</h3><div class="tr-grid">${s.rows
          .map(
            (r) =>
              `<p class="runin${r.wide ? ' wide' : ''}"><span class="lbl">${esc(r.label)}:</span>${escLines(r.value)}</p>`,
          )
          .join('')}</div></section>`,
    )
    .join('')

  const sex = p.sex && p.sex !== 'unknown' ? t(`register.sexes.${p.sex}`) : null
  const left: Field[] = [
    { label: dl.name, value: x.patient || null, blank: true },
    {
      label: dl.dateOfBirth,
      value: dobWithAge(p.birthDate ?? null, dl, new Date(x.at)) || d.ageSex || null,
    },
    { label: dl.sex, value: sex },
    {
      label: dl.weightKg,
      value: typeof p.weightKg === 'number' ? docNumber(p.weightKg) : null,
    },
    { label: w('caregiver'), value: x.caregiver ?? null },
    { label: w('home'), value: addressLine(x.address) },
  ]
  const right: Field[] = [
    { label: dl.fileNo, value: x.fileNumber || null },
    { label: dl.phone, value: p.phone ?? null },
    { label: dl.insurer, value: p.insurer ?? null },
    { label: dl.memberNo, value: p.insurer ? (p.memberNo ?? null) : null },
    { label: w('caregiverPhone'), value: x.caregiver ? (x.caregiverPhone ?? null) : null },
  ]
  // who refers, and when
  const from: Field[] = [
    { label: w('fromFacility'), value: d.clinic.legalName },
    { label: w('fromUnit'), value: x.fromUnit ?? null },
    { label: w('arrivedAt'), value: x.arrivedAt ? docDateTime(x.arrivedAt) : null },
    { label: w('leftAt'), value: docDateTime(x.at) },
    { label: w('ambulanceAt'), value: x.ambulanceAt ?? null },
    { label: w('departedAt'), value: x.departedAt ?? null },
  ]
  // who receives, and how the patient goes
  const to: Field[] = [
    { label: w('facility'), value: x.facility },
    { label: w('department'), value: x.department },
    {
      label: w('contact'),
      value: [x.contact, x.contactPhone].filter(Boolean).join(' · ') || null,
    },
    { label: w('calledAt'), value: x.calledAt ?? null },
    {
      label: w('transport'),
      value: x.transport ? t(`patientTransfer.transports.${x.transport}`) : null,
    },
    { label: w('escort'), value: x.escort },
  ]
  // the allergies only when the note carries them (a reader of the record): a paper never says
  // "not recorded" for what it was simply not given
  const allergies =
    x.patientDoc && ('allergies' in x.patientDoc || x.patientDoc.allergiesNone !== undefined)
      ? allergyHtml(p.allergiesNone ? [] : allergyList(p.allergies ?? null), dl)
      : ''
  const by = x.by
  const blankLine = (label: string) =>
    `<span><span class="k">${esc(label)}:</span><span class="ln"></span></span>`
  const outcomeWord = (o: string) => t(`patientTransfer.outcomes.${o}`)

  // the receiving facility's part: its answer when the clinic has typed it in, else the blanks
  // of the Ministry's form to fill in by hand
  const f = x.feedback
  const back = f
    ? `<section class="tr-back"><h2>${esc(w('feedbackTitle'))}</h2>
${runInHtml(w('fbSeen'), f.seenOn ? docDate(f.seenOn) : null)}${runInHtml(w('fbDischarged'), f.dischargedOn ? docDate(f.dischargedOn) : null)}${runInHtml(w('fbDiagnosis'), f.diagnosis)}${runInHtml(w('fbTreatment'), f.treatment)}${runInHtml(w('fbOutcome'), f.outcome ? outcomeWord(f.outcome) : null)}
<h2 class="tr-h2">${esc(w('counterTitle'))}</h2>
${runInHtml(w('fbRecommendations'), f.recommendations)}${runInHtml(w('fbReferBack'), f.referBackTo)}${runInHtml(w('fbContact'), f.contact)}${runInHtml(w('fbProvider'), [f.provider, f.qualification].filter(Boolean).join(' · ') || null)}
<p>${esc(w('typedIn', { when: docDateTime(f.recordedAt), who: f.recordedBy ?? '' }))}</p></section>`
    : `<section class="tr-back"><h2>${esc(w('feedbackTitle'))}</h2><p>${esc(w('backLead'))}</p>
<div class="row">${blankLine(w('fbSeen'))}${blankLine(w('fbDischarged'))}</div>
<div class="row"><span class="k">${esc(w('fbDiagnosis'))}:</span></div><span class="wide"></span>
<div class="row"><span class="k">${esc(w('fbTreatment'))}:</span></div><span class="wide"></span>
<div class="opts"><span class="k">${esc(w('fbOutcome'))}:</span>${FEEDBACK_OUTCOMES.map((o) => `<span class="opt"><span class="o"></span>${esc(outcomeWord(o))}</span>`).join('')}</div>
<h2 class="tr-h2">${esc(w('counterTitle'))}</h2>
<div class="row"><span class="k">${esc(w('fbRecommendations'))}:</span></div><span class="wide"></span><span class="wide"></span>
<div class="row">${blankLine(w('fbReferBack'))}${blankLine(w('fbContact'))}</div>
<div class="row">${blankLine(w('fbProvider'))}${blankLine(dl.qualification)}</div>
<div class="row">${blankLine(w('backDate'))}${blankLine(dl.phone)}</div>
<div class="row">${blankLine(w('backSignature'))}</div></section>`

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('number'), x.number],
        [dl.date, docDate(x.at)],
        x.visitReference ? [w('visit'), x.visitReference] : null,
      ],
      badges: chipHtml(
        t(`patientTransfer.urgencies.${x.urgency}`),
        URGENCY_TONE[x.urgency] ?? 'muted',
      ),
    }),
    identityHtml(left, right),
    allergies,
    `<h2 class="tr-h">${esc(w('toTitle'))}</h2>`,
    identityHtml(from, to),
    `<h2 class="tr-h">${esc(w('reasonTitle'))}</h2>`,
    `<p class="tr-reason">${escLines(x.reason ?? '')}</p>`,
    x.findings || x.disability || x.vitals || x.tests || x.diagnosis || x.treatment || x.condition
      ? `<h2 class="tr-h">${esc(w('findingsTitle'))}</h2>`
      : '',
    runInHtml(w('findings'), x.findings),
    runInHtml(w('disability'), x.disability),
    runInHtml(w('vitals'), x.vitals),
    runInHtml(w('tests'), x.tests),
    runInHtml(w('diagnosis'), x.diagnosis),
    runInHtml(w('treatment'), x.treatment),
    runInHtml(w('condition'), x.condition ? t(`patientTransfer.conditions.${x.condition}`) : null),
    special ? `<h2 class="tr-h">${esc(t(`transferForm.doc.parts.${form}`))}</h2>${special}` : '',
    signatureHtml(
      [
        {
          heading: w('by'),
          name: by?.name ?? null,
          qualification: by
            ? by.specialty?.trim() || t(`staff.roles.${by.role}`, { defaultValue: by.role })
            : null,
          registrationNo: registrationText(by),
          // the form asks the provider's telephone: theirs, else the clinic's
          phone: x.byPhone?.trim() || d.clinic.phone || undefined,
          date: docDateTime(x.at),
        },
      ],
      dl,
      { stamp: true, clinicName: d.clinic.legalName },
    ),
    back,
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
