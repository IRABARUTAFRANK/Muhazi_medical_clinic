import { resources } from '@mmc/shared/i18n'
import { describe, expect, it } from 'vitest'
import { ALL_REPORTS, reportsFor } from './catalog'
import type { ReportContext } from './defs/types'
import { ALL_SHEETS, sheetsFor, signsPrescriptions } from './sheets'

/** The words of a key ("reports.clinical.dx.title") in one language; undefined when missing. */
const wordAt = (lang: 'en' | 'fr' | 'rw', key: string): string | undefined => {
  let at: unknown = resources[lang].translation
  for (const part of key.split('.')) at = (at as Record<string, unknown> | undefined)?.[part]
  return typeof at === 'string' ? at : undefined
}

/** Who reads which groups of reports (0182): by role, the head of a department a little more. */

function ctxOf(o: {
  id: string
  role: string
  manager?: boolean
  head?: boolean
  desks?: string[]
  can?: string[]
  clinical?: boolean
  store?: boolean
}): ReportContext {
  return {
    user: { id: o.id, username: 'x', name: 'Sample', role: o.role as never },
    isManager: !!o.manager,
    isHead: !!o.head,
    can: (f) => (o.can ?? []).includes(f),
    canDesk: (d) => (o.desks ?? []).includes(d),
    holdsStore: !!o.store,
    clinical: !!o.clinical,
    sample: true,
  }
}
const groupsOf = (ctx: ReportContext) => [...new Set(reportsFor(ctx).map((r) => r.group))].sort()
const idsOf = (ctx: ReportContext) => reportsFor(ctx).map((r) => r.id)

const MANAGER = ctxOf({ id: 'u-mgr', role: 'manager', manager: true, clinical: true })
const DOCTOR = ctxOf({ id: 'u-doc', role: 'doctor', desks: ['consultation'], clinical: true })
const DOCTOR_HEAD = ctxOf({
  id: 'u-head',
  role: 'doctor',
  head: true,
  desks: ['dental'],
  clinical: true,
})
const NURSE = ctxOf({
  id: 'u-nur',
  role: 'nurse',
  desks: ['nursing', 'triage'],
  can: ['vitals.write'],
})
const LAB = ctxOf({ id: 'u-lab', role: 'lab_tech', desks: ['laboratory'] })
const RECEPTION = ctxOf({
  id: 'u-rec',
  role: 'receptionist',
  desks: ['reception'],
  can: ['vitals.write'],
})
const PHARMACY = ctxOf({ id: 'p-pha', role: 'pharmacist', desks: ['pharmacy'] })
const CASHIER = ctxOf({
  id: 'u-cash',
  role: 'cashier',
  desks: ['cashier'],
  can: ['billing.read', 'payment.take', 'reports.finance'],
})
const FINANCE_HEAD = ctxOf({
  id: 'u-fin',
  role: 'cashier',
  head: true,
  desks: ['cashier'],
  can: ['billing.read', 'payment.take', 'reports.finance'],
})

