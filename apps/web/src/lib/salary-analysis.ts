import type { Agency, SalaryPeriod, SalaryPerson } from '@/lib/api/accounts'

/**
 * 0263: the salaries of a year added up, for every employee or for one — the figures of the
 * Salaries tab's analysis and of its papers. Only a salary PAID counts in the sums, in the month
 * it was paid (the month RRA and RSSB are handed its deductions for); what is due or overdue is
 * "still to pay".
 *   gross   the pay before anything is taken off
 *   taken   what was kept from the gross (PAYE, the employee's parts)
 *   net     the gross less what was taken
 *   paid    what was handed to the employee (the net, unless another amount was typed)
 *   clinic  what the clinic adds on top of the gross (its own parts)
 *   cost    gross + clinic
 */
export interface PayTotals {
  periods: number
  gross: number
  taken: number
  net: number
  paid: number
  clinic: number
  cost: number
}
export interface MonthTotals extends PayTotals {
  /** yyyy-mm of the payment */
  month: string
}
export interface DeductionTotals {
  key: string
  code: string | null
  name: string
  agency: Agency
  employee: number
  clinic: number
}
export interface PersonTotals extends PayTotals {
  id: string
  name: string
  role: string
  staffId: string | null
  toPay: number
  toPayPeriods: number
  overdue: number
}
export interface SalaryAnalysis {
  totals: PayTotals
  /** the net of the periods due or overdue */
  toPay: number
  toPayPeriods: number
  overdue: number
  skipped: number
  byMonth: MonthTotals[]
  byDeduction: DeductionTotals[]
  byPerson: PersonTotals[]
}

const zero = (): PayTotals => ({
  periods: 0,
  gross: 0,
  taken: 0,
  net: 0,
  paid: 0,
  clinic: 0,
  cost: 0,
})
const add = (to: PayTotals, x: SalaryPeriod) => {
  to.periods += 1
  to.gross += x.gross
  to.taken += x.gross - x.net
  to.net += x.net
  to.paid += x.paidAmount ?? x.net
  to.clinic += x.employerTotal
  to.cost += x.gross + x.employerTotal
}
const waits = (x: SalaryPeriod) => x.status === 'due' || x.status === 'overdue'
/** The key of a pay slip line: the built-in rule's code, else the clinic's own rule. */
export const lineKey = (l: { code: string | null; ruleId: string }) => l.code ?? l.ruleId

/** The periods of an employee that were paid, in the order they were paid. */
export const paidPeriods = (p: SalaryPerson) =>
  p.periods
    .filter((x) => x.status === 'paid')
    .sort((a, b) => ((a.paidOn ?? a.dueOn) < (b.paidOn ?? b.dueOn) ? -1 : 1))

