import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search, PenLine, Star, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFavorites, type FavoriteList } from '@/lib/api/favorites'
import { cn } from '@/lib/utils'
import { controlClass } from './field'
import './search-select.css'

export interface SearchOption {
  value: string
  label: string
  /** Secondary text on the right (a price, a count). */
  hint?: string
  /** Section heading the option sits under ("Clinic medicines", "RHIA list"). */
  group?: string
  /** A small second line (brand, box size). */
  sub?: string
  /** Words that find the option without being shown (a code, the list's own spelling). */
  keywords?: string
  /** Not a line of the list ("Another medicine: write its name"): never a favourite (0217). */
  fixed?: boolean
}

/** Lists longer than this get a search box at the top of the popover. */
const SEARCH_FROM = 12
/** Rows a Page Up / Page Down moves. */
const PAGE = 8
/** Favourites shown under the field before "+N more". */
const FAV_SHOWN = 8

/**
 * Text as compared (0172): accents and case ignored; brackets, quotes and commas are spaces; a
 * full stop that is not a decimal point goes ("inj." finds "injection"); a number and its unit
 * join ("25 mg" = "25mg").
 */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[()[\]{},;:'"’“”]/g, ' ')
    .replace(/(?<!\d)\.|\.(?!\d)/g, ' ')
    .replace(/(\d)\s+(?=(?:mg|mcg|ml|g|l|iu|ui|%)\b)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
const wordsOf = (q: string) => fold(q).trim().split(/\s+/).filter(Boolean)
/** The folded text of each option, worked out once (0197: lists of thousands stay fast to search). */
const folded = new WeakMap<SearchOption, string>()
const haystack = (o: SearchOption) => {
  let h = folded.get(o)
  if (h === undefined) {
    h = fold([o.label, o.sub, o.hint, o.keywords].filter(Boolean).join(' '))
    folded.set(o, h)
  }
  return h
}
/**
 * The options every typed word is found in. Loose (the list shown): when no option has every
 * word, those with most of them, the best first — a brand in brackets or a strength written
 * otherwise still finds the medicine.
 */
const matches = (options: readonly SearchOption[], words: string[], loose = false) => {
  if (!words.length) return options
  const full = options.filter((o) => {
    const h = haystack(o)
    return words.every((w) => h.includes(w))
  })
  if (full.length || !loose || words.length < 2) return full
  return options
    .map((o) => {
      const h = haystack(o)
      return { o, n: words.filter((w) => h.includes(w)).length }
    })
    .filter((x) => x.n >= Math.ceil(words.length / 2))
    .sort((a, b) => b.n - a.n)
    .map((x) => x.o)
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** The typed words in bold inside a text. */
function marked(text: string, words: string[]): ReactNode {
  if (!words.length) return text
  const re = new RegExp(`(${words.map(escapeRe).join('|')})`, 'gi')
  return text.split(re).map((part, i) =>
    i % 2 ? (
      <strong key={i} className="text-ink font-semibold">
        {part}
      </strong>
    ) : (
      part
    ),
  )
}

/**
 * A choice among many (the clinic's medicines, the 1,400+ of the RHIA list), drawn by the app
 * rather than the browser: the field shows the choice; a click, ↓ or a letter typed opens a
 * popover under it (above when there is no room below) as wide as the field (280 px at least,
 * never wider than the screen), over side panels. Long lists have a search box: every word typed
 * must appear, in any order, accents ignored; at most `limit` matches are listed, the one chosen
 * always stays, and a single match is chosen at once. ↑ ↓ Home End Page Up/Down move, Enter
 * picks, Esc closes. Long names wrap in the popover; rows are 40 px at least for fingers.
 *
 * 0197: a choice made is changed by pressing the field again (the list opens on the chosen line)
 * and removed with the "×" at its right, or Delete / Backspace on the field — a required field
 * too (the owner chose a medicine by mistake and found no way to take it off).
 *
 * 0217: with `favorites`, the person keeps lines as favourites: a right-click on a line of the
 * list (a long press on a touch screen) or its star adds or removes it; the favourites show as
 * chips under the field, and a click on one chooses it (or adds it, in a picker that adds). A
 * right-click on a chip removes it. They are the person's own (lib/api/favorites).
 */
/** The value of the "write it" row: never a real option's value. */
const WRITE = '\u0000write'

export function SearchSelect({
  label,
  value,
  onChange,
  options,
  emptyLabel,
  required,
  disabled,
  wrapperClassName,
  limit = 60,
  onWrite,
  writeLabel,
  adder = false,
  favorites,
}: {
  label: ReactNode
  value: string
  onChange: (value: string) => void
  options: readonly SearchOption[]
  /** The empty choice ("Choose a medicine", "All"), shown when nothing is chosen. */
  emptyLabel: string
  required?: boolean
  disabled?: boolean
  wrapperClassName?: string
  limit?: number
  /**
   * Something not in the list may be written: while a search is typed, a last row offers it
   * ("Write “Zinc syrup” as the medicine name") and picking it hands the text over.
   */
  onWrite?: (text: string) => void
  /** The words of that row, with the text typed. */
  writeLabel?: (text: string) => string
  /**
   * A picker that adds to a list shown elsewhere (the tests of a visit, 0130): the field stays on
   * its empty label, and the popover has no "empty" row to choose.
   */
  adder?: boolean
  /** 0217: the person's favourites of this kind of list are offered under the field. */
  favorites?: FavoriteList
}) {
  const { t } = useTranslation()
  const id = useId()
  const labelId = `${id}-label`
  const listId = `${id}-list`
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeValue, setActiveValue] = useState<string | null>(null)
  // 0217: the favourites of this list, the little menu of a right-click, "+N more" opened
  const fav = useFavorites(favorites)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ value: string; x: number; y: number } | null>(null)
  const [allFavs, setAllFavs] = useState(false)
  // only those still in this list (a medicine out of the list simply does not show)
  const favOptions = favorites
    ? fav.values
        .map((v) => options.find((o) => o.value === v))
        .filter((o): o is SearchOption => !!o && !o.fixed)
    : []
  const shownFavs = allFavs ? favOptions : favOptions.slice(0, FAV_SHOWN)
  const canFav = (v: string) =>
    !!favorites && v !== '' && v !== WRITE && !options.find((o) => o.value === v)?.fixed
  const openMenu = (
    e: { preventDefault: () => void; clientX: number; clientY: number },
    v: string,
  ) => {
    if (!canFav(v)) return
    e.preventDefault()
    setMenu({ value: v, x: e.clientX, y: e.clientY })
  }
  const searchable = options.length > SEARCH_FROM
  const chosen = options.find((o) => o.value === value)
  // the "×" that empties the choice (never on a picker that adds to a list elsewhere)
  const clearable = !!chosen && !adder && !disabled

  // what the popover lists (only worked out while it is open)
  const words = open ? wordsOf(query) : []
  const hits = open ? matches(options, words, true) : []
  const shown = hits.slice(0, limit)
  if (open && chosen && !shown.includes(chosen)) shown.unshift(chosen)
  const empty: SearchOption = { value: '', label: emptyLabel }
  const base: SearchOption[] =
    open && !required && !adder && !words.length ? [empty, ...shown] : shown
  // the "write it" row, last, whenever something is typed and the page accepts a written name
  const writeRow: SearchOption | null =
    open && onWrite && query.trim().length >= 2
      ? {
          value: WRITE,
          label: writeLabel ? writeLabel(query.trim()) : query.trim(),
          group: t('picker.writeGroup'),
        }
      : null
  const rows: SearchOption[] = writeRow ? [...base, writeRow] : base
  const found = rows.findIndex((o) => o.value === activeValue)
  const activeIdx = found >= 0 ? found : rows.length ? 0 : -1
  const optId = (i: number) => `${id}-o-${i}`

  const close = (refocus = true) => {
    setOpen(false)
    setQuery('')
    if (refocus) triggerRef.current?.focus({ preventScroll: true })
  }
  const openWith = (q = '') => {
    if (disabled) return
    setQuery(q)
    setActiveValue(q ? null : value)
    setOpen(true)
  }
  const pick = (v: string) => {
    if (v === WRITE) {
      onWrite?.(query.trim())
      close()
      return
    }
    if (v !== value) onChange(v)
    close()
  }
  const clear = () => {
    setOpen(false)
    setQuery('')
    onChange('')
    triggerRef.current?.focus({ preventScroll: true })
  }
  const typed = (q: string) => {
    setQuery(q)
    setActiveValue(null)
    const hit = matches(options, wordsOf(q))
    // a single match is chosen at once (as before); the popover stays open to confirm it
    if (wordsOf(q).length && hit.length === 1 && hit[0]!.value !== value) onChange(hit[0]!.value)
  }
  const move = (to: number) => {
    if (!rows.length) return
    const i = Math.max(0, Math.min(rows.length - 1, to))
    setActiveValue(rows[i]!.value)
  }

  const onListKey = (e: KeyboardEvent<HTMLElement>) => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        move(activeIdx + 1)
        return
      case 'ArrowUp':
        e.preventDefault()
        if (e.altKey) return close()
        move(activeIdx - 1)
        return
      case 'PageDown':
        e.preventDefault()
        move(activeIdx + PAGE)
        return
      case 'PageUp':
        e.preventDefault()
        move(activeIdx - PAGE)
        return
      case 'Home':
        e.preventDefault()
        move(0)
        return
      case 'End':
        e.preventDefault()
        move(rows.length - 1)
        return
      case 'Enter':
        e.preventDefault()
        if (activeIdx >= 0) pick(rows[activeIdx]!.value)
        return
      case 'Escape':
        // the side panel or dialog around must not close with it
        e.preventDefault()
        e.stopPropagation()
        close()
        return
      case 'Tab':
        e.preventDefault()
        e.stopPropagation()
        close()
        return
    }
    // a short list without a search box: a letter jumps to the next row starting with it
    if (!searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const k = fold(e.key)
      const n = rows.length
      for (let s = 1; s <= n; s++) {
        const i = (activeIdx + s) % n
        if (fold(rows[i]!.label).startsWith(k)) return move(i)
      }
    }
  }

  const onTriggerKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (open) return onListKey(e)
    if (clearable && (e.key === 'Delete' || e.key === 'Backspace')) {
      e.preventDefault()
      clear()
    } else if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
      e.preventDefault()
      openWith()
    } else if (searchable && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // typing on the closed field starts the search
      e.preventDefault()
      openWith(e.key)
    }
  }

  // place the popover under the field (above when below is short), and follow scroll and resize
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const tr = triggerRef.current
      const pop = popRef.current
      if (!tr || !pop) return
      const r = tr.getBoundingClientRect()
      const vw = document.documentElement.clientWidth
      const vh = window.innerHeight
      const width = Math.min(Math.max(r.width, 280), vw - 16)
      const left = Math.min(Math.max(r.left, 8), vw - width - 8)
      const below = vh - r.bottom - 12
      const above = r.top - 12
      const up = below < 280 && above > below
      pop.style.width = `${width}px`
      pop.style.left = `${left}px`
      // 0197: as tall as 60 % of the screen (440 px at least) where there is room: more lines seen
      const tallest = Math.max(440, Math.round(vh * 0.6))
      pop.style.maxHeight = `${Math.max(160, Math.min(tallest, up ? above : below))}px`
      pop.style.top = up ? 'auto' : `${r.bottom + 4}px`
      pop.style.bottom = up ? `${vh - r.top + 4}px` : 'auto'
      pop.dataset.side = up ? 'top' : 'bottom'
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  // focus the search box (or the list) when it opens; a press outside closes it
  useEffect(() => {
    if (!open) return
    ;(inputRef.current ?? listRef.current)?.focus({ preventScroll: true })
    const outside = (e: PointerEvent) => {
      const node = e.target as Node
      if (
        popRef.current?.contains(node) ||
        triggerRef.current?.contains(node) ||
        menuRef.current?.contains(node)
      )
        return
      setOpen(false)
      setQuery('')
    }
    document.addEventListener('pointerdown', outside, true)
    return () => document.removeEventListener('pointerdown', outside, true)
  }, [open])

  // 0217: the favourites menu closes on a press outside it, Esc, a scroll or a resize
  useEffect(() => {
    if (!menu) return
    const away = (e: Event) => {
      if (e.type === 'pointerdown' && menuRef.current?.contains(e.target as Node)) return
      setMenu(null)
    }
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setMenu(null)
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
  }, [menu])

  // the active row stays in sight
  useEffect(() => {
    if (!open || activeIdx < 0) return
    document.getElementById(optId(activeIdx))?.scrollIntoView({ block: 'nearest' })
  })

  return (
    <div className={cn('relative flex min-w-0 flex-col gap-1', wrapperClassName)}>
      <label id={labelId} htmlFor={`${id}-field`} className="text-ink-2 text-[13px] font-medium">
        {label}
      </label>
      <div className="relative flex min-w-0">
        <button
          ref={triggerRef}
          id={`${id}-field`}
          type="button"
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-labelledby={labelId}
          aria-required={required || undefined}
          aria-keyshortcuts={clearable ? 'Delete' : undefined}
          disabled={disabled}
          title={chosen ? [chosen.label, chosen.sub].filter(Boolean).join(' · ') : undefined}
          onClick={() => (open ? close() : openWith())}
          onKeyDown={onTriggerKey}
          className={cn(
            controlClass,
            'flex w-full min-w-0 items-center gap-2 text-left',
            open && 'border-primary ring-primary/20 ring-2',
            disabled && 'cursor-not-allowed',
          )}
        >
          <span className={cn('min-w-0 flex-1 truncate', !chosen && 'text-ink-3')}>
            {chosen ? chosen.label : emptyLabel}
            {chosen?.sub && <span className="text-ink-3"> · {chosen.sub}</span>}
          </span>
          {chosen?.hint && (
            <span className="text-ink-3 flex-none text-[12px] tabular-nums max-[420px]:hidden">
              {chosen.hint}
            </span>
          )}
          {/* room for the "×" laid over the field (a finger-sized one on touch screens) */}
          {clearable && (
            <span aria-hidden="true" className="w-[max(1.5rem,var(--tap,0px))] flex-none" />
          )}
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn(
              'text-ink-3 flex-none transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </button>
        {clearable && (
          <button
            type="button"
            onClick={clear}
            title={t('picker.clear')}
            aria-label={`${t('picker.clear')}: ${chosen?.label ?? ''}`}
            className="text-ink-3 hover:bg-hover hover:text-ink focus-visible:ring-primary/40 absolute top-1/2 right-[34px] flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md bg-transparent outline-none focus-visible:ring-2"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      {required && (
        // the form's own check: submit is blocked while nothing is chosen
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value}
          onChange={() => {}}
          onFocus={() => triggerRef.current?.focus()}
          className="pointer-events-none absolute bottom-0 left-4 h-px w-px opacity-0"
        />
      )}
      {favOptions.length > 0 && (
        <div
          role="group"
          aria-label={t('picker.favorites')}
          className="flex min-w-0 flex-wrap items-center gap-1.5"
        >
          <span className="text-ink-3 inline-flex flex-none items-center gap-1 text-[12px] font-medium">
            <Star size={12} aria-hidden="true" className="text-amber" fill="currentColor" />
            {t('picker.favorites')}
          </span>
          {shownFavs.map((o) => {
            const on = !adder && o.value === value
            return (
              <button
                key={o.value}
                type="button"
                disabled={disabled}
                aria-pressed={adder ? undefined : on}
                title={t('picker.favChip', {
                  name: [o.label, o.sub].filter(Boolean).join(' · '),
                })}
                onClick={() => {
                  if (adder || o.value !== value) onChange(o.value)
                }}
                onContextMenu={(e) => openMenu(e, o.value)}
                className={cn(
                  'inline-flex min-h-7 max-w-full min-w-0 cursor-pointer items-center rounded-full border px-2.5 py-0.5 text-left text-[13px] leading-snug outline-none focus-visible:ring-2',
                  'focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60',
                  on
                    ? 'border-primary bg-primary-tint text-primary font-semibold'
                    : 'border-border bg-card text-ink hover:border-primary hover:bg-primary-tint',
                )}
              >
                <span className="max-w-[18rem] min-w-0 truncate">{o.label}</span>
              </button>
            )
          })}
          {favOptions.length > FAV_SHOWN && (
            <button
              type="button"
              onClick={() => setAllFavs((a) => !a)}
              className="text-primary inline-flex min-h-7 cursor-pointer items-center bg-transparent px-1 text-[12px] font-semibold hover:underline"
            >
              {allFavs
                ? t('picker.favLess')
                : t('picker.favMore', { count: favOptions.length - FAV_SHOWN })}
            </button>
          )}
        </div>
      )}
      {open &&
        createPortal(
          <div
            ref={popRef}
            className="mmc-pop border-border bg-card shadow-panel fixed z-[96] flex flex-col overflow-hidden rounded-lg border"
            style={{ top: 0, left: 0 }}
            onClick={(e) => e.stopPropagation()}
          >
            {searchable && (
              <div className="border-border relative flex-none border-b p-2">
                <Search
                  size={16}
                  aria-hidden="true"
                  className="text-ink-3 pointer-events-none absolute top-1/2 left-5 -translate-y-1/2"
                />
                <input
                  ref={inputRef}
                  type="search"
                  value={query}
                  onChange={(e) => typed(e.target.value)}
                  onKeyDown={onListKey}
                  placeholder={t('picker.search', { count: options.length })}
                  aria-label={t('picker.searchAria')}
                  aria-controls={listId}
                  aria-activedescendant={activeIdx >= 0 ? optId(activeIdx) : undefined}
                  autoComplete="off"
                  spellCheck={false}
                  className={cn(controlClass, 'w-full pl-9')}
                />
              </div>
            )}
            {words.length > 0 && (
              <p className="text-ink-3 m-0 flex-none px-3 pt-2 text-[12px]" aria-live="polite">
                {hits.length
                  ? t('picker.found', { count: hits.length })
                  : onWrite
                    ? t('picker.noneWrite', { query: query.trim() })
                    : t('picker.none', { query: query.trim() })}
              </p>
            )}
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-labelledby={labelId}
              tabIndex={searchable ? undefined : -1}
              aria-activedescendant={!searchable && activeIdx >= 0 ? optId(activeIdx) : undefined}
              onKeyDown={searchable ? undefined : onListKey}
              className="m-0 min-h-0 flex-1 list-none overflow-y-auto overscroll-contain p-1 outline-none"
            >
              {rows.map((o, i) => {
                const heading = o.group && o.group !== rows[i - 1]?.group ? o.group : null
                const selected = o.value === value
                return (
                  <Fragment key={o.value || '__empty'}>
                    {heading && (
                      <li
                        role="presentation"
                        className="text-ink-3 px-2.5 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide uppercase"
                      >
                        {heading}
                      </li>
                    )}
                    <li
                      id={optId(i)}
                      role="option"
                      aria-selected={selected}
                      data-active={i === activeIdx || undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseMove={() => i !== activeIdx && setActiveValue(o.value)}
                      onClick={() => pick(o.value)}
                      onContextMenu={(e) => openMenu(e, o.value)}
                      className={cn(
                        'flex min-h-10 cursor-pointer items-start gap-2 rounded-md px-2.5 py-2 text-[14px] leading-snug',
                        i === activeIdx && 'bg-hover',
                        selected && 'text-primary',
                      )}
                    >
                      {o.value === WRITE ? (
                        <PenLine
                          size={16}
                          aria-hidden="true"
                          className="text-primary mt-0.5 flex-none"
                        />
                      ) : (
                        <Check
                          size={16}
                          aria-hidden="true"
                          className={cn('mt-0.5 flex-none', !selected && 'invisible')}
                        />
                      )}
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block break-words',
                            o.value === ''
                              ? 'text-ink-3'
                              : o.value === WRITE
                                ? 'text-primary font-semibold'
                                : !selected && 'text-ink',
                            selected && 'font-semibold',
                          )}
                        >
                          {marked(o.label, words)}
                        </span>
                        {o.sub && (
                          <span className="text-ink-3 block text-[12px] break-words">
                            {marked(o.sub, words)}
                          </span>
                        )}
                      </span>
                      {o.hint && (
                        <span className="text-ink-2 mt-0.5 flex-none text-[12px] whitespace-nowrap tabular-nums">
                          {o.hint}
                        </span>
                      )}
                      {canFav(o.value) && (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-pressed={fav.has(o.value)}
                          aria-label={`${t(fav.has(o.value) ? 'picker.favRemove' : 'picker.favAdd')}: ${o.label}`}
                          title={t(fav.has(o.value) ? 'picker.favRemove' : 'picker.favAdd')}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation()
                            fav.toggle(o.value)
                          }}
                          className={cn(
                            '-my-1 -mr-1.5 flex size-8 flex-none cursor-pointer items-center justify-center rounded-md bg-transparent outline-none',
                            fav.has(o.value)
                              ? 'text-amber hover:bg-amber-bg'
                              : 'text-ink-3/60 hover:bg-hover hover:text-amber',
                          )}
                        >
                          <Star
                            size={15}
                            aria-hidden="true"
                            fill={fav.has(o.value) ? 'currentColor' : 'none'}
                          />
                        </button>
                      )}
                    </li>
                  </Fragment>
                )
              })}
              {hits.length > limit && (
                <li role="presentation" className="text-ink-3 px-2.5 py-2 text-[12px] italic">
                  {t('picker.more', { count: hits.length - limit })}
                </li>
              )}
            </ul>
            {favorites && (
              <p
                className={cn(
                  'border-border m-0 flex flex-none items-start gap-1.5 border-t px-3 py-1.5 text-[12px]',
                  fav.error ? 'text-red' : 'text-ink-3',
                )}
              >
                <Star size={12} aria-hidden="true" className="text-amber mt-0.5 flex-none" />
                <span className="min-w-0">{fav.error ?? t('picker.favHint')}</span>
              </p>
            )}
          </div>,
          document.body,
        )}
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="border-border bg-card shadow-panel fixed z-[97] rounded-md border p-1"
            style={{
              left: Math.max(8, Math.min(menu.x, window.innerWidth - 268)),
              top: Math.max(8, Math.min(menu.y, window.innerHeight - 56)),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              autoFocus
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                fav.toggle(menu.value)
                setMenu(null)
              }}
              className="text-ink hover:bg-hover focus-visible:bg-hover flex min-h-9 w-full cursor-pointer items-center gap-2 rounded bg-transparent px-2.5 text-left text-[14px] whitespace-nowrap outline-none"
            >
              <Star
                size={15}
                aria-hidden="true"
                className="text-amber flex-none"
                fill={fav.has(menu.value) ? 'none' : 'currentColor'}
              />
              {t(fav.has(menu.value) ? 'picker.favRemove' : 'picker.favAdd')}
            </button>
          </div>,
          document.body,
        )}
    </div>
  )
}
