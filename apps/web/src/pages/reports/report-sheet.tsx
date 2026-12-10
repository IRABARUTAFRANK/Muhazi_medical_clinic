import { useTranslation } from 'react-i18next'
import { BlankRxForm } from '@/components/clinical/blank-rx'
import { BlankTransferSheet, type BlankTransferKind } from '@/components/clinical/blank-transfer'
import { IconChip } from '@/components/dash/kit'
import { card } from '@/components/dash/kit-style'
import type { ReportContext } from '@/lib/reports/defs/types'
import {
  BLANK_FEEDBACK_SHEET,
  BLANK_INSIDE_SHEET,
  BLANK_TRANSFER_SHEET,
  signsPrescriptions,
  type SheetDef,
} from '@/lib/reports/sheets'
import { cn } from '@/lib/utils'
import { SHEETS_LOOK } from './report-look'

/**
 * 0197: a sheet printed empty from the report centre (the blank prescription): its name, what it
 * is, how many lines, Print. No patient is chosen here: the visit's own button prints the sheet
 * with the patient's name on it.
 * 0275: the transfer papers to fill in by hand, with the few parts one may have printed already.
 */
const TRANSFER_KIND: Record<string, BlankTransferKind> = {
  [BLANK_TRANSFER_SHEET]: 'external',
  [BLANK_INSIDE_SHEET]: 'inside',
  [BLANK_FEEDBACK_SHEET]: 'feedback',
}

export function ReportSheet({ sheet, ctx }: { sheet: SheetDef; ctx: ReportContext }) {
  const { t } = useTranslation()
  const transfer = TRANSFER_KIND[sheet.id]
  return (
    <section className={cn(card, 'gap-3')}>
      <div className="flex flex-wrap items-start gap-3">
        <IconChip icon={SHEETS_LOOK.icon} tint={SHEETS_LOOK.hue} />
        <div className="min-w-[min(220px,100%)] flex-1">
          <h2 className="text-ink m-0 text-[20px] leading-tight font-semibold">{t(sheet.title)}</h2>
          <p className="text-ink-2 m-0 mt-1 max-w-[760px] text-[14px] leading-snug">
            {t(sheet.description)}
          </p>
        </div>
      </div>
      {transfer ? (
        // the key: each paper starts with its own empty choices
        <BlankTransferSheet key={sheet.id} kind={transfer} user={ctx.user} />
      ) : (
        <BlankRxForm user={ctx.user} signs={signsPrescriptions(ctx)} />
      )}
      <p className="text-ink-3 m-0 max-w-[760px] text-[13px] leading-snug">
        {t(
          transfer === 'external'
            ? 'reports.sheets.blankTransfer.fromVisit'
            : transfer
              ? 'blankForm.kept'
              : 'reports.sheets.blankRx.withPatient',
        )}
      </p>
    </section>
  )
}
