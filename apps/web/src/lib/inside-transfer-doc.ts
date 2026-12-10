import i18next from 'i18next'
import type { InsideTransfer } from '@/lib/api/inside-transfers'
import { registrationText } from '@/lib/api/staff'
import type { DocPerson } from '@/lib/api/patients'
import {
  allergyHtml,
  allergyList,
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
  type Field,
  type FontUrls,
  type Letterhead,
  type Signer,
  type TFn,
} from './doc-style'
import { addressLine, HAND_CSS, handBlock, handCircles, handLines } from './transfer-doc'

/**
 * 0259 · The internal transfer form: a patient passed from one service of the clinic to another.
 * Drawn after the Ministry of Health's INTERNAL TRANSFER FORM (Facility transfer forms, 2020),
 * part by part and in its order: the facility, the client's identification, the date and time of
 * the decision, the referring and the receiving service, the staff contacted, the reason, the
 * significant findings (condition before the transfer, disability, diagnosis, ongoing
 * treatments), then the referring and the receiving health care provider, each with date, time,
 * telephone and signature. An A4 sheet in the look of every other paper (lib/doc-style.ts).
 */
export interface InsideTransferDoc {
  transfer: InsideTransfer
  clinic: Letterhead
  /** The age and sex as the screens say them, when the form has no date of birth. */
  ageSex?: string | null
  printedBy?: string | null
  /**
   * 0275 · A form to fill in by hand: what the record holds is printed, every other part is a
   * line to write on. The two services are then the words given here (none: lines).
   */
  blank?: boolean
  fromWord?: string | null
  toWord?: string | null
}

const CSS = `${HAND_CSS}
.tr-h { margin-top: 10pt; }
.tr-reason { margin: 0 0 6pt; font-weight: 600; }
`

/** A service as the form names it: the section's word, with the department when it is known. */
export const serviceWord = (t: TFn, service: string | null | undefined, station: string): string =>
  service && service !== 'triage' && service !== 'pharmacy'
    ? t(`categories.${service}`, { defaultValue: t(`register.stations.${station}`) })
    : t(`register.stations.${station}`)

/** The internal transfer form's full HTML (A4 portrait), ready to print. */
export function buildInsideTransferHtml(
  d: InsideTransferDoc,
  l: { t?: TFn; lang?: string } = {},
  opts: { autoPrint?: boolean; printedAt?: Date; fonts?: FontUrls } = {},
): string {
  const t: TFn = l.t ?? ((key, vars) => i18next.t(key, vars ?? {}) as string)
  const lang = l.lang ?? i18next.resolvedLanguage ?? i18next.language ?? 'en'
  const dl = makeDocLabels(t)
  const w = (key: string, vars: Record<string, unknown> = {}) =>
    t(`insideTransfer.doc.${key}`, vars)
  const x = d.transfer
  const p = x.patientDoc ?? {}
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
    { label: w('kin'), value: x.kin ?? null, blank },
    { label: w('home'), value: addressLine(x.address), blank },
  ]
  const right: Field[] = [
    { label: dl.fileNo, value: x.fileNumber || null, blank },
    { label: dl.phone, value: p.phone ?? null, blank },
    { label: w('kinPhone'), value: x.kin ? (x.kinPhone ?? null) : null, blank },
  ]
  // 0271: the service alone, as the clinic names its services (the department of who wrote the
  // form said nothing to its reader: "LEADERSHIP" for the manager)
  const fromService = blank ? (d.fromWord ?? null) : serviceWord(t, null, x.fromStation)
  const from: Field[] = [
    { label: w('facility'), value: d.clinic.legalName },
    { label: w('fromService'), value: fromService, blank },
    { label: w('decidedAt'), value: x.at ? docDateTime(x.at) : null, blank },
  ]
  const to: Field[] = [
    {
      label: w('toService'),
      value: blank ? (d.toWord ?? null) : serviceWord(t, x.toService, x.toStation),
      blank,
    },
    {
      label: w('contact'),
      value: [x.toUser, x.toUserPhone].filter(Boolean).join(' · ') || null,
      blank,
    },
  ]
  const allergies =
    x.patientDoc && ('allergies' in x.patientDoc || x.patientDoc.allergiesNone !== undefined)
      ? allergyHtml(p.allergiesNone ? [] : allergyList(p.allergies ?? null), dl)
      : ''
  const signer = (
    heading: string,
    who: DocPerson | null,
    phone: string | null | undefined,
    at: string | null,
  ): Signer => ({
    heading,
    // not received yet: the lines stay blank, to fill in by hand
    name: who?.name ?? null,
    qualification: who
      ? who.specialty?.trim() || t(`staff.roles.${who.role}`, { defaultValue: who.role })
      : null,
    registrationNo: who ? registrationText(who) : null,
    phone: phone?.trim() || (who ? undefined : null),
    date: at ? docDateTime(at) : null,
  })

  /** A part of the findings: its words, or lines to write on (a form to fill in by hand). */
  const part = (label: string, text: string | null | undefined, lines: number) =>
    text?.trim() || !blank ? runInHtml(label, text) : handBlock(label, lines)

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('number'), x.number || null],
        [dl.date, x.at ? docDate(x.at) : null],
        x.visitReference ? [w('visit'), x.visitReference] : null,
      ],
    }),
    identityHtml(left, right),
    allergies,
    `<h2 class="tr-h">${esc(w('whereTitle'))}</h2>`,
    identityHtml(from, to),
    `<h2 class="tr-h">${esc(w('reasonTitle'))}</h2>`,
    x.reason || !blank ? `<p class="tr-reason">${escLines(x.reason ?? '')}</p>` : handLines(2),
    blank || x.condition || x.disability || x.diagnosis || x.treatments
      ? `<h2 class="tr-h">${esc(w('findingsTitle'))}</h2>`
      : '',
    part(w('condition'), x.condition, 2),
    part(w('disability'), x.disability, 1),
    part(w('diagnosis'), x.diagnosis, 2),
    part(w('treatments'), x.treatments, 3),
    signatureHtml(
      [
        signer(w('by'), x.by, x.byPhone, x.at),
        signer(w('receiver'), x.receivedBy, x.receivedByPhone, x.receivedAt),
      ],
      dl,
      { clinicName: d.clinic.legalName },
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
