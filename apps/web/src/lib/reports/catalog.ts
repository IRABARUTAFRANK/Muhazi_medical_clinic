import { CLINICAL_REPORTS } from './defs/clinical'
import { MATERNITY_REPORTS } from './defs/maternity'
import { FINANCE_REPORTS } from './defs/finance'
import { PATIENTS_REPORTS } from './defs/patients'
import { STAFF_REPORTS } from './defs/staff'
import { STOCK_REPORTS } from './defs/stock'
import type { AnyReportDef, ReportContext, ReportGroupName } from './defs/types'

/** Every report of the report centre, in the order the groups are listed. */
export const ALL_REPORTS: AnyReportDef[] = [
  ...PATIENTS_REPORTS,
  ...FINANCE_REPORTS,
  ...STOCK_REPORTS,
  ...STAFF_REPORTS,
  ...CLINICAL_REPORTS,
  ...MATERNITY_REPORTS,
]

/** The groups in the side list, in this order. */
export const REPORT_GROUPS: ReportGroupName[] = [
  'patients',
  'finance',
  'pharmacy',
  'stock',
  'clinical',
  'lab',
  'reception',
  'staff',
]

/**
 * 0215: the finance reports are for the manager and for whoever the manager gave "Read the
 * finance reports" (the cashier at first): nobody else sees them in the report centre, whatever
 * their desk shows them of the money (the owner: "staff who don't have superior powers must not
 * see the reports for finance").
 */
export const readsFinanceReports = (ctx: ReportContext): boolean =>
  ctx.isManager || ctx.can('reports.finance')

/** May this person run this report? Its own rule, and the finance switch for a finance report. */
export const mayRun = (r: AnyReportDef, ctx: ReportContext): boolean =>
  r.allowed(ctx) && (r.group !== 'finance' || readsFinanceReports(ctx))

/** The reports this person may run. */
export const reportsFor = (ctx: ReportContext): AnyReportDef[] =>
  ALL_REPORTS.filter((r) => mayRun(r, ctx))

export const reportById = (id: string | null | undefined): AnyReportDef | undefined =>
  ALL_REPORTS.find((r) => r.id === id)