export function salaryAnalysis(people: SalaryPerson[]): SalaryAnalysis {
  const totals = zero()
  const months = new Map<string, MonthTotals>()
  const lines = new Map<string, DeductionTotals>()
  const byPerson: PersonTotals[] = []
  let toPay = 0
  let toPayPeriods = 0
  let overdue = 0
  let skipped = 0
  for (const p of people) {
    const mine: PersonTotals = {
      ...zero(),
      id: p.id,
      name: p.name,
      role: p.role,
      staffId: p.staffId,
      toPay: 0,
      toPayPeriods: 0,
      overdue: 0,
    }
    for (const x of p.periods) {
      if (x.status === 'skipped') skipped += 1
      if (waits(x)) {
        mine.toPay += x.net
        mine.toPayPeriods += 1
        if (x.status === 'overdue') mine.overdue += 1
      }
      if (x.status !== 'paid') continue
      add(totals, x)
      add(mine, x)
      const month = (x.paidOn ?? x.dueOn).slice(0, 7)
      let m = months.get(month)
      if (!m) months.set(month, (m = { ...zero(), month }))
      add(m, x)
      for (const l of x.deductions) {
        if (!l.employee && !l.employer) continue
        const key = lineKey(l)
        let d = lines.get(key)
        if (!d)
          lines.set(
            key,
            (d = { key, code: l.code, name: l.name, agency: l.agency, employee: 0, clinic: 0 }),
          )
        d.employee += l.employee
        d.clinic += l.employer
      }
    }
    toPay += mine.toPay
    toPayPeriods += mine.toPayPeriods
    overdue += mine.overdue
    byPerson.push(mine)
  }
  return {
    totals,
    toPay,
    toPayPeriods,
    overdue,
    skipped,
    byMonth: [...months.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
    byDeduction: [...lines.values()],
    byPerson,
  }
}

/**
 * 0264: the days a paper or the analysis covers. `name` is the short word for a title: "2026" for
 * a whole year, "11/2026" for a month, empty for chosen dates (the period line says them).
 */
export interface PayRange {
  from: string
  to: string
  name: string
}
export const yearRange = (year: number): PayRange => ({
  from: `${year}-01-01`,
  to: `${year}-12-31`,
  name: String(year),
})
/** The month yyyy-mm, from its first to its last day. */
export function monthRange(month: string): PayRange {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate()
  return {
    from: `${month}-01`,
    to: `${month}-${String(last).padStart(2, '0')}`,
    name: `${month.slice(5, 7)}/${month.slice(0, 4)}`,
  }
}
/** The day a pay counts on: the day it was paid, else its pay date. */
export const payDay = (x: SalaryPeriod) => (x.status === 'paid' ? (x.paidOn ?? x.dueOn) : x.dueOn)

/** The employees with only their pays of the days from..to. */
export function inRange(people: SalaryPerson[], from: string, to: string): SalaryPerson[] {
  return people.map((p) => ({
    ...p,
    periods: p.periods.filter((x) => payDay(x) >= from && payDay(x) <= to),
  }))
}

/**
 * The employees of several years as one list: each person once (as the latest year has them),
 * each pay once, in the order of the pay periods. A pay that two years both carry is taken from
 * the later one.
 */
export function mergePeople(years: SalaryPerson[][]): SalaryPerson[] {
  const people = new Map<string, SalaryPerson>()
  const pays = new Map<string, Map<string, SalaryPeriod>>()
  for (const list of years)
    for (const p of list) {
      people.set(p.id, p)
      let mine = pays.get(p.id)
      if (!mine) pays.set(p.id, (mine = new Map()))
      for (const x of p.periods) mine.set(x.periodStart, x)
    }
  return [...people.values()].map((p) => ({
    ...p,
    periods: [...pays.get(p.id)!.values()].sort((a, b) => (a.periodStart < b.periodStart ? -1 : 1)),
  }))
}

/** A part of a whole in percent with one decimal (0 when there is no whole). */
export const shareOf = (part: number, whole: number) =>
  whole > 0 ? Math.round((part / whole) * 1000) / 10 : 0

/**
 * The pay that shows how a salary is made up today: the next one to pay (the database worked
 * its slip out with the rules of its pay date), else the last overdue one, else the last paid.
 */
export function structurePeriod(p: SalaryPerson): SalaryPeriod | null {
  const byDue = [...p.periods].sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1))
  return (
    byDue.find((x) => x.status === 'due') ??
    byDue.filter((x) => x.status === 'overdue').pop() ??
    byDue.filter((x) => x.status === 'paid').pop() ??
    null
  )
}

/** The deductions that take something from the employee in these periods, in slip order. */
export function takenColumns(periods: SalaryPeriod[]) {
  const cols = new Map<string, { key: string; code: string | null; name: string }>()
  for (const x of periods)
    for (const l of x.deductions)
      if (l.employee && !cols.has(lineKey(l)))
        cols.set(lineKey(l), { key: lineKey(l), code: l.code, name: l.name })
  return [...cols.values()]
}
/** What a slip takes from the employee for one deduction (0 when it has no such line). */
export const takenFor = (x: SalaryPeriod, key: string) =>
  x.deductions.filter((l) => lineKey(l) === key).reduce((s, l) => s + l.employee, 0)
