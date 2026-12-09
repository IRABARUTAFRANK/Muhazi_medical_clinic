import { useId, useState, type FormEvent, type ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Field, labelClass } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import { useColleagues } from '@/lib/api/referrals'
import {
  MAT_FORMS,
  matFilled,
  matLabel,
  type MatField,
  type MatFormId,
  type MatValue,
  type MatValues,
} from '@/lib/maternity-forms'
import { cn } from '@/lib/utils'
import { useMatSay } from './use-mat-say'

/*
 * 0265 · The maternity forms, drawn from one list (lib/maternity-forms.ts): a short form as one
 * grid, a long one section by section, each folded to its title with the count of what is filled
 * in. One side panel serves every form: the pregnancy, a contact, the admission, a line of the
 * labour, the birth, a baby, a round, the leaving check, a visit after birth.
 */

const areaClass =
  'border-border bg-card text-ink focus:border-primary focus:ring-primary/20 rounded-md border px-3 py-2 text-[14px] font-normal outline-none focus:ring-2'
const tickClass =
  'border-border text-ink flex min-w-0 cursor-pointer items-start gap-2 rounded-md border px-2.5 py-1.5 text-[13px] font-normal'
/** Who may assist a birth. */
const ATTENDANT_ROLES = ['doctor', 'nurse', 'midwife', 'manager']

function MatInput({
  field,
  value,
  onChange,
}: {
  field: MatField
  value: MatValue | undefined
  onChange: (v: MatValue | undefined) => void
}) {
  const { t } = useTranslation()
  const { data: colleagues = [] } = useColleagues()
  // one piece, so the star stays on the label's line whatever draws the label
  const label = (
    <span>
      {matLabel(t, field)}
      {field.required && <span className="text-red"> *</span>}
    </span>
  )
  const text = typeof value === 'string' ? value : ''
  const span = field.wide ? 'min-w-0 sm:col-span-2' : 'min-w-0'
  const word = (o: string) => (field.raw ? o : t(`maternity.o.${field.set ?? field.key}.${o}`))
  switch (field.kind) {
    case 'area':
      return (
        <label className={cn(labelClass, 'min-w-0 sm:col-span-2')}>
          {label}
          <textarea
            value={text}
            onChange={(e) => onChange(e.target.value)}
            rows={2}
            maxLength={2000}
            className={areaClass}
          />
        </label>
      )
    case 'ticks': {
      const on = Array.isArray(value) ? value : []
      return (
        <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0 sm:col-span-2">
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
                <span className="min-w-0 [overflow-wrap:anywhere]">{word(o)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      )
    }
    case 'choice':
    case 'yn': {
      const options =
        field.kind === 'yn'
          ? ['yes', 'no'].map((o) => [o, t(`maternity.o.yn.${o}`)])
          : (field.options ?? []).map((o) => [o, word(o)])
      return (
        <Select
          label={label}
          value={text}
          onChange={(e) => onChange(e.target.value || undefined)}
          wrapperClassName={span}
        >
          <option value="">{t('maternity.notSaid')}</option>
          {options.map(([o, words]) => (
            <option key={o} value={o}>
              {words}
            </option>
          ))}
        </Select>
      )
    }
    case 'staff': {
      const list = colleagues.filter((c) => ATTENDANT_ROLES.includes(c.role) || c.id === text)
      return (
        <Select
          label={label}
          value={text}
          onChange={(e) => onChange(e.target.value || undefined)}
          wrapperClassName={span}
        >
          <option value="">{t('maternity.me')}</option>
          {list.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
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
            field.kind === 'date' ? 'date' : field.kind === 'datetime' ? 'datetime-local' : 'text'
          }
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          maxLength={field.kind === 'number' ? 8 : 300}
          wrapperClassName={span}
        />
      )
  }
}

/** A form's parts to fill in; `hide` leaves some out (a leaving check that is not a death). */
export function MatFormFields({
  form,
  value,
  onChange,
  hide = [],
}: {
  form: MatFormId
  value: MatValues
  onChange: (v: MatValues) => void
  hide?: readonly string[]
}) {
  const { t } = useTranslation()
  const sections = MAT_FORMS[form]
  const set = (key: string, v: MatValue | undefined) => {
    const next = { ...value }
    if (v === undefined) delete next[key]
    else next[key] = v
    onChange(next)
  }
  const grid = (fields: MatField[]) =>
    fields
      .filter((f) => !hide.includes(f.key))
      .map((f) => (
        <MatInput key={f.key} field={f} value={value[f.key]} onChange={(v) => set(f.key, v)} />
      ))
  if (sections.length === 1 && sections[0]!.id === '')
    return <div className="grid min-w-0 gap-3 sm:grid-cols-2">{grid(sections[0]!.fields)}</div>
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {sections.map((s, i) => {
        const fields = s.fields.filter((f) => !hide.includes(f.key))
        const filled = fields.filter((f) => matFilled(value[f.key])).length
        return (
          <details
            key={s.id}
            open={i === 0 || undefined}
            className="border-border min-w-0 rounded-md border"
          >
            <summary className="text-ink flex min-w-0 cursor-pointer flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2 text-[14px] font-semibold">
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                {t(`maternity.s.${s.id}`)}
              </span>
              <span
                className={cn(
                  'text-xs font-medium tabular-nums',
                  filled > 0 ? 'text-primary' : 'text-ink-3',
                )}
              >
                {t('maternity.filled', { n: filled, of: fields.length })}
              </span>
            </summary>
            <div className="border-border grid min-w-0 gap-3 border-t px-3 py-3 sm:grid-cols-2">
              {grid(s.fields)}
            </div>
          </details>
        )
      })}
    </div>
  )
}

/** One side panel for any maternity form: fill in, save; what is refused is said in words. */
export function MatFormPanel({
  form,
  icon,
  title,
  subtitle,
  lead,
  initial,
  saveLabel,
  hide,
  top,
  onSave,
  onClose,
}: {
  form: MatFormId
  icon: LucideIcon
  title: string
  subtitle?: string
  /** One short line above the form. */
  lead?: string
  initial: MatValues
  saveLabel: string
  hide?: (values: MatValues) => readonly string[]
  /** Something above the parts (a reminder of who the form is about). */
  top?: ReactNode
  onSave: (values: MatValues) => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const formId = useId()
  const say = useMatSay()
  const [values, setValues] = useState<MatValues>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hidden = hide ? hide(values) : []

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setError(null)
    const missing = MAT_FORMS[form]
      .flatMap((s) => s.fields)
      .find((f) => f.required && !hidden.includes(f.key) && !matFilled(values[f.key]))
    if (missing)
      return setError(t('maternity.err.required', { what: t(`maternity.f.${missing.key}`) }))
    setBusy(true)
    try {
      await onSave(Object.fromEntries(Object.entries(values).filter(([k]) => !hidden.includes(k))))
      onClose()
    } catch (e2) {
      setError(say(e2))
    } finally {
      setBusy(false)
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="teal"
      icon={icon}
      title={title}
      subtitle={subtitle}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t('staff.form.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>
            {saveLabel}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={(e) => void submit(e)} className="flex min-w-0 flex-col gap-3">
        {lead && <p className="text-ink-2 m-0 text-[13px]">{lead}</p>}
        {top}
        <MatFormFields form={form} value={values} onChange={setValues} hide={hidden} />
        {error && <Flash tone="error">{error}</Flash>}
      </form>
    </SidePanel>
  )
}
