import i18next from 'i18next'
import { resources } from '@mmc/shared/i18n'
import { beforeAll, describe, expect, it } from 'vitest'
import type { InsideTransfer } from './api/inside-transfers'
import type { Letterhead, TFn } from './doc-style'
import { buildInsideTransferHtml, serviceWord } from './inside-transfer-doc'

const words: Record<string, TFn> = {}
beforeAll(async () => {
  for (const lng of ['en', 'fr', 'rw']) {
    const i = i18next.createInstance()
    await i.init({ lng, resources, interpolation: { escapeValue: false } })
    words[lng] = (key, vars) => i.t(key, vars ?? {}) as string
  }
})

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
const transfer: InsideTransfer = {
  id: 'i1',
  number: 'ITF-2026-000003',
  encounterId: 'e1',
  patientId: 'p1',
  patient: 'Habimana Eric',
  fileNumber: 'MMC-000131',
  visitReference: 'V-2026-000412',
  at: '2026-12-08T08:30:00Z',
  fromStation: 'consultation',
  fromUnit: 'General medicine',
  toStation: 'nursing',
  toService: 'nursing',
  toUser: 'Nyirahabimana Claudine',
  toUserPhone: '0788 300 102',
  reason: 'Needs a drip:\nto watch <closely>',
  by: {
    id: 'u-doc',
    name: 'Dr. Mukamana Béatrice',
    role: 'doctor',
    specialty: 'General practitioner',
    registrationNo: '2017/0458',
    registrationBody: 'RMDC',
  },
  byPhone: '0788 300 114',
  receivedBy: {
    id: 'u-nur',
    name: 'Nyirahabimana Claudine',
    role: 'nurse',
    specialty: null,
    registrationNo: 'A1/2031',
    registrationBody: 'NCNM',
  },
  receivedByPhone: null,
  receivedAt: '2026-12-08T08:41:00Z',
  correctedAt: null,
  correctedBy: null,
  mayReceive: false,
  mayCorrect: true,
  full: true,
  condition: 'Weak, fever 39.2 °C',
  disability: 'Uses a wheelchair',
  diagnosis: 'Severe malaria',
  treatments: 'Artesunate IV, first dose at 10:50',
  kin: 'Mukandori Vestine',
  kinPhone: '0788 512 009',
  address: { district: 'Gatsibo', sector: 'Kiramuruzi', cell: 'Akabuga', village: 'Gakoni' },
  patientDoc: { birthDate: '1990-03-14', sex: 'male', phone: '0788 111 222' },
}
const build = (lang = 'en', x: InsideTransfer = transfer) =>
  buildInsideTransferHtml(
    { transfer: x, clinic, printedBy: 'Dr. Mukamana Béatrice' },
    { t: words[lang], lang },
    { autoPrint: false, printedAt: new Date('2026-12-08T09:00:00Z') },
  )
const bodyOf = (html: string) => html.slice(html.indexOf('<body'))

describe('the internal transfer form (0259)', () => {
  it('carries every part of the Ministry’s form, with who refers and who received', () => {
    const html = bodyOf(build())
    for (const said of [
      'Internal transfer form',
      'ITF-2026-000003',
      'Name of facility',
      'Muhazi Medical Clinic',
      'Habimana Eric',
      'MMC-000131',
      'Next of kin',
      'Mukandori Vestine',
      '0788 512 009',
      'Gatsibo',
      'Kiramuruzi',
      'Akabuga',
      'Gakoni',
      'Who refers',
      'Who receives',
      'Date and time of transfer',
      'Referring service',
      'Receiving service',
      'Staff contacted',
      'Their telephone',
      '0788 300 102',
      'Reason for the transfer',
      'Significant findings',
      'Clinical condition before the transfer',
      'Weak, fever 39.2 °C',
      'Uses a wheelchair',
      'Severe malaria',
      'Ongoing treatments',
      'Artesunate IV, first dose at 10:50',
      'Referring health care provider',
      'Dr. Mukamana Béatrice',
      '0788 300 114',
      'Receiving health care provider',
      'A1/2031',
    ])
      expect(html, said).toContain(said)
    // what was typed is shown as typed, never run as markup
    expect(html).toContain('Needs a drip:<br>to watch &lt;closely&gt;')
  })

  it('leaves the receiving provider’s lines blank until the patient is received', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        receivedBy: null,
        receivedAt: null,
        condition: null,
        disability: null,
        diagnosis: null,
        treatments: null,
      }),
    )
    expect(html).toContain('Receiving health care provider')
    expect(html).not.toContain('A1/2031')
    expect(html).not.toContain('Significant findings')
    expect(html.match(/sig-line/g)?.length ?? 0).toBeGreaterThanOrEqual(4)
  })

  it('0277 · the disability chosen from the list is said in words, the treatments are numbered', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        disability: 'physical: uses a wheelchair',
        diagnosis: 'Severe malaria\nAnaemia',
        treatments: 'Artesunate IV\nParacetamol 1 g',
      }),
    )
    expect(html).toContain('<div class="v">Moving or walking: uses a wheelchair</div>')
    expect(html).toContain('<ul><li>Severe malaria</li><li>Anaemia</li></ul>')
    expect(html).toContain('<ol><li>Artesunate IV</li><li>Paracetamol 1 g</li></ol>')
    expect(bodyOf(build('en', { ...transfer, disability: 'none' }))).toContain(
      '<div class="k">Disability</div><div class="v">None</div>',
    )
    expect(bodyOf(build('fr', { ...transfer, disability: 'hearing' }))).toContain(
      '<div class="v">Auditif</div>',
    )
  })

  it('names the services in the reader’s language, on an A4 sheet', () => {
    expect(serviceWord(words.en!, 'dental', 'dental')).toBe(words.en!('categories.dental'))
    expect(serviceWord(words.en!, null, 'consultation')).toBe(
      words.en!('register.stations.consultation'),
    )
    expect(bodyOf(build('fr'))).toContain('Fiche de transfert interne')
    expect(bodyOf(build('rw'))).toContain('Ifishi yo kwimurira umurwayi mu yindi serivisi')
    const html = build()
    expect(html).toContain('class="page-a4"')
    expect(html).toContain('data-print-kind="medicalReport"')
  })
})

