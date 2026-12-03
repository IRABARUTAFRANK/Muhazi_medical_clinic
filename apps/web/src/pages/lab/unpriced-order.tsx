import { useState } from 'react'
import { BadgeAlert, ReceiptText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatRwf } from '@mmc/shared'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Seg } from '@/components/ui/seg'
import { useUnpricedOrders, usePriceTestOrder } from '@/lib/api/unpriced'
import { useConfirm } from '@/lib/confirm'

/**
 * 0233 · A test asked for while it had no price (no list, no clinic price) is not on the bill.
 * On the worklist the desk that does it sees it said, and gives the price: the amount; on an
 * insurer's visit whether the insurer pays its share or does not cover the test; and whether
 * this is the clinic's price from now on (saved: the next order goes on the bill by itself) or
 * a price for this bill only. Nothing shows for a test that is on the bill.
 */
export function UnpricedOrder({
  orderId,
  test,
  mayPrice,
}: {
  orderId: string
  test: string
  /** The person works at the desk that does the test. */
  mayPrice: boolean
}) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { data: waiting } = useUnpricedOrders()
  const price = usePriceTestOrder()
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState('')
  const [covered, setCovered] = useState<'yes' | 'no'>('yes')
  const [keep, setKeep] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const o = waiting?.get(orderId)
  if (!o) return null

  const save = async () => {
    setFailed(null)
    const n = Number(amount)
    if (!amount || !Number.isFinite(n) || n <= 0) {
      setFailed(t('labUnpriced.needPrice'))
      return
    }
    const names = { test, price: formatRwf(n), insurer: o.insurer ?? '', pct: o.planPct ?? 0 }
    if (
      !(await confirm({
        title: t('labUnpriced.confirmTitle', names),
        body: [
          t(keep ? 'labUnpriced.confirmKeep' : 'labUnpriced.confirmOnce'),
          o.insurer
            ? t(
                covered === 'yes' ? 'labUnpriced.confirmCovered' : 'labUnpriced.confirmNotCovered',
                names,
              )
            : '',
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: t('labUnpriced.confirmYes'),
      }))
    )
      return
    try {
      await price.mutateAsync({ id: orderId, price: n, covered: covered === 'yes', keep })
      setOpen(false)
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div
      role="status"
      className="border-amber/40 bg-amber-bg flex min-w-0 flex-col gap-2.5 rounded-md border px-3 py-2.5"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
        <span className="text-amber flex min-w-[min(14rem,100%)] flex-1 items-start gap-2 text-[13.5px] font-semibold">
          <BadgeAlert size={16} aria-hidden="true" className="mt-0.5 flex-none" />
          <span className="min-w-0 break-words">
            {t(o.billOpen ? 'labUnpriced.note' : 'labUnpriced.billClosed')}
          </span>
        </span>
        {o.billOpen && mayPrice && !open && (
          <Button size="sm" variant="warning" onClick={() => setOpen(true)}>
            <ReceiptText size={14} aria-hidden="true" />
            {t('labUnpriced.set')}
          </Button>
        )}
      </div>
      {/* 0239 · asked for while its exam was on none of the clinic's lists */}
      {o.standard && (
        <span className="text-ink-2 text-[13px] break-words">{t('labUnpriced.standard')}</span>
      )}
      {o.billOpen && !mayPrice && (
        <span className="text-ink-2 text-[13px]">{t('labUnpriced.onlyDesk')}</span>
      )}
      {open && (
        <form
          className="border-border bg-card flex min-w-0 flex-col gap-3 rounded-md border p-3"
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <span className="text-ink text-[14px] font-semibold break-words">
            {t('labUnpriced.title', { test })}
          </span>
          <div className="flex min-w-0 flex-wrap items-end gap-3">
            <Field
              label={t('labUnpriced.price')}
              inputMode="numeric"
              autoFocus
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 8))}
              wrapperClassName="w-40 max-w-full"
              className="w-full text-right font-semibold tabular-nums"
            />
            {amount && (
              <span className="text-ink-2 pb-2 text-[14px] tabular-nums">
                {formatRwf(Number(amount))}
              </span>
            )}
          </div>
          {o.insurer && (
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-ink-2 text-[13px] font-medium">
                {t('labUnpriced.coverLabel', { insurer: o.insurer })}
              </span>
              <Seg
                size="sm"
                label={t('labUnpriced.coverLabel', { insurer: o.insurer })}
                value={covered}
                onChange={setCovered}
                options={[
                  {
                    value: 'yes',
                    label: t('labUnpriced.covered', { pct: o.planPct ?? 0 }),
                  },
                  { value: 'no', label: t('labUnpriced.notCovered') },
                ]}
              />
            </div>
          )}
          <label className="flex min-w-0 cursor-pointer items-start gap-2 text-[14px] font-medium">
            <input
              type="checkbox"
              checked={keep}
              onChange={(e) => setKeep(e.target.checked)}
              className="accent-primary mt-1 size-4 flex-none"
            />
            <span className="min-w-0">
              <span className="block break-words">{t('labUnpriced.keep')}</span>
              <span className="text-ink-3 block text-[13px] font-normal break-words">
                {t(keep ? 'labUnpriced.keepYes' : 'labUnpriced.keepNo')}
              </span>
            </span>
          </label>
          {failed && (
            <p
              role="alert"
              className="border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[13.5px] font-medium"
            >
              {failed}
            </p>
          )}
          <span className="flex flex-wrap gap-2">
            <Button type="submit" variant="primary" size="sm" loading={price.isPending}>
              {t('labUnpriced.save')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {t('staff.form.cancel')}
            </Button>
          </span>
        </form>
      )}
    </div>
  )
}
