import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { Field, labelClass } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { pickOn, setPicks, togglePick, type PickMode } from '@/lib/transfer-prefill'
import {
  extraFilled,
  sectionsOf,
  type ExtraField,
  type ExtraValue,
  type TransferExtra,
  type TransferForm,
} from '@/lib/transfer-forms'
import { cn } from '@/lib/utils'

/*
 * 0261 · The parts that only the Ministry's newborn form and its pregnancy, delivery and after
 * birth form have, drawn from one list (lib/transfer-forms.ts): section by section in the forms'
 * order, each section folded to its title with the count of what is filled in, so that a form of
 * ninety parts stays short on the screen. Nothing here is required: the paper prints what was
 * filled in.
 */

const areaClass =
  'border-border bg-card text-ink focus:border-primary focus:ring-primary/20 rounded-md border px-3 py-2 text-[14px] font-normal outline-none focus:ring-2'
const tickClass =
  'border-border text-ink flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-[13px] font-normal'

function ExtraInput({
  form,
  field,
  value,
  onChange,
}: {
  form: TransferForm
  field: ExtraField
  value: ExtraValue | undefined
  onChange: (v: ExtraValue | undefined) => void
}) {
  const { t } = useTranslation()
  const name = t(`transferForm.${form}.f.${field.key}`)
  const label = field.unit ? `${name} (${t(`transferForm.units.${field.unit}`)})` : name
  const text = typeof value === 'string' ? value : value === undefined ? '' : String(value)
  const wide = 'min-w-0 sm:col-span-2'
  switch (field.kind) {
    case 'area':
      return (
        <label className={cn(labelClass, wide)}>
          {label}
          <textarea
            value={text}
            onChange={(e) => onChange(e.target.value)}
            rows={2}
            maxLength={1000}
            className={areaClass}
          />
        </label>
      )
    case 'ticks': {
      const on = Array.isArray(value) ? value : []
      return (
        <fieldset className={cn('m-0 flex flex-col gap-1.5 border-0 p-0', wide)}>
          <legend className="text-ink-2 mb-1 p-0 text-[13px] font-medium">{label}</legend>
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {(field.options ?? []).map((o) => (
              <label
                key={o}
                className={cn(tickClass, on.includes(o) && 'border-primary bg-primary-tint')}
              >
                <input
                  type="checkbox"
                  className="accent-primary mt-0.5 flex-none"
                  checked={on.includes(o)}
                  onChange={(e) =>
                    onChange(
                      e.target.checked
                        ? (field.options ?? []).filter((x) => x === o || on.includes(x))
                        : on.filter((x) => x !== o),
                    )
                  }
                />
                <span className="min-w-0">{t(`transferForm.${form}.o.${field.key}.${o}`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )
    }
    case 'choice':
    case 'yn':
    case 'ynu': {
      const options =
        field.kind === 'choice'
          ? (field.options ?? []).map((o) => [o, t(`transferForm.${form}.o.${field.key}.${o}`)])
          : (field.kind === 'yn' ? ['yes', 'no'] : ['yes', 'no', 'unknown']).map((o) => [
              o,
              t(`transferForm.answers.${o}`),
            ])
      // an answer kept as true / false (an older note) reads as yes / no
      const current = value === true ? 'yes' : value === false ? 'no' : text
      return (
        <Select
          label={label}
          value={current}
          onChange={(e) => onChange(e.target.value || undefined)}
          wrapperClassName={cn('min-w-0', field.wide && 'sm:col-span-2')}
        >
          <option value="">{t('patientTransfer.notSaid')}</option>
          {options.map(([o, words]) => (
            <option key={o} value={o}>
              {words}
            </option>
          ))}
        </Select>
      )
    }
    default:
      return (
        <Field
          label={label}
          value={text}
          onChange={(e) => onChange(e.target.value)}
          type={
            field.kind === 'date'
              ? 'date'
              : field.kind === 'time'
                ? 'time'
                : field.kind === 'datetime'
                  ? 'datetime-local'
                  : 'text'
          }
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          maxLength={field.kind === 'number' ? 20 : 300}
          wrapperClassName={cn('min-w-0', field.wide && 'sm:col-span-2')}
        />
      )
  }
}

/** The special form's own sections, to fill in. */
export function TransferExtraFields({
  form,
  value,
  onChange,
}: {
  form: TransferForm
  value: TransferExtra
  onChange: (v: TransferExtra) => void
}) {
  const { t } = useTranslation()
  const sections = sectionsOf(form)
  if (sections.length === 0) return null
  const set = (key: string, v: ExtraValue | undefined) => {
    const next = { ...value }
    if (v === undefined || !extraFilled(v)) delete next[key]
    else next[key] = v
    onChange(next)
  }
  return (
    <div className="flex min-w-0 flex-col gap-2 sm:col-span-2">
      <p className="text-ink-2 m-0 text-[13px]">{t('transferForm.lead')}</p>
      {sections.map((s, i) => {
        const filled = s.fields.filter((fd) => extraFilled(value[fd.key])).length
        return (
          <details
            key={s.id}
            open={i === 0 || undefined}
            className="border-border min-w-0 rounded-md border"
          >
            <summary className="text-ink flex min-w-0 cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-[14px] font-semibold">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {t(`transferForm.${form}.s.${s.id}`)}
              </span>
              <span
                className={cn(
                  'text-xs font-medium tabular-nums',
                  filled > 0 ? 'text-primary' : 'text-ink-3',
                )}
              >
                {t('transferForm.filled', { n: filled, of: s.fields.length })}
              </span>
            </summary>
            <div className="border-border grid min-w-0 gap-3 border-t px-3 py-3 sm:grid-cols-2">
              {s.fields.map((fd) => (
                <ExtraInput
                  key={fd.key}
                  form={form}
                  field={fd}
                  value={value[fd.key]}
                  onChange={(v) => set(fd.key, v)}
                />
              ))}
            </div>
          </details>
        )
      })}
    </div>
  )
}

/**
 * 0260 · The confirmed diagnoses of the visit as ticks under a form's diagnosis: a tick puts the
 * diagnosis on the form, taking it off removes its line. The text above stays free to change.
 */
export function DxTicks(p: {
  options: readonly string[]
  value: string
  onChange: (text: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  return <VisitTicks {...p} label={t('transferFill.confirmed')} />
}

/**
 * 0269 · What the visit holds for one box of a form (its vital signs, its tests, its treatments),
 * piece by piece as ticks under the box: the writer chooses what goes on the form. A tick puts
 * the piece in the box, taking it off removes it; "All" and "None" do it for every piece. What
 * is written in the box by hand is never touched.
 */
export function VisitTicks({
  options,
  value,
  onChange,
  label,
  mode = 'lines',
  className,
}: {
  options: readonly string[]
  value: string
  onChange: (text: string) => void
  label: string
  mode?: PickMode
  className?: string
}) {
  const { t } = useTranslation()
  const id = useId()
  if (options.length === 0) return null
  const count = options.filter((o) => pickOn(value, o, mode)).length
  return (
    <fieldset className={cn('m-0 -mt-1 flex min-w-0 flex-col gap-1.5 border-0 p-0', className)}>
      <legend className="text-ink-3 mb-1 p-0 text-xs font-medium">{label}</legend>
      {options.length > 1 && (
        <div className="text-ink-2 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <span>{t('transferFill.count', { on: count, all: options.length })}</span>
          <button
            type="button"
            className="text-primary font-semibold underline-offset-2 hover:underline disabled:cursor-default disabled:opacity-50 disabled:hover:no-underline"
            disabled={count === options.length}
            onClick={() => onChange(setPicks(value, options, true, mode))}
          >
            {t('transferFill.all')}
          </button>
          <button
            type="button"
            className="text-primary font-semibold underline-offset-2 hover:underline disabled:cursor-default disabled:opacity-50 disabled:hover:no-underline"
            disabled={count === 0}
            onClick={() => onChange(setPicks(value, options, false, mode))}
          >
            {t('transferFill.none')}
          </button>
        </div>
      )}
      <div className="flex min-w-0 flex-wrap gap-1.5">
        {options.map((line, i) => {
          const on = pickOn(value, line, mode)
          return (
            <label
              key={line}
              htmlFor={`${id}-${i}`}
              className={cn(tickClass, on && 'border-primary bg-primary-tint')}
            >
              <input
                id={`${id}-${i}`}
                type="checkbox"
                className="accent-primary mt-0.5 flex-none"
                checked={on}
                onChange={() => onChange(togglePick(value, line, mode))}
              />
              <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
