import { useMemo, useState, type ReactNode } from 'react'
import { BarChart3, Banknote, Building2, Coins, HandCoins, Hourglass, Scissors } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CLINIC_PROFILE, formatRwf, type StaffUser } from '@mmc/shared'
import { Empty, Kpi, Panel } from '@/components/dash/kit'
import { tableCell, tableHead, tableRow } from '@/components/dash/kit-style'
import { ReportButtons } from '@/components/dash/report-buttons'
import { deductionName, useDeductions, type SalaryOverview } from '@/lib/api/accounts'
import { useClinicInfo } from '@/lib/api/public'
import { payrollReport } from '@/lib/reports/build'
import {
  salaryAnalysisReport,
  salaryHistoryReport,
  salaryStructureReport,
} from '@/lib/reports/salary-papers'
import { salaryAnalysis, shareOf, type PayTotals } from '@/lib/salary-analysis'
import { cn } from '@/lib/utils'
import { figureAmount, figureLabel } from './accounts-tabs'

/** A paper with its two buttons, under its name. */
export function Paper({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
      <span className="text-ink-2 text-[13px] font-semibold">{label}</span>
      {children}
    </span>
  )
}

const head = cn(tableHead, 'py-1.5 text-right align-bottom leading-tight whitespace-normal')
const MONEY = ['gross', 'taken', 'net', 'clinic', 'cost'] as const
const amounts = (x: PayTotals) => [x.gross, x.taken, x.paid, x.clinic, x.cost]

/**
 * 0263: the salaries of the year added up and their papers, for all employees or for one —
 * the figures, month by month, by deduction and by employee; the analysis, the salary
 * structure and the payment history as a PDF or an Excel workbook.
 */
