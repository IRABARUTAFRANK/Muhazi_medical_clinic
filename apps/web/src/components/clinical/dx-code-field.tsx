import { useEffect, useState } from 'react'
import { Loader2, Search, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Field } from '@/components/ui/field'
import { SearchSelect, type SearchOption } from '@/components/ui/search-select'
import { Seg } from '@/components/ui/seg'
import { useIcd11Search } from '@/lib/api/icd11'
import {
  cleanCode,
  dxCodeLabel,
  dxSystem,
  isHivIcd11,
  sentenceCase,
  useIcd10,
  type DxSystem,
} from '@/lib/dx-code'

type Mode = 'none' | DxSystem

/**
 * 0218: the code of a diagnosis, if the doctor wants one: none, ICD-10 (the Rwanda list, searched
 * by code or words) or ICD-11 (searched at WHO as he types; the code can also be typed by hand,
 * which is the way while the clinic's WHO key is not set or there is no internet). Choosing a
 * line hands its title to the form, which puts it in the diagnosis words when they are still
 * empty: the words stay the doctor's to write.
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

  const { data: icd10 = [], isLoading: loading10 } = useIcd10(mode === 'icd10')
  const options10: SearchOption[] = icd10.map((x) => ({
    value: x.code,
    label: `${x.code} · ${x.text}`,
    group: x.chapter,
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
          />
          <span className="text-ink-3 text-xs">{t('dxCode.icd10Hint')}</span>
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
          {found?.configured === false && (
            <p className="bg-amber-bg text-amber border-amber/30 m-0 rounded-md border px-3 py-2 text-[13px]">
              {t('dxCode.icd11NotConnected')}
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
                  {found!.items.map((x) => (
                    <li key={x.code}>
                      <button
                        type="button"
                        disabled={disabled || isHivIcd11(x.code)}
                        title={isHivIcd11(x.code) ? t('dxCode.hivIcd10') : undefined}
                        onClick={() => {
                          onChange(x.code, x.title)
                          setQuery('')
                          setAsked('')
                        }}
                        className="hover:bg-hover flex min-h-9 w-full cursor-pointer items-start gap-2 rounded bg-transparent px-2.5 py-1.5 text-left text-[14px] leading-snug disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span className="text-primary w-20 flex-none font-semibold tabular-nums">
                          {x.code}
                        </span>
                        <span className="text-ink min-w-0 flex-1 break-words">{x.title}</span>
                      </button>
                    </li>
                  ))}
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
          <span className="text-ink-3 text-xs">{t('dxCode.icd11Hint')}</span>
        </div>
      )}
    </div>
  )
}
