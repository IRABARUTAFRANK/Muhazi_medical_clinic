import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Star } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/**
 * 0220: the little menu of a right-click on a line that can be a favourite, for the lists that
 * are not a SearchSelect (the ICD-11 results come from WHO as the doctor types): "Add to
 * favourites" / "Remove from favourites" at the pointer. It closes on a press outside, Esc, a
 * scroll or a resize, like the one of the pickers.
 */
export function FavoriteMenu({
  at,
  on,
  onToggle,
  onClose,
}: {
  /** Where the right-click was (the screen's own coordinates). */
  at: { x: number; y: number }
  /** The line is a favourite already (the menu then removes it). */
  on: boolean
  onToggle: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const away = (e: Event) => {
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return
      onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    document.addEventListener('pointerdown', away, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('resize', away)
    window.addEventListener('scroll', away, true)
    return () => {
      document.removeEventListener('pointerdown', away, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', away)
      window.removeEventListener('scroll', away, true)
    }
  }, [onClose])
  return createPortal(
    <div
      ref={ref}
      role="menu"
      className="border-border bg-card shadow-panel fixed z-[97] rounded-md border p-1"
      style={{
        left: Math.max(8, Math.min(at.x, window.innerWidth - 268)),
        top: Math.max(8, Math.min(at.y, window.innerHeight - 56)),
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        role="menuitem"
        autoFocus
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          onToggle()
          onClose()
        }}
        className="text-ink hover:bg-hover focus-visible:bg-hover flex min-h-9 w-full cursor-pointer items-center gap-2 rounded bg-transparent px-2.5 text-left text-[14px] whitespace-nowrap outline-none"
      >
        <Star
          size={15}
          aria-hidden="true"
          className="text-amber flex-none"
          fill={on ? 'none' : 'currentColor'}
        />
        {t(on ? 'picker.favRemove' : 'picker.favAdd')}
      </button>
    </div>,
    document.body,
  )
}
