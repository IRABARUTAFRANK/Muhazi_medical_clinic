import { describe, expect, it } from 'vitest'
import { CLINIC_PROFILE, type StaffUser } from '@mmc/shared'
import en from '../../../../packages/shared/src/i18n/en.json'
import fr from '../../../../packages/shared/src/i18n/fr.json'
import rw from '../../../../packages/shared/src/i18n/rw.json'
import type { DeductionRule, PayslipLine, SalaryPeriod, SalaryPerson } from '@/lib/api/accounts'
import {
  salaryAnalysisReport,
  salaryHistoryReport,
  salaryStructureReport,
} from '@/lib/reports/salary-papers'
import {
  inRange,
  mergePeople,
  monthRange,
  paidPeriods,
  payDay,
  salaryAnalysis,
  shareOf,
  structurePeriod,
  takenColumns,
  takenFor,
  yearRange,
} from './salary-analysis'

const line = (code: string, employee: number, employer: number, own = false): PayslipLine => ({
  code: own ? null : code,
  ruleId: `r-${code}`,
  name: code,
  agency: code === 'paye' ? 'rra' : own ? 'other' : 'rssb',
  base: code === 'cbhi' ? 'net' : 'gross',
  employee,
  employer,
})
// 300,000 gross with the rules the database starts with: 74,036 taken, 24,900 added
const SLIP = [
  line('paye', 54000, 0),
  line('pension', 18000, 18000),
  line('maternity', 900, 900),
  line('cbhi', 1136, 0),
  line('hazard', 0, 6000),
]
const period = (
  month: string,
  status: SalaryPeriod['status'],
  extra: Partial<SalaryPeriod> = {},
): SalaryPeriod => ({
  periodStart: `2026-${month}-01`,
  periodEnd: `2026-${month}-28`,
  dueOn: `2026-${month}-28`,
  amount: 300000,
  status,
  id: status === 'paid' ? `p-${month}` : null,
  paidOn: status === 'paid' ? `2026-${month}-28` : null,
  paidAmount: status === 'paid' ? 225964 : null,
  method: status === 'paid' ? 'bank' : null,
  reference: null,
  note: status === 'skipped' ? 'unpaid leave' : null,
  paidBy: status === 'paid' ? 'Accountant' : null,
  gross: 300000,
  net: 225964,
  employerTotal: 24900,
  deductions: SLIP,
  ...extra,
})
const person = (id: string, periods: SalaryPeriod[], extra: Partial<SalaryPerson> = {}) =>
  ({
    id,
    name: `Person ${id}`,
    role: 'nurse',
    staffId: `MMC-S-000${id}`,
    active: true,
    amount: 300000,
    intervalKind: 'monthly',
    customEvery: null,
    customUnit: null,
    anchorOn: '2026-01-01',
    payDay: 28,
    payeMode: 'normal',
    deductions: [],
    note: null,
    setAt: null,
    setBy: null,
    contractEnd: null,
    periods,
    paidThisYear: 0,
    overdue: 0,
    nextDue: null,
    ...extra,
  }) as SalaryPerson

const A = person('1', [
  period('01', 'paid'),
  // paid in March for February, with a loan of 20,000 taken too and 200,000 handed over
  period('02', 'paid', {
    paidOn: '2026-03-03',
    net: 205964,
    paidAmount: 200000,
    deductions: [...SLIP, line('loan', 20000, 0, true)],
  }),
  period('03', 'overdue'),
  period('04', 'due'),
  period('05', 'skipped'),
])
const B = person('2', [period('01', 'paid'), period('02', 'due')])

const t = (k: string, o?: Record<string, unknown>) =>
  o && 'defaultValue' in o && k.startsWith('staff.roles') ? String(o.defaultValue) : k
const user = { id: 'u', name: 'The accountant', role: 'cashier' } as unknown as StaffUser
const rule = (code: string, er: number | null, yr: number | null): DeductionRule => ({
  id: `r-${code}`,
  code,
  name: code,
  agency: code === 'paye' ? 'rra' : 'rssb',
  base: code === 'cbhi' ? 'net' : 'gross',
  defaultOn: true,
  active: true,
  note: null,
  sortOrder: 10,
  current: null,
  rates:
    code === 'paye'
      ? []
      : [
          {
            validFrom: '2025-01-01',
            employeeRate: er,
            employeeAmount: null,
            employerRate: yr,
            employerAmount: null,
          },
        ],
  people: 2,
})
const RULES = [rule('paye', null, null), rule('pension', 6, 6), rule('cbhi', 0.5, null)]

