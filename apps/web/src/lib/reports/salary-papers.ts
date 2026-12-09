import { formatRwf, type ClinicProfile, type StaffUser } from '@mmc/shared'
import {
  intervalWords,
  rateWords,
  type DeductionRule,
  type PayslipLine,
  type SalaryPeriod,
  type SalaryPerson,
} from '@/lib/api/accounts'
import { docDate } from '@/lib/doc-style'
import { setOn } from '@/lib/payslip'
import type { Cell, Report, ReportColumn, ReportFigure, ReportTable } from '@/lib/report'
import {
  paidPeriods,
  salaryAnalysis,
  shareOf,
  structurePeriod,
  takenColumns,
  takenFor,
  type PayRange,
} from '@/lib/salary-analysis'
import { common, periodKeyOf, periodOf, stem } from './build'

/**
 * 0263: the papers of the Salaries tab, for one employee or for all — the payment history of an
 * employee, how a salary is made up, and the analysis of a year. Each is a Report: the same
 * buttons print it as a PDF or save it as an Excel workbook.
 * 0264: each covers the days asked for (a year, a month, chosen dates): the caller hands over the
 * employees with the pays of those days only, and the days themselves.
 */

type TFn = (key: string, opts?: Record<string, unknown>) => string
const K = 'accounts.analysis'
const R = 'accounts.report'

const slug = (name: string) => name.trim().replace(/\s+/g, '-').toLowerCase()
const lineName = (t: TFn, l: { code: string | null; name: string }) =>
  l.code ? t(`accounts.deductions.builtinNames.${l.code}`, { defaultValue: l.name }) : l.name
const roleWord = (t: TFn, role: string) => t(`staff.roles.${role}`, { defaultValue: role })
/** A title whose year may be empty ("Salary analysis  · Name" → "Salary analysis · Name"). */
const tidy = (title: string) =>
  title
    .replace(/\s+/g, ' ')
    .replace(/^ · | · $/g, '')
    .trim()
const money = (label: string): ReportColumn => ({ label, kind: 'money' })
const who = (t: TFn, p: SalaryPerson) =>
  [p.name, `(${[roleWord(t, p.role), p.staffId].filter(Boolean).join(' ')})`].join(' ')

/** The six figures every salary paper opens with. */
const sixFigures = (
  t: TFn,
  a: { gross: number; taken: number; net: number; clinic: number; cost: number },
  toPay: number,
): ReportFigure[] => [
  { label: t(`${K}.gross`), value: Math.round(a.gross), unit: 'RWF' },
  { label: t(`${K}.taken`), value: Math.round(a.taken), unit: 'RWF' },
  { label: t(`${K}.net`), value: Math.round(a.net), unit: 'RWF' },
  { label: t(`${K}.clinic`), value: Math.round(a.clinic), unit: 'RWF' },
  { label: t(`${K}.cost`), value: Math.round(a.cost), unit: 'RWF' },
  { label: t(`${K}.toPay`), value: Math.round(toPay), unit: 'RWF' },
]

/** What was taken and added, deduction by deduction. */
const byDeductionTable = (
  t: TFn,
  rows: { code: string | null; name: string; agency: string; employee: number; clinic: number }[],
): ReportTable => ({
  title: t(`${K}.byDeduction`),
  columns: [
    { label: t('accounts.deductions.cols.name'), pdfWidth: '40%' },
    { label: t('accounts.deductions.agency'), nowrap: true },
    money(t('accounts.deductions.cols.employee')),
    money(t('accounts.deductions.cols.employer')),
    money(t('report.total')),
  ],
  rows: rows.map((d) => [
    lineName(t, d),
    t(`accounts.deductions.agencies.${d.agency}`),
    d.employee,
    d.clinic,
    d.employee + d.clinic,
  ]),
  totals: [2, 3, 4],
})

/**
 * The salaries paid in the days asked for, pay by pay, with what was taken from each: of one
 * employee, or of all (then each line says whose pay it is).
 */
