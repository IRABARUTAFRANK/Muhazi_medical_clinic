import { Fragment, useEffect, useRef, useState } from 'react'
import { FlaskConical, Palette, Pencil, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatRwf } from '@mmc/shared'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Seg } from '@/components/ui/seg'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import { useLabCatalogueActions, useLabExam } from '@/lib/api/lab-catalogue'
import { useLabColours } from '@/lib/api/lab-results'
import { useConfirm } from '@/lib/confirm'
import { bandsOf, inkOn } from '@/lib/lab-result'
import {
  ageSpan,
  criticalText,
  draftOf,
  impossibleText,
  rangeOf,
  sexText,
  shownUnit,
  spanText,
  type AgeUnit,
  type LabExamDetail,
  type LabFinding,
  type LabRange,
  type LabSex,
  type RangeDraft,
} from '@/lib/lab-catalogue'
import { cn } from '@/lib/utils'
import { LoadingRows } from '@/components/ui/busy'

const errorBox =
  'border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[14px] font-medium'
const th =
  'text-ink-3 bg-surface px-2.5 py-1.5 text-left text-[12px] font-medium tracking-wide whitespace-nowrap uppercase'
const td = 'border-border border-t px-2.5 py-2 align-top text-[14px]'

/**
 * 0223 · One exam of the lab catalogue in a side panel: its sample, method, other names and
 * Ministry lines, then each finding with how it is written and its normal values by sex and
 * age. Whoever may change the catalogue chooses the unit of a finding that has two, changes,
 * adds or removes a range (the form takes the values in the unit shown), and says whether the
 * exam is done at the clinic. Every change is listed at the foot.
 */
