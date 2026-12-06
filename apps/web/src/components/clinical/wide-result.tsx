import { useState } from 'react'
import { FlaskConical, Maximize2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime } from '@mmc/shared'
import { LabResultView } from '@/components/lab/lab-result-view'
import { PrintResult } from '@/components/lab/print-result'
import type { ReportAsk } from '@/lib/api/lab'
import { SidePanel } from '@/components/ui/side-panel'
import { useLabResultDetail } from '@/lib/api/lab-results'
import { useLabWords } from '@/lib/lab-words'

/** What a result is made of, wherever it is shown (the record, the doctor's results, the lab). */
export interface ResultView {
  /** 0224: the ordered test, to read its result as the form saved it (values, marks, colours). */
  requestId?: string | null
  test: string
  category?: 'lab' | 'imaging'
  patient?: string | null
  station?: string | null
  region?: string | null
  findings?: string | null
  impression?: string | null
  verified: boolean
  corrected?: boolean
  correctionReason?: string | null
  by?: string | null
  at?: string | null
  /** 0141: the doctor who did the ultrasound in the desk's place. */
  doer?: string | null
  orderedBy?: string | null
  orderedAt?: string | null
  reason?: string | null
}

const when = (iso: string) => `${formatDate(new Date(iso))} ${formatTime(new Date(iso))}`

/**
 * "Open wide" (0150): the result in a right-hand panel, at reading size — the region examined,
 * the findings as written (line breaks kept), the conclusion, then who wrote it and when.
 */
export function WideResult({
  result,
  className,
  print = true,
}: {
  result: ResultView
  className?: string
  /** 0244: "Print result" beside "Open wide" (not where the row has its own Print button). */
  print?: boolean
}) {
  const { t } = useTranslation()
  // 0242: the test's name and a result in words, in the person's language
  const w = useLabWords()
  const [open, setOpen] = useState(false)
  // 0224: a result typed into the form of its exam is drawn value by value
  const { data: lab } = useLabResultDetail(result.requestId, open)
  // 0244: what the result report is asked with (the button shows only to those allowed to print)
  const ask: ReportAsk | null =
    result.requestId && (result.findings || result.impression)
      ? {
          id: result.requestId,
          test: result.test,
          category: result.category,
          patient: result.patient,
          findings: result.findings,
          impression: result.impression,
          verified: result.verified,
          by: result.by,
          at: result.at,
          orderedAt: result.orderedAt,
          reason: result.reason,
        }
      : null
  return (
    <>
      {/* the two links side by side; in a narrow box one goes under the other (0244) */}
      <span className="inline-flex max-w-full flex-wrap items-start justify-end gap-x-1">
        {print && ask && <PrintResult ask={ask} />}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={
            className ??
            'text-primary hover:bg-primary-tint inline-flex min-h-7 items-center gap-1 rounded border border-transparent bg-transparent px-1.5 text-[12px] font-semibold whitespace-nowrap'
          }
        >
          <Maximize2 size={13} aria-hidden="true" />
          {t('results.openWide')}
        </button>
      </span>
      <SidePanel
        open={open}
        onClose={() => setOpen(false)}
        hue="teal"
        icon={FlaskConical}
        title={w.test(result.test)}
        subtitle={[result.patient, result.station].filter(Boolean).join(' · ') || undefined}
        ariaLabel={t('results.wideAria', { test: w.test(result.test) })}
      >
        <div className="flex flex-col gap-4 text-[16px] leading-relaxed">
          {ask && <PrintResult ask={ask} look="button" />}
          {(result.orderedBy || result.orderedAt || result.reason) && (
            <p className="text-ink-3 m-0 text-[13px]">
              {[
                result.orderedBy ? t('results.orderedBy', { name: result.orderedBy }) : null,
                result.orderedAt ? when(result.orderedAt) : null,
                result.reason ? `“${result.reason}”` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
          {result.region && (
            <section>
              <h3 className="text-ink-2 m-0 mb-1 text-[13px] font-semibold uppercase">
                {t('clinical.region')}
              </h3>
              <p className="m-0">{result.region}</p>
            </section>
          )}
          {lab ? (
            <div className="text-[14px] leading-normal">
              <LabResultView detail={lab} />
            </div>
          ) : (
            <section>
              <h3 className="text-ink-2 m-0 mb-1 text-[13px] font-semibold uppercase">
                {t('clinical.findings')}
              </h3>
              <p className="m-0 whitespace-pre-wrap">{w.text(result.findings) || '—'}</p>
            </section>
          )}
          {!lab && result.impression && (
            <section>
              <h3 className="text-ink-2 m-0 mb-1 text-[13px] font-semibold uppercase">
                {t('clinical.impression')}
              </h3>
              <p className="m-0 font-semibold whitespace-pre-wrap">
                {w.impression(result.impression)}
              </p>
            </section>
          )}
          <p className="text-ink-3 border-border m-0 border-t pt-3 text-[13px]">
            {[
              result.verified ? t('clinical.verified') : t('clinical.notVerified'),
              result.corrected
                ? t('clinical.correctedWhy', { reason: result.correctionReason ?? '' })
                : null,
              result.doer ? t('clinical.scanDoneBy', { name: result.doer }) : null,
              result.by,
              result.at ? when(result.at) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </SidePanel>
    </>
  )
}