export function salaryHistoryReport(
  people: SalaryPerson[],
  range: PayRange,
  clinic: ClinicProfile,
  user: StaffUser,
  t: TFn,
): Report {
  const base = common(t, clinic, user)
  const { from, to } = range
  const one = people.length === 1 ? people[0]! : null
  const a = salaryAnalysis(people)
  const paid = people
    .flatMap((p) => paidPeriods(p).map((x) => ({ p, x })))
    .sort((m, n) => ((m.x.paidOn ?? m.x.dueOn) < (n.x.paidOn ?? n.x.dueOn) ? -1 : 1))
  const cols = takenColumns(paid.map((v) => v.x))
  // the amount handed over is its own column only when one differs from the net
  const other = paid.some(({ x }) => x.paidAmount != null && x.paidAmount !== x.net)
  const whose: ReportColumn[] = one
    ? []
    : [{ label: t('accounts.salaries.cols.employee'), pdfWidth: '15%' }]
  const columns: ReportColumn[] = [
    ...whose,
    { label: t(`${R}.periodStart`), kind: 'date' },
    { label: t(`${R}.periodEnd`), kind: 'date' },
    { label: t('accounts.salaries.paidOn'), kind: 'date' },
    money(t(`${K}.gross`)),
    ...cols.map((c) => money(lineName(t, c))),
    money(t(`${K}.taken`)),
    money(t(other ? 'accounts.salaries.net' : `${K}.net`)),
    ...(other ? [money(t('accounts.salaries.paidAmount'))] : []),
    { label: t('report.cols.method'), nowrap: true },
    { label: t('report.cols.reference'), under: true },
    { label: t('report.cols.by') },
  ]
  const rows: Cell[][] = paid.map(({ p, x }) => [
    ...(one ? [] : [p.name]),
    x.periodStart,
    x.periodEnd,
    x.paidOn,
    x.gross,
    ...cols.map((c) => takenFor(x, c.key) || null),
    x.gross - x.net,
    x.net,
    ...(other ? [x.paidAmount ?? x.net] : []),
    x.method ? base.doc.method(x.method) : null,
    x.reference,
    x.paidBy,
  ])
  const moneyCols = columns.flatMap((c, i) => (c.kind === 'money' ? [i] : []))
  const waiting = people.flatMap((p) =>
    p.periods.filter((x) => x.status !== 'paid').map((x) => ({ p, x })),
  )
  const tables: ReportTable[] = [{ title: t(`${R}.paidTable`), columns, rows, totals: moneyCols }]
  if (waiting.length > 0)
    tables.push({
      title: t(`${R}.notPaidTable`),
      columns: [
        ...whose,
        { label: t(`${R}.periodStart`), kind: 'date' },
        { label: t(`${R}.periodEnd`), kind: 'date' },
        { label: t('accounts.salaries.cols.dueOn'), kind: 'date' },
        money(t(`${K}.gross`)),
        money(t('accounts.salaries.net')),
        { label: t('accounts.salaries.cols.status'), nowrap: true },
        { label: t('accounts.salaries.reason') },
      ],
      rows: waiting.map(({ p, x }) => [
        ...(one ? [] : [p.name]),
        x.periodStart,
        x.periodEnd,
        x.dueOn,
        x.gross,
        x.net,
        t(`accounts.status.${x.status}`),
        x.status === 'skipped' ? x.note : null,
      ]),
    })
  if (a.byDeduction.length > 0) tables.push(byDeductionTable(t, a.byDeduction))
  return {
    ...base,
    title: t(`${R}.historyTitle`, { name: one ? one.name : t(`${K}.all`) }),
    period: periodOf(from, to, t),
    code: 'SPH',
    periodKey: periodKeyOf(from, to),
    fileName: stem(one ? `salary-history-${slug(one.name)}` : 'salary-history', from, to),
    figures: sixFigures(t, a.totals, a.toPay),
    summaryText: one
      ? t(`${R}.historySummary`, {
          who: who(t, one),
          salary: formatRwf(Math.round(one.amount)),
          interval: intervalWords(t, one.intervalKind, one.customEvery, one.customUnit),
          from: docDate(one.anchorOn),
          count: a.totals.periods,
        })
      : t(`${R}.analysisSummary`, {
          count: a.totals.periods,
          gross: formatRwf(Math.round(a.totals.gross)),
          taken: formatRwf(Math.round(a.totals.taken)),
          net: formatRwf(Math.round(a.totals.paid)),
          clinic: formatRwf(Math.round(a.totals.clinic)),
        }),
    orientation: 'landscape',
    sections: [{ name: t(`${K}.papers.history`), tables }],
  }
}

/** "Employee 6% · Clinic 6% · the gross pay", from the rates in force on the pay date. */
const howCounted = (t: TFn, l: PayslipLine, rules: DeductionRule[], on: string) => {
  const base = t(`accounts.deductions.bases.${l.base}`)
  if (l.code === 'paye') return `${t('accounts.deductions.byBands')} · ${base}`
  const rule = rules.find((r) => r.id === l.ruleId || (r.code != null && r.code === l.code))
  const rate = rule ? setOn(rule.rates, on) : null
  if (!rate) return base
  const shares = t('accounts.deductions.rateShares', {
    employee: rateWords(t, rate.employeeRate, rate.employeeAmount),
    employer: rateWords(t, rate.employerRate, rate.employerAmount),
  })
  return `${shares} · ${base}`
}

/**
 * How a salary is made up: for one employee the lines of the pay with how each is counted; for
 * all, one line per employee. `rules` (the deductions of the Rules tab) may still be loading.
 * With the pays of chosen days only, the pay shown is one of those days.
 */
