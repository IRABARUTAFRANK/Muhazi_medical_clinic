import { useMemo, useState } from 'react'
import { formatDate } from '@mmc/shared'
import { useSalaryOverviews, type SalaryPerson } from '@/lib/api/accounts'
import { kigaliToday } from '@/lib/clock'
import { inRange, mergePeople, monthRange, yearRange, type PayRange } from '@/lib/salary-analysis'

/**
 * 0264: the days the salary analysis and its papers cover — the year of the tab (as before), one
 * month, or two chosen dates. A month or dates can leave the year of the tab (a payment history
 * from October to March): the years they touch are read, and the one before (a December pay
 * handed over in January).
 */
export type PayRangeKind = 'year' | 'month' | 'dates'
export const PAY_RANGE_KINDS: PayRangeKind[] = ['year', 'month', 'dates']
/** Chosen dates reach back this many years at most. */
const MAX_YEARS = 6
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/
const DAY = /^\d{4}-\d{2}-\d{2}$/

export interface PayRangeState {
  year: number
  kind: PayRangeKind
  setKind: (k: PayRangeKind) => void
  month: string
  setMonth: (m: string) => void
  from: string
  setFrom: (d: string) => void
  to: string
  setTo: (d: string) => void
  /** The earliest day "From" takes. */
  earliest: string
  /** The days covered. */
  range: PayRange
  /** The days in words, for the screen: "2026", "11/2026", "01/10/2026 – 31/03/2027". */
  label: string
  /** The employees with the pays of those days only. */
  people: SalaryPerson[]
  loading: boolean
  error: string | null
}

/**
 * `people`: the employees of the tab's year (what "the year" shows, untouched). `onlyId`: one
 * employee's papers — the other employees are left out of a month or of chosen dates.
 */
export function usePayRange(year: number, people: SalaryPerson[], onlyId?: string): PayRangeState {
  const today = kigaliToday()
  const thisYear = Number(today.slice(0, 4))
  const monthOf = (y: number) => (y === thisYear ? today.slice(0, 7) : `${y}-12`)
  const lastDayOf = (y: number) => (y === thisYear ? today : `${y}-12-31`)
  const [kind, setKindRaw] = useState<PayRangeKind>('year')
  const [month, setMonth] = useState(() => monthOf(year))
  const [from, setFrom] = useState(`${year}-01-01`)
  const [to, setTo] = useState(() => lastDayOf(year))

  // opening "One month" or "Chosen dates" after the tab's year changed: start in that year
  const setKind = (k: PayRangeKind) => {
    if (k === 'month' && !month.startsWith(`${year}-`)) setMonth(monthOf(year))
    if (k === 'dates' && !from.startsWith(`${year}-`) && !to.startsWith(`${year}-`)) {
      setFrom(`${year}-01-01`)
      setTo(lastDayOf(year))
    }
    setKindRaw(k)
  }

  const range = useMemo<PayRange>(() => {
    if (kind === 'month' && MONTH.test(month)) return monthRange(month)
    if (kind === 'dates' && DAY.test(from) && DAY.test(to)) {
      const [a, b] = from <= to ? [from, to] : [to, from]
      const floor = `${Number(b.slice(0, 4)) - (MAX_YEARS - 1)}-01-01`
      return { from: a < floor ? floor : a, to: b, name: '' }
    }
    return yearRange(year)
  }, [kind, month, from, to, year])
  const whole = range.name === String(year)

  const years = useMemo(() => {
    if (whole) return []
    const out: number[] = []
    for (let y = Number(range.from.slice(0, 4)) - 1; y <= Number(range.to.slice(0, 4)); y++)
      out.push(y)
    return out
  }, [whole, range.from, range.to])
  const read = useSalaryOverviews(years, !whole)

  const shown = useMemo(() => {
    if (whole) return people
    if (!read.data) return []
    const known = new Set(people.map((p) => p.id))
    return inRange(mergePeople(read.data.map((o) => o.people)), range.from, range.to).filter((p) =>
      onlyId ? p.id === onlyId : p.periods.length > 0 || known.has(p.id),
    )
  }, [whole, people, read.data, range.from, range.to, onlyId])

  return {
    year,
    kind,
    setKind,
    month,
    setMonth,
    from,
    setFrom,
    to,
    setTo,
    earliest: `${thisYear - (MAX_YEARS - 1)}-01-01`,
    range,
    label: range.name || `${formatDate(new Date(range.from))} – ${formatDate(new Date(range.to))}`,
    people: shown,
    loading: !whole && read.loading,
    error: !whole && read.error ? read.error.message : null,
  }
}