describe('who reads which reports (0182)', () => {
  it('the manager: every group', () => {
    expect(groupsOf(MANAGER)).toEqual([
      'clinical',
      'finance',
      'lab',
      'patients',
      'pharmacy',
      'reception',
      'staff',
      'stock',
    ])
  })

  it('a doctor: the patients and their care — never the money, the stock or the staff', () => {
    expect(groupsOf(DOCTOR)).toEqual(['clinical', 'lab', 'patients', 'reception'])
    expect(idsOf(DOCTOR)).toContain('patients.visits')
    expect(idsOf(DOCTOR)).toContain('patients.registrations')
    expect(idsOf(DOCTOR)).not.toContain('finance.revenue')
    // the head of a treating department adds their department's people; 0215: the services of
    // the department are a finance report, read only with "Read the finance reports"
    expect(groupsOf(DOCTOR_HEAD)).toEqual(['clinical', 'lab', 'patients', 'reception', 'staff'])
    const AUTHORISED_HEAD = ctxOf({
      id: 'u-head2',
      role: 'doctor',
      head: true,
      desks: ['dental'],
      clinical: true,
      can: ['reports.finance'],
    })
    expect(idsOf(AUTHORISED_HEAD).filter((id) => id.startsWith('finance.'))).toEqual([
      'finance.services',
    ])
  })

  it('the cashier (the accountant): the money only, even as the head of the finance desk', () => {
    expect(groupsOf(CASHIER)).toEqual(['finance', 'pharmacy'])
    expect(idsOf(CASHIER).filter((id) => id.startsWith('pharmacy.'))).toEqual([
      'pharmacy.walkInSales',
    ])
    expect(idsOf(CASHIER)).toContain('finance.payroll')
    // the head of the finance desk: + their people; no patients, no clinical, no laboratory
    expect(groupsOf(FINANCE_HEAD)).toEqual(['finance', 'pharmacy', 'staff'])
  })

  it('reception, the nurses, the laboratory, the pharmacy: their own work', () => {
    expect(idsOf(RECEPTION)).toEqual([
      'patients.registrations',
      'clinical.vitals',
      'reception.bookings',
    ])
    expect(idsOf(NURSE)).toEqual(['clinical.vitals', 'reception.bookings'])
    expect(idsOf(LAB)).toEqual(['lab.tests'])
    expect(groupsOf(PHARMACY)).toEqual(['clinical', 'pharmacy', 'stock'])
    expect(idsOf(PHARMACY).filter((id) => id.startsWith('clinical.'))).toEqual([
      'clinical.prescriptions',
    ])
  })
})

describe('the finance reports are for the manager and whoever was given them (0215)', () => {
  const financeOf = (ctx: ReportContext) => idsOf(ctx).filter((id) => id.startsWith('finance.'))

  it('taking payments at a desk no longer shows the finance reports', () => {
    const takes = ctxOf({
      id: 'u-rec2',
      role: 'receptionist',
      desks: ['reception'],
      can: ['payment.take'],
    })
    expect(financeOf(takes)).toEqual([])
    expect(financeOf(PHARMACY)).toEqual([])
    expect(financeOf(DOCTOR)).toEqual([])
  })

  it('given the switch, a person sees the finance reports their work already reads', () => {
    const given = ctxOf({
      id: 'u-rec3',
      role: 'receptionist',
      desks: ['reception'],
      can: ['payment.take', 'reports.finance'],
    })
    expect(financeOf(given)).toEqual(['finance.revenue', 'finance.refunds', 'finance.cashCounts'])
  })

  it('a cashier whose switch the manager took off sees none; the manager always all', () => {
    const off = ctxOf({ id: 'u-c2', role: 'cashier', desks: ['cashier'], can: ['payment.take'] })
    expect(financeOf(off)).toEqual([])
    expect(financeOf(MANAGER).length).toBeGreaterThan(10)
    expect(financeOf(CASHIER)).toContain('finance.payroll')
  })
})

