import i18next from 'i18next'
import { resources } from '@mmc/shared/i18n'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import type { Transfer } from './api/transfers'
import { documentHtml, makeDocLabels, type Letterhead, type TFn } from './doc-style'
import { TIERS, TIERS_CLASSIC } from './paper'
import {
  DEFAULT_PRINT_FONTS,
  currentPrintFonts,
  readPrintFonts,
  setPrintFonts,
} from './print-fonts'
import { buildTransferHtml } from './transfer-doc'

const words: Record<string, TFn> = {}
beforeAll(async () => {
  for (const lng of ['en', 'fr', 'rw']) {
    const i = i18next.createInstance()
    await i.init({ lng, resources, interpolation: { escapeValue: false } })
    words[lng] = (key, vars) => i.t(key, vars ?? {}) as string
  }
})
afterEach(() => setPrintFonts(null))

const clinic: Letterhead = {
  legalName: 'Muhazi Medical Clinic',
  addressLine: 'Kiramuruzi, Gatsibo District',
  phone: '+250 788 000 000',
  email: null,
  tin: null,
  mohLicence: null,
  fdaLicence: null,
  poBox: null,
  logoUrl: '',
  openingHours: null,
}
const transfer: Transfer = {
  id: 't1',
  number: 'TRF-2026-000007',
  encounterId: 'e1',
  patientId: 'p1',
  patient: 'Habimana Eric',
  fileNumber: 'MMC-000131',
  visitReference: 'V-2026-000412',
  at: '2026-12-08T08:30:00Z',
  facility: 'Rwamagana Provincial Hospital',
  department: 'Surgery',
  urgency: 'emergency',
  transport: 'ambulance',
  escort: 'Nurse Uwase',
  contact: 'Dr. Nshimiyimana',
  bill: 'owe',
  due: 12500,
  by: {
    id: 'u-doc',
    name: 'Dr. Mukamana Béatrice',
    role: 'doctor',
    specialty: 'General practitioner',
    registrationNo: '2017/0458',
    registrationBody: 'RMDC',
  },
  correctedAt: null,
  correctedBy: null,
  full: true,
  reason: 'Suspected appendicitis:\nneeds surgery <now>',
  diagnosis: 'Acute abdomen',
  findings: 'Guarding in the right iliac fossa',
  vitals: 'Temperature: 38.6 °C',
  tests: 'White cells 16.2',
  treatment: 'Normal saline 500 mL',
  condition: 'watch',
  patientDoc: {
    birthDate: '1990-03-14',
    sex: 'male',
    phone: '0788 111 222',
    allergies: 'Penicillin',
    allergiesNone: false,
    insurer: 'RSSB',
    memberNo: '12345',
    weightKg: 71.5,
  },
}
const build = (lang = 'en', x: Transfer = transfer) =>
  buildTransferHtml(
    { transfer: x, clinic, printedBy: 'Dr. Mukamana Béatrice' },
    { t: words[lang], lang },
    { autoPrint: false, printedAt: new Date('2026-12-08T09:00:00Z') },
  )
const bodyOf = (html: string) => html.slice(html.indexOf('<body'))

