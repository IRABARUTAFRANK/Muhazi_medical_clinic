import { useState } from 'react'
import { Printer } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useSessionCan } from '@/components/clinical/session-desks'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/busy'
import type { ReportAsk } from '@/lib/api/lab'
import { printResultSwitchKnown } from '@/lib/api/permissions'
import { cn } from '@/lib/utils'
import { usePrintResults } from '@/pages/lab/lab-report'

/**
 * 0244 · "Print result": the result report of one test, alone, from any screen that shows the
 * result (the visit, the doctor's results, the wide view). The owner: "the one in charge and with
 * access is in charge to print a form for laboratory test and results" — shown only to those who
 * hold "Print a test result" (Settings → Who may do what), and only once the database knows the
 * switch. `look`: 'link' beside "Open wide", 'button' inside a panel.
 */
export function PrintResult({
  ask,
  look = 'link',
  className,
}: {
  ask: ReportAsk
  look?: 'link' | 'button'
  className?: string
}) {
  const { t } = useTranslation()
  const can = useSessionCan()
  const print = usePrintResults()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!printResultSwitchKnown() || !can('lab.print_result')) return null
  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      const r = await print([ask])
      if (r === 'none') setError(t('lab.printNone'))
      else if (r === 'blocked') setError(t('report.popupBlocked'))
    } catch (e) {
      setError(e instanceof Error ? e.message : t('lab.printNone'))
    } finally {
      setBusy(false)
    }
  }
  const note = error && (
    <span
      role="alert"
      className="text-red block max-w-[18rem] basis-full text-left text-[12px] font-medium"
    >
      {error}
    </span>
  )
  if (look === 'button')
    return (
      <span className={cn('flex flex-col items-start gap-1', className)}>
        <Button
          size="sm"
          variant="tint-grey"
          disabled={busy}
          onClick={() => void run()}
          title={t('lab.slipHint')}
        >
          {busy ? <Spinner size={14} /> : <Printer size={14} aria-hidden="true" />}
          {t('lab.printSlip')}
        </Button>
        {note}
      </span>
    )
  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-busy={busy || undefined}
        onClick={() => void run()}
        title={t('lab.slipHint')}
        className={cn(
          'text-primary hover:bg-primary-tint inline-flex min-h-7 items-center gap-1 rounded border border-transparent bg-transparent px-1.5 text-[12px] font-semibold whitespace-nowrap',
          className,
        )}
      >
        {busy ? <Spinner size={13} /> : <Printer size={13} aria-hidden="true" />}
        {t('lab.printSlip')}
      </button>
      {note}
    </>
  )
}
