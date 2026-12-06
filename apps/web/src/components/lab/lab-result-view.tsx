import { ArrowDown, ArrowUp, CircleCheck, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatTime } from '@mmc/shared'
import { ageSpan, patientAge, numText, sexText } from '@/lib/lab-catalogue'
import {
  flagTone,
  inkOn,
  isCritical,
  isOutside,
  rangeBar,
  type FlagTone,
  type LabFlag,
  type LabResultDetail,
  type SavedFinding,
  type Zone,
} from '@/lib/lab-result'
import { useLabWords } from '@/lib/lab-words'
import { cn } from '@/lib/utils'

const TONE_TEXT: Record<FlagTone, string> = {
  ok: 'text-green',
  warn: 'text-amber',
  crit: 'text-red',
  plain: 'text-ink',
}
const TONE_CHIP: Record<FlagTone, string> = {
  ok: 'bg-green-bg text-green',
  warn: 'bg-amber-bg text-amber',
  crit: 'bg-red text-white',
  plain: 'bg-surface text-ink-2',
}
const ZONE_FILL: Record<Zone, string> = {
  LL: 'bg-red',
  L: 'bg-yellow-dot',
  N: 'bg-green-dot',
  H: 'bg-yellow-dot',
  HH: 'bg-red',
}

/** The mark of a value: Normal, Low ↓, High ↑, Critical, Abnormal. */
export function FlagChip({ flag, className }: { flag: LabFlag; className?: string }) {
  const { t } = useTranslation()
  if (flag === 'INFO') return null
  const tone = flagTone(flag)
  return (
    <span
      className={cn(
        'inline-flex flex-none items-center gap-1 rounded px-1.5 py-0.5 text-[12px] font-semibold whitespace-nowrap',
        TONE_CHIP[tone],
        className,
      )}
    >
      {(flag === 'L' || flag === 'LL') && <ArrowDown size={12} aria-hidden="true" />}
      {(flag === 'H' || flag === 'HH') && <ArrowUp size={12} aria-hidden="true" />}
      {flag === 'N' && <CircleCheck size={12} aria-hidden="true" />}
      {isCritical(flag) && <TriangleAlert size={12} aria-hidden="true" />}
      {t(`labRes.flag.${flag}`)}
    </span>
  )
}

/** The bar that places a number against its limits (critical, low, normal, high, critical). */
export function RangeBarView({
  value,
  finding,
  className,
}: {
  value: number
  finding: Pick<SavedFinding, 'range' | 'flag'>
  className?: string
}) {
  const { t } = useTranslation()
  const bar = finding.range ? rangeBar(value, finding.range) : null
  if (!bar) return null
  const tone = flagTone(finding.flag)
  return (
    <span
      role="img"
      aria-label={t(`labRes.flag.${finding.flag}`)}
      className={cn('relative block h-5 w-full min-w-24', className)}
    >
      <span className="absolute inset-x-0 top-1.5 flex h-2 overflow-hidden rounded-full">
        {bar.zones.map((z) => (
          <span
            key={z.zone}
            className={cn('h-full', ZONE_FILL[z.zone], z.zone !== 'N' && 'opacity-55')}
            style={{ width: `${z.width}%` }}
          />
        ))}
      </span>
      {/* the value: a marker in the colour of its zone, ringed so it reads on any zone */}
      <span
        className={cn(
          'border-card absolute top-0 size-5 -translate-x-1/2 rounded-full border-[3px] shadow',
          tone === 'ok'
            ? 'bg-green'
            : tone === 'crit'
              ? 'bg-red'
              : tone === 'warn'
                ? 'bg-amber'
                : 'bg-ink-2',
        )}
        style={{ left: `${bar.at}%` }}
      />
    </span>
  )
}

/**
 * The colours of a finding read by colour, as on the chart of the strip: every answer (or every
 * band of values) as a pad, the one read drawn larger with a ring.
 */
