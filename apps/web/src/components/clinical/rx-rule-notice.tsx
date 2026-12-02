import { CircleCheck, ShieldAlert, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { medicineRuleNotice, medicineRuleText } from '@/lib/medicine-rule'
import { cn } from '@/lib/utils'

/**
 * 0230 · The instruction of the official medicine list, told when the doctor CHOOSES the
 * medicine. The owner (2026-12-02): "such medicines will be shown to the doctor when he picks
 * the medicine and he takes the decision, not seeing the message after prescribing".
 *   - the instruction names specialists and the prescriber is none of them: a red box with the
 *     instruction, the prescriber's specialty, and what the choice is;
 *   - hospital use, an approval first, a written reason: the same box in amber;
 *   - it names specialists and the prescriber is one: one green line, nothing to decide.
 * Never a refusal: the doctor may still prescribe it.
 */
export function RxRuleNotice({
  rule,
  specialty,
  className,
}: {
  rule: string | null | undefined
  /** The prescriber's specialty as written on their profile. */
  specialty: string | null | undefined
  className?: string
}) {
  const { t } = useTranslation()
  const kind = medicineRuleNotice(rule, specialty)
  if (!kind || !rule) return null
  const words = medicineRuleText(rule, t)
  if (kind === 'fits')
    return (
      <span
        role="status"
        className={cn(
          'text-green flex min-w-0 items-start gap-1.5 text-[13px] font-medium',
          className,
        )}
      >
        <CircleCheck size={15} aria-hidden="true" className="mt-0.5 flex-none" />
        <span className="min-w-0 break-words">
          {words}. {t('clinical.rxRule.fits')}
        </span>
      </span>
    )
  const bad = kind === 'mismatch'
  const Icon = bad ? ShieldAlert : TriangleAlert
  return (
    <div
      role="alert"
      className={cn(
        'flex min-w-0 gap-2 rounded-md border px-3 py-2 text-[13.5px]',
        bad ? 'border-red/35 bg-red-bg text-red' : 'border-amber/35 bg-amber-bg text-amber',
        className,
      )}
    >
      <Icon size={17} aria-hidden="true" className="mt-0.5 flex-none" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-semibold break-words">{t('clinical.rxRule.title')}</span>
        <span className="text-ink break-words">{words}.</span>
        {bad && (
          <span className="text-ink break-words">
            {specialty?.trim()
              ? t('clinical.rxWarn.specialty', { specialty: specialty.trim() })
              : t('clinical.rxWarn.noSpecialty')}
          </span>
        )}
        <span className="text-ink-2 text-[13px] break-words">{t('clinical.rxRule.hint')}</span>
      </div>
    </div>
  )
}
