import { createElement, type CSSProperties, type ReactNode } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CircleCheck,
  Info,
  Minus,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '@mmc/shared'
import { useCountUp } from '@/lib/motion'
import { cn } from '@/lib/utils'

/*
 * Dashboard kit: KPI tiles on a tint wash with a coloured icon chip, white panels with a soft
 * shadow and a 40 px gradient header band in their hue, 16 px section titles, coloured tags and
 * 40 px list rows. Every dashboard (manager, head of station, front desk, nursing) is built from
 * these so they share one look: 10 px corners, soft shadows, light washes and bands. Motion is
 * small and purposeful: tiles and panels enter staggered (anim-enter with --i), a figure counts
 * up once, a sparkline draws itself; a tile that is a link lifts 1 px on hover.
 */

import { ShownList } from '@/components/ui/list-tools'
import { DashLink } from './dash-link'
import {
  headerBand,
  tagClass,
  tileClass,
  tintClass,
  type Hue,
  card,
  sectionTitle,
  stationIconFor,
} from './kit-style'

/** A figure that counts up once to its value (instant under reduced motion), formatted. */
export function CountUp({ value }: { value: number }) {
  return <>{formatNumber(useCountUp(value))}</>
}

export function Kpi({
  i,
  icon: IconC,
  tint,
  label,
  value,
  unit,
  delta: d,
  spark,
  text,
  to,
}: {
  i: number
  icon: LucideIcon
  tint: Hue
  label: string
  value: number
  unit: string
  /** Shown instead of the number (e.g. "2 h 05 min"). */
  text?: string
  delta?: { text: string; good: boolean | null; up: boolean | null }
  spark?: number[]
  /** The detailed view behind the figure (an app address): the whole tile becomes a link with a
   *  small "Details" mark. Left out, the tile is a plain card. */
  to?: string
}) {
  const { t } = useTranslation()
  const Arrow = d ? (d.up === null ? Minus : d.up ? ArrowUp : ArrowDown) : Minus
  // the delta tag sits on the tinted tile, so it is white with its colour as text and border
  const tag = d
    ? d.good === null
      ? 'border-border bg-card text-ink-2'
      : d.good
        ? 'border-green/30 bg-card text-green'
        : 'border-red/30 bg-card text-red'
    : ''
  const className = cn(
    card,
    // a container: a tile narrower than ~210 px (two per row on a phone) puts its icon above the
    // label so the label keeps the tile's whole width
    'anim-enter @container relative gap-2 overflow-hidden',
    tileClass[tint],
    to && linkCard,
  )
  const style = { '--i': i } as CSSProperties
  const body = (
    <>
      {/* The Details mark sits in the corner so the label keeps the whole width and wraps by
          word only (break-words broke "Patients registered" into letters in a thin tile). */}
      {to && (
        <span className="text-ink-2 group-hover:text-primary group-focus-visible:text-primary absolute top-3 right-3 inline-flex items-center gap-0.5 text-[12px]">
          {/* the arrow alone (0243): on a large screen the word took the label's room and long
              labels ran under it */}
          <span className="sr-only">{t('dashboard.links.details')}</span>
          <ArrowUpRight size={13} aria-hidden="true" />
        </span>
      )}
      <span
        className={cn(
          'flex items-start gap-2 text-[13px] font-medium @max-[11rem]:flex-col @max-[11rem]:gap-1.5',
          to && 'pr-6 @max-[11rem]:pr-0',
        )}
      >
        <IconChip icon={IconC} tint={tint} />
        {/* room for two lines (0243): the figures of one row of tiles stand on one line, whether
            a label takes one line or two */}
        <span className="text-ink-2 box-content min-h-[2.8em] min-w-0 flex-1 pt-1 leading-[1.4] [text-wrap:balance] [overflow-wrap:normal] @max-[11rem]:pt-0">
          {label}
        </span>
      </span>
      <span
        className={cn(
          'flex flex-wrap items-baseline gap-1.5 font-semibold tracking-[-0.01em] tabular-nums',
          // a sentence in place of a number ("Not enough data") reads at a text size
          // ("85 / 157" is a figure: it keeps the figure's size and its line)
          text && text.length > 6 && /[A-Za-z]/.test(text)
            ? 'text-[18px] leading-6'
            : 'text-[28px] leading-8 @max-[11rem]:text-[22px] @max-[11rem]:leading-7 @max-[8.5rem]:text-[19px] @max-[8.5rem]:leading-6',
        )}
      >
        {text ?? <CountUp value={value} />}
        <small className="text-ink-2 text-[13px] leading-snug font-normal">{unit}</small>
      </span>
      {(d || (spark && spark.length > 1)) && (
        // wraps: a long change line (French, Kinyarwanda) pushes the small chart below it
        // instead of being squeezed beside it
        <span className="flex flex-wrap items-end justify-between gap-2">
          {d ? (
            <span
              className={cn(
                'inline-flex min-h-6 max-w-full min-w-0 items-center gap-1 rounded border px-2 py-0.5 text-[12px] leading-tight font-medium tabular-nums @max-[11rem]:gap-0.5 @max-[11rem]:border-0 @max-[11rem]:bg-transparent @max-[11rem]:px-0',
                tag,
              )}
            >
              <Arrow size={12} strokeWidth={2.5} aria-hidden="true" className="flex-none" />
              <span className="min-w-0">{d.text}</span>
            </span>
          ) : (
            <span />
          )}
          {spark && spark.length > 1 && <Sparkline values={spark} />}
        </span>
      )}
    </>
  )
  return to ? (
    <DashLink href={to} className={className} style={style}>
      {body}
    </DashLink>
  ) : (
    <div className={className} style={style}>
      {body}
    </div>
  )
}

