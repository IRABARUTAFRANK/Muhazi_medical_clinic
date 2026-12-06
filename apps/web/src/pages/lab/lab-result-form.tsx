import { useState, type ReactNode } from 'react'
import { CircleCheck, FlaskConical, PencilLine, TextCursorInput, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ColourScale, FlagChip, RangeBarView } from '@/components/lab/lab-result-view'
import { Button } from '@/components/ui/button'
import { controlClass, labelClass } from '@/components/ui/field'
import { SearchSelect } from '@/components/ui/search-select'
import { useLabActions, type LabOrder } from '@/lib/api/lab'
import { useLabCatalogue } from '@/lib/api/lab-catalogue'
import {
  useLabResultActions,
  useLabResultForm,
  wordsOf,
  type LabResultForm as FormData,
  type LabValueInput,
} from '@/lib/api/lab-results'
import { useConfirm } from '@/lib/confirm'
import {
  ageSpan,
  patientAge,
  sexText,
  shownUnit,
  spanText,
  unitChoiceOf,
  withUnit,
  type UnitChoice,
} from '@/lib/lab-catalogue'
import {
  inkOn,
  judge,
  pickRange,
  rangeNotes,
  savedRangeOf,
  type LabFormFinding,
} from '@/lib/lab-result'
import { useLabWords } from '@/lib/lab-words'
import { supabase } from '@/lib/supabase'
import { cn } from '@/lib/utils'
import { Loading } from '@/components/ui/busy'

const errorBox =
  'bg-red-bg text-red border-red/30 m-0 rounded-md border px-3 py-2 text-[14px] font-medium'
type TypedLine = { value: string; note: string; unit: UnitChoice }
type Typed = Record<string, TypedLine>

const sexOf = (o: Pick<LabOrder, 'sex'>): 'M' | 'F' | null =>
  o.sex === 'male' ? 'M' : o.sex === 'female' ? 'F' : null
const ageDaysOf = (o: Pick<LabOrder, 'birthDate' | 'orderedAt'>): number | null => {
  if (!o.birthDate) return null
  const days = Math.floor(
    (new Date(o.orderedAt).setHours(0, 0, 0, 0) - new Date(`${o.birthDate}T00:00:00`).getTime()) /
      86_400_000,
  )
  return Math.max(0, days)
}

/**
 * 0224 · The result of an ordered laboratory test, typed into the form of its exam. Each finding
 * of the catalogue is a line: a number with its unit, the answers of a grade or a choice as
 * buttons (with their colour when the finding is read by colour), or free text. As the
 * laboratory types, the line says Normal, Low, High or Critical against the normal values of
 * this patient's sex and age, places the number on its bar, and refuses a value that is not
 * possible. The database judges again when the result is saved.
 * A test the catalogue does not know yet: the laboratory says which exam it is (once), or writes
 * the result as text (`fallback`, the form of before). `plain`: not a laboratory test, text only.
 */