describe('the internal transfer form to fill in by hand (0275)', () => {
  const empty: InsideTransfer = {
    ...transfer,
    id: '',
    number: '',
    patient: '',
    fileNumber: '',
    visitReference: null,
    at: '',
    fromStation: '' as InsideTransfer['fromStation'],
    fromUnit: null,
    toStation: '' as InsideTransfer['toStation'],
    toService: null,
    toUser: null,
    toUserPhone: null,
    reason: '',
    by: null,
    byPhone: null,
    receivedBy: null,
    receivedAt: null,
    condition: null,
    disability: null,
    diagnosis: null,
    treatments: null,
    kin: null,
    kinPhone: null,
    address: null,
    patientDoc: null,
  }
  const sheet = (html: string) => html.slice(html.indexOf('lh-name'), html.indexOf('<script'))
  const blank = (over: Partial<Parameters<typeof buildInsideTransferHtml>[0]> = {}) =>
    sheet(
      buildInsideTransferHtml(
        { transfer: empty, clinic, blank: true, ...over },
        { t: words.en!, lang: 'en' },
        { printedAt: new Date('2026-12-11T08:00:00Z') },
      ),
    )

  it('every part is there as a line to write on, with nothing invented', () => {
    const html = blank()
    for (const key of ['fromService', 'toService', 'contact', 'decidedAt', 'kin', 'kinPhone'])
      expect(html).toContain(words.en!(`insideTransfer.doc.${key}`))
    for (const key of ['district', 'sector', 'cell', 'village'])
      expect(html).toContain(`<span class="k">${words.en!(`file.fields.${key}`)}</span>`)
    for (const key of ['condition', 'diagnosis', 'treatments'])
      expect(html).toContain(
        `<div class="k">${words.en!(`insideTransfer.doc.${key}`)}</div><div class="v"><span class="tf-rule">`,
      )
    // the disability: None or Yes to tick, with a line for its kind
    expect(html).toMatch(
      /Disability<\/div><div class="v"><span class="tf-opts">.*None.*Yes: <span class="tf-fill">/,
    )
    expect(html).toContain('class="tf-o"')
    expect(html).not.toMatch(/undefined|null|NaN|Invalid|ITF-/)
    // no desk is named on a blank form
    expect(html).not.toContain('register.stations')
  })

  it('the services chosen are printed; the others stay lines', () => {
    const html = blank({ fromWord: 'Dental', toWord: null })
    expect(html).toContain('<span class="v">Dental</span>')
    expect((html.match(/class="tf-rule"/g) ?? []).length).toBeGreaterThan(12)
  })

  it('a form that is not blank is printed as before', () => {
    const html = build()
    expect(html).not.toContain('class="tf-lines"')
    expect(html).toContain('ITF-2026-000003')
  })
})

describe('0280 · a detail of the patient that is not there', () => {
  it('prints a dash for what was typed only to fill a box, and for what is empty', () => {
    const html = bodyOf(
      build('en', {
        ...transfer,
        kin: 'XXxxxxx',
        kinPhone: '0000000000',
        address: { district: 'Gatsibo', sector: '---', cell: null, village: null },
      }),
    )
    expect(html).not.toContain('XXxxxxx')
    expect(html).not.toContain('0000000000')
    expect(html).toMatch(/Next of kin<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Next of kin’s telephone<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/District<\/span><span class="v">Gatsibo<\/span>/)
    expect(html).toMatch(/Sector<\/span><span class="v">–<\/span>/)
    expect(html).toMatch(/Village<\/span><span class="v">–<\/span>/)
  })

  it('on a paper to fill in by hand it is a line to write on, not a dash', () => {
    const html = bodyOf(
      buildInsideTransferHtml(
        { transfer: { ...transfer, kin: 'xxxx', kinPhone: null }, clinic, blank: true },
        { t: words.en!, lang: 'en' },
        { printedAt: new Date('2026-12-11T08:00:00Z') },
      ),
    )
    expect(html).not.toContain('xxxx')
    expect(html).toMatch(
      /Next of kin<\/span><span class="v"><span class="tf-rule"><\/span><\/span>/,
    )
  })
})