export function ColourScale({
  finding,
  className,
}: {
  finding: Pick<
    SavedFinding,
    'colors' | 'options' | 'raw' | 'value' | 'scale' | 'color' | 'decimals'
  >
  className?: string
}) {
  // 0242: the answers are shown in the person's language (what was saved stays as the exam has it)
  const w = useLabWords()
  const colors = finding.colors
  if (!colors) return null
  const pads: { label: string; color: string; on: boolean }[] =
    'bands' in colors && Array.isArray(colors.bands)
      ? colors.bands.map((b, i, all) => {
          const from = i === 0 ? null : all[i - 1]!.upTo
          const on =
            finding.value != null &&
            (b.upTo == null || finding.value <= b.upTo) &&
            (from == null || finding.value > from)
          // the pad of the value read carries the value itself
          return { label: on ? finding.raw : '', color: b.color, on }
        })
      : (finding.options ?? Object.keys(colors))
          .filter((o) => (colors as Record<string, string>)[o])
          .map((o) => ({
            label: w(o),
            color: (colors as Record<string, string>)[o]!,
            on: o === finding.raw,
          }))
  if (pads.length === 0) return null
  return (
    <span className={cn('flex min-w-0 flex-wrap items-center gap-1', className)} aria-hidden="true">
      {pads.map((p, i) => (
        <span
          key={`${p.label}-${i}`}
          title={p.label || undefined}
          className={cn(
            'border-ink/15 inline-flex h-5 min-w-5 items-center justify-center rounded-[3px] border px-1 text-[10.5px] leading-none font-semibold',
            p.on && 'ring-ink h-7 min-w-7 text-[12px] ring-2 ring-offset-1',
          )}
          style={{ background: p.color, color: inkOn(p.color) }}
        >
          {p.on ? p.label : ''}
        </span>
      ))}
    </span>
  )
}

/** How many values are critical, outside normal and normal: the first thing to read. */
export function LabSummary({ detail, className }: { detail: LabResultDetail; className?: string }) {
  const { t } = useTranslation()
  const critical = detail.findings.filter((f) => isCritical(f.flag)).length
  const outside = detail.findings.filter((f) => isOutside(f.flag) && !isCritical(f.flag)).length
  const normal = detail.findings.filter((f) => f.flag === 'N').length
  if (critical + outside + normal === 0) return null
  return (
    <span className={cn('flex min-w-0 flex-wrap items-center gap-1.5 text-[12.5px]', className)}>
      {critical > 0 && (
        <span className={cn('rounded px-1.5 py-0.5 font-semibold', TONE_CHIP.crit)}>
          {t('labRes.sum.critical', { count: critical })}
        </span>
      )}
      {outside > 0 && (
        <span className={cn('rounded px-1.5 py-0.5 font-semibold', TONE_CHIP.warn)}>
          {t('labRes.sum.outside', { count: outside })}
        </span>
      )}
      {normal > 0 && (
        <span className={cn('rounded px-1.5 py-0.5 font-semibold', TONE_CHIP.ok)}>
          {t('labRes.sum.normal', { count: normal })}
        </span>
      )}
    </span>
  )
}

const refText = (f: SavedFinding): string => {
  const r = f.range
  if (!r) return ''
  const d = f.decimals ?? 0
  if (r.low != null && r.high != null) return `${numText(r.low, d)} – ${numText(r.high, d)}`
  if (r.low != null) return `≥ ${numText(r.low, d)}`
  if (r.high != null) return `≤ ${numText(r.high, d)}`
  return ''
}

/**
 * 0224 · A laboratory result as the person who ordered the test reads it. First what needs the
 * eye: how many values are critical, outside normal, normal, and the critical ones by name. Then
 * every finding in the order of the report: its value in the colour of its mark, the unit, the
 * mark (Normal, Low, High, Critical, Abnormal), the normal values that were used for this
 * patient, and a picture — the bar placing a number against its limits, or the colour chart of a
 * finding read by colour with the pad that was read. `compact` leaves out the picture column's
 * width for a narrow place (a row of the visit).
 */