export function salaryStructureReport(
  people: SalaryPerson[],
  rules: DeductionRule[],
  range: PayRange,
  clinic: ClinicProfile,
  user: StaffUser,
  t: TFn,
): Report {
  const base = common(t, clinic, user)
  const { from, to } = range
  const withPay = people
    .map((p) => ({ p, x: structurePeriod(p) }))
    .filter((v): v is { p: SalaryPerson; x: SalaryPeriod } => v.x != null)
  const sum = (f: (x: SalaryPeriod) => number) => withPay.reduce((s, v) => s + f(v.x), 0)
  const figures: ReportFigure[] = [
    { label: t(`${K}.gross`), value: Math.round(sum((x) => x.gross)), unit: 'RWF' },
    { label: t(`${K}.taken`), value: Math.round(sum((x) => x.gross - x.net)), unit: 'RWF' },
    { label: t('accounts.salaries.net'), value: Math.round(sum((x) => x.net)), unit: 'RWF' },
    { label: t(`${K}.clinic`), value: Math.round(sum((x) => x.employerTotal)), unit: 'RWF' },
    {
      label: t(`${K}.cost`),
      value: Math.round(sum((x) => x.gross + x.employerTotal)),
      unit: 'RWF',
    },
  ]
  const shared = {
    ...base,
    period: periodOf(from, to, t),
    code: 'SST',
    periodKey: periodKeyOf(from, to),
    figures,
  }
  const one = people.length === 1 ? withPay[0] : undefined
  if (one) {
    const { p, x } = one
    const rows: Cell[][] = [
      [t(`${K}.gross`), '', '', x.gross, null],
      ...x.deductions.map((l) => [
        lineName(t, l),
        t(`accounts.deductions.agencies.${l.agency}`),
        // a paid salary was worked out on the day it was paid
        howCounted(t, l, rules, x.paidOn ?? x.dueOn),
        l.employee ? -l.employee : null,
        l.employer || null,
      ]),
      [t('accounts.salaries.net'), '', '', x.net, x.employerTotal],
      [t(`${K}.cost`), '', '', x.gross + x.employerTotal, null],
    ]
    return {
      ...shared,
      title: t(`${R}.structureTitleOne`, { name: p.name }),
      fileName: stem(`salary-structure-${slug(p.name)}`, from, to),
      summaryText: t(`${R}.structureSummaryOne`, {
        who: who(t, p),
        interval: intervalWords(t, p.intervalKind, p.customEvery, p.customUnit),
        from: docDate(p.anchorOn),
        paye: t(`accounts.salaries.payeModes.${p.payeMode}`),
        date: docDate(x.dueOn),
      }),
      sections: [
        {
          name: t(`${K}.papers.structure`),
          tables: [
            {
              title: t(`${R}.structureTable`),
              columns: [
                { label: t(`${R}.line`), pdfWidth: '26%' },
                { label: t('accounts.deductions.agency'), nowrap: true },
                { label: t(`${R}.howCounted`), pdfWidth: '34%' },
                money(t('accounts.deductions.cols.employee')),
                money(t('accounts.deductions.cols.employer')),
              ],
              rows,
            },
          ],
        },
      ],
    }
  }
  const cols = takenColumns(withPay.map((v) => v.x))
  const columns: ReportColumn[] = [
    { label: t('accounts.salaries.cols.employee'), pdfWidth: '18%' },
    { label: t('report.cols.role'), nowrap: true },
    { label: t('accounts.salaries.cols.interval') },
    money(t(`${K}.gross`)),
    ...cols.map((c) => money(lineName(t, c))),
    money(t(`${K}.taken`)),
    money(t('accounts.salaries.net')),
    money(t(`${K}.clinic`)),
    money(t(`${K}.cost`)),
  ]
  // a sum of pays means something only when everyone is paid at the same rhythm
  const interval = (p: SalaryPerson) =>
    [p.intervalKind, p.customEvery ?? '', p.customUnit ?? ''].join('/')
  const sameRhythm = new Set(withPay.map((v) => interval(v.p))).size <= 1
  const active = rules.filter((r) => r.active)
  const today = new Date().toISOString().slice(0, 10)
  const tables: ReportTable[] = [
    {
      title: t(`${R}.structureTable`),
      columns,
      rows: withPay.map(({ p, x }) => [
        p.name,
        roleWord(t, p.role),
        intervalWords(t, p.intervalKind, p.customEvery, p.customUnit),
        x.gross,
        ...cols.map((c) => takenFor(x, c.key) || null),
        x.gross - x.net,
        x.net,
        x.employerTotal,
        x.gross + x.employerTotal,
      ]),
      totals: sameRhythm ? columns.flatMap((c, i) => (c.kind === 'money' ? [i] : [])) : undefined,
    },
  ]
  if (active.length > 0)
    tables.push({
      title: t(`${R}.rulesTable`),
      columns: [
        { label: t('accounts.deductions.cols.name'), pdfWidth: '30%' },
        { label: t('accounts.deductions.agency'), nowrap: true },
        { label: t('accounts.deductions.base') },
        { label: t('accounts.deductions.cols.employee') },
        { label: t('accounts.deductions.cols.employer') },
        { label: t(`${R}.appliesTo`), kind: 'number' },
      ],
      rows: active.map((r) => {
        const rate = setOn(r.rates, today) ?? r.current
        const paye = r.code === 'paye'
        return [
          lineName(t, r),
          t(`accounts.deductions.agencies.${r.agency}`),
          t(`accounts.deductions.bases.${r.base}`),
          paye
            ? t('accounts.deductions.byBands')
            : rateWords(t, rate?.employeeRate ?? null, rate?.employeeAmount ?? null),
          paye ? '—' : rateWords(t, rate?.employerRate ?? null, rate?.employerAmount ?? null),
          r.people,
        ]
      }),
    })
  return {
    ...shared,
    title: t(`${R}.structureTitle`),
    fileName: stem('salary-structure', from, to),
    summaryText: t(`${R}.structureSummary`, { count: withPay.length }),
    orientation: 'landscape',
    sections: [{ name: t(`${K}.papers.structure`), tables }],
  }
}

