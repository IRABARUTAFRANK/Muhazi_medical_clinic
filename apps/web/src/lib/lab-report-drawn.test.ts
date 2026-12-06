import { describe, expect, it } from 'vitest'
import {
  buildMedicalReportHtml,
  type MedicalReportDoc,
  type MedicalReportLabels,
  type ReportTest,
} from './medical-report'

/** The words of the report do not matter here: the key is returned. */
const t = (key: string) => key
const labels = new Proxy(
  {},
  {
    get: (_, k) => (k === 'visitOf' || k === 'visitsCount' ? (x: unknown) => String(x) : String(k)),
  },
) as MedicalReportLabels

const row = (p: Partial<ReportTest> & Pick<ReportTest, 'name'>): ReportTest => ({
  findings: null,
  impression: null,
  verified: true,
  ...p,
})
const report = (tests: ReportTest[], lab: MedicalReportDoc['lab'] = {}) =>
  buildMedicalReportHtml(
    {
      kind: 'visit',
      title: 'Laboratory result report',
      clinic: { name: 'Clinic', address: '', contacts: '', logoUrl: '' },
      patient: { name: 'Patient', fileNumber: 'MMC-1', ageSex: '23 M' },
      visits: [
        {
          date: '06/12/2026',
          doctor: 'Dr. X',
          vitals: [],
          notes: [],
          diagnoses: [],
          tests,
          treatments: [],
          medicines: [],
        },
      ],
      author: { name: 'Lab', title: 'Laboratory' },
      lab,
    } as MedicalReportDoc,
    labels,
    { t, autoPrint: false, now: new Date('2026-12-06T10:00:00Z') },
  )
/** The document without its style sheet (the class names are in both). */
const bodyOf = (html: string) => html.slice(html.indexOf('<body'))

describe('the printed result is drawn as the screen draws it (0245)', () => {
  const drawn = [
    row({
      name: 'White blood cells',
      panel: 'Full blood count',
      group: 'r1',
      value: '10.00',
      unit: '10^3/µL',
      range: '4.00 – 10.00',
      rangeFor: 'Everyone, from 18 years',
      tone: 'ok',
      mark: { word: 'Normal', signs: ['ok'] },
      bar: {
        zones: [
          { zone: 'L', width: 22 },
          { zone: 'N', width: 56 },
          { zone: 'H', width: 22 },
        ],
        at: 75.76,
      },
    }),
    row({
      name: 'Red blood cells',
      panel: 'Full blood count',
      group: 'r1',
      value: '4.00',
      range: '4.50 – 5.50',
      rangeFor: 'Men, from 18 years',
      flag: 'L',
      tone: 'warn',
      mark: { word: 'Low', signs: ['down'] },
    }),
    row({
      name: 'Glucose (strip)',
      panel: 'Full blood count',
      group: 'r1',
      value: '2+',
      flag: 'A',
      tone: 'warn',
      mark: { word: 'Abnormal' },
      pads: [
        { label: 'Negative', color: '#7FD4D0', ink: '#111111', on: false },
        { label: '2+', color: '#A8A040', ink: '#ffffff', on: true },
        { label: 'bad', color: 'red;position:fixed', ink: '#111111', on: false },
      ],
    }),
    row({ name: 'Blood film', panel: 'Full blood count', group: 'r1', findings: 'No parasites' }),
  ]
  const html = bodyOf(
    report(drawn, {
      exams: [
        {
          group: 'r1',
          chips: [
            { text: '2 outside normal', tone: 'warn' },
            { text: '1 normal', tone: 'ok' },
          ],
          rangesFor: 'normal values for: Men, 23 years',
          comment: { label: 'Comment', text: 'Repeat in a week' },
          amended: [{ lead: 'Corrected', text: '04/12/2026 — typing', before: 'Before: 4.80' }],
        },
      ],
      legend: [{ text: 'Normal', zone: 'N' }],
    }),
  )

  it('each value carries its mark and its colour, a value outside normal tints its row', () => {
    expect(html).toContain('<span class="mk ok">')
    expect(html).toContain('<strong class="tn-ok">10.00</strong>')
    expect(html).toContain('<tr class="t-warn"><td>Red blood cells</td>')
    expect(html).toContain('<div class="for">Men, from 18 years</div>')
  })

  it('the bar is printed with its zones and the marker where the value sits', () => {
    expect(html).toContain('<span class="rz N" style="width:56.00%"></span>')
    expect(html).toContain('<span class="rdot ok" style="left:75.76%"></span>')
    // the column of the picture is the sixth, with its heading (its English word: no translation here)
    expect(html).toContain('<th class="pic">Scale</th>')
    expect(html).toContain('class="legend"')
  })

  it('the colours read by colour are printed, the one read with its answer', () => {
    expect(html).toContain(
      '<span class="pad on" style="background:#A8A040;color:#ffffff">2+</span>',
    )
    expect(html).toContain('<span class="pad" style="background:#7FD4D0;color:#111111"></span>')
    // a colour that is not one never reaches the style of the page
    expect(html).not.toContain('position:fixed')
  })

  it('the counts, the words, the comment and the corrections are all on the report', () => {
    expect(html).toContain('2 outside normal')
    expect(html).toContain('normal values for: Men, 23 years')
    expect(html).toContain('<td>Blood film</td><td colspan="5" class="wide">No parasites</td>')
    expect(html).toContain('Comment:</span> Repeat in a week')
    expect(html).toContain('<strong>Corrected</strong> 04/12/2026 — typing')
    expect(html).toContain('Before: 4.80')
    // every value says who its normal values are for: no "adult unless stated"
    expect(html).not.toContain('medReport.doc.rangesNote')
  })

  it('a result with no picture keeps the five columns, a text result its own section', () => {
    const plain = bodyOf(
      report([
        row({ name: 'Haemoglobin', value: '13.2', unit: 'g/dL', range: '12 – 16' }),
        row({ name: 'Malaria RDT', findings: 'Negative', impression: 'No malaria' }),
      ]),
    )
    expect(plain).not.toContain('class="pic"')
    expect(plain).not.toContain('class="rbar"')
    expect(plain).toContain('medReport.doc.rangesNote')
    expect(plain).toContain('<h2>Malaria RDT</h2>')
  })
})
