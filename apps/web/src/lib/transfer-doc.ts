import i18next from 'i18next'
import type { Transfer } from '@/lib/api/transfers'
import { registrationText } from '@/lib/api/staff'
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
 * operation"). An A4 sheet in the look of every other paper (lib/doc-style.ts): the clinic, the
 * note's number, the patient, where they go and how, why, what was found and done, the signature
 * and the stamp, then a part the receiving facility fills in and sends back.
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
}

const CSS = `
.tr-h { margin-top: 10pt; }
.tr-reason { margin: 0 0 6pt; font-weight: 600; }
.tr-back { margin-top: 14pt; padding: 8pt 10pt 10pt; border: 0.75pt dashed var(--line); border-radius: 3pt; break-inside: avoid; page-break-inside: avoid; }
.tr-back h2 { margin-top: 0; }
.tr-back p { margin: 0 0 5pt; color: var(--ink-2); font-size: var(--fs-small); }
.tr-back .row { display: flex; flex-wrap: wrap; gap: 4pt 14pt; margin-top: 7pt; }
.tr-back .row > span { display: inline-flex; align-items: flex-end; gap: 4pt; min-width: 0; flex: 1 1 60mm; }
.tr-back .k { font-weight: 600; white-space: nowrap; }
.tr-back .ln { flex: 1 1 20mm; min-width: 20mm; border-bottom: 0.5pt solid var(--rule); height: 1.2em; }
.tr-back .wide { display: block; border-bottom: 0.5pt solid var(--rule); height: 7mm; }
html:is(.pw-xs, .pw-s) .tr-back .row > span { flex-basis: 100%; }
`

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
  const title = w('title')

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
  ]
  const right: Field[] = [
    { label: dl.fileNo, value: x.fileNumber || null },
    { label: dl.phone, value: p.phone ?? null },
    { label: dl.insurer, value: p.insurer ?? null },
    { label: dl.memberNo, value: p.insurer ? (p.memberNo ?? null) : null },
  ]
  // where the patient goes, and how
  const to: Field[] = [
    { label: w('facility'), value: x.facility },
    { label: w('department'), value: x.department },
    { label: w('contact'), value: x.contact },
  ]
  const how: Field[] = [
    { label: w('leftAt'), value: docDateTime(x.at) },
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
    identityHtml(to, how),
    `<h2 class="tr-h">${esc(w('reasonTitle'))}</h2>`,
    `<p class="tr-reason">${escLines(x.reason ?? '')}</p>`,
    runInHtml(w('diagnosis'), x.diagnosis),
    runInHtml(w('findings'), x.findings),
    runInHtml(w('vitals'), x.vitals),
    runInHtml(w('tests'), x.tests),
    runInHtml(w('treatment'), x.treatment),
    runInHtml(w('condition'), x.condition ? t(`patientTransfer.conditions.${x.condition}`) : null),
    signatureHtml(
      [
        {
          heading: w('by'),
          name: by?.name ?? null,
          qualification: by
            ? by.specialty?.trim() || t(`staff.roles.${by.role}`, { defaultValue: by.role })
            : null,
          registrationNo: registrationText(by),
          date: docDateTime(x.at),
        },
      ],
      dl,
      { stamp: true, clinicName: d.clinic.legalName },
    ),
    // the receiving facility's answer, filled by hand and sent back with the patient
    `<section class="tr-back"><h2>${esc(w('backTitle'))}</h2><p>${esc(w('backLead'))}</p>
<div class="row">${blankLine(w('backReceivedBy'))}${blankLine(w('backDate'))}</div>
<div class="row"><span class="k">${esc(w('backFindings'))}:</span></div><span class="wide"></span><span class="wide"></span>
<div class="row">${blankLine(w('backSignature'))}${blankLine(w('backStamp'))}</div></section>`,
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