/**
 * The salaries paid in the days asked for added up: by month, by deduction and, for all, by
 * employee. `person`: the analysis of that employee alone.
 */
export function salaryAnalysisReport(
  people: SalaryPerson[],
  person: SalaryPerson | null,
  range: PayRange,
  clinic: ClinicProfile,
  user: StaffUser,
  t: TFn,
): Report {
  const base = common(t, clinic, user)
  const { from, to } = range
  const a = salaryAnalysis(person ? [person] : people)
  const tables: ReportTable[] = [
    {
      title: t(`${K}.byMonth`),
      columns: [
        { label: t(`${K}.month`), nowrap: true },
        { label: t(`${K}.salariesPaid`), kind: 'number' },
        money(t(`${K}.gross`)),
        money(t(`${K}.taken`)),
        money(t(`${K}.net`)),
        money(t(`${K}.clinic`)),
        money(t(`${K}.cost`)),
      ],
      rows: a.byMonth.map((m) => [
        `${m.month.slice(5, 7)}/${m.month.slice(0, 4)}`,
        m.periods,
        m.gross,
        m.taken,
        m.paid,
        m.clinic,
        m.cost,
      ]),
      totals: [1, 2, 3, 4, 5, 6],
    },
  ]
  if (a.byDeduction.length > 0) tables.push(byDeductionTable(t, a.byDeduction))
  if (!person)
    tables.push({
      title: t(`${K}.byEmployee`),
      columns: [
        { label: t('accounts.salaries.cols.employee'), pdfWidth: '20%' },
        { label: t('report.cols.role'), nowrap: true },
        { label: t(`${K}.salariesPaid`), kind: 'number' },
        money(t(`${K}.gross`)),
        money(t(`${K}.taken`)),
        money(t(`${K}.net`)),
        money(t(`${K}.clinic`)),
        money(t(`${K}.cost`)),
        { label: t(`${K}.share`), kind: 'percent' },
        money(t(`${K}.toPay`)),
      ],
      rows: a.byPerson.map((p) => [
        p.name,
        roleWord(t, p.role),
        p.periods,
        p.gross,
        p.taken,
        p.paid,
        p.clinic,
        p.cost,
        shareOf(p.cost, a.totals.cost),
        p.toPay,
      ]),
      totals: [2, 3, 4, 5, 6, 7, 9],
    })
  return {
    ...base,
    title: tidy(
      person
        ? t(`${R}.analysisTitleOne`, { year: range.name, name: person.name })
        : t(`${R}.analysisTitle`, { year: range.name }),
    ),
    period: periodOf(from, to, t),
    code: 'SAN',
    periodKey: periodKeyOf(from, to),
    fileName: stem(person ? `salary-analysis-${slug(person.name)}` : 'salary-analysis', from, to),
    figures: sixFigures(t, { ...a.totals, net: a.totals.paid }, a.toPay),
    summaryText: t(`${R}.analysisSummary`, {
      count: a.totals.periods,
      gross: formatRwf(Math.round(a.totals.gross)),
      taken: formatRwf(Math.round(a.totals.taken)),
      net: formatRwf(Math.round(a.totals.paid)),
      clinic: formatRwf(Math.round(a.totals.clinic)),
    }),
    orientation: 'landscape',
    sections: [{ name: t(`${K}.papers.analysis`), tables }],
  }
}