/** A card that is a link: the text keeps its colours, the card lifts 1 px with a deeper shadow
 *  on hover (120 ms, .lift), the focus ring shows for the keyboard. */
const linkCard =
  'group lift cursor-pointer text-inherit no-underline outline-none focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20'

/** "Details →" at the top of a panel: the detailed view behind it. */
function DetailsLink({ to, label, title }: { to: string; label?: string; title: string }) {
  const { t } = useTranslation()
  return (
    <DashLink
      href={to}
      aria-label={label ? undefined : t('dashboard.links.detailsOf', { what: title })}
      className="text-primary hover:bg-card focus-visible:ring-primary/20 inline-flex h-7 flex-none items-center gap-1 rounded-md px-2 text-[13px] font-medium whitespace-nowrap no-underline outline-none focus-visible:ring-2"
    >
      {label ?? t('dashboard.links.details')}
      <ArrowRight size={14} aria-hidden="true" />
    </DashLink>
  )
}

/** Thin line in the tile's colour at the end of its last row; it draws itself in once. */
export function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  const pts = values
    .map((v, i) => `${(i / (values.length - 1)) * 84},${34 - (v / max) * 28}`)
    .join(' ')
  return (
    <svg
      viewBox="0 0 84 34"
      className="pointer-events-none hidden h-[28px] w-[70px] flex-none opacity-60 sm:block"
      aria-hidden="true"
    >
      <polyline
        points={pts}
        pathLength={1}
        className="draw-line"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
      />
    </svg>
  )
}

/** Small tinted square holding an icon: 32 px before tile and panel titles, 28 px in rows. */
export function IconChip({
  icon: IconC,
  tint = 'teal',
  size = 'md',
}: {
  icon: LucideIcon
  tint?: Hue
  size?: 'sm' | 'md'
}) {
  return (
    <span
      className={cn(
        'inline-flex flex-none items-center justify-center rounded',
        size === 'sm' ? 'size-7' : 'size-8',
        tintClass[tint],
      )}
    >
      <IconC size={size === 'sm' ? 16 : 18} aria-hidden="true" />
    </span>
  )
}

/** Section title with its icon ("Money", "Operations"): 16 px semibold with a teal rule below. */
export function SectionTitle({ icon: IconC, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className={cn(sectionTitle, 'border-primary/30 flex items-center gap-2 border-b pb-2')}>
      <IconC size={18} aria-hidden="true" className="text-primary" />
      {children}
    </div>
  )
}

/** Icon for a queue station (consultation → stethoscope); falls back to a stethoscope. */
export function StationGlyph({
  station,
  size = 18,
  className,
}: {
  station: string
  size?: number
  className?: string
}) {
  return createElement(stationIconFor(station), {
    size,
    className,
    'aria-hidden': true,
  })
}

