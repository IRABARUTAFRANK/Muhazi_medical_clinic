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
      'External transfer form',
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
      'Temperature',
      '38.6 °C',
      'White cells 16.2',
      'Normal saline 500 mL',
      'Needs watching',
      'Penicillin',
      'RSSB',
      'Referring health care provider',
      'Dr. Mukamana Béatrice',
      '2017/0458',
      'Referring facility',
      'Muhazi Medical Clinic',
      'Significant findings',
      'Referral feedback',
      'Counter-referral',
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
      'Laboratory and other tests',
      'Procedures and treatments',
      'Condition on leaving',
      'Significant findings',
      'Ambulance called at',
      // the paper was not given the patient's details: it says nothing of them
      'Weight (kg)',
      'Health insurance',
    ])
      expect(html, gone).not.toContain(gone)
    // 0280: the caregiver and the address are named, with a dash where nothing is known
    expect(html).toMatch(/Caregiver<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Village<\/span><span class="v">–<\/span>/)
    expect(html).toContain('Reason for the transfer')
    expect(html).toContain('Habimana Eric')
    expect(html).not.toContain('Penicillin')
  })

  it('is written in French and Kinyarwanda too, on an A4 sheet in the documents’ typeface', () => {
    expect(bodyOf(build('fr'))).toContain('Fiche de transfert externe')
    expect(bodyOf(build('fr'))).toContain('Contre-référence')
    expect(bodyOf(build('fr'))).toContain('Urgence vitale')
    expect(bodyOf(build('rw'))).toContain('Ifishi yo kohereza umurwayi ahandi')
    expect(bodyOf(build('rw'))).toContain('Imbangukiragutabara')
    const html = build()
    expect(html).toContain('class="page-a4"')
    expect(html).toContain('data-print-kind="medicalReport"')
    expect(html).toMatch(/--font:\s*"DM Sans"/)
  })
})

describe('the note follows the Ministry’s External Transfer Form (0258)', () => {
  const full: Transfer = {
    ...transfer,
    urgency: 'follow_up',
    arrivedAt: '2026-12-08T06:10:00Z',
    fromUnit: 'General medicine',
    contactPhone: '0788 410 220',
    calledAt: '10:05',
    ambulanceAt: '10:08',
    departedAt: '10:40',
    caregiver: 'Mukandori Vestine',
    caregiverPhone: '0788 512 009',
    disability: 'Hard of hearing',
    byPhone: '0788 300 114',
    address: { district: 'Gatsibo', sector: 'Kiramuruzi', cell: null, village: 'Gakoni' },
  }

  it('prints every part the form asks, in the patient’s and the transfer’s blocks', () => {
    const html = bodyOf(build('en', full))
    for (const said of [
      'Follow-up',
      'Referring service',
      'General medicine',
      'Arrival at the clinic',
      'Date and time of transfer',
      'Their telephone',
      '0788 410 220',
      'Time of the call',
      '10:05',
      'Ambulance called at',
      '10:08',
      'Departure at',
      '10:40',
      'Mukandori Vestine',
      '0788 512 009',
      'District',
      'Gatsibo',
      'Kiramuruzi',
      'Gakoni',
      'Hard of hearing',
      '0788 300 114',
    ])
      expect(html, said).toContain(said)
  })

  it('leaves the receiving facility its two parts to fill in: the five outcomes as circles', () => {
    const html = bodyOf(build('en', full))
    for (const said of [
      'Admitted or seen on',
      'Date of discharge',
      'Final diagnosis',
      'Treatment at the receiving facility',
      'Stabilised or cured',
      'To be followed up',
      'Referred to a higher level',
      'Left without leave',
      'Died',
      'Recommendations (follow-up care)',
      'Refer back to (facility)',
      'Contact person',
      'Signature and stamp',
    ])
      expect(html, said).toContain(said)
    expect(html.match(/class="o"/g)).toHaveLength(5)
    expect(html).not.toContain('Typed in from the paper received')
  })

  it('prints the answer once the clinic has typed it in, instead of the blanks', () => {
    const html = bodyOf(
      build('en', {
        ...full,
        answered: true,
        feedback: {
          seenOn: '2026-12-08',
          dischargedOn: '2026-12-11',
          diagnosis: 'Appendicitis, operated',
          treatment: 'Appendicectomy <open>',
          outcome: 'cured',
          recommendations: 'Stitches out on day 10',
          referBackTo: 'Muhazi Medical Clinic',
          contact: 'Dr. Mukamana',
          provider: 'Dr. Rugamba Jean',
          qualification: 'Surgeon',
          recordedAt: '2026-12-12T09:00:00Z',
          recordedBy: 'Dr. Mukamana Béatrice',
        },
      }),
    )
    for (const said of [
      'Appendicitis, operated',
      'Appendicectomy &lt;open&gt;',
      'Stabilised or cured',
      'Stitches out on day 10',
      'Dr. Rugamba Jean · Surgeon',
      'Typed in from the paper received',
    ])
      expect(html, said).toContain(said)
    expect(html).not.toContain('class="o"')
    expect(html).not.toContain('To be followed up')
  })
})

