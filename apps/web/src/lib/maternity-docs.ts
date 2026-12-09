import i18next from 'i18next'
import type { Baby, Birth } from '@/lib/api/maternity'
import { registrationText } from '@/lib/api/staff'
import {
  chipHtml,
  dobWithAge,
  docDate,
  docDateTime,
  docTime,
  documentHtml,
  esc,
  identityHtml,
  letterheadHtml,
  makeDocLabels,
  runInHtml,
  signatureHtml,
  tableHtml,
  titleBlockHtml,
  type Field,
  type FontUrls,
  type Letterhead,
  type TFn,
} from './doc-style'
import { babyMarks } from './maternity'
import { matLines, type MatFormId } from './maternity-forms'

/**
 * 0265 · The two papers of a birth, A4 sheets in the look of every other paper (lib/doc-style.ts).
 *
 *   - The medical birth certificate of one baby. The Law n° 71/2024 of 26/06/2024 governing
 *     persons and family (article 89) registers a child at the health facility where it was born
 *     "upon presentation of a medical birth certificate issued by a medical professional" of that
 *     facility. This is that paper: the child, the mother, the father, who declares the birth,
 *     and the signature and stamp of who assisted. It is the clinic's own paper on its letterhead;
 *     the birth certificate itself is issued by the civil registry.
 *   - The birth summary: the admission, the labour, the birth, each baby and the checks after the
 *     birth, for the mother's file or the facility that follows her.
 */
export interface BirthDoc {
  birth: Birth
  clinic: Letterhead
  printedBy?: string | null
}

type Opts = { autoPrint?: boolean; printedAt?: Date; fonts?: FontUrls }
type Lang = { t?: TFn; lang?: string }

const CSS = `
.mb-h { margin-top: 10pt; }
.mb-lead { margin: 0 0 4pt; }
.mb-note { margin: 8pt 0 0; font-size: 8.5pt; }
`

const words = (l: Lang) => {
  const t: TFn = l.t ?? ((key, vars) => i18next.t(key, vars ?? {}) as string)
  const lang = l.lang ?? i18next.resolvedLanguage ?? i18next.language ?? 'en'
  return {
    t,
    lang,
    dl: makeDocLabels(t),
    w: (k: string, v: Record<string, unknown> = {}) => t(`maternity.doc.${k}`, v),
  }
}

const residence = (b: Birth): string | null => {
  const d = b.motherDoc ?? {}
  return [d.village, d.cell, d.sector, d.district, d.province].filter(Boolean).join(', ') || null
}
const text = (v: unknown): string | null =>
  typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null
const grams = (g: number | null) => (g == null ? null : `${g.toLocaleString('en-US')} g`)
const cm = (v: number | null) => (v == null ? null : `${v} cm`)
const fields = (pairs: [string, string][]): Field[] =>
  pairs.map(([label, value]) => ({ label, value }))

const attendantSigner = (b: Birth, t: TFn, heading: string, clinic: Letterhead) => {
  const by = b.attendant
  return {
    heading,
    name: by?.name ?? null,
    qualification: by
      ? by.specialty?.trim() || t(`staff.roles.${by.role}`, { defaultValue: by.role })
      : null,
    registrationNo: registrationText(by),
    phone: clinic.phone || undefined,
    date: null,
  }
}