export function Panel({
  i,
  title,
  icon,
  tint = 'teal',
  right,
  to,
  toLabel,
  children,
  className,
  id,
}: {
  i: number
  title: string
  /** A stable id: a notice points to the panel with it (lib/notice-target.ts FOCUS_PANEL). */
  id?: string
  /** Icon chip before the title, so each panel is recognisable at a glance. */
  icon?: LucideIcon
  tint?: Hue
  right?: ReactNode
  /** The detailed view behind the panel (an app address): a "Details →" link in the header. */
  to?: string
  /** The link's words instead of "Details" (e.g. "Waiting times"). */
  toLabel?: string
  children: ReactNode
  className?: string
}) {
  return (
    <section
      id={id}
      className={cn(card, 'anim-enter scroll-mt-4 gap-0 p-0', className)}
      style={{ '--i': i } as CSSProperties}
    >
      {/* 40 px header band (the hue's tint fading to white): icon and title left, note and link right */}
      <h3
        className={cn(
          'border-border m-0 flex min-h-10 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-4 py-1.5 text-[16px] font-semibold',
          headerBand(tint),
        )}
      >
        <span className="flex min-w-0 flex-[1_1_180px] items-center gap-2">
          {icon && <IconChip icon={icon} tint={tint} size="sm" />}
          <span className="text-ink min-w-0 break-words">{title}</span>
        </span>
        {(right || to) && (
          <span className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-2 gap-y-1">
            {right && <span className="text-ink-2 text-[13px] font-normal">{right}</span>}
            {to && <DetailsLink to={to} label={toLabel} title={title} />}
          </span>
        )}
      </h3>
      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4">{children}</div>
    </section>
  )
}

/** Small bordered tag in a tint, with an optional symbol before the text. */
export function Pill({
  tint,
  icon,
  children,
}: {
  tint: Hue
  /** Small symbol before the text (clock for a time, siren for red). */
  icon?: LucideIcon
  children: ReactNode
}) {
  return (
    <span
      className={cn(
        'mmc-tag inline-flex min-h-6 max-w-full min-w-6 shrink-[0.001] items-center justify-center gap-1 rounded border px-2 py-[3px] text-[12px] leading-[1.25] font-medium tabular-nums',
        tagClass[tint],
      )}
    >
      {icon && createElement(icon, { size: 12, strokeWidth: 2.5, 'aria-hidden': true })}
      {children}
    </span>
  )
}

export function ListRows({
  rows,
  step = 6,
}: {
  /** Rows shown before "Show more" (long lists stay short on dashboards). */
  step?: number
  rows: {
    key: string
    pill?: ReactNode
    /** Icon chip at the start of the row. */
    icon?: LucideIcon
    tint?: Hue
    label: string
    value: string
    /** The row opens this app address (keyboard and pointer). */
    to?: string
  }[]
}) {
  return (
    <ShownList items={rows} step={step}>
      {(shown) => (
        <div className="flex flex-col">
          {shown.map((r, i) => {
            // The row wraps: a long value (a sentence in Kinyarwanda, a reason) goes under the
            // label, right-aligned, instead of squeezing the label to one letter per line.
            const row =
              'border-grid flex min-h-10 flex-wrap items-center gap-x-2.5 gap-y-0.5 border-b py-1.5 text-[14px] last:border-b-0'
            const style = { '--i': i } as CSSProperties
            const content = (
              <>
                {r.icon && <IconChip icon={r.icon} tint={r.tint} size="sm" />}
                {r.pill}
                {/* the whole label wraps (a medicine with its strength, a full name) */}
                <span className="min-w-0 flex-[1_1_9rem] wrap-break-word">{r.label}</span>
                <span className="ml-auto max-w-full min-w-0 text-right font-medium tabular-nums">
                  {r.value}
                </span>
                {r.to && (
                  <ArrowRight
                    size={14}
                    aria-hidden="true"
                    className="text-ink-3 group-hover:text-primary flex-none"
                  />
                )}
              </>
            )
            return r.to ? (
              <DashLink
                key={r.key}
                href={r.to}
                className={cn(
                  row,
                  'group hover:bg-hover focus-visible:ring-primary/20 -mx-2 rounded px-2 text-inherit no-underline transition-colors duration-120 outline-none focus-visible:ring-2',
                )}
                style={style}
              >
                {content}
              </DashLink>
            ) : (
              <div key={r.key} className={row} style={style}>
                {content}
              </div>
            )
          })}
        </div>
      )}
    </ShownList>
  )
}

export function Empty({
  children,
  icon = CircleCheck,
}: {
  children: ReactNode
  icon?: LucideIcon
}) {
  return (
    <p className="text-ink-3 m-0 flex items-center gap-2 py-1 text-[14px]">
      {createElement(icon, { size: 16, className: 'text-green flex-none', 'aria-hidden': true })}
      {children}
    </p>
  )
}

/** Explanatory line under a panel, with an info symbol. */
export function Hint({ children }: { children: ReactNode }) {
  return (
    <p className="text-ink-3 m-0 flex items-start gap-1.5 text-[13px]">
      <Info size={14} aria-hidden="true" className="mt-0.5 flex-none" />
      <span>{children}</span>
    </p>
  )
}
