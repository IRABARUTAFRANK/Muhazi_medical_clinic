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
