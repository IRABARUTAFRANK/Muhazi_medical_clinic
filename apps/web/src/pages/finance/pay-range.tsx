import { useTranslation } from 'react-i18next'
import { PAY_RANGE_KINDS, type PayRangeKind, type PayRangeState } from './use-pay-range'

const field =
  'border-border bg-surface text-ink h-9 max-w-full min-w-0 rounded-md border px-2 text-[14px] font-medium'
const word = 'text-ink-2 text-[13px] font-semibold'

/** "Period": the year of the tab, one month, or two dates. */
export function PayRangePick({ r }: { r: PayRangeState }) {
  const { t } = useTranslation()
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
      <label className="inline-flex min-w-0 flex-wrap items-center gap-2">
        <span className={word}>{t('accounts.analysis.period')}</span>
        <select
          value={r.kind}
          onChange={(e) => r.setKind(e.target.value as PayRangeKind)}
          className={field}
        >
          {PAY_RANGE_KINDS.map((k) => (
            <option key={k} value={k}>
              {t(`accounts.analysis.periodKinds.${k}`, { year: r.year })}
            </option>
          ))}
        </select>
      </label>
      {r.kind === 'month' && (
        <input
          type="month"
          aria-label={t('accounts.analysis.month')}
          value={r.month}
          min={r.earliest.slice(0, 7)}
          onChange={(e) => r.setMonth(e.target.value)}
          className={field}
        />
      )}
      {r.kind === 'dates' && (
        <>
          <label className="inline-flex min-w-0 items-center gap-2">
            <span className={word}>{t('accounts.report.periodStart')}</span>
            <input
              type="date"
              value={r.from}
              min={r.earliest}
              onChange={(e) => r.setFrom(e.target.value)}
              className={field}
            />
          </label>
          <label className="inline-flex min-w-0 items-center gap-2">
            <span className={word}>{t('accounts.report.periodEnd')}</span>
            <input
              type="date"
              value={r.to}
              min={r.earliest}
              onChange={(e) => r.setTo(e.target.value)}
              className={field}
            />
          </label>
        </>
      )}
    </span>
  )
}
