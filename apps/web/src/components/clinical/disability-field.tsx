import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Field } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import {
  DISABILITY_KINDS,
  formatDisability,
  parseDisability,
  type DisabilityAnswer,
  type DisabilityKind,
} from '@/lib/disability'
import { cn } from '@/lib/utils'

/**
 * 0277 · The disability of a transfer form, chosen: not said, none or yes; for "yes" its kind
 * from a list, and details in words when they help (lib/disability.ts keeps the answer as the
 * text the forms already hold).
 */
export function DisabilityField({
  label,
  value,
  onChange,
  className,
}: {
  label: string
  /** The form's text. */
  value: string
  onChange: (text: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  // the answer as it is being typed (the text kept by the form is tidied: a space typed at the
  // end of the details would be lost if the answer were read back from it at every key)
  const [held, setHeld] = useState(() => ({ text: value, answer: parseDisability(value) }))
  // the form was emptied or started again from outside: read its text anew
  if (held.text !== value) setHeld({ text: value, answer: parseDisability(value) })
  const a = held.text === value ? held.answer : parseDisability(value)
  const set = (next: Partial<DisabilityAnswer>) => {
    const answer = { ...a, ...next }
    const text = formatDisability(answer)
    setHeld({ text, answer })
    onChange(text)
  }
  return (
    <div className={cn('grid min-w-0 gap-3 sm:grid-cols-2', className)}>
      <Select
        label={label}
        value={a.has}
        onChange={(e) => {
          const has = e.target.value as DisabilityAnswer['has']
          set(has === 'yes' ? { has } : { has, kind: '', note: '' })
        }}
        wrapperClassName="min-w-0"
      >
        <option value="">{t('patientTransfer.notSaid')}</option>
        <option value="no">{t('disability.no')}</option>
        <option value="yes">{t('disability.yes')}</option>
      </Select>
      {a.has === 'yes' && (
        <>
          <Select
            label={t('disability.kind')}
            value={a.kind}
            onChange={(e) => set({ kind: e.target.value as DisabilityKind | '' })}
            wrapperClassName="min-w-0"
          >
            <option value="">{t('disability.chooseKind')}</option>
            {DISABILITY_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`disability.kinds.${k}`)}
              </option>
            ))}
          </Select>
          <Field
            label={t(a.kind === 'other' ? 'disability.noteOther' : 'disability.note')}
            value={a.note}
            onChange={(e) => set({ note: e.target.value })}
            maxLength={240}
            wrapperClassName="min-w-0 sm:col-span-2"
          />
        </>
      )}
    </div>
  )
}
