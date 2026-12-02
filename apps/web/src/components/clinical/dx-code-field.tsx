import { useEffect, useState } from 'react'
import { Loader2, Search, Star, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '@mmc/shared'
import { Badge } from '@/components/ui/badge'
import { FavoriteMenu } from '@/components/ui/favorite-menu'
import { Field } from '@/components/ui/field'
import { SearchSelect, type SearchOption } from '@/components/ui/search-select'
import { Seg } from '@/components/ui/seg'
import { useFavorites } from '@/lib/api/favorites'
import { useIcd11Search } from '@/lib/api/icd11'
import {
  cleanCode,
  dxCodeLabel,
  dxSystem,
  icd11Favorite,
  isHivIcd11,
  parseIcd11Favorite,
  sentenceCase,
  useIcd10,
  type DxSystem,
} from '@/lib/dx-code'
import { cn } from '@/lib/utils'

type Mode = 'none' | DxSystem

/** Favourites shown under the ICD-11 search before "+N more". */
const FAV_SHOWN = 8

/**
 * 0218: the code of a diagnosis, if the doctor wants one: none, ICD-10 (the Rwanda list, searched
 * by code or words) or ICD-11 (searched at WHO as he types; the code can also be typed by hand,
 * which is the way while the clinic's WHO key is not set or there is no internet). Choosing a
 * line hands its title to the form, which puts it in the diagnosis words when they are still
 * empty: the words stay the doctor's to write.
 *
 * 0220: the ICD-10 list is the one the manager uploaded when there is one; and the codes a doctor
 * uses every day are kept as favourites like the medicines (a right-click or the star of a line),
 * shown under the list: the ICD-10 ones by the picker itself, the ICD-11 ones here.
 */
export function DxCodeField({
  code,
  onChange,
  disabled = false,
  idHint,
}: {
  /** The code held ('' = none). */
  code: string
  /** The new code ('' = none), with the title of the line chosen from a list. */
  onChange: (code: string, title?: string) => void
  disabled?: boolean
  /** Told apart in the group's name when a form has several of them. */
  idHint?: string
}) {
  const { t, i18n } = useTranslation()
  const held = cleanCode(code)
  const [mode, setMode] = useState<Mode>(() => dxSystem(held) ?? 'none')
  // a code put in from outside (an edit form opening on another diagnosis) shows its own list
  const heldSystem = dxSystem(held)
  const [seenSystem, setSeenSystem] = useState(heldSystem)
  if (heldSystem !== seenSystem) {
    setSeenSystem(heldSystem)
    if (heldSystem) setMode(heldSystem)
  }

  const { data: list10, isLoading: loading10 } = useIcd10(mode === 'icd10')
  const icd10 = list10?.entries ?? []
  const options10: SearchOption[] = icd10.map((x) => ({
    value: x.code,
    label: `${x.code} · ${x.text}`,
    group: x.chapter || undefined,
  }))

  // ICD-11: asked once the typing pauses
  const [query, setQuery] = useState('')
  const [asked, setAsked] = useState('')
  useEffect(() => {
    const id = window.setTimeout(() => setAsked(query), 350)
    return () => window.clearTimeout(id)
  }, [query])
  const { data: found, isFetching } = useIcd11Search(asked, i18n.language, mode === 'icd11')
  const hiv = mode === 'icd11' && isHivIcd11(held)

  // ICD-11 favourites: "code title", found again by their code (a title changes with the language)
  const fav11 = useFavorites(mode === 'icd11' ? 'icd11' : undefined)
  const favs11 = fav11.values.map((value) => ({ value, ...parseIcd11Favorite(value) }))
  const favOf = (c: string) => favs11.find((f) => f.code === c)
  const toggle11 = (c: string, title: string) => {
    const kept = favOf(c)
    if (kept) fav11.toggle(kept.value, false)
    else fav11.toggle(icd11Favorite(c, title), true)
  }
  const [menu, setMenu] = useState<{ code: string; title: string; x: number; y: number } | null>(
    null,
  )
  const [allFavs, setAllFavs] = useState(false)
  const shownFavs = allFavs ? favs11 : favs11.slice(0, FAV_SHOWN)

  const pickMode = (m: Mode) => {
    setMode(m)
    // the code of the other list does not follow
    if (held && dxSystem(held) !== m) onChange('')
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-ink-2 text-[13px] font-medium">{t('dxCode.label')}</span>
        <Seg
          size="sm"
          label={idHint ? `${t('dxCode.label')}: ${idHint}` : t('dxCode.label')}
          value={mode}
          onChange={pickMode}
          options={[
            { value: 'none', label: t('dxCode.none') },
            { value: 'icd10', label: 'ICD-10' },
            { value: 'icd11', label: 'ICD-11' },
          ]}
        />
        {held && (
          <span className="inline-flex min-w-0 items-center gap-1">
            <Badge tone="blue" dot={false}>
              {dxCodeLabel(held)}
            </Badge>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onChange('')}
              title={t('dxCode.clear')}
              aria-label={`${t('dxCode.clear')}: ${held}`}
              className="text-ink-3 hover:bg-hover hover:text-ink flex size-7 cursor-pointer items-center justify-center rounded-md bg-transparent"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </span>
        )}
      </div>

      {mode === 'icd10' && (
        <div className="flex min-w-0 flex-col gap-1">
          <SearchSelect
            label={t('dxCode.icd10Pick')}
            value={heldSystem === 'icd10' ? held : ''}
            onChange={(v) => {
              const line = icd10.find((x) => x.code === v)
              onChange(v, line ? sentenceCase(line.text) : undefined)
            }}
            emptyLabel={loading10 ? t('dxCode.loading') : t('dxCode.icd10Empty')}
            options={options10}
            disabled={disabled || loading10}
            limit={80}
            favorites="icd10"
          />
          {list10 && (
            <span className="text-ink-3 text-xs">
              {t('dxCode.icd10Hint', {
                name: list10.name ?? t('dxCode.builtinName'),
                n: formatNumber(icd10.length),
              })}
            </span>
          )}
        </div>
      )}

      {mode === 'icd11' && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="relative min-w-0">
              <Field
                label={t('dxCode.icd11Search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('dxCode.icd11SearchPh')}
                disabled={disabled}
                autoComplete="off"
                className="w-full pr-9"
              />
              <span className="text-ink-3 pointer-events-none absolute right-3 bottom-2.5">
                {isFetching ? (
                  <Loader2 size={16} aria-hidden="true" className="animate-spin" />
                ) : (
                  <Search size={16} aria-hidden="true" />
                )}
              </span>
            </div>
            <Field
              label={t('dxCode.icd11Code')}
              value={heldSystem === 'icd11' || !heldSystem ? held : ''}
              onChange={(e) => onChange(cleanCode(e.target.value).slice(0, 40))}
              placeholder="1F40"
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          {favs11.length > 0 && (
            <div
              role="group"
              aria-label={t('picker.favorites')}
              className="flex min-w-0 flex-wrap items-center gap-1.5"
            >
              <span className="text-ink-3 inline-flex flex-none items-center gap-1 text-[12px] font-medium">
                <Star size={12} aria-hidden="true" className="text-amber" fill="currentColor" />
                {t('picker.favorites')}
              </span>
              {shownFavs.map((f) => {
                const on = f.code === held
                const name = [f.code, f.title].filter(Boolean).join(' · ')
                return (
                  <button
                    key={f.value}
                    type="button"
                    disabled={disabled}
                    aria-pressed={on}
                    title={t('picker.favChip', { name })}
                    onClick={() => {
                      if (!on) onChange(f.code, f.title || undefined)
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      setMenu({ code: f.code, title: f.title, x: e.clientX, y: e.clientY })
                    }}
                    className={cn(
                      'inline-flex min-h-7 max-w-full min-w-0 cursor-pointer items-center rounded-full border px-2.5 py-0.5 text-left text-[13px] leading-snug outline-none focus-visible:ring-2',
                      'focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-60',
                      on
                        ? 'border-primary bg-primary-tint text-primary font-semibold'
                        : 'border-border bg-card text-ink hover:border-primary hover:bg-primary-tint',
                    )}
                  >
                    <span className="max-w-[18rem] min-w-0 truncate">{name}</span>
                  </button>
                )
              })}
              {favs11.length > FAV_SHOWN && (
                <button
                  type="button"
                  onClick={() => setAllFavs((a) => !a)}
                  className="text-primary inline-flex min-h-7 cursor-pointer items-center bg-transparent px-1 text-[12px] font-semibold hover:underline"
                >
                  {allFavs
                    ? t('picker.favLess')
                    : t('picker.favMore', { count: favs11.length - FAV_SHOWN })}
                </button>
              )}
            </div>
          )}
          {fav11.error && (
            <p role="alert" className="text-red m-0 text-[13px]">
              {fav11.error}
            </p>
          )}
          {found?.configured === false && (
            <p className="bg-amber-bg text-amber border-amber/30 m-0 rounded-md border px-3 py-2 text-[13px]">
              {t('dxCode.icd11NotConnected')}
            </p>
          )}
          {found?.whoDown && (
            <p className="bg-amber-bg text-amber border-amber/30 m-0 rounded-md border px-3 py-2 text-[13px]">
              {t('dxCode.kept.whoDown')}
            </p>
          )}
          {found?.error && (
            <p role="alert" className="text-red m-0 text-[13px]">
              {t('dxCode.icd11Failed', { message: found.error })}
            </p>
          )}
          {hiv && (
            <p role="alert" className="text-red m-0 text-[13px] font-semibold">
              {t('dxCode.hivIcd10')}
            </p>
          )}
          {found?.configured !== false && asked.trim().length >= 2 && !isFetching && (
            <>
              {(found?.items.length ?? 0) > 0 ? (
                <ul
                  aria-label={t('dxCode.icd11Results')}
                  className="border-border bg-card m-0 flex max-h-64 list-none flex-col overflow-y-auto rounded-md border p-1"
                >
                  {found!.items.map((x) => {
                    const blocked = isHivIcd11(x.code)
                    const kept = !!favOf(x.code)
                    return (
                      <li
                        key={x.code}
                        className="hover:bg-hover flex min-w-0 items-start rounded"
                        onContextMenu={(e) => {
                          if (blocked) return
                          e.preventDefault()
                          setMenu({ code: x.code, title: x.title, x: e.clientX, y: e.clientY })
                        }}
                      >
                        <button
                          type="button"
                          disabled={disabled || blocked}
                          title={blocked ? t('dxCode.hivIcd10') : undefined}
                          onClick={() => {
                            onChange(x.code, x.title)
                            setQuery('')
                            setAsked('')
                          }}
                          // a code of two joined codes ("1C12.0/CA40.0Y") is wider than the
                          // column: it takes its own width, and the title goes under it when
                          // the two do not fit side by side
                          className="flex min-h-9 min-w-0 flex-1 cursor-pointer flex-wrap items-start gap-x-2 gap-y-0.5 rounded bg-transparent px-2.5 py-1.5 text-left text-[14px] leading-snug disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="text-primary max-w-full min-w-20 flex-none font-semibold break-all tabular-nums">
                            {x.code}
                          </span>
                          <span className="text-ink min-w-[min(9rem,100%)] flex-1 break-words">
                            {x.title}
                          </span>
                        </button>
                        {!blocked && (
                          <button
                            type="button"
                            aria-pressed={kept}
                            aria-label={`${t(kept ? 'picker.favRemove' : 'picker.favAdd')}: ${x.code} ${x.title}`}
                            title={t(kept ? 'picker.favRemove' : 'picker.favAdd')}
                            onClick={() => toggle11(x.code, x.title)}
                            className={cn(
                              'flex size-9 flex-none cursor-pointer items-center justify-center rounded-md bg-transparent outline-none',
                              kept
                                ? 'text-amber hover:bg-amber-bg'
                                : 'text-ink-3/60 hover:text-amber',
                            )}
                          >
                            <Star
                              size={15}
                              aria-hidden="true"
                              fill={kept ? 'currentColor' : 'none'}
                            />
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              ) : (
                !found?.error && (
                  <p className="text-ink-3 m-0 text-[13px]">
                    {t('dxCode.icd11None', { query: asked.trim() })}
                  </p>
                )
              )}
            </>
          )}
          {(found?.items ?? []).some((x) => isHivIcd11(x.code)) && !hiv && (
            <span className="text-ink-2 text-[13px]">{t('dxCode.hivGrey')}</span>
          )}
          <span className="text-ink-3 text-xs">{t('dxCode.icd11Hint')}</span>
        </div>
      )}
      {menu && (
        <FavoriteMenu
          at={menu}
          on={!!favOf(menu.code)}
          onToggle={() => toggle11(menu.code, menu.title)}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  )
}
