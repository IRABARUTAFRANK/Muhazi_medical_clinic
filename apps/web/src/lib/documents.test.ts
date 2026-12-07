import i18next from 'i18next'
import { resources } from '@mmc/shared/i18n'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  chipHtml,
  documentHtml,
  footerLines,
  keyFiguresHtml,
  letterheadHtml,
  makeDocLabels,
  printBase,
  tableHtml,
  titleBlockHtml,
  type DocLabels,
  type Letterhead,
  type TFn,
} from './doc-style'
import { buildMedicalReportHtml, type MedicalReportLabels } from './medical-report'
import { buildPrescriptionHtml, type RxDoc } from './prescription-doc'
import { buildReceiptHtml, receiptSums, receiptText, type ReceiptDoc } from './receipt-doc'
import { buildWorkbook, reportHtml, type Report } from './report'

/** The app's English wording, through a separate i18next instance (no React). */
let t: TFn
let dl: DocLabels
beforeAll(async () => {
  const i = i18next.createInstance()
  await i.init({ lng: 'en', resources, interpolation: { escapeValue: false } })
  t = (key, vars) => i.t(key, vars ?? {}) as string
  dl = makeDocLabels(t)
})

const lh: Letterhead = {
  legalName: 'Muhazi Medical Clinic Ltd',
  addressLine: 'Kiramuruzi, Gatsibo District, Eastern Province, Rwanda',
  phone: '+250 788 300 400',
  email: 'info@example.rw',
  tin: '108765432',
  mohLicence: 'MOH/PC/0123',
  fdaLicence: null,
  poBox: null,
  logoUrl: 'http://localhost/logo.jpg',
  openingHours: null,
}
const fonts = { latin: 'http://localhost/a.woff2', latinExt: 'http://localhost/b.woff2' }
const at = new Date('2026-10-24T12:35:00Z')