describe('the sheets to write by hand (0197)', () => {
  const sheetsOf = (ctx: ReportContext) => sheetsFor(ctx).map((s) => s.id)
  const BLANK_FORMS = ['sheets.blankTransfer', 'sheets.blankInside', 'sheets.blankFeedback']

  it('the blank prescription: the doctors and the manager, with no patient to choose', () => {
    expect(sheetsOf(DOCTOR)).toEqual(['sheets.blankRx'])
    expect(sheetsOf(DOCTOR_HEAD)).toEqual(['sheets.blankRx'])
    expect(sheetsOf(MANAGER)).toEqual(['sheets.blankRx', ...BLANK_FORMS])
    // a nurse works at the treating desks too: she does not prescribe, no sheet
    const NURSE_CONSULTATION = ctxOf({ id: 'u-nc', role: 'nurse', desks: ['consultation'] })
    for (const other of [
      NURSE,
      NURSE_CONSULTATION,
      LAB,
      RECEPTION,
      PHARMACY,
      CASHIER,
      FINANCE_HEAD,
    ])
      expect(sheetsOf(other)).toEqual([])
  })

  it('the blank transfer forms (0275): who may transfer, who treats, and the manager', () => {
    const treats = ctxOf({
      id: 'u-doc2',
      role: 'doctor',
      desks: ['consultation'],
      clinical: true,
      can: ['clinical.write', 'visit.transfer'],
    })
    expect(sheetsOf(treats)).toEqual(['sheets.blankRx', ...BLANK_FORMS])
    // a nurse treats: the internal form and the feedback, not the form towards another facility
    const nurse = ctxOf({
      id: 'u-nur2',
      role: 'nurse',
      desks: ['nursing'],
      can: ['clinical.write'],
    })
    expect(sheetsOf(nurse)).toEqual(['sheets.blankInside', 'sheets.blankFeedback'])
    // given the switch to transfer a patient, the form towards another facility alone
    const sends = ctxOf({
      id: 'u-rec4',
      role: 'receptionist',
      desks: ['reception'],
      can: ['visit.transfer'],
    })
    expect(sheetsOf(sends)).toEqual(['sheets.blankTransfer'])
    expect(sheetsOf(CASHIER)).toEqual([])
  })
  it('the prescriber is printed for someone who prescribes, left to write for the others', () => {
    expect(signsPrescriptions(DOCTOR)).toBe(true)
    expect(signsPrescriptions(DOCTOR_HEAD)).toBe(true)
    // a manager who is not a doctor prints the sheets for the doctors
    expect(signsPrescriptions(ctxOf({ id: 'u-adm', role: 'manager', manager: true }))).toBe(false)
  })

  it('a sheet is never taken for a report, and has its words in the three languages', () => {
    const reportIds = new Set(ALL_REPORTS.map((r) => r.id))
    for (const s of ALL_SHEETS) {
      expect(reportIds.has(s.id)).toBe(false)
      for (const lang of ['en', 'fr', 'rw'] as const)
        for (const key of [s.title, s.description]) expect(wordAt(lang, key)).toBeTruthy()
    }
  })
})

describe('no disease code in what people read (0197)', () => {
  // 0218: the doctor may again attach a code to a diagnosis (ICD-10 or ICD-11): the chooser
  // (dxCode.*) and the two refusals about a code name the classifications; nothing else does
  it('only the code chooser of a diagnosis names ICD-10 / ICD-11 (CIM), in the three languages', () => {
    for (const lang of ['en', 'fr', 'rw'] as const) {
      const words = structuredClone(resources[lang].translation) as unknown as Record<
        string,
        unknown
      > & { dbErrors: Record<string, string> }
      expect(JSON.stringify(words.dxCode)).toMatch(/ICD-10|CIM-10/)
      delete words.dxCode
      delete words.dbErrors['0cd005ad']
      delete words.dbErrors['8a2d1429']
      expect(JSON.stringify(words)).not.toMatch(/\bICD\b|ICD-?1[01]|\bCIM\b|CIM-?1[01]/i)
    }
  })

  it('the diagnoses report: named in plain words, no code column, no grouping by code', () => {
    const dx = ALL_REPORTS.find((r) => r.id === 'clinical.diagnoses')!
    expect(wordAt('en', dx.title)).toBe('Diagnoses')
    expect(wordAt('fr', dx.title)).toBe('Diagnostics')
    expect(wordAt('rw', dx.title)).toBe('Indwara zagaragaye')
    // 0218: the code chosen with a diagnosis is a column to add, never shown unasked
    expect(dx.columns.find((c) => c.key === 'code')?.default).toBeFalsy()
    expect(dx.columns[0]!.key).toBe('diagnosis')
    expect((dx.groups ?? []).map((g) => g.key)).not.toContain('chapter')
  })

  it('every report: each title, column, grouping and note has its words, none about a code', () => {
    for (const r of ALL_REPORTS) {
      const keys = [
        r.title,
        r.description,
        ...r.columns.filter((c) => !c.plainLabel).map((c) => c.label),
        ...(r.groups ?? []).flatMap((g) => [g.label, ...(g.heading ? [g.heading] : [])]),
        ...(r.notes ?? []),
      ]
      for (const key of keys) {
        const word = wordAt('en', key)
        expect(word, key).toBeTruthy()
        expect(word, key).not.toMatch(/ICD|disease code/i)
      }
    }
  })
})