describe('the salaries of a year added up (0263)', () => {
  it('counts only what was paid, in the month it was paid; the rest is still to pay', () => {
    const a = salaryAnalysis([A, B])
    expect(a.totals.periods).toBe(3)
    expect(a.totals.gross).toBe(900000)
    expect(a.totals.taken).toBe(74036 + 94036 + 74036)
    expect(a.totals.net).toBe(225964 + 205964 + 225964)
    // what was handed over: 200,000 was typed for February
    expect(a.totals.paid).toBe(225964 + 200000 + 225964)
    expect(a.totals.clinic).toBe(3 * 24900)
    expect(a.totals.cost).toBe(900000 + 3 * 24900)
    expect(a.byMonth.map((m) => [m.month, m.periods])).toEqual([
      ['2026-01', 2],
      ['2026-03', 1],
    ])
    expect(a.toPayPeriods).toBe(3)
    expect(a.toPay).toBe(3 * 225964)
    expect(a.overdue).toBe(1)
    expect(a.skipped).toBe(1)
  })

  it('adds each deduction up, the employee’s part and the clinic’s part', () => {
    const a = salaryAnalysis([A, B])
    const by = Object.fromEntries(a.byDeduction.map((d) => [d.key, [d.employee, d.clinic]]))
    expect(by.paye).toEqual([162000, 0])
    expect(by.pension).toEqual([54000, 54000])
    expect(by.hazard).toEqual([0, 18000])
    expect(by['r-loan']).toEqual([20000, 0])
    // the lines of the slips add up to what was taken and what was added
    expect(a.byDeduction.reduce((s, d) => s + d.employee, 0)).toBe(a.totals.taken)
    expect(a.byDeduction.reduce((s, d) => s + d.clinic, 0)).toBe(a.totals.clinic)
  })

  it('one line per employee, with the share of the cost', () => {
    const a = salaryAnalysis([A, B])
    expect(a.byPerson.map((p) => [p.name, p.periods, p.toPayPeriods])).toEqual([
      ['Person 1', 2, 2],
      ['Person 2', 1, 1],
    ])
    expect(shareOf(a.byPerson[0]!.cost, a.totals.cost)).toBe(66.7)
    expect(shareOf(5, 0)).toBe(0)
  })

  it('the pay that shows the structure: the next to pay, else the last overdue, else the last paid', () => {
    expect(structurePeriod(A)?.periodStart).toBe('2026-04-01')
    expect(
      structurePeriod(person('3', [period('01', 'paid'), period('02', 'overdue')]))?.status,
    ).toBe('overdue')
    expect(structurePeriod(person('4', [period('01', 'paid'), period('02', 'paid')]))?.dueOn).toBe(
      '2026-02-28',
    )
    expect(structurePeriod(person('5', []))).toBeNull()
  })

  it('the columns of what is taken: only what takes something from the employee', () => {
    const paid = paidPeriods(A)
    expect(paid.map((x) => x.paidOn)).toEqual(['2026-01-28', '2026-03-03'])
    expect(takenColumns(paid).map((c) => c.key)).toEqual([
      'paye',
      'pension',
      'maternity',
      'cbhi',
      'r-loan',
    ])
    expect(takenFor(paid[0]!, 'r-loan')).toBe(0)
    expect(takenFor(paid[1]!, 'r-loan')).toBe(20000)
  })
})

