import i18next from 'i18next'
import { resources } from '@mmc/shared/i18n'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Transfer } from './api/transfers'
import type { IncomingReferral } from './api/incoming-referrals'
import type { VisitClinical } from './api/patients'
import type { Letterhead, TFn } from './doc-style'
import { buildReferralFeedbackHtml } from './referral-feedback-doc'
import { buildTransferHtml } from './transfer-doc'
import {
  MATERNITY_SECTIONS,
  NEONATAL_SECTIONS,
  TRANSFER_FORMS,
  cleanExtra,
  filledSections,
  sectionsOf,
} from './transfer-forms'
import {
  clipLines,
  dxOnForm,
  pickOn,
  setPicks,
  toggleDx,
  togglePick,
  visitKnows,
} from './transfer-prefill'

const words: Record<string, TFn> = {}
const has: Record<string, (key: string) => boolean> = {}
beforeAll(async () => {
  for (const lng of ['en', 'fr', 'rw']) {
    const i = i18next.createInstance()
    await i.init({ lng, resources, interpolation: { escapeValue: false } })
    words[lng] = (key, vars) => i.t(key, vars ?? {}) as string
    has[lng] = (key) => i.exists(key)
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
const writer = {
  id: 'u-doc',
  name: 'Dr. Mukamana Béatrice',
  role: 'doctor' as const,
  specialty: 'General practitioner',
  registrationNo: '2017/0458',
  registrationBody: 'RMDC',
}
const bodyOf = (html: string) => html.slice(html.indexOf('<body'))

describe('the Ministry’s two special transfer forms (0261)', () => {
  it('every section, part, choice and unit has its words in the three languages', () => {
    const missing: string[] = []
    for (const lng of ['en', 'fr', 'rw']) {
      const need = (key: string) => {
        if (!has[lng]!(key)) missing.push(`${lng}:${key}`)
      }
      for (const form of TRANSFER_FORMS) {
        need(`transferForm.forms.${form}`)
        need(`transferForm.short.${form}`)
        for (const s of sectionsOf(form)) {
          need(`transferForm.${form}.s.${s.id}`)
          for (const f of s.fields) {
            need(`transferForm.${form}.f.${f.key}`)
            if (f.unit) need(`transferForm.units.${f.unit}`)
            if (f.kind === 'choice' || f.kind === 'ticks')
              for (const o of f.options ?? []) need(`transferForm.${form}.o.${f.key}.${o}`)
          }
        }
      }
    }
    expect(missing).toEqual([])
  })

  it('a part has one name per form, and every choice lists its options', () => {
    for (const sections of [NEONATAL_SECTIONS, MATERNITY_SECTIONS]) {
      const keys = sections.flatMap((s) => s.fields.map((f) => f.key))
      expect(new Set(keys).size).toBe(keys.length)
      for (const f of sections.flatMap((s) => s.fields)) {
        // the database takes letters and figures, a small letter first, 40 at most
        expect(f.key).toMatch(/^[a-z][A-Za-z0-9]{0,39}$/)
        if (f.kind === 'choice' || f.kind === 'ticks') expect(f.options?.length).toBeGreaterThan(1)
      }
    }
  })

  it('what is sent keeps what is filled in, trimmed, and nothing of another form', () => {
    expect(
      cleanExtra('neonatal', {
        gaWeeks: ' 34 ',
        birthWeight: '',
        resusSteps: ['oxygen'],
        ancScreening: [],
        hie: 'no',
        lmp: '2026-03-01', // a part of the pregnancy form
      }),
    ).toEqual({ gaWeeks: '34', resusSteps: ['oxygen'], hie: 'no' })
    expect(cleanExtra('general', { gaWeeks: '34' })).toEqual({})
  })

  it('the filled parts are said in words, section by section in the form’s order', () => {
    const got = filledSections(
      'neonatal',
      {
        gaWeeks: '34',
        birthWeight: '1900',
        birthPlace: 'enRoute',
        resusSteps: ['stimulation', 'oxygen'],
        hie: 'no',
        motherAlive: true,
        romAt: '2026-12-08T04:30',
      },
      words.en!,
    )
    expect(got.map((s) => s.title)).toEqual([
      'The baby',
      'The mother and the pregnancy',
      'Labour and delivery',
      'At birth',
    ])
    expect(got[0]!.rows.map((r) => `${r.label}: ${r.value}`)).toEqual([
      'Gestational age: 34 weeks',
      'Birth weight: 1900 g',
      'Place of birth: On the way',
    ])
    expect(got[1]!.rows[0]!.value).toBe('Yes')
    expect(got[2]!.rows[0]!.value).toBe('08/12/2026 04:30')
    expect(got[3]!.rows.map((r) => r.value)).toEqual(['Stimulation, Oxygen', 'No'])
    expect(filledSections('general', { gaWeeks: '34' }, words.en!)).toEqual([])
  })

  const transfer: Transfer = {
    id: 't1',
    number: 'TRF-2026-000009',
    encounterId: 'e1',
    patientId: 'p1',
    patient: 'Baby of Uwimana Diane',
    fileNumber: 'MMC-000140',
    visitReference: null,
    at: '2026-12-08T08:30:00Z',
    facility: 'Kiziguro District Hospital',
    department: 'Neonatology',
    urgency: 'emergency',
    transport: 'ambulance',
    escort: null,
    contact: null,
    bill: 'owe',
    due: 0,
    by: writer,
    correctedAt: null,
    correctedBy: null,
    full: true,
    reason: 'Born at 34 weeks, breathing fast',
    form: 'neonatal',
    extra: {
      gaWeeks: '34',
      birthWeight: '1900',
      respSupport: 'lowFlow',
      antibiotics: 'Ampicillin <50 mg/kg>',
    },
  }
  const paper = (lang: string, x: Transfer) =>
    bodyOf(
      buildTransferHtml(
        { transfer: x, clinic, printedBy: writer.name },
        { t: words[lang], lang },
        { autoPrint: false, printedAt: new Date('2026-12-08T09:00:00Z') },
      ),
    )

  it('the paper of a newborn’s transfer carries the form’s title and its filled parts only', () => {
    const html = paper('en', transfer)
    for (const said of [
      'Neonatal transfer form',
      'The newborn and the mother',
      'Gestational age:',
      '34 weeks',
      '1900 g',
      'Low-flow oxygen',
      'Ampicillin &lt;50 mg/kg&gt;',
    ])
      expect(html).toContain(said)
    expect(html).not.toContain('External transfer form')
    // a part left empty is not printed
    expect(html).not.toContain('Apgar')
    expect(paper('fr', transfer)).toContain('Fiche de transfert néonatal')
    expect(paper('rw', transfer)).toContain('Ifishi yo kohereza uruhinja ahandi')
  })

  it('a general note prints as before, also when it carries stray parts', () => {
    const html = paper('en', { ...transfer, form: 'general' })
    expect(html).toContain('External transfer form')
    expect(html).not.toContain('Gestational age')
    expect(paper('en', { ...transfer, form: undefined, extra: undefined })).toContain(
      'External transfer form',
    )
  })

  it('the pregnancy form prints under the Ministry’s title', () => {
    const html = paper('en', {
      ...transfer,
      form: 'maternity',
      extra: { gravida: '3', partograph: 'yes', fluid: 'clear', bloodLoss: '300' },
    })
    for (const said of [
      'ANC, delivery and PNC external transfer form',
      'Obstetric history',
      'Gravida:',
      'Copy of the partograph attached:',
      'Colour of the amniotic fluid:',
      'Clear',
      '300 mL',
    ])
      expect(html).toContain(said)
  })
})

describe('a form starts with what the visit knows (0260)', () => {
  const dx = (text: string, more: object = {}) => ({
    id: text,
    text,
    icd10: null,
    type: 'secondary' as const,
    provisional: false,
    stage: 'definitive' as const,
    at: '2026-12-08T08:00:00Z',
    by: null,
    ...more,
  })
  const clinical = {
    diagnoses: [
      dx('Anaemia'),
      dx('Malaria', { type: 'primary', icd10: '1F40' }),
      dx('Typhoid?', { stage: 'differential', provisional: true }),
      dx('Flu', { removedAt: '2026-12-08T08:10:00Z' }),
    ],
    notes: [],
    prescriptions: [
      {
        id: 'r1',
        item: 'Artemether-lumefantrine',
        dose: '4 tablets',
        route: 'PO',
        frequency: 'twice a day',
        days: 3,
        quantity: 24,
        instructions: null,
        at: '',
        dispensed: false,
      },
      {
        id: 'r2',
        item: 'Ferrous sulphate',
        dose: null,
        route: null,
        frequency: null,
        days: null,
        quantity: 30,
        instructions: null,
        at: '',
        dispensed: false,
        supply: 'outside',
      },
      {
        id: 'r3',
        item: 'Quinine',
        dose: null,
        route: null,
        frequency: null,
        days: null,
        quantity: 1,
        instructions: null,
        at: '',
        dispensed: false,
        cancelledAt: '2026-12-08T08:20:00Z',
      },
    ],
    orders: [
      {
        id: 'o1',
        test: 'Malaria smear',
        category: 'lab',
        status: 'done',
        reason: null,
        at: '',
        result: { findings: 'P. falciparum  seen\n++', impression: null, verified: true },
      },
      {
        id: 'o2',
        test: 'Full blood count',
        category: 'lab',
        status: 'ordered',
        reason: null,
        at: '',
        result: null,
      },
      {
        id: 'o3',
        test: 'Urine',
        category: 'lab',
        status: 'cancelled',
        reason: null,
        at: '',
        result: null,
      },
    ],
    patient: null,
    sections: {
      complaint: { text: 'Fever for three days', at: '', by: null },
      exam: { text: 'Pale, spleen felt', at: '', by: null },
    },
    extras: [
      {
        id: 'x1',
        description: 'Paracetamol 1 g IV',
        quantity: 2,
        unitPrice: 0,
        kind: 'medicine',
        at: '',
        byId: null,
        by: null,
        byRole: null,
        office: null,
        ordered: false,
      },
    ],
  } as unknown as VisitClinical

  it('the confirmed diagnoses (the main one first), never a possible or a removed one', () => {
    const k = visitKnows(clinical, words.en!)
    expect(k.diagnoses).toEqual(['Malaria (1F40)', 'Anaemia'])
    expect(k.diagnosis).toBe('Malaria (1F40)\nAnaemia')
  })

  it('0277 · the possible diagnoses still open are offered apart, each marked as possible', () => {
    const k = visitKnows(
      {
        ...clinical,
        diagnoses: [
          ...clinical.diagnoses,
          dx('Dengue', { id: 'd-open', stage: 'differential', provisional: true }),
          dx('Sepsis', {
            stage: 'differential',
            provisional: true,
            notConfirmedAt: '2026-12-08T09:00:00Z',
          }),
          dx('Pneumonia', { id: 'd-from', stage: 'differential', provisional: true }),
          dx('Pneumonia', { differentialId: 'd-from' }),
        ],
      } as unknown as VisitClinical,
      words.en!,
    )
    expect(k.possible).toEqual(['Typhoid? (possible)', 'Dengue (possible)'])
    // never put on a form by themselves
    expect(k.diagnosis).not.toContain('possible')
    expect(visitKnows(clinical, words.fr!).possible).toEqual(['Typhoid? (possible)'])
  })

  it('the tests with their conclusion or awaited, the treatment, what was found', () => {
    const k = visitKnows(clinical, words.en!)
    expect(k.tests).toBe('Malaria smear: P. falciparum seen ++\nFull blood count: result awaited')
    expect(k.treatment).toBe(
      'Artemether-lumefantrine 4 tablets PO twice a day · 3 days\nFerrous sulphate · to buy outside\nParacetamol 1 g IV × 2',
    )
    expect(k.findings).toBe('Fever for three days\nPale, spleen felt')
    expect(visitKnows(null, words.en!)).toEqual({
      diagnoses: [],
      possible: [],
      diagnosis: '',
      findings: '',
      tests: '',
      treatment: '',
      testLines: [],
      treatmentLines: [],
    })
  })

  it('0269 · the treatment reads the whole of step 6: plan, orders to the nurses, medicines', () => {
    const k = visitKnows(
      {
        ...clinical,
        sections: { plan: { text: 'Rest and fluids\n\nCome back in 3 days', at: '', by: null } },
        nurseOrders: [
          {
            kind: 'drug',
            text: 'Artesunate',
            dose: '120 mg',
            route: 'IV',
            frequency: null,
            quantity: 1,
            status: 'done',
          },
          { kind: 'act', text: 'Wound dressing', quantity: 2, status: 'open' },
          { kind: 'act', text: 'Catheter', quantity: 1, status: 'cancelled' },
        ],
        extras: [
          { description: 'Wound dressing', quantity: 2, ordered: true },
          { description: 'Gloves', quantity: 1, ordered: false },
        ],
      } as unknown as VisitClinical,
      words.en!,
    )
    expect(k.treatmentLines).toEqual([
      'Artemether-lumefantrine 4 tablets PO twice a day · 3 days',
      'Ferrous sulphate · to buy outside',
      'Artesunate 120 mg IV',
      'Wound dressing × 2',
      'Gloves',
      'Rest and fluids',
      'Come back in 3 days',
    ])
    expect(k.treatment).toBe(k.treatmentLines.join('\n'))
    expect(k.testLines).toEqual([
      'Malaria smear: P. falciparum seen ++',
      'Full blood count: result awaited',
    ])
  })

  it('0269 · the writer chooses the pieces: one, all or none; what was written by hand stays', () => {
    const vitals = ['Pulse: 72 bpm', 'Temperature: 37 °C', 'Weight: 67 kg']
    const box = vitals.join(' · ')
    expect(pickOn(box, 'Temperature: 37 °C', 'dots')).toBe(true)
    expect(togglePick(box, 'Temperature: 37 °C', 'dots')).toBe('Pulse: 72 bpm · Weight: 67 kg')
    expect(togglePick('Pulse: 72 bpm', 'Weight: 67 kg', 'dots')).toBe(
      'Pulse: 72 bpm · Weight: 67 kg',
    )
    expect(setPicks(`${box} · Looks tired`, vitals, false, 'dots')).toBe('Looks tired')
    expect(setPicks('Looks tired', vitals, true, 'dots')).toBe(`${box} · Looks tired`)
    // a part with lines: a treatment keeps the dots inside its line
    const lines = ['Amoxicillin 500 mg · 5 days', 'Rest']
    expect(togglePick('Amoxicillin 500 mg · 5 days\nMy own line', 'Rest')).toBe(
      'Amoxicillin 500 mg · 5 days\nMy own line\nRest',
    )
    expect(setPicks('Amoxicillin 500 mg · 5 days\nMy own line', lines, false)).toBe('My own line')
    expect(pickOn('Amoxicillin 500 mg · 5 days', 'Amoxicillin 500 mg')).toBe(false)
  })

  it('a tick puts a confirmed diagnosis on the form or takes it off; other lines stay', () => {
    const text = 'Malaria (1F40)\nSevere dehydration'
    expect(dxOnForm(text, 'malaria (1f40)')).toBe(true)
    expect(dxOnForm(text, 'Anaemia')).toBe(false)
    expect(toggleDx(text, 'Anaemia')).toBe('Malaria (1F40)\nSevere dehydration\nAnaemia')
    expect(toggleDx(text, 'Malaria (1F40)')).toBe('Severe dehydration')
    expect(toggleDx('', 'Anaemia')).toBe('Anaemia')
  })

  it('a long list is cut at a line’s end to fit the form’s part', () => {
    const lines = Array.from({ length: 300 }, (_, i) => `Line number ${i}`)
    const got = clipLines(lines)
    expect(got.length).toBeLessThanOrEqual(2000)
    expect(got.endsWith('\n')).toBe(false)
    expect(lines).toContain(got.split('\n').at(-1))
  })
})

describe('the clinic’s feedback to a facility that referred (0262)', () => {
  const referral: IncomingReferral = {
    id: 'r1',
    number: 'REF-2026-000004',
    encounterId: 'e1',
    patientId: 'p1',
    patient: 'Uwimana Diane',
    fileNumber: 'MMC-000102',
    visitReference: 'V-2026-000431',
    at: '2026-12-08T07:40:00Z',
    facility: 'Kiramuruzi Health Centre',
    unit: 'Outpatient',
    theirNumber: 'T-0412',
    decidedOn: '2026-12-07',
    kind: 'routine',
    recordedBy: 'Uwase Aline',
    correctedAt: null,
    correctedBy: null,
    answered: true,
    mayCorrect: true,
    mayAnswer: true,
    full: true,
    reason: 'Lower abdominal pain <two weeks>',
    provider: 'Nurse Mukeshimana Odette',
    qualification: 'A1 nurse',
    phone: '0788 220 417',
    feedback: {
      seenOn: '2026-12-08',
      dischargedOn: '2026-12-08',
      diagnosis: 'Simple ovarian cyst',
      treatment: 'Pelvic ultrasound done',
      outcome: 'follow_up',
      recommendations: 'Ultrasound again in 8 weeks',
      referBackTo: 'Kiramuruzi Health Centre',
      contact: 'Dr. Mukamana Béatrice',
      by: writer,
      byPhone: '0788 300 114',
      at: '2026-12-08T10:15:00Z',
    },
    patientDoc: { birthDate: '1994-05-02', sex: 'female', phone: '0788 111 333' },
  }
  const paper = (lang: string, x: IncomingReferral = referral) =>
    bodyOf(
      buildReferralFeedbackHtml(
        { referral: x, clinic, printedBy: writer.name },
        { t: words[lang], lang },
        { autoPrint: false, printedAt: new Date('2026-12-08T11:00:00Z') },
      ),
    )

  it('names the form it answers and says what the clinic found and asks', () => {
    const html = paper('en')
    for (const said of [
      'Referral feedback and counter-referral',
      'REF-2026-000004',
      'V-2026-000431',
      'Uwimana Diane',
      'MMC-000102',
      'Kiramuruzi Health Centre',
      'Outpatient',
      'T-0412',
      'Nurse Mukeshimana Odette · A1 nurse',
      'Lower abdominal pain &lt;two weeks&gt;',
      'Simple ovarian cyst',
      'Pelvic ultrasound done',
      'Ultrasound again in 8 weeks',
      'Counter-referral',
      'Dr. Mukamana Béatrice',
      '2017/0458',
      '0788 300 114',
    ])
      expect(html).toContain(said)
    expect(paper('fr')).toContain('Rétro-information et contre-référence')
    expect(paper('rw')).toContain('Igisubizo ku ifishi yo kohereza umurwayi')
  })

  it('an answer with no advice leaves the counter-referral heading out', () => {
    const html = paper('en', {
      ...referral,
      feedback: { ...referral.feedback!, recommendations: null, referBackTo: null, contact: null },
    })
    expect(html).not.toContain('Counter-referral')
    expect(html).toContain('Simple ovarian cyst')
  })
})
