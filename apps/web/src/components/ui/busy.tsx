import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

/**
 * 0229 · How the app shows that something is running. The owner: "only written words are
 * there … I could be seeing a loading animated feature … in a different appearance like in
 * another colour". Four pieces, one look (the clinic's blue, in motion; styles `.busy-*`):
 *   <Spinner>      a turning ring, beside words or alone
 *   <Loading>      a pill "Loading…" where content is being read
 *   <LoadingRows>  shimmering rows where a list is about to appear
 *   <Working>      a banner for an operation that takes time: title, what is done so far, and a
 *                  bar (filled to `value` when the share done is known, sliding otherwise)
 *   <ActivityBar>  the thin bar at the top of the window whenever something is saved or first
 *                  read, on every page
 * Each one is a live region (role="status"), so a screen reader says it too.
 */

const HUES = {
  blue: 'var(--mmc-primary)',
  amber: 'var(--mmc-amber)',
  violet: 'var(--mmc-violet)',
} as const
export type BusyHue = keyof typeof HUES

const busyVar = (hue: BusyHue) => ({ '--busy': HUES[hue] }) as CSSProperties

/** The turning ring. `size` in px. */
export function Spinner({
  size = 16,
  hue,
  className,
}: {
  size?: number
  hue?: BusyHue
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn('busy-ring', className)}
      style={{ '--ring': `${size}px`, ...(hue ? busyVar(hue) : {}) } as CSSProperties}
    />
  )
}

/**
 * Content is being read. A pill with the ring and the words (default "Loading…"); `block`
 * centres it in the space the content will take.
 */
export function Loading({
  label,
  block = false,
  className,
}: {
  label?: ReactNode
  block?: boolean
  className?: string
}) {
  const { t } = useTranslation()
  const pill = (
    <span
      role="status"
      className={cn(
        'border-primary/20 bg-primary-tint/70 text-primary inline-flex max-w-full items-center gap-2 rounded-full border py-1 pr-3 pl-2 text-[13px] font-medium',
        !block && className,
      )}
    >
      <Spinner size={14} />
      <span className="min-w-0 break-words">{label ?? t('busy.loading')}</span>
    </span>
  )
  if (!block) return pill
  return <div className={cn('flex justify-center px-3 py-6', className)}>{pill}</div>
}

/** A list is about to appear: the pill, then shimmering rows of uneven length. */
export function LoadingRows({
  rows = 3,
  label,
  className,
}: {
  rows?: number
  label?: ReactNode
  className?: string
}) {
  const widths = ['w-full', 'w-11/12', 'w-4/5', 'w-full', 'w-3/4']
  return (
    <div aria-busy="true" className={cn('flex min-w-0 flex-col gap-2 p-3', className)}>
      <Loading label={label} className="self-start" />
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className={cn('skeleton busy-row block h-9', widths[i % widths.length])} />
      ))}
    </div>
  )
}

/**
 * An operation that takes time, set apart from the still content: a tinted banner with a light
 * sweeping across, the ring, the title, what is done so far, and the bar. `value` (0–1) fills
 * the bar; without it the bar slides. `children` sit under the bar (a Stop button, a note).
 */
export function Working({
  title,
  detail,
  value,
  hue = 'blue',
  aside,
  children,
  className,
}: {
  title: ReactNode
  detail?: ReactNode
  value?: number | null
  hue?: BusyHue
  /** At the right of the title: a time, a count. */
  aside?: ReactNode
  children?: ReactNode
  className?: string
}) {
  const share = value == null ? null : Math.min(1, Math.max(0, value))
  return (
    <div
      role="status"
      style={busyVar(hue)}
      className={cn(
        'busy-panel busy-sheen flex min-w-0 gap-3 rounded-lg py-3 pr-3 pl-4',
        className,
      )}
    >
      <Spinner size={22} className="mt-0.5" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="busy-title min-w-0 flex-1 text-[15px] font-semibold break-words">
            {title}
          </span>
          {aside && (
            <span className="text-ink-2 text-[13px] font-medium whitespace-nowrap tabular-nums">
              {aside}
            </span>
          )}
        </div>
        {detail && <span className="text-ink-2 text-[13.5px] break-words">{detail}</span>}
        {share == null ? (
          <span className="busy-bar" />
        ) : (
          <span
            className="busy-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(share * 100)}
          >
            <span className="busy-fill" style={{ width: `${Math.max(2, share * 100)}%` }} />
          </span>
        )}
        {children}
      </div>
    </div>
  )
}

/**
 * The thin bar at the top of the window: shown while anything is being saved, or read for the
 * first time, on any page. It waits a moment before showing (a quick save does not flash) and
 * stays a moment after (it does not flicker between two steps). Refreshes in the background do
 * not show it: only a save, or a page that has nothing to show yet.
 */
export function ActivityBar() {
  const { t } = useTranslation()
  const saving = useIsMutating({ predicate: (m) => m.options.meta?.quiet !== true })
  const reading = useIsFetching({ predicate: (q) => q.state.status === 'pending' })
  const busy = saving + reading > 0
  const [on, setOn] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setOn(busy), busy ? 250 : 300)
    return () => window.clearTimeout(id)
  }, [busy])
  return (
    <div
      className="busy-top"
      data-on={on}
      role="progressbar"
      aria-hidden={!on}
      aria-label={t('busy.working')}
    />
  )
}