describe('the salary papers (0263)', () => {
  const Y = yearRange(2026)

  it('payment history of one employee: the pays paid, what waits, the deductions', () => {
    const r = salaryHistoryReport([A], Y, CLINIC_PROFILE, user, t)
    expect(r.code).toBe('SPH')
    expect(r.orientation).toBe('landscape')
    const [paid, waiting, byDeduction] = r.sections[0]!.tables
    expect(paid!.rows).toHaveLength(2)
    // another amount was handed over once: its own column
    expect(paid!.columns.map((c) => c.label)).toContain('accounts.salaries.paidAmount')
    const loan = paid!.columns.findIndex((c) => c.label === 'loan')
    expect(paid!.rows.map((row) => row[loan])).toEqual([null, 20000])
    expect(waiting!.rows.map((row) => row[5])).toEqual([
      'accounts.status.overdue',
      'accounts.status.due',
      'accounts.status.skipped',
    ])
    expect(waiting!.rows[2]![6]).toBe('unpaid leave')
    expect(byDeduction!.rows).toHaveLength(6)
    expect(r.figures!.map((f) => f.value)).toEqual([
      600000,
      168072,
      431928,
      49800,
      649800,
      2 * 225964,
    ])
  })

  it('without another amount handed over, the history has no "amount paid" column', () => {
    const r = salaryHistoryReport([B], Y, CLINIC_PROFILE, user, t)
    const labels = r.sections[0]!.tables[0]!.columns.map((c) => c.label)
    expect(labels).not.toContain('accounts.salaries.paidAmount')
    expect(r.sections[0]!.tables[1]!.title).toBe('accounts.report.notPaidTable')
  })

  it('salary structure of one employee: each line with how it is counted', () => {
    const r = salaryStructureReport([A], RULES, Y, CLINIC_PROFILE, user, t)
    expect(r.code).toBe('SST')
    const rows = r.sections[0]!.tables[0]!.rows
    expect(rows[0]).toEqual(['accounts.analysis.gross', '', '', 300000, null])
    expect(rows[1]![2]).toContain('accounts.deductions.byBands')
    expect(rows[1]![3]).toBe(-54000)
    expect(rows[2]![2]).toContain('accounts.deductions.rateShares')
    expect(rows.at(-2)).toEqual(['accounts.salaries.net', '', '', 225964, 24900])
    expect(rows.at(-1)![3]).toBe(324900)
  })

  it('salary structure of all: one line each, totals only at the same interval', () => {
    const same = salaryStructureReport([A, B], RULES, Y, CLINIC_PROFILE, user, t)
    const first = same.sections[0]!.tables[0]!
    expect(first.rows).toHaveLength(2)
    expect(first.totals?.length).toBeGreaterThan(0)
    expect(same.sections[0]!.tables[1]!.rows).toHaveLength(3)
    const weekly = person('6', [period('01', 'due')], { intervalKind: 'weekly' })
    const mixed = salaryStructureReport([A, weekly], [], Y, CLINIC_PROFILE, user, t)
    expect(mixed.sections[0]!.tables[0]!.totals).toBeUndefined()
    // the rules still loading: the paper comes without their table
    expect(mixed.sections[0]!.tables).toHaveLength(1)
  })

  it('analysis: by month, by deduction and by employee for all; no employee table for one', () => {
    const all = salaryAnalysisReport([A, B], null, Y, CLINIC_PROFILE, user, t)
    expect(all.sections[0]!.tables.map((x) => x.title)).toEqual([
      'accounts.analysis.byMonth',
      'accounts.analysis.byDeduction',
      'accounts.analysis.byEmployee',
    ])
    expect(all.sections[0]!.tables[0]!.rows[0]).toEqual([
      '01/2026',
      2,
      600000,
      148072,
      451928,
      49800,
      649800,
    ])
    const one = salaryAnalysisReport([A, B], B, Y, CLINIC_PROFILE, user, t)
    expect(one.sections[0]!.tables).toHaveLength(2)
    expect(one.title).toBe('accounts.report.analysisTitleOne')
  })

  it('every word of the papers and of the panel exists in the three languages', () => {
    const keys = [
      ...Object.keys(en.accounts.analysis)
        .filter((k) => k !== 'papers' && k !== 'periodKinds')
        .map((k) => `analysis.${k}`),
      ...Object.keys(en.accounts.analysis.papers).map((k) => `analysis.papers.${k}`),
      ...Object.keys(en.accounts.analysis.periodKinds).map((k) => `analysis.periodKinds.${k}`),
      ...[
        'historyTitle',
        'historySummary',
        'paidTable',
        'notPaidTable',
        'structureTitle',
        'structureTitleOne',
        'structureSummary',
        'structureSummaryOne',
        'structureTable',
        'rulesTable',
        'howCounted',
        'line',
        'appliesTo',
        'analysisTitle',
        'analysisTitleOne',
        'analysisSummary',
      ].map((k) => `report.${k}`),
    ]
    const at = (o: unknown, path: string) =>
      path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown> | undefined)?.[k], o)
    for (const lang of [en, fr, rw])
      for (const k of keys) expect(typeof at(lang.accounts, k), k).toBe('string')
  })
})