export function SalaryAnalysisPanel({
  i,
  data,
  user,
}: {
  i: number
  data: SalaryOverview
  user: StaffUser
}) {
  const { t } = useTranslation()
  const { data: info } = useClinicInfo()
  const { data: rules } = useDeductions()
  const [whoId, setWhoId] = useState('')
  const person = data.people.find((p) => p.id === whoId) ?? null
  const a = useMemo(() => salaryAnalysis(person ? [person] : data.people), [person, data.people])
  const clinic = info?.profile ?? CLINIC_PROFILE
  const month = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`
  const totalRow = (label: string, x: PayTotals, count = true) => (
    <tr className="border-border border-t font-semibold">
      <td className={figureLabel}>{label}</td>
      {count && <td className={cn(tableCell, 'text-right tabular-nums')}>{x.periods}</td>}
      {amounts(x).map((v, n) => (
        <td key={n} className={figureAmount}>
          {formatRwf(v)}
        </td>
      ))}
    </tr>
  )
  return (
    <Panel
      i={i}
      icon={BarChart3}
      tint="teal"
      title={t('accounts.analysis.title', { year: data.year })}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
          <label className="inline-flex min-w-0 flex-wrap items-center gap-2">
            <span className="text-ink-2 text-[13px] font-semibold">
              {t('accounts.analysis.for')}
            </span>
            <select
              value={whoId}
              onChange={(e) => setWhoId(e.target.value)}
              className="border-border bg-surface text-ink h-9 max-w-full min-w-0 rounded-md border px-2 text-[14px] font-medium"
            >
              <option value="">{t('accounts.analysis.all')}</option>
              {data.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <Paper label={t('accounts.analysis.papers.analysis')}>
            <ReportButtons
              size="sm"
              build={() => salaryAnalysisReport(data, person, clinic, user, t)}
            />
          </Paper>
          <Paper label={t('accounts.analysis.papers.structure')}>
            <ReportButtons
              size="sm"
              build={() =>
                salaryStructureReport(
                  person ? [person] : data.people,
                  rules?.rules ?? [],
                  data.year,
                  clinic,
                  user,
                  t,
                )
              }
            />
          </Paper>
          <Paper label={t('accounts.analysis.papers.history')}>
            <ReportButtons
              size="sm"
              build={() =>
                person
                  ? salaryHistoryReport(person, data.year, clinic, user, t)
                  : payrollReport(data, clinic, user, t)
              }
            />
          </Paper>
        </div>
        <div className="pc:grid-cols-[repeat(auto-fit,minmax(170px,1fr))] grid grid-cols-2 gap-3">
          <Kpi
            i={0}
            icon={Coins}
            tint="navy"
            label={t('accounts.analysis.gross')}
            value={Math.round(a.totals.gross)}
            unit="RWF"
          />
          <Kpi
            i={1}
            icon={Scissors}
            tint="amber"
            label={t('accounts.analysis.taken')}
            value={Math.round(a.totals.taken)}
            unit="RWF"
          />
          <Kpi
            i={2}
            icon={HandCoins}
            tint="mint"
            label={t('accounts.analysis.net')}
            value={Math.round(a.totals.paid)}
            unit="RWF"
          />
          <Kpi
            i={3}
            icon={Building2}
            tint="violet"
            label={t('accounts.analysis.clinic')}
            value={Math.round(a.totals.clinic)}
            unit="RWF"
          />
          <Kpi
            i={4}
            icon={Banknote}
            tint="teal"
            label={t('accounts.analysis.cost')}
            value={Math.round(a.totals.cost)}
            unit="RWF"
          />
          <Kpi
            i={5}
            icon={Hourglass}
            tint={a.overdue > 0 ? 'coral' : 'amber'}
            label={t('accounts.analysis.toPay')}
            value={Math.round(a.toPay)}
            unit="RWF"
          />
        </div>
        <p className="text-ink-3 m-0 text-[13px]">{t('accounts.analysis.how')}</p>
        {a.totals.periods === 0 ? (
          <Empty icon={BarChart3}>{t('accounts.analysis.none', { year: data.year })}</Empty>
        ) : (
          <>
            <section className="flex min-w-0 flex-col gap-1">
              <h3 className="text-ink m-0 text-[14px] font-semibold">
                {t('accounts.analysis.byMonth')}
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px] [&_td]:px-2 [&_th]:px-2">
                  <thead className="bg-surface">
                    <tr className="border-border border-b">
                      <th className={tableHead}>{t('accounts.analysis.month')}</th>
                      <th className={head}>{t('accounts.analysis.salariesPaid')}</th>
                      {MONEY.map((k) => (
                        <th key={k} className={cn(head, 'min-w-24')}>
                          {t(`accounts.analysis.${k}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {a.byMonth.map((m) => (
                      <tr key={m.month} className={tableRow}>
                        <td className={cn(figureLabel, 'whitespace-nowrap')}>{month(m.month)}</td>
                        <td className={cn(tableCell, 'text-right tabular-nums')}>{m.periods}</td>
                        {amounts(m).map((v, n) => (
                          <td key={n} className={figureAmount}>
                            {formatRwf(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {totalRow(t('report.total'), a.totals)}
                  </tbody>
                </table>
              </div>
            </section>
            {a.byDeduction.length > 0 && (
              <section className="flex min-w-0 flex-col gap-1">
                <h3 className="text-ink m-0 text-[14px] font-semibold">
                  {t('accounts.analysis.byDeduction')}
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px] [&_td]:px-2 [&_th]:px-2">
                    <thead className="bg-surface">
                      <tr className="border-border border-b">
                        <th className={tableHead}>{t('accounts.deductions.cols.name')}</th>
                        <th className={cn(head, 'min-w-24')}>
                          {t('accounts.deductions.cols.employee')}
                        </th>
                        <th className={cn(head, 'min-w-24')}>
                          {t('accounts.deductions.cols.employer')}
                        </th>
                        <th className={cn(head, 'min-w-24')}>{t('report.total')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.byDeduction.map((d) => (
                        <tr key={d.key} className={tableRow}>
                          <td className={figureLabel}>
                            {deductionName(t, d)}
                            <span className="text-ink-3 block text-[12px]">
                              {t('accounts.deductions.agency')}{' '}
                              {t(`accounts.deductions.agencies.${d.agency}`)}
                            </span>
                          </td>
                          <td className={figureAmount}>{formatRwf(d.employee)}</td>
                          <td className={figureAmount}>{formatRwf(d.clinic)}</td>
                          <td className={cn(figureAmount, 'font-semibold')}>
                            {formatRwf(d.employee + d.clinic)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
            {!person && (
              <section className="flex min-w-0 flex-col gap-1">
                <h3 className="text-ink m-0 text-[14px] font-semibold">
                  {t('accounts.analysis.byEmployee')}
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px] [&_td]:px-2 [&_th]:px-2">
                    <thead className="bg-surface">
                      <tr className="border-border border-b">
                        <th className={tableHead}>{t('accounts.salaries.cols.employee')}</th>
                        <th className={head}>{t('accounts.analysis.salariesPaid')}</th>
                        {MONEY.map((k) => (
                          <th key={k} className={cn(head, 'min-w-24')}>
                            {t(`accounts.analysis.${k}`)}
                          </th>
                        ))}
                        <th className={cn(head, 'min-w-20')}>{t('accounts.analysis.share')}</th>
                        <th className={cn(head, 'min-w-24')}>{t('accounts.analysis.toPay')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {a.byPerson.map((p) => (
                        <tr key={p.id} className={tableRow}>
                          <td className={cn(figureLabel, 'min-w-32')}>
                            <button
                              type="button"
                              className="text-teal text-left underline-offset-2 hover:underline"
                              onClick={() => setWhoId(p.id)}
                            >
                              {p.name}
                            </button>
                          </td>
                          <td className={cn(tableCell, 'text-right tabular-nums')}>{p.periods}</td>
                          {amounts(p).map((v, n) => (
                            <td key={n} className={figureAmount}>
                              {formatRwf(v)}
                            </td>
                          ))}
                          <td
                            className={cn(tableCell, 'text-right whitespace-nowrap tabular-nums')}
                          >
                            {shareOf(p.cost, a.totals.cost)} %
                          </td>
                          <td className={figureAmount}>{formatRwf(p.toPay)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </Panel>
  )
}
