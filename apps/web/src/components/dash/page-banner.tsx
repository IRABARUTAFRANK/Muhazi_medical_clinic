import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { tintClass, type Hue } from './kit-style'

/*
 * Page header (0246, the design's "welcome row"): the title of every screen opened from the
 * sidebar, set straight on the page, not on a band. The feature's icon (the sidebar's) sits in
 * a soft tile in the feature's hue before a 26 px semibold title with tight tracking; one muted
 * sentence under it says what the page is for; the page's own buttons sit on the right, the
 * one that matters most as the solid teal button.
 */
export function PageBanner({
  icon: IconC,
  tint,
  title,
  lead,
  meta,
  children,
}: {
  icon: LucideIcon
  tint: Hue
  title: string
  /** One sentence: what this page is for. */
  lead?: ReactNode
  /** Chips after the title (counts, status). */
  meta?: ReactNode
  /** Actions on the right (buttons, links). */
  children?: ReactNode
}) {
  return (
    <section className="anim-enter relative flex flex-none flex-wrap items-center gap-x-3.5 gap-y-2 py-1">
      <span
        className={cn(
          'inline-flex size-11 flex-none items-center justify-center rounded-lg',
          tintClass[tint],
        )}
      >
        <IconC size={22} strokeWidth={1.9} aria-hidden="true" />
      </span>

      <div className="relative min-w-[min(200px,100%)] flex-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <h1 className="text-ink m-0 text-[26px] leading-8 font-semibold tracking-[-0.03em]">
            {title}
          </h1>
          {meta}
        </div>
        {lead && (
          <p className="text-ink-3 m-0 mt-0.5 max-w-[720px] text-[14px] leading-snug">{lead}</p>
        )}
      </div>

      {children && (
        // a phone (0243): the actions take the header's width and fill their lines (.fill-row)
        <div className="fill-row text-ink relative flex flex-wrap items-center gap-2 max-[479px]:basis-full">
          {children}
        </div>
      )}
    </section>
  )
}

/**
 * The page's action row, right under the header: the period control, Excel / PDF / Print in
 * their grey tint, then the primary action, with 8 px gaps. `end` pushes what follows it to
 * the right on a wide screen.
 */
export function ActionRow({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn('flex flex-none flex-wrap items-center gap-2 print:hidden', className)}
      role="toolbar"
    >
      {children}
    </div>
  )
}

/** Spacer inside an ActionRow: everything after it sits at the right edge. */
export function ActionRowEnd() {
  return <span className="hidden flex-1 sm:block" aria-hidden="true" />
}

/** Small tag on a header's meta row ("12 patients", "3 waiting"): a quiet white tag on the
 *  page, white glass when it sits on a strong navy band (.banner-chip, globals.css). */
export function BannerChip({ icon: IconC, children }: { icon?: LucideIcon; children: ReactNode }) {
  return (
    <span className="banner-chip inline-flex min-h-6 items-center gap-1 rounded-sm border px-2 py-0.5 text-[12px] leading-tight font-medium tabular-nums">
      {IconC && <IconC size={12} aria-hidden="true" className="opacity-80" />}
      {children}
    </span>
  )
}
