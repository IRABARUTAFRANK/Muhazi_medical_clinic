import { useState } from 'react'
import { BadgeAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { useReleaseUnpriced, useVisitUnpriced } from '@/lib/api/unpriced'
import { useConfirm } from '@/lib/confirm'
import { useLabWords } from '@/lib/lab-words'

/**
 * 0235 · On the bill of a visit: the tests that have no price yet. They are not on the bill and
 * they hold it open (it is not posted, the visit is not closed) until the laboratory gives the
 * price. Whoever takes payments, or the manager, may leave one uncharged with the reason: the
 * bill can then close.
 */
export function UnpricedBillNote({
  encounterId,
  mayRelease,
  onDone,
}: {
  encounterId: string
  /** Takes payments, or the manager. */
  mayRelease: boolean
  onDone?: (message: string) => void
}) {
  const { t } = useTranslation()
  const lw = useLabWords()
  const confirm = useConfirm()
  const waiting = useVisitUnpriced(encounterId)
  const release = useReleaseUnpriced()
  const [failed, setFailed] = useState<string | null>(null)
  if (waiting.length === 0) return null

  const leave = async (id: string, test: string) => {
    setFailed(null)
    const r = await confirm({
      title: t('unpricedHold.releaseTitle', { test }),
      body: t('unpricedHold.releaseBody'),
      input: {
        label: t('confirm.reasonLabel'),
        placeholder: t('confirm.reasonPh'),
        required: true,
        multiline: true,
      },
      confirmLabel: t('unpricedHold.releaseYes'),
      tone: 'danger',
    })
    if (!r.ok) return
    try {
      await release.mutateAsync({ id, reason: r.value })
      onDone?.(t('unpricedHold.released', { test }))
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div
      role="status"
      className="border-amber/40 bg-amber-bg flex min-w-0 flex-col gap-2 rounded-md border px-3 py-2.5"
    >
      <span className="text-amber flex min-w-0 items-start gap-2 text-[14px] font-semibold">
        <BadgeAlert size={17} aria-hidden="true" className="mt-0.5 flex-none" />
        <span className="min-w-0 break-words">
          {t('unpricedHold.note', { count: waiting.length })}
        </span>
      </span>
      <ul className="m-0 flex min-w-0 list-none flex-col gap-1.5 p-0">
        {waiting.map((o) => (
          <li key={o.id} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-ink min-w-[min(10rem,100%)] flex-1 text-[14px] font-medium break-words">
              {lw.test(o.test)}
            </span>
            {mayRelease && (
              <Button
                size="sm"
                variant="tint-grey"
                disabled={release.isPending}
                onClick={() => void leave(o.id, lw.test(o.test))}
              >
                {t('unpricedHold.release')}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <span className="text-ink-2 text-[13px] break-words">{t('unpricedHold.noteWait')}</span>
      {failed && (
        <p
          role="alert"
          className="border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[13.5px] font-medium"
        >
          {failed}
        </p>
      )}
    </div>
  )
}