export function LabExamPanel({
  code,
  mayEdit,
  onClose,
}: {
  code: string
  mayEdit: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { data: exam, error } = useLabExam(code)
  const actions = useLabCatalogueActions()
  const [failed, setFailed] = useState<string | null>(null)
  const guard = async (work: () => Promise<unknown>) => {
    setFailed(null)
    try {
      await work()
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="teal"
      icon={FlaskConical}
      title={exam?.name ?? code}
      subtitle={exam?.nameFr ?? undefined}
      tags={
        exam ? (
          <>
            <Badge tone="grey" dot={false}>
              {t(`labCat.section.${exam.discipline}`)}
            </Badge>
            <Badge tone="grey" dot={false}>
              {t(`labCat.format.${exam.format}`)}
            </Badge>
          </>
        ) : undefined
      }
    >
      {error && (
        <p role="alert" className={errorBox}>
          {error.message}
        </p>
      )}
      {!exam && !error && <LoadingRows rows={5} label={t('labCat.loading')} className="p-0" />}
      {exam && (
        <div className="flex min-w-0 flex-col gap-5">
          <dl className="m-0 grid grid-cols-[minmax(96px,max-content)_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[14px]">
            <Meta label={t('labCat.exam.sample')} value={exam.specimen} />
            <Meta label={t('labCat.exam.method')} value={exam.method} />
            <Meta label={t('labCat.exam.read')} value={exam.conclusion} />
            {exam.aliases.length > 0 && (
              <Meta label={t('labCat.exam.otherNames')} value={exam.aliases.join(' · ')} />
            )}
            <dt className="text-ink-3">{t('labCat.exam.ministry')}</dt>
            <dd className="m-0 min-w-0">
              {exam.tariff.map((m) => (
                <span key={m.code} className="block break-words">
                  <code className="text-[13px]">{m.code}</code> {m.name}
                  <span className="text-ink-3">
                    {' — '}
                    {m.price ? formatRwf(m.price) : t('labCat.exam.noPrice')}
                  </span>
                </span>
              ))}
            </dd>
            {exam.loinc && <Meta label="LOINC" value={exam.loinc} />}
            {exam.formOf && (
              <Meta
                label={t('labCat.exam.form')}
                value={t('labCat.exam.formOf', { code: exam.formOf })}
              />
            )}
            {exam.notes && <Meta label={t('labCat.exam.notes')} value={exam.notes} />}
          </dl>

          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-ink-2 text-[13px] font-medium">{t('labCat.exam.where')}</span>
            {mayEdit ? (
              <Seg
                size="sm"
                label={t('labCat.exam.where')}
                value={exam.place}
                onChange={(place) =>
                  void guard(() => actions.setExam.mutateAsync({ exam: exam.code, place }))
                }
                options={[
                  { value: 'clinic', label: t('labCat.place.clinic') },
                  { value: 'referral', label: t('labCat.place.referral') },
                ]}
              />
            ) : (
              <Badge tone={exam.place === 'clinic' ? 'green' : 'grey'} dot={false}>
                {t(`labCat.place.${exam.place}`)}
              </Badge>
            )}
          </div>
          {failed && (
            <p role="alert" className={errorBox}>
              {failed}
            </p>
          )}

          <section className="flex min-w-0 flex-col gap-3">
            <h3 className="text-ink m-0 text-[15px] font-semibold">
              {t('labCat.findings', { count: exam.findings.length, n: exam.findings.length })}
            </h3>
            {exam.findings.map((f) => (
              <FindingBlock key={f.id} exam={exam} finding={f} mayEdit={mayEdit} />
            ))}
          </section>

          {exam.changes.length > 0 && (
            <section className="flex min-w-0 flex-col gap-1">
              <h3 className="text-ink m-0 text-[15px] font-semibold">
                {t('labCat.changes.title')}
              </h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {exam.changes.map((c, i) => (
                  <li key={`${c.at}-${i}`} className="text-ink-2 text-[13px]">
                    <span className="text-ink font-medium">
                      {t(`labCat.changes.what.${c.what}`, { defaultValue: c.what })}
                    </span>
                    {c.finding ? ` · ${c.finding}` : ''}
                    <span className="text-ink-3">
                      {' — '}
                      {formatDate(new Date(c.at))}
                      {c.by ? ` · ${c.by}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </SidePanel>
  )
}

function Meta({ label, value }: { label: string; value: string | null }) {
  if (!value) return null
  return (
    <>
      <dt className="text-ink-3">{label}</dt>
      <dd className="m-0 min-w-0 break-words">{value}</dd>
    </>
  )
}

/** A finding: how it is written, and for a number its ranges with the editor. */
function FindingBlock({
  exam,
  finding: f,
  mayEdit,
}: {
  exam: LabExamDetail
  finding: LabFinding
  mayEdit: boolean
}) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const actions = useLabCatalogueActions()
  /** The range being written: an existing one, or 'new'. */
  const [editing, setEditing] = useState<string | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const number = f.scale === 'QN'
  const unit = shownUnit(f)

  const remove = async (r: LabRange) => {
    if (
      !(await confirm({
        title: t('labCat.range.removeTitle'),
        body: `${sexText(t, r.sex)}, ${ageSpan(t, r)}${r.note ? ` (${r.note})` : ''}: ${spanText(f, r.low, r.high)} ${unit}`,
        confirmLabel: t('labCat.range.removeYes'),
        tone: 'danger',
      }))
    )
      return
    setFailed(null)
    try {
      await actions.removeRange.mutateAsync({ exam: exam.code, finding: f, rangeId: r.id })
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="border-border flex min-w-0 flex-col gap-2 rounded-lg border p-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="min-w-[min(180px,100%)] flex-1">
          <span className="text-ink block text-[14px] font-semibold break-words">{f.name}</span>
          <span className="text-ink-3 block text-[13px] break-words">
            {[f.nameFr, f.loinc ? `LOINC ${f.loinc}` : ''].filter(Boolean).join(' · ')}
          </span>
        </span>
        <Badge tone="grey" dot={false}>
          {t(`labCat.kind.${f.scale}`)}
        </Badge>
        {number && f.confidence && f.confidence !== 'high' && (
          <Badge tone="yellow" dot={false}>
            {t('labCat.toCheck')}
          </Badge>
        )}
      </div>

      {number && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="text-ink-2 text-[13px] font-medium">{t('labCat.unitLabel')}</span>
          {f.altUnit && mayEdit ? (
            <Seg
              size="sm"
              label={`${t('labCat.unitLabel')}: ${f.name}`}
              value={f.reportAlt ? 'alt' : 'main'}
              onChange={(v) =>
                void actions.setUnit
                  .mutateAsync({ exam: exam.code, finding: f, alt: v === 'alt' })
                  .catch((e: unknown) => setFailed(e instanceof Error ? e.message : String(e)))
              }
              options={[
                { value: 'main', label: f.unit || t('labCat.noUnit') },
                { value: 'alt', label: f.altUnit },
              ]}
            />
          ) : (
            <span className="text-ink font-mono text-[13px]">{unit || t('labCat.noUnit')}</span>
          )}
        </div>
      )}
      {(f.scale === 'ORD' || f.scale === 'NOM') && (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex flex-wrap gap-1">
            {(f.options ?? []).map((o) => (
              <span
                key={o}
                className={cn(
                  'rounded border px-1.5 py-0.5 text-[12.5px]',
                  (f.normalOptions ?? []).includes(o)
                    ? 'bg-green-bg text-green border-transparent'
                    : 'border-border text-ink-2',
                )}
              >
                {o}
              </span>
            ))}
          </span>
          <span className="text-ink-3 text-[13px]">
            {f.informational
              ? t('labCat.anyNormal')
              : t('labCat.normalIs', { list: (f.normalOptions ?? []).join(', ') })}
          </span>
          <AnswerColours exam={exam} finding={f} mayEdit={mayEdit} />
        </div>
      )}
      {number && bandsOf(f.colors) && (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-ink-2 text-[13px] font-medium">{t('labCat.colours.title')}</span>
          <span className="flex min-w-0 flex-wrap items-center gap-1">
            {bandsOf(f.colors)!.map((b, i) => (
              <span
                key={i}
                className="border-ink/15 inline-flex h-6 min-w-9 items-center justify-center rounded-[3px] border px-1 text-[11px] font-semibold"
                style={{ background: b.color, color: inkOn(b.color) }}
              >
                {b.upTo == null ? '>' : `≤ ${b.upTo}`}
              </span>
            ))}
          </span>
          <span className="text-ink-3 text-[12.5px]">{t('labCat.colours.byValue')}</span>
        </div>
      )}
      {f.scale === 'NAR' && (
        <span className="text-ink-3 text-[13px]">{f.hint || t('labCat.freeText')}</span>
      )}

      {number &&
        (f.ranges.length === 0 ? (
          <p className="text-ink-3 m-0 text-[13px]">{f.rangeNote || t('labCat.noRange')}</p>
        ) : (
          <div className="border-border @container overflow-x-auto rounded-md border">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className={th}>{t('labCat.col.who')}</th>
                  <th className={th}>
                    {unit ? t('labCat.col.normal', { unit }) : t('labCat.col.normalNoUnit')}
                  </th>
                  <th className={th}>{t('labCat.col.limits')}</th>
                  {mayEdit && <th className={th} aria-label={t('labCat.col.actions')} />}
                </tr>
              </thead>
              <tbody>
                {f.ranges.map((r) => (
                  <Fragment key={r.id}>
                    <tr className={cn(editing === r.id && 'bg-primary-tint/40')}>
                      <td className={cn(td, 'min-w-30')}>
                        {sexText(t, r.sex)}, {ageSpan(t, r)}
                        {r.note && <span className="text-ink-3 block text-[13px]">{r.note}</span>}
                      </td>
                      <td
                        className={cn(td, 'font-mono text-[13px] whitespace-nowrap tabular-nums')}
                      >
                        {spanText(f, r.low, r.high)}
                      </td>
                      {/* the critical and the impossible limits under one another: a narrow panel
                        keeps the whole row in sight */}
                      <td className={cn(td, 'text-[13px]')}>
                        {criticalText(f, r) && (
                          <span className="text-red block">
                            {t('labCat.col.critical')}{' '}
                            <span className="inline-block font-mono whitespace-nowrap tabular-nums">
                              {criticalText(f, r)}
                            </span>
                          </span>
                        )}
                        {impossibleText(f, r) && (
                          <span className="text-ink-3 block">
                            {t('labCat.col.impossible')}{' '}
                            <span className="inline-block font-mono whitespace-nowrap tabular-nums">
                              {impossibleText(f, r)}
                            </span>
                          </span>
                        )}
                      </td>
                      {mayEdit && (
                        <td className={cn(td, 'whitespace-nowrap')}>
                          <button
                            type="button"
                            onClick={() => setEditing(r.id)}
                            title={t('labCat.range.edit')}
                            aria-label={`${t('labCat.range.edit')}: ${sexText(t, r.sex)}, ${ageSpan(t, r)}`}
                            className="text-ink-2 hover:bg-hover hover:text-primary inline-flex size-8 cursor-pointer items-center justify-center rounded-md bg-transparent"
                          >
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void remove(r)}
                            title={t('labCat.range.remove')}
                            aria-label={`${t('labCat.range.remove')}: ${sexText(t, r.sex)}, ${ageSpan(t, r)}`}
                            className="text-ink-2 hover:bg-red-bg hover:text-red inline-flex size-8 cursor-pointer items-center justify-center rounded-md bg-transparent"
                          >
                            <Trash2 size={15} aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                    {/* 0227 · the form opens under the row it changes, not at the foot of the table */}
                    {mayEdit && editing === r.id && (
                      <tr>
                        <td colSpan={4} className="border-border border-t p-0">
                          {/* as wide as what is seen of the table, not as the table: on a phone
                              the table scrolls sideways and the form must not */}
                          <div className="sticky left-0 box-border w-[100cqw] p-2">
                            <RangeForm
                              exam={exam}
                              finding={f}
                              range={r}
                              onDone={() => setEditing(null)}
                            />
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      {number && f.source && (
        <span className="text-ink-3 text-[12.5px] break-words">
          {t('labCat.source', { source: f.source })}
        </span>
      )}
      {failed && (
        <p role="alert" className={errorBox}>
          {failed}
        </p>
      )}
      {number && mayEdit && editing === null && (
        <Button
          variant="tint-grey"
          size="sm"
          className="self-start"
          onClick={() => setEditing('new')}
        >
          <Plus size={15} aria-hidden="true" />
          {t('labCat.range.add')}
        </Button>
      )}
      {number && mayEdit && editing === 'new' && (
        <RangeForm exam={exam} finding={f} range={null} onDone={() => setEditing(null)} />
      )}
    </div>
  )
}

/**
 * 0224 · The colours of a finding read by colour (a strip pad, a named colour): one colour per
 * answer, as on the chart of the strips. The laboratory sets each to the bottle it uses: the
 * colours are tried first, and kept with "Save the colours". A result already saved keeps the
 * colours it had.
 */
function AnswerColours({
  exam,
  finding: f,
  mayEdit,
}: {
  exam: LabExamDetail
  finding: LabFinding
  mayEdit: boolean
}) {
  const { t } = useTranslation()
  const save = useLabColours()
  const kept = (f.colors && !bandsOf(f.colors) ? f.colors : {}) as Record<string, string>
  const [draft, setDraft] = useState<Record<string, string> | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const shown = draft ?? kept
  const any = Object.keys(shown).length > 0
  if (!any && !mayEdit) return null
  // 0227 · most choices are not read by colour (extracted or not, positive or negative): the
  // colour boxes showed under every one of them. Without colours, only the way to give some.
  if (!any && !draft)
    return (
      <button
        type="button"
        title={t('labCat.colours.addHelp')}
        onClick={() => setDraft({})}
        className="text-ink-3 hover:text-primary mt-0.5 inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 self-start bg-transparent p-0 text-left text-[12.5px] underline-offset-2 hover:underline"
      >
        <Palette size={13} aria-hidden="true" className="flex-none" />
        <span className="min-w-0 break-words">{t('labCat.colours.add')}</span>
      </button>
    )
  const store = async (colors: Record<string, string> | null) => {
    setFailed(null)
    try {
      await save.mutateAsync({ exam: exam.code, findingId: f.id, colors })
      setDraft(null)
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="mt-1 flex min-w-0 flex-col gap-1.5">
      <span className="text-ink-2 text-[13px] font-medium">{t('labCat.colours.title')}</span>
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        {(f.options ?? []).map((o) => {
          const colour = shown[o]
          return (
            <label
              key={o}
              className="border-border bg-card inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-md border px-1.5 py-1 text-[12.5px]"
            >
              {mayEdit ? (
                <input
                  type="color"
                  aria-label={t('labCat.colours.of', { answer: o })}
                  value={colour ?? '#ffffff'}
                  onChange={(e) => setDraft({ ...shown, [o]: e.target.value })}
                  className="size-6 flex-none cursor-pointer rounded border-0 bg-transparent p-0"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="border-ink/15 size-5 flex-none rounded-[3px] border"
                  style={{ background: colour ?? 'transparent' }}
                />
              )}
              <span className={cn('min-w-0 break-words', !colour && 'text-ink-3')}>{o}</span>
            </label>
          )
        })}
      </span>
      {mayEdit && (
        <span className="text-ink-3 text-[12.5px]">
          {t(any && !draft ? 'labCat.colours.help' : 'labCat.colours.addHelp')}
        </span>
      )}
      {failed && (
        <p role="alert" className={errorBox}>
          {failed}
        </p>
      )}
      {mayEdit && (draft || any) && (
        <span className="flex flex-wrap gap-2">
          {draft && (
            <>
              <Button
                size="sm"
                variant="primary"
                loading={save.isPending}
                onClick={() => void store(draft)}
              >
                {t('labCat.colours.save')}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>
                {t('staff.form.cancel')}
              </Button>
            </>
          )}
          {!draft && any && (
            <Button
              size="sm"
              variant="tint-grey"
              disabled={save.isPending}
              onClick={() => void store(null)}
            >
              {t('labCat.colours.remove')}
            </Button>
          )}
        </span>
      )}
    </div>
  )
}

/** A range written: who it is for, then the six limits in the unit the finding is shown in. */
function RangeForm({
  exam,
  finding: f,
  range,
  onDone,
}: {
  exam: LabExamDetail
  finding: LabFinding
  range: LabRange | null
  onDone: () => void
}) {
  const { t } = useTranslation()
  const actions = useLabCatalogueActions()
  const [d, setD] = useState<RangeDraft>(() => draftOf(f, range))
  const [problem, setProblem] = useState<string | null>(null)
  // 0227 · the form comes into view when it opens, with the cursor in it: a press on Change at
  // the top of a long table used to open it out of sight
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const el = form.current
    if (!el) return
    const fits = el.offsetHeight < window.innerHeight * 0.7
    el.scrollIntoView?.({ block: fits ? 'nearest' : 'start', behavior: 'smooth' })
    el.querySelector<HTMLElement>(range ? 'input[name="low"]' : 'select')?.focus({
      preventScroll: true,
    })
    // only when the form opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const set = (patch: Partial<RangeDraft>) => setD((now) => ({ ...now, ...patch }))
  const unit = shownUnit(f)
  const ageUnits: AgeUnit[] = ['d', 'mo', 'y']

  const save = async () => {
    setProblem(null)
    const r = rangeOf(f, d)
    if (!r.ok) {
      setProblem(t(`labCat.range.problem.${r.problem}`))
      return
    }
    try {
      await actions.saveRange.mutateAsync({
        exam: exam.code,
        finding: f,
        rangeId: range?.id ?? null,
        range: r.value,
      })
      onDone()
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e)
      setProblem(m === 'lab_range_overlap' ? t('labCat.range.problem.overlap') : m)
    }
  }
  const limit = (key: keyof RangeDraft, label: string) => (
    <Field
      label={label}
      name={key}
      inputMode="decimal"
      value={d[key]}
      onChange={(e) => set({ [key]: e.target.value } as Partial<RangeDraft>)}
      autoComplete="off"
      className="w-full"
    />
  )

  return (
    <form
      ref={form}
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
      className="border-primary/30 bg-primary-tint/30 flex min-w-0 scroll-m-3 flex-col gap-3 rounded-md border p-3"
    >
      <span className="text-ink text-[14px] font-semibold break-words">
        {range
          ? `${t('labCat.range.editTitle')}: ${sexText(t, range.sex)}, ${ageSpan(t, range)}`
          : t('labCat.range.addTitle')}
        <span className="text-ink-3 font-normal">
          {' '}
          · {t('labCat.range.unitNote', { unit: unit || t('labCat.noUnit') })}
        </span>
      </span>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))] gap-3">
        <Select
          label={t('labCat.range.sex')}
          value={d.sex}
          onChange={(e) => set({ sex: e.target.value as LabSex })}
        >
          {(['ALL', 'M', 'F'] as const).map((s) => (
            <option key={s} value={s}>
              {sexText(t, s)}
            </option>
          ))}
        </Select>
        <div className="flex min-w-0 items-end gap-1.5">
          <Field
            label={t('labCat.range.from')}
            inputMode="decimal"
            value={d.fromN}
            onChange={(e) => set({ fromN: e.target.value })}
            wrapperClassName="min-w-0 flex-1"
            className="w-full"
          />
          <Select
            label={<span className="sr-only">{t('labCat.range.fromUnit')}</span>}
            value={d.fromUnit}
            onChange={(e) => set({ fromUnit: e.target.value as AgeUnit })}
          >
            {ageUnits.map((u) => (
              <option key={u} value={u}>
                {t(`labCat.range.unit.${u}`)}
              </option>
            ))}
          </Select>
        </div>
        <div className="flex min-w-0 items-end gap-1.5">
          <Field
            label={t('labCat.range.to')}
            inputMode="decimal"
            value={d.toN}
            placeholder={t('labCat.range.forLife')}
            onChange={(e) => set({ toN: e.target.value })}
            wrapperClassName="min-w-0 flex-1"
            className="w-full"
          />
          <Select
            label={<span className="sr-only">{t('labCat.range.toUnit')}</span>}
            value={d.toUnit}
            onChange={(e) => set({ toUnit: e.target.value as AgeUnit })}
          >
            {ageUnits.map((u) => (
              <option key={u} value={u}>
                {t(`labCat.range.unit.${u}`)}
              </option>
            ))}
          </Select>
        </div>
        <Field
          label={t('labCat.range.note')}
          value={d.note}
          maxLength={80}
          placeholder={t('labCat.range.notePh')}
          onChange={(e) => set({ note: e.target.value })}
          className="w-full"
        />
      </div>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(130px,100%),1fr))] gap-3">
        {limit('low', t('labCat.range.low'))}
        {limit('high', t('labCat.range.high'))}
        {limit('critLow', t('labCat.range.critLow'))}
        {limit('critHigh', t('labCat.range.critHigh'))}
        {limit('absLow', t('labCat.range.absLow'))}
        {limit('absHigh', t('labCat.range.absHigh'))}
      </div>
      <span className="text-ink-3 text-[13px]">{t('labCat.range.help')}</span>
      {problem && (
        <p role="alert" className={errorBox}>
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={actions.saveRange.isPending}>
          {t('labCat.range.save')}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          {t('staff.form.cancel')}
        </Button>
      </div>
    </form>
  )
}