export function LabResultForm({
  order: o,
  correcting,
  plain = false,
  fallback,
  onSaved,
  onCancel,
}: {
  order: LabOrder
  /** The result is verified: it is corrected, with the reason. */
  correcting: boolean
  plain?: boolean
  fallback: ReactNode
  onSaved: (where: 'open' | 'done') => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const w = useLabWords()
  const subject = { test: o.test, sex: sexOf(o), ageDays: ageDaysOf(o) }
  const { data: form, isLoading, error } = useLabResultForm(o.id, subject, !plain)
  const [asText, setAsText] = useState(false)
  const actions = useLabResultActions()
  const { data: catalogue } = useLabCatalogue()
  const [pick, setPick] = useState('')
  const [pickError, setPickError] = useState<string | null>(null)

  if (plain) return <>{fallback}</>
  if (isLoading) return <Loading label={t('labRes.form.loading')} className="self-start" />
  // a database that makes no forms yet, or a form that could not be read: the text form of
  // before, and why (0225: it used to appear without a word)
  if (!form || error)
    return (
      <div className="flex min-w-0 flex-col gap-2">
        <p className="bg-amber-bg text-ink border-amber/30 m-0 rounded-md border px-3 py-2 text-[13px]">
          {error
            ? t('labRes.form.unreadable', { message: error.message })
            : t('labRes.form.notReady')}
        </p>
        {fallback}
      </div>
    )
  if (asText || (correcting && !form.saved))
    return (
      <div className="flex min-w-0 flex-col gap-2">
        {fallback}
        {form.exam && !correcting && (
          <button
            type="button"
            onClick={() => setAsText(false)}
            className="text-primary inline-flex cursor-pointer items-center gap-1 self-start bg-transparent text-[13px] font-semibold hover:underline"
          >
            <FlaskConical size={14} aria-hidden="true" />
            {t('labRes.form.useForm')}
          </button>
        )}
      </div>
    )

  if (!form.exam) {
    const choose = async (code: string) => {
      setPickError(null)
      try {
        await actions.setExam.mutateAsync({
          id: o.id,
          serviceId: form.serviceId,
          test: form.test || o.test,
          exam: code,
        })
      } catch (e) {
        setPickError(e instanceof Error ? e.message : String(e))
      }
    }
    return (
      <div className="border-border bg-card flex min-w-0 flex-col gap-3 rounded-md border p-3">
        <span className="text-ink text-[14px] font-semibold">
          {t('labRes.form.whichExam', { test: w.test(o.test) })}
        </span>
        <span className="text-ink-2 text-[13px]">{t('labRes.form.whichExamLead')}</span>
        {form.suggestions.length > 0 && (
          <span className="flex min-w-0 flex-wrap gap-1.5">
            {form.suggestions.map((s) => (
              <Button
                key={s.code}
                size="sm"
                variant="tint-blue"
                className="h-auto min-h-8 max-w-full py-1 text-left whitespace-normal"
                disabled={actions.setExam.isPending}
                onClick={() => void choose(s.code)}
              >
                {w.name(s.name, s.nameFr)}
              </Button>
            ))}
          </span>
        )}
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <SearchSelect
            label={t('labRes.form.otherExam')}
            value={pick}
            onChange={setPick}
            emptyLabel={t('labRes.form.otherExamEmpty')}
            options={(catalogue?.exams ?? [])
              .filter((e) => e.active)
              .map((e) => ({
                value: e.code,
                label: w.name(e.name, e.nameFr),
                keywords: `${e.hay} ${w.name(e.name, e.nameFr)}`,
              }))}
            wrapperClassName="min-w-[min(280px,100%)] flex-1"
          />
          <Button
            size="sm"
            variant="primary"
            disabled={!pick || actions.setExam.isPending}
            onClick={() => void choose(pick)}
          >
            {t('labRes.form.useExam')}
          </Button>
        </div>
        {pickError && (
          <p role="alert" className={errorBox}>
            {pickError}
          </p>
        )}
        <span className="flex flex-wrap gap-2">
          <Button size="sm" variant="tint-grey" onClick={() => setAsText(true)}>
            <TextCursorInput size={14} aria-hidden="true" />
            {t('labRes.form.asText')}
          </Button>
          <Button size="sm" variant="tint-grey" onClick={onCancel}>
            <Undo2 size={14} aria-hidden="true" />
            {t('staff.form.cancel')}
          </Button>
        </span>
      </div>
    )
  }
  return (
    <Entry
      order={o}
      form={form}
      correcting={correcting}
      onSaved={onSaved}
      onCancel={onCancel}
      onText={correcting ? undefined : () => setAsText(true)}
    />
  )
}

function Entry({
  order: o,
  form,
  correcting,
  onSaved,
  onCancel,
  onText,
}: {
  order: LabOrder
  form: FormData
  correcting: boolean
  onSaved: (where: 'open' | 'done') => void
  onCancel: () => void
  onText?: () => void
}) {
  const { t } = useTranslation()
  const w = useLabWords()
  const confirm = useConfirm()
  const actions = useLabResultActions()
  const labActions = useLabActions()
  const [typed, setTyped] = useState<Typed>(() =>
    Object.fromEntries(
      form.findings.map((f) => {
        const was = form.saved?.findings.find((s) => s.code === f.code)
        // a saved value comes back in the unit it was kept in; a new one in the laboratory's
        const unit: UnitChoice =
          was?.unit && f.altUnit && was.unit === f.altUnit
            ? 'alt'
            : was?.unit && was.unit === f.unit
              ? 'main'
              : unitChoiceOf(f)
        return [f.code, { value: was?.raw ?? '', note: was?.range?.note ?? '', unit }]
      }),
    ),
  )
  const [comment, setComment] = useState(form.saved?.comment ?? '')
  const [verify, setVerify] = useState(true)
  const [reason, setReason] = useState('')
  const [failed, setFailed] = useState<string | null>(null)
  const set = (code: string, patch: Partial<TypedLine>) =>
    setTyped((now) => ({ ...now, [code]: { ...now[code]!, ...patch } }))
  const who = [
    form.sex ? sexText(t, form.sex) : t('labRes.form.sexUnknown'),
    form.ageDays != null ? patientAge(t, form.ageDays) : t('labRes.form.ageUnknown'),
  ].join(', ')

  const save = async () => {
    setFailed(null)
    const values: LabValueInput[] = []
    for (const f of form.findings) {
      const v = typed[f.code]!
      if (!v.value.trim()) continue
      const two = f.scale === 'QN' && !!f.altUnit && !!f.altFactor
      const j = judge(withUnit(f, v.unit), form.sex, form.ageDays, v.value, v.note || null)
      if (j && !j.ok) {
        setFailed(t(`labRes.problem.${j.problem}`, { name: w.name(f.name, f.nameFr) }))
        return
      }
      values.push({
        code: f.code,
        value: v.value.trim(),
        note: v.note || null,
        ...(two ? { unit: v.unit } : {}),
      })
    }
    if (values.length === 0) {
      setFailed(t('labRes.form.needOne'))
      return
    }
    if (correcting && reason.trim().length < 3) {
      setFailed(t('labRes.form.needReason'))
      return
    }
    const names = { test: w.test(o.test), name: o.patient }
    if (
      !(await confirm(
        correcting
          ? {
              title: t('confirm.visit.resultCorrect', names),
              body: t('confirm.visit.resultCorrectBody'),
              confirmLabel: t('confirm.visit.resultCorrectYes'),
            }
          : {
              title: t(verify ? 'confirm.lab.resultVerifyTitle' : 'confirm.lab.resultTitle', names),
              body: t(verify ? 'confirm.lab.resultVerifyBody' : 'confirm.lab.resultBody'),
              confirmLabel: t('confirm.lab.resultYes'),
            },
      ))
    )
      return
    try {
      const d = await actions.record.mutateAsync({
        id: o.id,
        form,
        values,
        comment,
        verify: correcting ? true : verify,
        reason: correcting ? reason : undefined,
      })
      // the sample app keeps its lists in memory: the result in words goes to them too
      if (!supabase) {
        const w = wordsOf(d)
        if (correcting)
          await labActions.correct.mutateAsync({ id: o.id, ...w, reason: reason.trim() })
        else await labActions.result.mutateAsync({ id: o.id, ...w, verify })
      }
      onSaved(correcting || verify ? 'done' : 'open')
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <form
      className="border-border bg-card flex min-w-0 flex-col gap-3 rounded-md border p-3"
      // Enter in a field does not save the result: only the button does
      onKeyDown={(e) => {
        if (
          e.key === 'Enter' &&
          e.target instanceof HTMLInputElement &&
          e.target.type !== 'checkbox'
        )
          e.preventDefault()
      }}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-ink text-[14px] font-semibold">
          {w.name(form.exam!.name, form.exam!.nameFr)}
        </span>
        <span className="text-ink-3 text-[13px]">
          {[w(form.exam!.specimen), t('labRes.rangesFor', { who })].filter(Boolean).join(' · ')}
        </span>
      </span>

      <ul className="border-border m-0 list-none rounded-md border p-0">
        {form.findings.map((f, i) => (
          <FindingLine
            key={f.code}
            finding={f}
            sex={form.sex}
            ageDays={form.ageDays}
            typed={typed[f.code]!}
            autoFocus={i === 0}
            onChange={(patch) => set(f.code, patch)}
          />
        ))}
      </ul>

      <label className={labelClass}>
        {t('labRes.comment')}
        <input
          className={controlClass}
          value={comment}
          maxLength={600}
          placeholder={t('labRes.form.commentPh')}
          onChange={(e) => setComment(e.target.value)}
        />
      </label>
      {correcting ? (
        <label className={labelClass}>
          {t('clinical.correctionWhy')}
          <input
            className={controlClass}
            placeholder={t('clinical.correctionPh')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </label>
      ) : (
        <label className="text-ink-2 flex items-center gap-2 text-[13px] font-medium">
          <input
            type="checkbox"
            className="accent-primary size-4"
            checked={verify}
            onChange={(e) => setVerify(e.target.checked)}
          />
          {t('clinical.verifyNow')}
        </label>
      )}
      {failed && (
        <p role="alert" className={errorBox}>
          {failed}
        </p>
      )}
      <span className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" variant="primary" loading={actions.record.isPending}>
          {correcting ? (
            <PencilLine size={14} aria-hidden="true" />
          ) : (
            <CircleCheck size={14} aria-hidden="true" />
          )}
          {t(correcting ? 'clinical.correctResult' : 'clinical.saveResult')}
        </Button>
        <Button type="button" size="sm" variant="tint-grey" onClick={onCancel}>
          <Undo2 size={14} aria-hidden="true" />
          {t('staff.form.cancel')}
        </Button>
        {onText && (
          <Button type="button" size="sm" variant="ghost" onClick={onText}>
            <TextCursorInput size={14} aria-hidden="true" />
            {t('labRes.form.asText')}
          </Button>
        )}
      </span>
    </form>
  )
}

/** One finding of the form: its field, and what the value typed means for this patient. */
function FindingLine({
  finding: base,
  sex,
  ageDays,
  typed,
  autoFocus,
  onChange,
}: {
  finding: LabFormFinding
  sex: 'M' | 'F' | null
  ageDays: number | null
  typed: TypedLine
  autoFocus: boolean
  onChange: (patch: Partial<TypedLine>) => void
}) {
  const { t } = useTranslation()
  const w = useLabWords()
  // 0232: the line is read in the unit chosen for it (normal values, marks and bar follow)
  const f = withUnit(base, typed.unit)
  // 0242: the finding's name in the person's language
  const name = w.name(f.name, f.nameFr)
  const twoUnits = base.scale === 'QN' && !!base.altUnit && !!base.altFactor
  const notes = f.scale === 'QN' ? rangeNotes(f, sex, ageDays) : []
  const j = judge(f, sex, ageDays, typed.value, typed.note || null)
  // the range this patient is read against, shown before anything is typed too
  const shownRange = f.scale === 'QN' ? pickRange(f, sex, ageDays, typed.note || null) : null
  const unit = shownUnit(f)
  const bad = j && !j.ok ? j.problem : null
  const colors = f.colors && !('bands' in f.colors) ? (f.colors as Record<string, string>) : null

  return (
    <li className="border-border flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2 last:border-b-0">
      <span className="min-w-[min(10rem,100%)] flex-[2_1_10rem]">
        <span className="text-ink block text-[14px] font-medium break-words">{name}</span>
      </span>

      {f.scale === 'QN' && (
        <>
          <span className="flex min-w-[min(11rem,100%)] flex-[2_1_11rem] flex-wrap items-center gap-1.5">
            <input
              inputMode="decimal"
              autoComplete="off"
              autoFocus={autoFocus}
              aria-label={`${name}${unit ? ` (${unit})` : ''}`}
              aria-invalid={bad ? true : undefined}
              value={typed.value}
              onChange={(e) => onChange({ value: e.target.value })}
              className={cn(
                controlClass,
                'w-24 text-right font-semibold tabular-nums',
                bad && 'border-red focus:border-red',
                j?.ok && (j.flag === 'LL' || j.flag === 'HH') && 'border-red text-red',
              )}
            />
            {twoUnits ? (
              // the unit of this value, chosen as it is typed: what is typed is what is kept
              <select
                aria-label={t('labRes.form.unitOf', { name })}
                title={t('labRes.form.unitHint')}
                value={typed.unit}
                onChange={(e) => onChange({ unit: e.target.value as UnitChoice })}
                className={cn(controlClass, 'h-[38px] max-w-full px-2 font-mono text-[12.5px]')}
              >
                <option value="main">{base.unit || '—'}</option>
                <option value="alt">{base.altUnit}</option>
              </select>
            ) : (
              unit && <span className="text-ink-3 font-mono text-[12.5px]">{unit}</span>
            )}
            {j?.ok && <FlagChip flag={j.flag} />}
          </span>
          <span className="text-ink-2 min-w-[min(9rem,100%)] flex-[2_1_9rem] text-[13px]">
            {notes.length > 0 && (
              <select
                aria-label={t('labRes.form.which', { name })}
                value={typed.note}
                onChange={(e) => onChange({ note: e.target.value })}
                className={cn(controlClass, 'mb-1 h-8 w-full px-2 text-[13px]')}
              >
                {notes.map((n) => (
                  <option key={n} value={n}>
                    {n ? w(n) : t('labRes.form.usual')}
                  </option>
                ))}
              </select>
            )}
            {shownRange ? (
              <>
                <span className="font-mono tabular-nums">
                  {spanText(f, shownRange.low, shownRange.high)}
                </span>
                <span className="text-ink-3 block text-[12px]">
                  {sexText(t, shownRange.sex)}, {ageSpan(t, shownRange)}
                </span>
              </>
            ) : (
              <span className="text-ink-3">
                {f.rangeNote ? w(f.rangeNote) : t('labRes.noRange')}
              </span>
            )}
          </span>
          <span className="min-w-[min(8rem,100%)] flex-[2_1_8rem]">
            {j?.ok && j.shown != null && f.colors ? (
              <ColourScale
                finding={{
                  colors: f.colors,
                  options: null,
                  raw: typed.value.trim(),
                  value: j.shown,
                  scale: 'QN',
                  color: j.color,
                  decimals: null,
                }}
              />
            ) : j?.ok && j.shown != null && j.range ? (
              <RangeBarView
                value={j.shown}
                finding={{ range: savedRangeOf(f, j.range), flag: j.flag }}
              />
            ) : null}
          </span>
          {bad && (
            <span role="alert" className="text-red basis-full text-[13px] font-semibold">
              {t(`labRes.problem.${bad}`, { name })}
            </span>
          )}
        </>
      )}

      {(f.scale === 'ORD' || f.scale === 'NOM') && (
        <span
          role="group"
          aria-label={name}
          className="flex min-w-[min(14rem,100%)] flex-[6_1_14rem] flex-wrap items-center gap-1.5"
        >
          {(f.options ?? []).map((o) => {
            const on = typed.value === o
            const colour = colors?.[o]
            return (
              <button
                key={o}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ value: on ? '' : o })}
                className={cn(
                  'inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[13px] leading-snug outline-none focus-visible:ring-2',
                  'focus-visible:ring-primary/40',
                  on
                    ? 'border-ink bg-card text-ink ring-ink font-semibold ring-1'
                    : 'border-border bg-card text-ink-2 hover:bg-hover',
                )}
              >
                {colour && (
                  <span
                    aria-hidden="true"
                    className="border-ink/15 size-4 flex-none rounded-[3px] border"
                    style={{ background: colour, color: inkOn(colour) }}
                  />
                )}
                <span className="min-w-0 break-words">{w(o)}</span>
              </button>
            )
          })}
          {j?.ok && <FlagChip flag={j.flag} />}
        </span>
      )}

      {f.scale === 'NAR' && (
        <textarea
          rows={2}
          aria-label={name}
          placeholder={f.hint ? w(f.hint) : undefined}
          value={typed.value}
          onChange={(e) => onChange({ value: e.target.value })}
          className={cn(controlClass, 'h-auto min-w-[min(14rem,100%)] flex-[6_1_14rem] py-2')}
        />
      )}
    </li>
  )
}
