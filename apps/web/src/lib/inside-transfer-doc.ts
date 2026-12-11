import i18next from 'i18next'
import type { InsideTransfer } from '@/lib/api/inside-transfers'
import { registrationText } from '@/lib/api/staff'
import { disabilityWords } from '@/lib/disability'
import { said } from '@/lib/present'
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
  letterheadHtml,
  makeDocLabels,
  signatureHtml,
  titleBlockHtml,
  type FontUrls,
  type Letterhead,
  type Signer,
  type TFn,
} from './doc-style'
import {
  TRANSFER_CSS,
  disabilityToTick,
  handLines,
  listHtml,
  paperParts,
  type PaperCell,
} from './transfer-doc'

/**
 * 0259 · The internal transfer form: a patient passed from one service of the clinic to another.
 * Drawn after the Ministry of Health's INTERNAL TRANSFER FORM (Facility transfer forms, 2020),
 * part by part and in its order: the facility, the client's identification, the date and time of
 * the decision, the referring and the receiving service, the staff contacted, the reason, the
 * significant findings (condition before the transfer, disability, diagnosis, ongoing
 * treatments), then the referring and the receiving health care provider, each with date, time,
 * telephone and signature. An A4 sheet in the look of every other paper (lib/doc-style.ts).
 *
 * 0277 · Set in order like the external transfer form (Frank, 2026-12-11: "make sure also the
 * content are ordered well on the form"): the patient in rows of cells, who refers beside who
 * receives, the findings as rows with their name on the left (a line typed is a line of its own,
 * the treatments numbered), the disability said from the list.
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

  const { row, box, circles, li } = paperParts(blank)
  const tw = (key: string) => t(`patientTransfer.doc.${key}`)

  // ---------------------------------------------------------------- the patient
  const sex = p.sex && p.sex !== 'unknown' ? t(`register.sexes.${p.sex}`) : null
  // 0280: a dash for a detail the paper was given and that is empty; a paper that was not given
  // the patient's details (an older note, a reader of the identity only) says nothing of them
  const given = !!x.patientDoc
  const a = x.address
  const place = (k: 'district' | 'sector' | 'cell' | 'village'): PaperCell => ({
    label: t(`file.fields.${k}`),
    value: a?.[k] ?? null,
    detail: true,
  })
  const patientBox = box([
    row(
      { label: dl.name, value: x.patient, span: 2, strong: true },
      { label: dl.fileNo, value: x.fileNumber },
      { label: dl.phone, value: p.phone, detail: given },
    ),
    row(
      {
        label: dl.dateOfBirth,
        value:
          dobWithAge(p.birthDate ?? null, dl, x.at ? new Date(x.at) : printedAt) ||
          d.ageSex ||
          null,
      },
      {
        label: dl.sex,
        value: sex,
        html:
          blank && !sex ? circles([t('register.sexes.female'), t('register.sexes.male')]) : null,
      },
      { label: w('kin'), value: x.kin, detail: true },
      {
        label: w('kinPhone'),
        value: said(x.kin) || blank ? x.kinPhone : null,
        detail: true,
      },
    ),
    row(place('district'), place('sector'), place('cell'), place('village')),
  ])

  // ---------------------------------------------------------------- who refers, who receives
  // 0271: the service alone, as the clinic names its services (the department of who wrote the
  // form said nothing to its reader: "LEADERSHIP" for the manager)
  const fromService = blank ? (d.fromWord ?? null) : serviceWord(t, null, x.fromStation)
  const fromBox = box(
    [
      row({ label: w('facility'), value: d.clinic.legalName, span: 2, strong: true }),
      row(
        { label: w('fromService'), value: fromService },
        { label: w('decidedAt'), value: x.at ? docDateTime(x.at) : null },
      ),
    ],
    { head: tw('refers'), two: true },
  )
  const toBox = box(
    [
      row({
        label: w('toService'),
        value: blank ? (d.toWord ?? null) : serviceWord(t, x.toService, x.toStation),
        span: 2,
        strong: true,
      }),
      row(
        { label: w('contact'), value: x.toUser },
        { label: tw('contactPhone'), value: x.toUser || blank ? x.toUserPhone : null },
      ),
    ],
    { head: tw('receives'), two: true },
  )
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

  // ---------------------------------------------------------------- reason and findings
  const found = [
    li(w('condition'), listHtml(x.condition), 2),
    li(
      w('disability'),
      x.disability?.trim()
        ? esc(disabilityWords(t, x.disability) ?? '')
        : blank
          ? disabilityToTick(t)
          : '',
    ),
    li(w('diagnosis'), listHtml(x.diagnosis), 2),
    li(w('treatments'), listHtml(x.treatments, { ordered: true }), 3),
  ].join('')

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
    `<h2 class="tr-h">${esc(tw('patientTitle'))}</h2>`,
    patientBox,
    allergies,
    `<h2 class="tr-h">${esc(w('whereTitle'))}</h2>`,
    `<div class="tf-two">${fromBox}${toBox}</div>`,
    `<h2 class="tr-h">${esc(w('reasonTitle'))}</h2>`,
    x.reason?.trim() || !blank
      ? `<p class="tr-reason">${escLines(x.reason ?? '')}</p>`
      : handLines(2),
    found
      ? `<h2 class="tr-h">${esc(w('findingsTitle'))}</h2><section class="tf-list">${found}</section>`
      : '',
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
    css: TRANSFER_CSS,
    body,
    lang,
    autoPrint: opts.autoPrint,
    kind: 'medicalReport',
  })
}
