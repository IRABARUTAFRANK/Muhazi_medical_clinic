import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { isoDate } from '@mmc/shared'
import { Field } from '@/components/ui/field'
import { Seg } from '@/components/ui/seg'
import { Select } from '@/components/ui/select'
import { useDataYears, type DashboardRange } from '@/lib/api/dashboard'
import { periodYear, type Period } from '@/lib/period'
import { cn } from '@/lib/utils'

/**
 * 0161: the year, always in sight beside the period: this year by default; another year of
 * the clinic's data is chosen here (that whole year), without opening Custom. The years run
 * from the first visit's to this one.
 */
export function PeriodYear({ period, className }: { period: Period; className?: string }) {
  const { t } = useTranslation()
  const years = useDataYears()
  const thisYear = new Date().getFullYear()
  const shown = periodYear(period)
  const pick = (y: number) => {
    if (y === thisYear) period.setRange('year')
    else period.setCustom({ from: `${y}-01-01`, to: `${y}-12-31` })
  }
  const options = [...new Set([...years, thisYear, ...(shown ? [shown] : [])])].sort(
    (a, b) => b - a,
  )
  // the same track as the choices beside it (0168): "Year" and the year, one row, one height
  return (
    <label
      className={cn(
        'border-border bg-surface inline-flex min-h-9 items-center gap-1.5 rounded-md border p-0.5 pl-2.5',
        className,
      )}
    >
      <span className="text-ink-3 text-[13px] font-medium">{t('dashboard.year')}</span>
      <select
        className="border-border bg-card text-primary focus-visible:ring-primary/20 h-8 rounded border px-2 text-[13px] font-semibold focus-visible:ring-2 focus-visible:outline-none"
        value={shown ? String(shown) : ''}
        onChange={(e) => e.target.value && pick(Number(e.target.value))}
        aria-label={t('dashboard.year')}
      >
        {!shown && <option value="">—</option>}
        {options.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
    </label>
  )
}

/** The six choices, for a toolbar, with the year beside them (0161). `children` (a refresh
 *  button) stay beside the year when the choices take a whole line (0243). */
export function PeriodSeg({
  period,
  className,
  children,
}: {
  period: Period
  className?: string
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <div className={cn('flex max-w-full flex-wrap items-center gap-2', className)}>
      <Seg<DashboardRange>
        className="max-w-full flex-wrap"
        label={t('dashboard.dateRange')}
        value={period.range}
        onChange={period.setRange}
        options={[
          { value: 'today', label: t('dashboard.ranges.today') },
          { value: 'week', label: t('dashboard.ranges.week') },
          { value: 'month', label: t('dashboard.ranges.month') },
          { value: 'year', label: t('dashboard.ranges.year') },
          { value: 'all', label: t('dashboard.ranges.all') },
          { value: 'custom', label: t('dashboard.ranges.custom') },
        ]}
      />
      <PeriodYear period={period} />
      {children}
    </div>
  )
}

/** "Custom": a whole year (quick buttons: the years that have data), a whole month, or two
 *  dates. Shown only while Custom is chosen. */
export function PeriodCustom({ period, className }: { period: Period; className?: string }) {
  const { t } = useTranslation()
  const years = useDataYears()
  if (period.range !== 'custom') return null
  const { custom, setCustom } = period
  const today = isoDate(new Date())
  const pickMonth = (ym: string) => {
    const [y, m] = ym.split('-').map(Number)
    if (!y || !m) return
    const last = new Date(y, m, 0)
    setCustom({
      from: isoDate(new Date(y, m - 1, 1)),
      to: isoDate(last > new Date() ? new Date() : last),
    })
  }
  // a whole year: 1 January to 31 December (this year: up to today)
  const pickYear = (y: number) =>
    setCustom({
      from: `${y}-01-01`,
      to: `${y}-12-31` > today ? today : `${y}-12-31`,
    })
  // the clinic's years, newest first: from the first visit's year to this one (grows each 1 January)
  const allYears = [...years].reverse()
  // the year whose whole span (this year: up to today) is chosen now
  const chosenYear = allYears.find(
    (y) =>
      custom.from === `${y}-01-01` &&
      (custom.to === `${y}-12-31` || (custom.to === today && today.startsWith(`${y}-`))),
  )
  return (
    // a phone: two fields per row, each the width of its half, "or" on a line of its own
    <div className={cn('grid grid-cols-2 items-end gap-3 sm:flex sm:flex-wrap', className)}>
      <Select
        label={t('dashboard.custom.year')}
        value={chosenYear ? String(chosenYear) : ''}
        onChange={(e) => e.target.value && pickYear(Number(e.target.value))}
        wrapperClassName="min-w-0 sm:w-36"
      >
        <option value="">—</option>
        {allYears.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </Select>
      <Field
        label={t('dashboard.custom.month')}
        type="month"
        value={custom.from.slice(0, 7)}
        max={today.slice(0, 7)}
        onChange={(e) => e.target.value && pickMonth(e.target.value)}
        wrapperClassName="min-w-0 sm:w-44"
      />
      <span className="text-ink-3 text-[14px] max-sm:col-span-2 sm:pb-2.5">
        {t('dashboard.custom.or')}
      </span>
      <Field
        label={t('history.from')}
        type="date"
        value={custom.from}
        max={custom.to}
        onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })}
        wrapperClassName="min-w-0 sm:w-44"
      />
      <Field
        label={t('history.to')}
        type="date"
        value={custom.to}
        min={custom.from}
        max={today}
        onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })}
        wrapperClassName="min-w-0 sm:w-44"
      />
      <span className="text-ink-2 text-[14px] font-medium max-sm:col-span-2 sm:pb-2.5">
        {period.label}
      </span>
    </div>
  )
}

/** Both together, for a filter area inside a page. */
export function PeriodFilter({ period, className }: { period: Period; className?: string }) {
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      <PeriodSeg period={period} className="self-start" />
      <PeriodCustom period={period} />
    </div>
  )
}
