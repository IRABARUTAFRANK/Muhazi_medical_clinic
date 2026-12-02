import { useState, type MouseEvent } from 'react'
import { Check, Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'

export interface FavoriteChip {
  key: string
  label: string
  /** What a pointer over the chip says (the full name). */
  title?: string
  /** This favourite is the one chosen in the field. */
  on?: boolean
}

/** Favourites shown before "+N more". */
const SHOWN = 8

/**
 * 0226 · A person's favourites under a picker, as their own block: a gold-edged tray with its
 * heading (a star, "Favourites", how many), set apart from the field above and the form below.
 * The favourites sit in even columns, each a full-width button with its name cut at one line;
 * the one chosen in the field is filled, with a tick. A click chooses, a right-click offers to
 * remove (the menu is the caller's).
 */
export function FavoritesBar({
  items,
  disabled,
  onPick,
  onContext,
  className,
}: {
  items: FavoriteChip[]
  disabled?: boolean
  onPick: (key: string) => void
  onContext: (e: MouseEvent, key: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  if (items.length === 0) return null
  const shown = all ? items : items.slice(0, SHOWN)
  return (
    <div
      role="group"
      aria-label={t('picker.favorites')}
      className={cn(
        'border-amber/35 bg-amber-bg/40 min-w-0 overflow-hidden rounded-lg border',
        className,
      )}
    >
      <div className="border-amber/25 bg-amber-bg/70 flex min-w-0 items-center gap-1.5 border-b px-2.5 py-1">
        <Star size={13} aria-hidden="true" className="text-amber flex-none" fill="currentColor" />
        <span className="text-amber text-[12px] font-semibold tracking-wide uppercase">
          {t('picker.favorites')}
        </span>
        <span className="text-ink-3 text-[12px] tabular-nums">{items.length}</span>
        <span className="text-ink-3 ml-auto min-w-0 truncate text-[11.5px] max-[520px]:hidden">
          {t('picker.favBarHint')}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(13.5rem,100%),1fr))] gap-1.5 p-2">
        {shown.map((f) => (
          <button
            key={f.key}
            type="button"
            disabled={disabled}
            aria-pressed={f.on ?? false}
            title={f.title ?? t('picker.favChip', { name: f.label })}
            onClick={() => onPick(f.key)}
            onContextMenu={(e) => onContext(e, f.key)}
            className={cn(
              'flex min-h-8 w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[13px] leading-snug outline-none focus-visible:ring-2',
              'focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60',
              f.on
                ? 'border-primary bg-primary font-semibold text-white'
                : 'border-border bg-card text-ink hover:border-primary hover:bg-primary-tint',
            )}
          >
            {f.on && <Check size={14} aria-hidden="true" className="flex-none" />}
            <span className="min-w-0 flex-1 truncate">{f.label}</span>
          </button>
        ))}
        {items.length > SHOWN && (
          <button
            type="button"
            onClick={() => setAll((a) => !a)}
            className="text-primary border-primary/40 hover:bg-primary-tint flex min-h-8 w-full cursor-pointer items-center justify-center rounded-md border border-dashed bg-transparent px-2 text-[12.5px] font-semibold"
          >
            {all ? t('picker.favLess') : t('picker.favMore', { count: items.length - SHOWN })}
          </button>
        )}
      </div>
    </div>
  )
}