describe('the paper in order (0271 + 0272)', () => {
  it('names the service that refers as the clinic names its services; older words stay', () => {
    expect(bodyOf(build('en', { ...transfer, fromUnit: 'dental' }))).toContain('Dental')
    expect(bodyOf(build('fr', { ...transfer, fromUnit: 'physio' }))).toContain('Kinésithérapie')
    expect(bodyOf(build('en', { ...transfer, fromUnit: 'Maternity ward' }))).toContain(
      'Maternity ward',
    )
  })

  it('says the ambulance time only for a patient who goes by ambulance, and which other transport', () => {
    const own = bodyOf(
      build('en', { ...transfer, transport: 'own', ambulanceAt: '10:08', departedAt: '10:40' }),
    )
    expect(own).toContain('Own means')
    expect(own).not.toContain('Ambulance called at')
    expect(own).toContain('Departure at')
    const other = bodyOf(
      build('en', { ...transfer, transport: 'other', transportNote: 'Motorcycle taxi' }),
    )
    expect(other).toContain('Other: Motorcycle taxi')
  })

  it('sets what was typed line by line: treatments numbered, a test told from its result, the vital signs as a table', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        vitals: 'Height: 174 cm · Temperature: 37 °C · Pulse: 72 bpm',
        tests: 'FULL BLOOD COUNT: All values within normal limits.\nBLOOD CULTURE: result awaited',
        treatment: 'Paracetamol 500 mg 2 tablet PO\nMalaria burning\nHeadache and fever pills',
        findings: 'Complains of headache\nFever since <two> days',
      }),
    )
    expect(html).toContain(
      '<ol><li>Paracetamol 500 mg 2 tablet PO</li><li>Malaria burning</li><li>Headache and fever pills</li></ol>',
    )
    expect(html).toContain('<li><b>FULL BLOOD COUNT:</b> All values within normal limits.</li>')
    expect(html).toContain('<li><b>BLOOD CULTURE:</b> result awaited</li>')
    expect(html).toContain('<span><i>Height</i><b>174 cm</b></span>')
    expect(html).toContain('<span><i>Pulse</i><b>72 bpm</b></span>')
    expect(html).toContain(
      '<ul><li>Complains of headache</li><li>Fever since &lt;two&gt; days</li></ul>',
    )
  })

  it('sets the patient in order: the address in its four parts, the cover with its number', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        caregiver: 'Uwimana Annualite',
        caregiverPhone: '0786 363 623',
        address: { district: 'Gasabo', sector: 'Gasenyi', cell: 'Kayonza', village: 'Gasogororo' },
      }),
    )
    const at = (said: string) => html.indexOf(said)
    for (const said of ['Sector', 'Cell', 'Village', 'Gasogororo', 'Health insurance', '12345'])
      expect(at(said), said).toBeGreaterThan(-1)
    // name, then the address, then the caregiver with their telephone, then the cover
    expect(at('Habimana Eric')).toBeLessThan(at('Gasabo'))
    expect(at('Gasabo')).toBeLessThan(at('Uwimana Annualite'))
    expect(at('Uwimana Annualite')).toBeLessThan(at('0786 363 623'))
    expect(at('0786 363 623')).toBeLessThan(at('Health insurance'))
    // a patient the record knows to have no cover
    expect(
      bodyOf(build('en', { ...transfer, patientDoc: { ...transfer.patientDoc, insurer: null } })),
    ).toMatch(/Health insurance<\/span><span class="v">None</)
  })
})