describe('the patient transfer note (0255)', () => {
  it('says who goes where, why, how, and who decided: an official paper to sign', () => {
    const html = bodyOf(build())
    for (const said of [
      'Patient transfer note',
      'TRF-2026-000007',
      'V-2026-000412',
      'Habimana Eric',
      'MMC-000131',
      'Rwamagana Provincial Hospital',
      'Surgery',
      'Emergency',
      'Ambulance',
      'Nurse Uwase',
      'Dr. Nshimiyimana',
      'Acute abdomen',
      'Guarding in the right iliac fossa',
      'Temperature: 38.6 °C',
      'White cells 16.2',
      'Normal saline 500 mL',
      'Needs watching',
      'Penicillin',
      'RSSB',
      'Transferred by',
      'Dr. Mukamana Béatrice',
      '2017/0458',
      'Answer of the receiving facility',
      'Received by',
    ])
      expect(html, said).toContain(said)
    // what was typed is shown as typed, never run as markup; a line break stays a line break
    expect(html).toContain('Suspected appendicitis:<br>needs surgery &lt;now&gt;')
    // what is owed is the clinic's matter, not the receiving facility's
    expect(html).not.toMatch(/12[\s,.]?500/)
  })

  it('leaves out what was not written, and stands without the patient’s details', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        department: null,
        escort: null,
        contact: null,
        transport: null,
        diagnosis: null,
        findings: null,
        vitals: null,
        tests: null,
        treatment: null,
        condition: null,
        patientDoc: null,
      }),
    )
    for (const gone of [
      'Diagnosis',
      'Vital signs',
      'Tests and results',
      'Treatment given',
      'Condition on leaving',
    ])
      expect(html, gone).not.toContain(gone)
    expect(html).toContain('Reason for the transfer')
    expect(html).toContain('Habimana Eric')
    expect(html).not.toContain('Penicillin')
  })

  it('is written in French and Kinyarwanda too, on an A4 sheet in the documents’ typeface', () => {
    expect(bodyOf(build('fr'))).toContain('Note de transfert du patient')
    expect(bodyOf(build('fr'))).toContain('Urgence vitale')
    expect(bodyOf(build('rw'))).toContain('Urupapuro rwo kohereza umurwayi ahandi')
    expect(bodyOf(build('rw'))).toContain('Imbangukiragutabara')
    const html = build()
    expect(html).toContain('class="page-a4"')
    expect(html).toContain('data-print-kind="medicalReport"')
    expect(html).toMatch(/--font:\s*"DM Sans"/)
  })
})

describe('the typeface of the printed papers (0253)', () => {
  let dl: ReturnType<typeof makeDocLabels>
  beforeAll(() => {
    dl = makeDocLabels(words.en!)
  })
  const doc = (page: 'a4' | 'receipt' | 'label') =>
    documentHtml({
      base: { page, title: 'T', clinicName: 'Clinic', labels: dl, printedAt: new Date(0) },
      body: '<p>x</p>',
      autoPrint: false,
    })
  const fontOf = (html: string) => /--font:\s*"?([^",;]+)/.exec(html)?.[1]

  it('documents in DM Sans, receipts and medicine labels in their own Source Sans 3', () => {
    expect(DEFAULT_PRINT_FONTS).toEqual({ documents: 'dm-sans', receipts: 'source-sans' })
    expect(fontOf(doc('a4'))).toBe('DM Sans')
    expect(fontOf(doc('receipt'))).toBe('Source Sans 3')
    expect(fontOf(doc('label'))).toBe('Source Sans 3')
    // each with the type sizes drawn for it: the receipt keeps the sizes it always had
    expect(doc('a4')).toContain(`"body":${TIERS.a4.body}`)
    expect(doc('receipt')).toContain(`"body":${TIERS_CLASSIC.r80.body}`)
    expect(TIERS_CLASSIC.r80.body).toBeGreaterThan(TIERS.r80.body)
  })

  it('follows the clinic’s choice, each kind apart', () => {
    setPrintFonts({ documents: 'times', receipts: 'arial' })
    expect(currentPrintFonts()).toEqual({ documents: 'times', receipts: 'arial' })
    expect(fontOf(doc('a4'))).toBe('Times New Roman')
    expect(fontOf(doc('receipt'))).toBe('Arial')
    // a typeface of the computer brings no font file with it
    expect(doc('a4')).not.toContain('@font-face')
    setPrintFonts({ documents: 'source-sans', receipts: 'dm-sans' })
    expect(fontOf(doc('a4'))).toBe('Source Sans 3')
    expect(fontOf(doc('label'))).toBe('DM Sans')
  })

  it('an unknown or missing choice falls back to the usual typeface', () => {
    expect(readPrintFonts(null)).toEqual(DEFAULT_PRINT_FONTS)
    expect(readPrintFonts('times')).toEqual(DEFAULT_PRINT_FONTS)
    expect(readPrintFonts({ documents: 'comic', receipts: 'times' })).toEqual({
      documents: 'dm-sans',
      receipts: 'times',
    })
    setPrintFonts({ documents: 'nope' })
    expect(currentPrintFonts()).toEqual(DEFAULT_PRINT_FONTS)
  })
})
