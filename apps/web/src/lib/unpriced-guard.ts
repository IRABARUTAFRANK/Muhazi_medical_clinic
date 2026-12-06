import { useTranslation } from 'react-i18next'
import { useVisitUnpriced } from '@/lib/api/unpriced'
import { useConfirm } from '@/lib/confirm'
import { useLabWords } from '@/lib/lab-words'

/** What is about to be done to a visit that still has a test without a price. */
export type UnpricedMoment = 'finish' | 'left' | 'pay'

/**
 * 0235 · The question asked before a visit is finished, the patient is let go, or a payment is
 * taken, while a test of the visit still has no price. The owner: "make sure that a message and
 * pop-up first appears before finishing it". It names the tests and says what happens to the
 * bill; "No, go back" stops the action. With no such test it asks nothing.
 */
export function useUnpricedGuard(encounterId: string | null | undefined) {
  const { t } = useTranslation()
  const lw = useLabWords()
  const confirm = useConfirm()
  const waiting = useVisitUnpriced(encounterId)
  return async (moment: UnpricedMoment): Promise<boolean> => {
    if (waiting.length === 0) return true
    const tests = waiting.map((o) => lw.test(o.test)).join(', ')
    return confirm({
      title: t('unpricedHold.title', { count: waiting.length }),
      body: `${t('unpricedHold.list', { tests })} ${t(`unpricedHold.${moment}`)}`,
      confirmLabel: t(`unpricedHold.yes.${moment}`),
      tone: 'danger',
    })
  }
}