describe('the paper to fill in by hand (0273)', () => {
  const empty: Transfer = {
    id: '',
    number: '',
    encounterId: 'e1',
    patientId: 'p1',
    patient: '',
    fileNumber: '',
    visitReference: null,
    at: '',
    facility: '',
    department: null,
    urgency: 'routine',
    transport: null,
    escort: null,
    contact: null,
    bill: 'pay',
    due: 0,
    by: null,
    correctedAt: null,
    correctedBy: null,
    full: true,
    patientDoc: null,
  }
  const paper = (x: Transfer, more: { kindChosen?: boolean } = {}, lang = 'en') =>
    bodyOf(
      buildTransferHtml(
        { transfer: x, clinic, printedBy: 'Dr. Mukamana Béatrice', blank: true, ...more },
        { t: words[lang], lang },
        { autoPrint: false, printedAt: new Date('2026-12-08T09:00:00Z') },
      ),
    )

  it('prints every part of the Ministry’s form with lines to write on and circles to tick', () => {
    const html = paper(empty)
    for (const said of [
      'External transfer form',
      'Patient',
      'District',
      'Sector',
      'Cell',
      'Village',
      'Caregiver',
      'Health insurance',
      'CBHI (mutuelle)',
      'RSSB',
      'MMI',
      'Referring facility',
      'Muhazi Medical Clinic',
      'Referring service',
      'Arrival at the clinic',
      'Date and time of transfer',
      'Receiving facility',
      'Receiving service',
      'Time of the call',
      'Staff contacted',
      'Type of transfer',
      'Not an emergency',
      'Follow-up',
      'Own means',
      'Ambulance called at',
      'Departure at',
      'Accompanied by',
      'Reason for the transfer',
      'Clinical presentation',
      'Disability',
      'SpO₂',
      'Blood pressure',
      'MUAC',
      'Laboratory and other tests',
      'Diagnosis',
      'Procedures and treatments',
      'Needs watching',
      'Referring health care provider',
      'Referral feedback',
      'Counter-referral',
    ])
      expect(html, said).toContain(said)
    expect(html).not.toContain('class="chip')
    // the sheet itself (the print window's script follows it)
    const sheet = html.slice(html.indexOf('lh-name'), html.indexOf('<script'))
    expect(sheet.length).toBeGreaterThan(2000)
    expect(sheet).not.toMatch(/undefined|null|NaN|Invalid/)
    expect((html.match(/class="tf-rule"/g) ?? []).length).toBeGreaterThan(20)
    // the eight vital signs the form names, each with its space
    expect(
      (html.match(/<span class="w"><i>[^<]+<\/i><span class="tf-fill"><\/span><\/span>/g) ?? [])
        .length,
    ).toBe(8)
  })

  it('carries what was chosen already printed, the rest to write', () => {
    const html = paper(
      {
        ...empty,
        patient: 'Girinka Makurata',
        fileNumber: 'MMC-000019',
        at: '2026-12-11T08:00:00Z',
        fromUnit: 'consultation',
        facility: 'Gahini District Hospital',
        urgency: 'emergency',
        transport: 'own',
        by: {
          id: 'u1',
          name: 'Dr. Valens',
          role: 'doctor',
          specialty: null,
          registrationNo: null,
          registrationBody: null,
        },
        patientDoc: { birthDate: '1995-01-02', sex: 'female' },
      },
      { kindChosen: true },
    )
    for (const said of [
      'Girinka Makurata',
      'MMC-000019',
      'Consultation',
      'Gahini District Hospital',
      'Own means',
      'Dr. Valens',
      'Female',
    ])
      expect(html, said).toContain(said)
    // the type chosen is said, not offered; a patient who goes by their own means: no ambulance
    expect(html).toContain('class="chip alert"')
    expect(html).not.toContain('Not an emergency')
    expect(html).not.toContain('Ambulance called at')
    expect(html).toContain('Clinical presentation')
  })

  it('prints every part of the newborn and the pregnancy forms, in three languages', () => {
    const baby = paper({ ...empty, form: 'neonatal', extra: { gaWeeks: 34 } })
    for (const said of ['Neonatal transfer form', '34 weeks', 'Low-flow oxygen', 'CPAP'])
      expect(baby, said).toContain(said)
    expect((baby.match(/class="tf-o sq"/g) ?? []).length).toBeGreaterThan(10)
    const mother = paper({ ...empty, form: 'maternity' })
    expect(mother).toContain('ANC, delivery and PNC external transfer form')
    expect((mother.match(/class="runin tf-bl/g) ?? []).length).toBeGreaterThan(40)
    expect(paper(empty, {}, 'fr')).toContain('Qui reçoit')
    expect(paper(empty, {}, 'rw')).toContain('Ubwishingizi bw’ubuzima')
    expect(paper({ ...empty, form: 'neonatal' }, {}, 'rw')).not.toMatch(
      /transferForm\.|patientTransfer\./,
    )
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

describe('0280 · a detail of the patient that is not there', () => {
  it('prints a dash for what was typed only to fill a box, and for what is empty', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        caregiver: 'XXxxxxx',
        caregiverPhone: '0788000002',
        address: { district: 'Gatsibo', sector: 'Kiramuruzi', cell: '?', village: null },
        patientDoc: { ...transfer.patientDoc, phone: 'xxx', weightKg: null },
      }),
    )
    expect(html).not.toContain('XXxxxxx')
    // a telephone with no name beside it is not printed as the caregiver's
    expect(html).not.toContain('0788000002')
    expect(html).toMatch(/Caregiver<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Caregiver’s telephone<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Phone<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Weight \(kg\)<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Cell<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Sector<\/span><span class="v">Kiramuruzi<\/span>/)
  })
})