describe('document standard v2', () => {
  it('prints the footer on every page: clinic, number, page x of y, printed by', () => {
    const html = documentHtml({
      base: {
        page: 'a4',
        title: 'Medical report',
        docNo: 'MR-V-1',
        clinicName: lh.legalName,
        printedBy: 'Dr. A',
        printedAt: at,
        labels: dl,
        fonts,
      },
      body: '<p>x</p>',
      autoPrint: false,
    })
    expect(html).toContain('@bottom-left')
    expect(html).toMatch(
      /@bottom-right \{ content: "Page " counter\(page\) " of " counter\(pages\)/,
    )
    expect(html).toContain('"Muhazi Medical Clinic Ltd  ·  MR-V-1"')
    expect(html).toContain('Printed 24/10/2026 14:35 by Dr. A')
    // the fallback for browsers without page margin boxes carries the same lines
    expect(html).toMatch(/class="printed-fallback">Muhazi Medical Clinic Ltd {2}· {2}MR-V-1/)
    expect(html).toContain('print-color-adjust: exact')
  })

  it('adds the confidentiality note to a medical footer, none on thermal pages', () => {
    const [line] = footerLines({ clinicName: 'C', docNo: 'N', medical: true, labels: dl })
    expect(line).toBe(`C  ·  N  ·  ${dl.confidential}`)
    const receipt = documentHtml({
      base: { page: 'receipt', title: 'R', clinicName: 'C', labels: dl, fonts },
      body: '',
      autoPrint: false,
    })
    expect(receipt).not.toContain('@bottom-left')
    expect(receipt).not.toContain('printed-fallback">')
  })

  // 0203: on the A5 prescription the address ran under "Email" on the right: it is a sentence
  // that wraps, beside label-value pairs that stay whole
  it('lets the letterhead address wrap instead of running under the contacts', () => {
    const head = letterheadHtml(lh, dl)
    expect(head).toContain(
      '<span class="lh-addr">Kiramuruzi, Gatsibo District, Eastern Province, Rwanda</span>',
    )
    const html = buildPrescriptionHtml(rx(), { t, lang: 'en' }, { autoPrint: false, fonts })
    expect(html).toContain(
      '.lh-line.pairs > span.lh-addr { display: inline; white-space: normal; }',
    )
    expect(html).toContain('.lh-main { min-width: 0;')
  })

  it('lays the title meta out as a label | value box and leaves empty values out', () => {
    const html = titleBlockHtml({
      title: 'T',
      meta: [
        ['No.', 'X-1'],
        ['Empty', null],
      ],
      badges: chipHtml('Paid', 'ok'),
    })
    expect(html).toContain('<dl class="tb-meta"><dt>No.</dt><dd>X-1</dd></dl>')
    expect(html).not.toContain('Empty')
    expect(html).toContain('<span class="chip ok">Paid</span>')
  })

  it('draws key figures as plain tiles, all alike, in rows of 3 beyond 4 tiles', () => {
    const html = keyFiguresHtml(['a', 'b', 'c', 'd', 'e'].map((label) => ({ label, value: '1' })))
    expect(html).toContain('--kf-cols:3')
    expect(html.match(/class="tile /g)).toHaveLength(5)
    expect(html).toContain('class="tile teal"')
    expect(html).toContain('class="tile navy"')
    // 0252: the name colours nothing, every tile is the same pale box
    const css = printBase()
    expect(css).not.toMatch(/\.kf \.tile\.(teal|navy|mint|amber|violet|coral)/)
    expect(css).not.toContain('--tile-ink')
  })

  it('escapes chip text and right-aligns numbers with an emphasised total', () => {
    expect(chipHtml('<b>', 'alert')).toBe('<span class="chip alert">&lt;b&gt;</span>')
    const html = tableHtml([{ label: 'Item' }, { label: 'Amount', money: true }], [['x', 1200]], {
      totals: [{ cells: ['Total', 1200], grand: true }],
    })
    expect(html).toContain('<td class="num">1,200</td>')
    expect(html).toContain('<tr class="total grand">')
  })
})

const rx = (over: Partial<RxDoc> = {}): RxDoc => ({
  number: 'RX-2026-000321',
  date: new Date('2026-10-24T09:30:00Z'),
  clinic: lh,
  patient: { name: 'Uwimana Josiane', fileNumber: 'MMC-1', birthDate: '1995-03-14', sex: 'female' },
  diagnosis: { text: 'Malaria', icd10: 'B50.9' },
  medicines: [
    {
      name: 'Amoxicillin 500 mg capsule',
      quantity: 15,
      dose: '1 capsule',
      route: 'oral',
      frequency: 'TDS',
      days: 5,
      instructions: null,
    },
  ],
  givenHere: [
    {
      name: 'Paracetamol 500 mg tablet',
      quantity: 2,
      dose: '2 tablets',
      route: 'oral',
      frequency: 'STAT',
      days: null,
      instructions: null,
    },
  ],
  prescriber: { name: 'Dr. B', title: 'Medical doctor', registrationNo: 'RMDC/1' },
  printedBy: 'Dr. B',
  ...over,
})

describe('prescription', () => {
  // 0155: a sheet written by hand: numbered empty lines, ruled blanks for what is not known
  it('blank sheet: numbered empty lines and ruled blanks for the patient', () => {
    const html = buildPrescriptionHtml(
      rx({
        medicines: [],
        givenHere: [],
        blankRows: 6,
        patient: {
          name: '',
          fileNumber: '',
          ageSex: null,
          birthDate: null,
          sex: null,
          weight: null,
        },
      }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html.match(/class="rx-blank/g)?.length).toBe(6)
    expect(html).toContain(
      '<div class="k">Name:</div><div class="v"><span class="blank"></span></div>',
    )
    expect(html).toContain('Total items')
    expect(html).not.toContain('Paracetamol')
  })

  // 0197: printed from the report centre by someone who does not prescribe (the manager, for the
  // doctors): the prescriber's name and registration are ruled blanks to write
  it('blank sheet with no prescriber: ruled blanks for the name and the registration', () => {
    const html = buildPrescriptionHtml(
      rx({
        medicines: [],
        givenHere: [],
        blankRows: 8,
        diagnosis: null,
        patient: { name: '', fileNumber: '' },
        prescriber: { name: '', title: '', registrationNo: null },
        // 0204: asked for at printing
        showRegistration: true,
      }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html.match(/class="rx-blank/g)?.length).toBe(8)
    expect(html).toContain('Prescribed by:</span> <span class="rx-line who"></span>')
    expect(html).toContain('<span class="rx-line reg"></span>')
    expect(html).toContain('Muhazi Medical Clinic Ltd')
  })

  // 0216: parts printed filled in, the others left as a line to write with a pen
  it('a sheet with the patient printed, the date and the diagnosis left to write', () => {
    const html = buildPrescriptionHtml(
      rx({
        medicines: [],
        givenHere: [],
        blankRows: 4,
        diagnosis: null,
        leaveBlank: { date: true, diagnosis: true },
      }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).toContain('Uwimana Josiane')
    expect(html).toContain('<dt>Date</dt><dd>____ / ____ / ________</dd>')
    expect(html).not.toContain('<dd>24/10/2026</dd>')
    expect(html).toContain('<span class="rx-line dx"></span>')
    expect(html.match(/class="rx-blank/g)?.length).toBe(4)
  })

  it('the patient left to write on a sheet that prints the diagnosis and the date', () => {
    const html = buildPrescriptionHtml(
      rx({
        medicines: [],
        givenHere: [],
        blankRows: 3,
        patient: { name: '', fileNumber: '', birthDate: null, sex: null },
      }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).toContain(
      '<div class="k">Name:</div><div class="v"><span class="blank"></span></div>',
    )
    expect(html).toContain('Malaria')
    expect(html).toContain('<dt>Date</dt><dd>24/10/2026</dd>')
    expect(html).not.toContain('rx-line dx')
  })

  it('medicines typed, then empty lines numbered on from them', () => {
    const html = buildPrescriptionHtml(
      rx({ givenHere: [], blankRows: 2, outside: true }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).toMatch(/Amoxicillin 500(\s|&nbsp;|\u00a0)mg capsule/)
    expect(html.match(/class="rx-blank/g)?.length).toBe(2)
    expect(html).toContain('<li class="rx-blank"><div class="rx-l1"><span class="rx-n">2</span>')
    expect(html).toContain('<span class="rx-n">3</span>')
    // the total is left to write: more medicines are added with a pen
    expect(html).toContain('________')
  })

  // 0215: the route by its abbreviation, also for a route saved before ("oral")
  it('the route is printed as its abbreviation', () => {
    const html = buildPrescriptionHtml(
      rx({ givenHere: [] }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).toMatch(/Take 1(\s|&nbsp;|\u00a0)capsule PO/)
    expect(html).not.toMatch(/by mouth/i)
  })

  // 0197: a diagnosis is its words: an old code is never printed
  it('never prints a disease code beside the diagnosis', () => {
    const html = buildPrescriptionHtml(
      rx(),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).not.toMatch(/ICD|B50\.9/)
  })

  // 0204 (Frank): no validity, only the date of issue; the registration no. only when asked for
  it('prints the date of issue (no validity), the quantity in words and never a medicine given here', () => {
    const html = buildPrescriptionHtml(
      rx(),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).toContain('<dt>Date</dt><dd>24/10/2026</dd>')
    expect(html).not.toContain('Valid until')
    expect(html).not.toContain('Valid for 7 days')
    expect(html).not.toContain('Registration no.')
    expect(
      buildPrescriptionHtml(
        rx({ showRegistration: true }),
        { t, lang: 'en' },
        { autoPrint: false, printedAt: at, fonts },
      ),
    ).toContain('Registration no.:</span> RMDC/1')
    expect(html).toContain('(fifteen)')
    expect(html).not.toContain('Paracetamol')
    expect(html).toContain('"Muhazi Medical Clinic Ltd  ·  RX-2026-000321"')
  })

  it('outside version: only the outside lines, its own title and note', () => {
    const html = buildPrescriptionHtml(
      rx({
        outside: true,
        medicines: [
          {
            name: 'Ceftriaxone 1 g injection',
            quantity: 5,
            dose: '1 g',
            route: 'IV',
            frequency: 'OD',
            days: 5,
            instructions: null,
          },
        ],
        givenHere: [],
      }),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).toContain(t('rxDoc.outsideTitle'))
    expect(html).toContain(t('rxDoc.outsideNote'))
    expect(html).toContain('Ceftriaxone')
    expect(html).not.toContain('Amoxicillin')
    expect(html).not.toContain('Paracetamol')
    expect(html.match(/<span class="rx-n">/g)).toHaveLength(1)
  })

  it('0130: no allergy section on the prescription', () => {
    const html = buildPrescriptionHtml(
      rx(),
      { t, lang: 'en' },
      { autoPrint: false, printedAt: at, fonts },
    )
    expect(html).not.toContain('class="allergy-line"')
    expect(html).not.toContain('class="allergy-box"')
  })
})

const receipt = (over: Partial<ReceiptDoc> = {}): ReceiptDoc => ({
  receiptNo: 'RCT-1',
  invoiceNo: 'INV-1',
  visitNo: 'V-2026-1',
  at,
  clinic: { name: lh.legalName, address: '', contacts: '', ...lh },
  patient: { name: 'P', fileNumber: 'F-1', insurer: 'RSSB', memberNo: 'M-1' },
  lines: [
    { description: 'Consultation', quantity: 1, unitPrice: 14100, fullAmount: 14100, amount: 1410 },
  ],
  total: 1410,
  subtotal: 14100,
  insurer: { name: 'RSSB', amount: 12690, pct: 90 },
  payment: { method: 'momo', amount: 1000, reference: 'MP1' },
  paid: 1000,
  balance: 410,
  cashier: 'C',
  ...over,
})

describe('receipt', () => {
  it('splits the bill: insurer share + patient share = subtotal', () => {
    const s = receiptSums(receipt())
    expect(s.insurer + s.patient).toBe(s.subtotal)
    expect(s.insurerPct).toBe(90)
    expect(s.patientPct).toBe(10)
    expect(s.totalDue).toBe(1410)
    // the percentage is worked out when the caller does not give it
    expect(receiptSums(receipt({ insurer: { name: 'X', amount: 11280 } })).insurerPct).toBe(80)
    // no insurer: the patient pays everything
    const cash = receiptSums({ total: 5000, insurer: null })
    expect(cash).toMatchObject({ subtotal: 5000, insurer: 0, patient: 5000, totalDue: 5000 })
  })

  it('prints the visit no., method, reference, balance and a PART PAID chip', () => {
    const html = buildReceiptHtml(receipt(), receiptText(t), dl, {
      autoPrint: false,
      printedAt: at,
    })
    expect(html).toContain('V-2026-1')
    expect(html).toContain('MP1')
    expect(html).toContain('RWF 410')
    expect(html).toContain('<span class="chip warn">PART PAID</span>')
    const paid = buildReceiptHtml(receipt({ paid: 1410, balance: 0 }), receiptText(t), dl, {
      autoPrint: false,
    })
    expect(paid).toContain(`<span class="chip ok">${t('receipt.settled')}</span>`)
  })
})

describe('result report', () => {
  const labels = {
    conclusion: 'Conclusion',
    title: 'Medical report',
    titleHistory: 'History',
  } as MedicalReportLabels
  it('flags results with a chip and the word, and says who validated', () => {
    const html = buildMedicalReportHtml(
      {
        kind: 'visit',
        title: 'Laboratory result report',
        clinic: { name: lh.legalName, address: '', contacts: '', ...lh },
        patient: { name: 'P', fileNumber: 'F-1', ageSex: '' },
        visits: [
          {
            date: '24/10/2026',
            vitals: [],
            notes: [],
            diagnoses: [],
            treatments: [],
            medicines: [],
            tests: [
              {
                name: 'Hb',
                value: '9.8',
                unit: 'g/dL',
                range: '12–16',
                flag: 'L',
                verified: true,
                findings: null,
                impression: null,
              },
              {
                name: 'Glucose',
                value: '2.1',
                unit: 'mmol/L',
                range: '3.9–7.8',
                flag: 'CRIT',
                verified: true,
                findings: null,
                impression: null,
              },
            ],
          },
        ],
        author: { name: 'Lab tech', title: 'Technician' },
        lab: { validatedBy: { name: 'Validator' }, validatedAt: '2026-10-24T09:05:00Z' },
      },
      labels,
      { t, now: at, autoPrint: false, fonts },
    )
    expect(html).toContain(
      '<span class="chip info">L</span></strong> <span class="flag-txt">Low</span>',
    )
    expect(html).toContain('<span class="chip alert">CRIT</span>')
    expect(html).toContain('VALIDATED – 24/10/2026 11:05 by Validator')
    expect(html).toContain('<span class="chip ok">Validated</span>')
  })
})

describe('medical report: the six steps (0127)', () => {
  const labels = {
    conclusion: 'Conclusion',
    title: 'Medical report',
    titleHistory: 'History',
    diagnoses: 'Diagnoses',
    medicines: 'Medicines',
    vitals: 'Vital signs',
    nothing: '—',
  } as MedicalReportLabels
  const doc = (visit: Record<string, unknown>) =>
    buildMedicalReportHtml(
      {
        kind: 'visit',
        clinic: { name: lh.legalName, address: '', contacts: '', ...lh },
        patient: { name: 'P', fileNumber: 'F-1', ageSex: '' },
        visits: [
          {
            date: '24/10/2026',
            vitals: [],
            notes: [],
            diagnoses: [],
            treatments: [],
            medicines: [],
            tests: [],
            ...visit,
          },
        ],
        author: { name: 'Dr A', title: 'Doctor' },
      },
      labels,
      { t, now: at, autoPrint: false, fonts },
    )
  it('prints the six numbered headings in order, with the step of each part', () => {
    const html = doc({
      complaint: 'Fever and headache for 3 days',
      history: 'Worse at night',
      examination: 'T 38.9 °C, no neck stiffness',
      differentials: [
        { text: 'Malaria', icd10: 'B54', confirmed: true },
        { text: 'Typhoid fever', icd10: 'A01.0', confirmed: false },
        // 0192: nobody saved step 5 for it yet
        { text: 'Viral fever', icd10: null, outcome: 'not_decided' },
      ],
      tests: [{ name: 'Malaria RDT', findings: 'Positive', impression: null, verified: true }],
      diagnoses: [{ text: 'Malaria', icd10: 'B54', primary: true, provisional: false }],
      plan: 'Treat malaria, review in 3 days',
      nurseOrders: [{ text: 'IM injection', how: 'IM · Once', status: 'Done 1/1' }],
    })
    const steps = [
      '1. Complaint and history',
      '2. Physical examination',
      '3. Differential diagnosis',
      '4. Paraclinical exams',
      '5. Definitive diagnosis',
      '6. Treatment plan',
    ].map((s) => html.indexOf(s))
    expect(steps.every((i) => i > 0)).toBe(true)
    expect([...steps].sort((a, b) => a - b)).toEqual(steps)
    expect(html).toContain('Fever and headache for 3 days')
    expect(html).toContain('<span class="chip ok">Confirmed</span>')
    expect(html).toContain('<span class="chip">Not confirmed</span>')
    expect(html).toContain('<span class="chip warn">Not decided</span>')
    expect(html).toContain('Typhoid fever')
    expect(html).toContain('IM injection')
    expect(html.indexOf('Treat malaria')).toBeGreaterThan(steps[5]!)
    // 0197: the diagnoses in words only: no code column, no code (the data may still hold one)
    expect(html).not.toMatch(/ICD|>B54<|>A01\.0<|\(B54\)|\(A01\.0\)/)
    expect(html).not.toContain('<strong>B54</strong>')
  })
  it('says a step with nothing written; a visit without the steps keeps the old layout', () => {
    const html = doc({ complaint: 'Cough' })
    expect(html).toContain('6. Treatment plan')
    expect(html).toContain('Not recorded')
    const old = doc({ notes: ['A note'] })
    expect(old).not.toContain('1. Complaint and history')
  })
})

describe('management report', () => {
  const report = (): Report => ({
    title: 'Cashier day close',
    period: '24/10/2026',
    clinic: { name: lh.legalName } as Report['clinic'],
    producedBy: 'C',
    code: 'DAY',
    periodKey: '20261024',
    fileName: 'day-close',
    figures: [{ label: 'Collected', value: 1000, unit: 'RWF' }],
    notes: { title: 'How the figures are counted', lines: ['All amounts are in RWF.'] },
    sections: [
      {
        name: 'day',
        tables: [
          {
            title: 'Collections',
            columns: [{ label: 'Method' }, { label: 'Amount', kind: 'money' }],
            rows: [
              ['Cash', 600],
              ['MoMo', 400],
            ],
            totals: [1],
          },
        ],
      },
    ],
    doc: dl,
    words: {
      reportNo: 'Report no.',
      printed: 'Printed',
      preparedBy: 'Prepared by',
      checkedBy: 'Checked by',
      period: 'Period',
      total: 'Total',
      summarySheet: 'Summary',
      figure: 'Key figure',
      value: 'Value',
      unit: 'Unit',
    },
    letterhead: lh,
    printedAt: at,
  })

  it('prints the key figures as tiles and the notes on how figures are counted', () => {
    const html = reportHtml(report(), { autoPrint: false })
    expect(html).toContain('class="tile teal"')
    expect(html).toContain('RWF 1,000')
    expect(html).toContain('<div class="rp-notes-h">How the figures are counted</div>')
    expect(html).toContain('<tr class="total grand">')
  })

  it('styles the Excel sheets: navy band, pale grey bold header, frozen, SUM total on pale grey', async () => {
    const wb = await buildWorkbook(report())
    const ws = wb.getWorksheet('Collections')!
    expect(ws.getCell(5, 1).fill).toMatchObject({ fgColor: { argb: 'FF123347' } })
    const head = ws.getCell(6, 1)
    expect(head.value).toBe('Method')
    expect(head.font?.bold).toBe(true)
    expect(head.fill).toMatchObject({ fgColor: { argb: 'FFEEF2F4' } })
    expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: 6 })
    const total = ws.getCell(9, 2)
    expect(total.value).toMatchObject({ formula: 'SUM(B7:B8)', result: 1000 })
    expect(total.fill).toMatchObject({ fgColor: { argb: 'FFEEF2F4' } })
    expect(ws.headerFooter.oddFooter).toContain('Page &P of &N')
    const summary = wb.getWorksheet('Summary')!
    const texts = summary.getColumn(1).values.map(String)
    expect(texts).toContain('How the figures are counted')
  })
})