describe('the days a salary paper covers (0264)', () => {
  it('a year and a month as days, with their short word', () => {
    expect(yearRange(2026)).toEqual({ from: '2026-01-01', to: '2026-12-31', name: '2026' })
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28', name: '02/2026' })
    expect(monthRange('2028-02').to).toBe('2028-02-29')
    expect(monthRange('2026-12').to).toBe('2026-12-31')
  })

  it('a pay counts on the day it was paid, else on its pay date', () => {
    expect(payDay(period('01', 'paid', { paidOn: '2026-02-03' }))).toBe('2026-02-03')
    expect(payDay(period('03', 'overdue'))).toBe('2026-03-28')
  })

  it('keeps the pays of the days asked for only, and the employee even with none', () => {
    const [a, b] = inRange([A, B], '2026-02-01', '2026-03-31')
    // February paid, March overdue; January, April and May are outside
    expect(a!.periods.map((x) => x.periodStart)).toEqual(['2026-02-01', '2026-03-01'])
    expect(b!.periods.map((x) => x.status)).toEqual(['due'])
    const [none] = inRange([B], '2027-01-01', '2027-01-31')
    expect(none!.periods).toEqual([])
    expect(none!.name).toBe(B.name)
  })

  it('several years as one list: each person once, each pay once', () => {
    const before = person('2', [period('01', 'due')], { amount: 250000 })
    const left = person('9', [period('01', 'paid')])
    const merged = mergePeople([
      [left, before],
      [A, B],
    ])
    expect(merged.map((p) => p.id).sort()).toEqual(['1', '2', '9'])
    const b = merged.find((p) => p.id === '2')!
    // the later year's person and the later year's copy of the January pay
    expect(b.amount).toBe(B.amount)
    expect(b.periods.map((x) => x.status)).toEqual(['paid', 'due'])
  })

  it('payment history of one month: what was paid in it and what was due in it', () => {
    // February: nothing (its pay was handed over in March)
    const feb = monthRange('2026-02')
    const none = salaryHistoryReport(inRange([A], feb.from, feb.to), feb, CLINIC_PROFILE, user, t)
    expect(none.sections[0]!.tables[0]!.rows).toHaveLength(0)
    expect(none.figures!.map((f) => f.value)).toEqual([0, 0, 0, 0, 0, 0])
    // March: the February pay, handed over on 3 March, and the March pay, overdue
    const mar = monthRange('2026-03')
    const r = salaryHistoryReport(inRange([A], mar.from, mar.to), mar, CLINIC_PROFILE, user, t)
    const [paid, waiting] = r.sections[0]!.tables
    expect(paid!.rows).toHaveLength(1)
    expect(paid!.rows[0]![0]).toBe('2026-02-01')
    expect(waiting!.title).toBe('accounts.report.notPaidTable')
    expect(waiting!.rows).toHaveLength(1)
    expect(r.periodKey).toContain('20260301')
  })

  it('payment history of all employees: each line says whose pay it is', () => {
    const r = salaryHistoryReport([A, B], yearRange(2026), CLINIC_PROFILE, user, t)
    const [paid, waiting] = r.sections[0]!.tables
    expect(paid!.columns[0]!.label).toBe('accounts.salaries.cols.employee')
    expect(paid!.rows).toHaveLength(3)
    expect(paid!.rows.map((row) => row[0])).toEqual([A.name, B.name, A.name])
    expect(waiting!.columns[0]!.label).toBe('accounts.salaries.cols.employee')
    expect(waiting!.rows).toHaveLength(4)
    expect(r.title).toBe('accounts.report.historyTitle')
  })

  it('no paper carries a box explaining how the figures are counted', () => {
    const Y = yearRange(2026)
    for (const r of [
      salaryHistoryReport([A], Y, CLINIC_PROFILE, user, t),
      salaryStructureReport([A, B], RULES, Y, CLINIC_PROFILE, user, t),
      salaryAnalysisReport([A, B], null, Y, CLINIC_PROFILE, user, t),
    ]) {
      expect('notes' in r).toBe(false)
      expect(r.sections.flatMap((s) => s.tables).every((x) => !x.note)).toBe(true)
    }
  })
})