/** The medical birth certificate of one baby born alive (A4 portrait), ready to print. */
export function buildBirthCertificateHtml(
  d: BirthDoc & { baby: Baby },
  l: Lang = {},
  opts: Opts = {},
): string {
  const { t, lang, dl, w } = words(l)
  const b = d.birth
  const k = d.baby
  const m = b.motherDoc ?? {}
  const printedAt = opts.printedAt ?? new Date()
  const title = w('cert.title')
  const many = b.babies.length
  const child: Field[] = [
    { label: w('cert.childName'), value: text(k.details.childName), blank: true },
    {
      label: dl.sex,
      value: k.sex !== 'unknown' ? t(`register.sexes.${k.sex}`) : null,
      blank: true,
    },
    { label: w('cert.bornOn'), value: docDate(k.bornAt) },
    { label: w('cert.bornAtTime'), value: docTime(k.bornAt) },
    { label: w('cert.weight'), value: grams(k.weightG), blank: true },
    { label: w('cert.length'), value: cm(k.lengthCm) },
  ]
  const childRight: Field[] = [
    {
      label: w('cert.place'),
      value: [d.clinic.legalName, d.clinic.addressLine].filter(Boolean).join(', '),
    },
    {
      label: w('cert.kind'),
      value: many > 1 ? w('cert.multiple', { n: k.seq, of: many }) : w('cert.single'),
    },
    { label: w('cert.mode'), value: b.mode ? t(`maternity.o.mode.${b.mode}`) : null },
    { label: w('cert.weeks'), value: b.weeks != null ? String(b.weeks) : null },
    { label: w('cert.state'), value: t(`maternity.o.outcome.${k.outcome}`) },
    { label: dl.fileNo, value: k.fileNumber },
  ]
  const mother: Field[] = [
    { label: dl.name, value: b.mother, blank: true },
    {
      label: dl.dateOfBirth,
      value: dobWithAge(b.motherBirthDate, dl, new Date(k.bornAt)) || null,
      blank: true,
    },
    { label: w('cert.idNumber'), value: m.nationalId?.trim() || m.idNumber || null, blank: true },
    { label: w('cert.nationality'), value: text(b.delivery.motherNationality), blank: true },
  ]
  const motherRight: Field[] = [
    { label: w('cert.residence'), value: residence(b), blank: true },
    { label: dl.phone, value: b.motherPhone },
    {
      label: w('cert.marital'),
      value: m.maritalStatus
        ? t(`patientFields.marital.${m.maritalStatus}`, { defaultValue: m.maritalStatus })
        : null,
    },
    { label: w('cert.occupation'), value: m.occupation ?? null },
    { label: dl.fileNo, value: b.fileNumber },
  ]
  const father: Field[] = [
    { label: dl.name, value: text(b.delivery.fatherName), blank: true },
    { label: w('cert.idNumber'), value: text(b.delivery.fatherId), blank: true },
  ]
  const fatherRight: Field[] = [
    { label: w('cert.nationality'), value: text(b.delivery.fatherNationality), blank: true },
    { label: dl.phone, value: text(b.delivery.fatherPhone), blank: true },
  ]
  const declarant: Field[] = [
    { label: dl.name, blank: true },
    { label: w('cert.idNumber'), blank: true },
  ]
  const declarantRight: Field[] = [
    { label: w('cert.relation'), blank: true },
    { label: w('cert.signature'), blank: true },
  ]
  const registry: Field[] = [{ label: w('cert.regNo'), value: k.regNo, blank: true }]
  const registryRight: Field[] = [
    { label: w('cert.regOn'), value: k.regOn ? docDate(k.regOn) : null, blank: true },
  ]

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('cert.number'), k.number],
        [dl.date, docDate(printedAt)],
        [w('birthNo'), b.number],
      ],
    }),
    `<p class="mb-lead">${esc(w('cert.lead'))}</p>`,
    `<h2 class="mb-h">${esc(w('cert.child'))}</h2>`,
    identityHtml(child, childRight),
    `<h2 class="mb-h">${esc(w('mother'))}</h2>`,
    identityHtml(mother, motherRight),
    `<h2 class="mb-h">${esc(w('cert.father'))}</h2>`,
    identityHtml(father, fatherRight),
    `<h2 class="mb-h">${esc(w('cert.declarant'))}</h2>`,
    identityHtml(declarant, declarantRight),
    `<h2 class="mb-h">${esc(w('cert.registry'))}</h2>`,
    identityHtml(registry, registryRight),
    signatureHtml([attendantSigner(b, t, w('cert.by'), d.clinic)], dl, {
      stamp: true,
      clinicName: d.clinic.legalName,
    }),
    `<p class="mb-note">${esc(w('cert.note'))}</p>`,
  ].join('')

  return documentHtml({
    base: {
      page: 'a4',
      title,
      docNo: k.number,
      clinicName: d.clinic.legalName,
      printedBy: d.printedBy ?? null,
      printedAt,
      medical: true,
      identity: {
        name: k.name ?? b.mother,
        fileNo: k.fileNumber ?? b.fileNumber,
        dob: docDate(k.bornAt),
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

/** The birth summary (A4 portrait), ready to print. */
export function buildBirthSummaryHtml(d: BirthDoc, l: Lang = {}, opts: Opts = {}): string {
  const { t, lang, dl, w } = words(l)
  const b = d.birth
  const m = b.motherDoc ?? {}
  const printedAt = opts.printedAt ?? new Date()
  const title = w('summary.title')
  // nothing written = no box at all
  const lines = (form: MatFormId, values: Record<string, unknown>, skip: string[] = []) => {
    const written = matLines(t, form, values, skip)
    return written.length ? identityHtml(fields(written)) : ''
  }
  const mother: Field[] = [
    { label: dl.name, value: b.mother },
    {
      label: dl.dateOfBirth,
      value: dobWithAge(b.motherBirthDate, dl, new Date(b.admittedAt)) || null,
    },
    { label: dl.phone, value: b.motherPhone },
  ]
  const motherRight: Field[] = [
    { label: dl.fileNo, value: b.fileNumber },
    { label: w('cert.residence'), value: residence(b) },
    { label: dl.insurer, value: b.insurer ?? m.insurer ?? null },
  ]
  const birth: Field[] = [
    { label: w('summary.admitted'), value: docDateTime(b.admittedAt) },
    { label: w('summary.born'), value: b.deliveredAt ? docDateTime(b.deliveredAt) : null },
    { label: w('cert.mode'), value: b.mode ? t(`maternity.o.mode.${b.mode}`) : null },
  ]
  const birthRight: Field[] = [
    { label: w('cert.weeks'), value: b.weeks != null ? String(b.weeks) : null },
    { label: w('summary.pregnancy'), value: b.pregnancy?.number ?? null },
    {
      label: w('summary.motherLeft'),
      value: b.motherLeft
        ? `${t(`maternity.o.leftAs.${b.motherLeft}`)}${b.motherLeftAt ? ` · ${docDateTime(b.motherLeftAt)}` : ''}`
        : null,
    },
  ]
  const val = (x: Record<string, unknown>, key: string) => text(x[key]) ?? ''
  const exams = b.exams.length
    ? tableHtml(
        [
          { label: w('summary.time') },
          { label: t('maternity.f.dilation'), num: true },
          { label: t('maternity.f.contractions'), num: true },
          { label: t('maternity.f.fhr'), num: true },
          { label: w('summary.bp') },
          { label: t('maternity.f.pulse'), num: true },
          { label: t('maternity.f.temp'), num: true },
          { label: w('summary.by') },
        ],
        b.exams.map((x) => [
          docDateTime(x.at),
          val(x.details, 'dilation'),
          val(x.details, 'contractions'),
          val(x.details, 'fhr'),
          x.details.bpSys ? `${val(x.details, 'bpSys')}/${val(x.details, 'bpDia')}` : '',
          val(x.details, 'pulse'),
          val(x.details, 'temp'),
          x.by ?? '',
        ]),
      )
    : ''
  const babyName = (id: string | null) => {
    if (!id) return w('mother')
    const k = b.babies.find((x) => x.id === id)
    return k ? w('summary.baby', { n: k.seq }) : ''
  }
  const checkForm = (kind: string, baby: boolean): MatFormId =>
    kind === 'round'
      ? baby
        ? 'roundBaby'
        : 'roundMother'
      : kind === 'leaving'
        ? baby
          ? 'leavingBaby'
          : 'leavingMother'
        : baby
          ? 'visitBaby'
          : 'visitMother'
  const checks = b.checks.length
    ? tableHtml(
        [
          { label: w('summary.time'), width: '26mm' },
          { label: w('summary.who'), width: '20mm' },
          { label: w('summary.what'), width: '26mm' },
          { label: w('summary.found') },
          { label: w('summary.by'), width: '28mm' },
        ],
        b.checks.map((c) => [
          docDateTime(c.at),
          babyName(c.newbornId),
          c.kind === 'visit'
            ? t('maternity.check.visitNo', { n: c.visitNo ?? '' })
            : t(`maternity.check.${c.kind}`),
          matLines(t, checkForm(c.kind, !!c.newbornId), c.details)
            .map(([k, v]) => `${k}: ${v}`)
            .join(' · '),
          c.by ?? '',
        ]),
      )
    : ''
  const babies = b.babies
    .map((k) => {
      const marks = babyMarks(k, b.weeks)
        .map((x) => chipHtml(t(`maternity.marks.${x}`), 'warn'))
        .join(' ')
      const left: Field[] = [
        { label: w('cert.number'), value: k.number },
        { label: w('cert.state'), value: t(`maternity.o.outcome.${k.outcome}`) },
        { label: dl.sex, value: k.sex !== 'unknown' ? t(`register.sexes.${k.sex}`) : null },
        { label: w('cert.bornOn'), value: docDateTime(k.bornAt) },
        { label: w('cert.weight'), value: grams(k.weightG) },
        { label: w('cert.length'), value: cm(k.lengthCm) },
      ]
      const right: Field[] = [
        { label: dl.fileNo, value: k.fileNumber },
        { label: t('maternity.f.headCm'), value: cm(k.headCm) },
        {
          label: w('summary.apgar'),
          value: [k.apgar1, k.apgar5, k.apgar10].some((x) => x != null)
            ? [k.apgar1, k.apgar5, k.apgar10].map((x) => x ?? '–').join(' / ')
            : null,
        },
        {
          label: w('summary.left'),
          value: k.leftAs
            ? `${t(`maternity.o.leftAs.${k.leftAs}`)}${k.leftAt ? ` · ${docDateTime(k.leftAt)}` : ''}`
            : null,
        },
        { label: w('cert.regNo'), value: k.regNo },
      ]
      const forBaby = b.billLines.filter((x) => x.forNewbornId === k.id).map((x) => x.description)
      return [
        `<h2 class="mb-h">${esc(w('summary.baby', { n: k.seq }))}${k.name ? ` · ${esc(k.name)}` : ''} ${marks}</h2>`,
        identityHtml(left, right),
        lines('newborn', k.details),
        forBaby.length ? runInHtml(w('summary.onBill'), forBaby.join(', ')) : '',
      ].join('')
    })
    .join('')

  const body = [
    letterheadHtml(d.clinic, dl),
    titleBlockHtml({
      title,
      meta: [
        [w('birthNo'), b.number],
        [dl.date, docDate(b.deliveredAt ?? b.admittedAt)],
        b.visitReference ? [t('patientTransfer.doc.visit'), b.visitReference] : null,
      ],
      badges: chipHtml(t(`maternity.status.${b.status}`), b.status === 'labour' ? 'info' : 'muted'),
    }),
    identityHtml(mother, motherRight),
    `<h2 class="mb-h">${esc(w('summary.birth'))}</h2>`,
    identityHtml(birth, birthRight),
    lines('delivery', b.delivery, [
      'fatherName',
      'fatherId',
      'fatherPhone',
      'motherNationality',
      'fatherNationality',
    ]),
    `<h2 class="mb-h">${esc(w('summary.admission'))}</h2>`,
    lines('admission', b.admission, ['weeks']),
    exams ? `<h2 class="mb-h">${esc(w('summary.labour'))}</h2>${exams}` : '',
    babies,
    checks ? `<h2 class="mb-h">${esc(w('summary.after'))}</h2>${checks}` : '',
    signatureHtml([attendantSigner(b, t, w('cert.by'), d.clinic)], dl, {
      stamp: true,
      clinicName: d.clinic.legalName,
    }),
  ].join('')

  return documentHtml({
    base: {
      page: 'a4',
      title,
      docNo: b.number,
      clinicName: d.clinic.legalName,
      printedBy: d.printedBy ?? null,
      printedAt,
      medical: true,
      identity: { name: b.mother, fileNo: b.fileNumber, dob: docDate(b.motherBirthDate) || null },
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
