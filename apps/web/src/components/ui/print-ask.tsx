import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { RegistrationTick } from '@/components/clinical/rx-registration-tick'
import { useConfirm } from '@/lib/confirm'
import { setRegistrationAsker } from '@/lib/doc-style'

/**
 * 0282 · Before a paper that carries the registration no. of who signs it is opened (transfer
 * forms, referral feedback, result report, medical report, the birth papers…): "Print this
 * paper?" with one box, unticked, to put the number on it. The same question the prescription
 * asks (0204), for every other paper: lib/doc-style.ts calls it from `openPrintWindow`.
 * Draws nothing itself.
 */
export function PrintAsk() {
  const { t } = useTranslation()
  const confirm = useConfirm()
  useEffect(() => {
    setRegistrationAsker(async ({ print }) => {
      const choice = { show: false }
      const ok = await confirm({
        title: t(print ? 'printAsk.title' : 'printAsk.viewTitle'),
        body: (
          <RegistrationTick
            label={t('printAsk.includeReg')}
            hint={t('printAsk.regHint')}
            onChange={(v) => (choice.show = v)}
          />
        ),
        confirmLabel: t(print ? 'printAsk.yes' : 'printAsk.viewYes'),
      })
      return { ok, show: ok && choice.show }
    })
    return () => setRegistrationAsker(null)
  }, [confirm, t])
  return null
}