export function LabResultView({
  detail,
  compact = false,
  className,
}: {
  detail: LabResultDetail
  compact?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const w = useLabWords()
  /** A number or a text typed stays as typed; an answer of the exam is said in the language. */
  const shown = (f: Pick<SavedFinding, 'scale' | 'raw'>) =>
    f.scale === 'ORD' || f.scale === 'NOM' ? w(f.raw) : f.raw
  const critical = detail.findings.filter((f) => isCritical(f.flag))
  const outside = detail.findings.filter((f) => isOutside(f.flag) && !isCritical(f.flag))
  const normal = detail.findings.filter((f) => f.flag === 'N').length
  const who =
    detail.sex || detail.ageDays != null
      ? [
          detail.sex ? sexText(t, detail.sex) : null,
          detail.ageDays != null ? patientAge(t, detail.ageDays) : null,
        ]
          .filter(Boolean)
          .join(', ')
      : null
  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      {critical.length > 0 && (
        <p
          role="alert"
          className="bg-red m-0 flex items-start gap-2 rounded-md px-3 py-2 text-[14px] font-semibold text-white"
        >
          <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 flex-none" />
          <span className="min-w-0">
            {t('labRes.criticalLead', { count: critical.length })}{' '}
            {critical
              .map((f) => `${w.name(f.name, f.nameFr)} ${f.raw}${f.unit ? ` ${f.unit}` : ''}`)
              .join(' · ')}
          </span>
        </p>
      )}
      <p className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 text-[13px]">
        {critical.length > 0 && (
          <span className={cn('rounded px-1.5 py-0.5 font-semibold', TONE_CHIP.crit)}>
            {t('labRes.sum.critical', { count: critical.length })}
          </span>
        )}
        {outside.length > 0 && (
          <span className={cn('rounded px-1.5 py-0.5 font-semibold', TONE_CHIP.warn)}>
            {t('labRes.sum.outside', { count: outside.length })}
          </span>
        )}
        {normal > 0 && (
          <span className={cn('rounded px-1.5 py-0.5 font-semibold', TONE_CHIP.ok)}>
            {t('labRes.sum.normal', { count: normal })}
          </span>
        )}
        {who && <span className="text-ink-3">{t('labRes.rangesFor', { who })}</span>}
      </p>

      <ul className="border-border m-0 list-none overflow-hidden rounded-md border p-0">
        {detail.findings.map((f) => {
          const tone = flagTone(f.flag)
          const picture =
            f.colors != null ? (
              <ColourScale finding={f} />
            ) : f.scale === 'QN' && f.value != null && f.range ? (
              <RangeBarView value={f.value} finding={f} />
            ) : null
          return (
            <li
              key={f.code}
              className={cn(
                'border-border flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2 last:border-b-0',
                isCritical(f.flag) && 'bg-red-bg',
                f.flag !== 'N' && isOutside(f.flag) && !isCritical(f.flag) && 'bg-amber-bg/50',
              )}
            >
              <span className="min-w-[min(11rem,100%)] flex-[2_1_11rem]">
                <span className="text-ink block text-[14px] font-medium break-words">
                  {w.name(f.name, f.nameFr)}
                </span>
              </span>
              {f.scale === 'NAR' ? (
                <span className="text-ink min-w-[min(14rem,100%)] flex-[5_1_14rem] text-[14px] break-words whitespace-pre-wrap">
                  {f.raw}
                </span>
              ) : (
                <>
                  <span className="flex min-w-[min(9rem,100%)] flex-[2_1_9rem] flex-wrap items-baseline gap-x-1.5 gap-y-1">
                    <span
                      className={cn(
                        'text-[17px] leading-tight font-semibold break-words tabular-nums',
                        TONE_TEXT[tone],
                      )}
                    >
                      {shown(f)}
                    </span>
                    {f.unit && <span className="text-ink-3 font-mono text-[12.5px]">{f.unit}</span>}
                    <FlagChip flag={f.flag} />
                  </span>
                  <span className="text-ink-2 min-w-[min(8rem,100%)] flex-[2_1_8rem] text-[13px]">
                    {f.scale === 'QN' ? (
                      f.range ? (
                        <>
                          <span className="font-mono tabular-nums">{refText(f)}</span>
                          <span className="text-ink-3 block text-[12px]">
                            {sexText(t, f.range.sex)}, {ageSpan(t, f.range)}
                            {f.range.note ? ` · ${w(f.range.note)}` : ''}
                          </span>
                        </>
                      ) : (
                        <span className="text-ink-3">{t('labRes.noRange')}</span>
                      )
                    ) : (f.normalOptions ?? []).length > 0 ? (
                      <span className="text-ink-3">
                        {t('labCat.normalIs', {
                          list: (f.normalOptions ?? []).map((o) => w(o)).join(', '),
                        })}
                      </span>
                    ) : null}
                  </span>
                  {picture && (
                    <span
                      className={cn(
                        'min-w-[min(9rem,100%)]',
                        compact ? 'flex-[1_1_100%]' : 'flex-[3_1_11rem]',
                      )}
                    >
                      {picture}
                    </span>
                  )}
                </>
              )}
            </li>
          )
        })}
      </ul>

      {detail.comment && (
        <p className="text-ink m-0 text-[14px] whitespace-pre-wrap">
          <span className="text-ink-3">{t('labRes.comment')}: </span>
          {detail.comment}
        </p>
      )}
      {detail.amended.length > 0 && (
        <ul className="border-border bg-surface/60 m-0 flex list-none flex-col gap-1.5 rounded-md border px-3 py-2">
          {detail.amended.map((a, i) => (
            <li key={`${a.at}-${i}`} className="text-ink-2 text-[13px]">
              <span className="text-ink font-semibold">{t('labRes.amended')}</span>{' '}
              {formatDate(new Date(a.at))} {formatTime(new Date(a.at))}
              {a.by ? ` · ${a.by}` : ''} — {a.reason}
              <span className="text-ink-3 block">
                {t('labRes.before')}:{' '}
                {a.before
                  .map((b) => `${w.name(b.name)} ${w(b.raw)}${b.unit ? ` ${b.unit}` : ''}`)
                  .join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * 0234 · The values outside normal of a result, on one line: "Red blood cells 4.0 10^6/µL Low".
 * For a result shown folded (the visit lists the tests and the doctor unfolds the one to read):
 * what needs the eye is said without opening it. At most `max`, then how many more.
 */
export function LabOutsideLine({
  detail,
  max = 4,
  className,
}: {
  detail: LabResultDetail
  max?: number
  className?: string
}) {
  const w = useLabWords()
  // the critical ones first
  const out = [
    ...detail.findings.filter((f) => isCritical(f.flag)),
    ...detail.findings.filter((f) => isOutside(f.flag) && !isCritical(f.flag)),
  ]
  if (out.length === 0) return null
  return (
    <span
      className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px]', className)}
    >
      {out.slice(0, max).map((f) => (
        <span key={f.code} className="inline-flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="text-ink-2 min-w-0 break-words">{w.name(f.name, f.nameFr)}</span>
          <span className="text-ink font-semibold whitespace-nowrap tabular-nums">
            {f.scale === 'ORD' || f.scale === 'NOM' ? w(f.raw) : f.raw}
            {f.unit ? ` ${f.unit}` : ''}
          </span>
          <FlagChip flag={f.flag} />
        </span>
      ))}
      {out.length > max && (
        <span className="text-ink-3 whitespace-nowrap">+{out.length - max}</span>
      )}
    </span>
  )
}
