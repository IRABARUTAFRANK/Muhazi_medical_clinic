import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Field } from '@/components/ui/field'
import { SearchSelect, type SearchOption } from '@/components/ui/search-select'
import { transferMoreKnown } from '@/lib/api/permissions'
import { useHealthFacilities } from '@/lib/api/transfers'

/*
 * 0260 · A health facility picked from a list (Frank, 2026-12-08: "yes, with an option to write
 * when there is none in the list"): the Ministry of Health's public hospitals and every name the
 * clinic already wrote on a transfer or a referral, the ones it used first. A name that is not on
 * the list is written; once saved it is on the list. A database before 0260: the name is typed.
 */
export function FacilityPicker({
  label,
  value,
  onChange,
  required,
  placeholder,
  wrapperClassName = 'min-w-0 sm:col-span-2',
}: {
  label: string
  value: string
  onChange: (name: string) => void
  required?: boolean
  placeholder?: string
  wrapperClassName?: string
}) {
  const { t } = useTranslation()
  const known = transferMoreKnown()
  const { data: list } = useHealthFacilities(known)
  const options = useMemo((): SearchOption[] => {
    const rows: SearchOption[] = (list ?? []).map((f) => ({
      value: f.name,
      label: f.name,
      sub: [f.kind, f.district, f.province].filter(Boolean).join(' · ') || undefined,
      group: t(f.used > 0 ? 'facilityPick.used' : 'facilityPick.ministry'),
    }))
    // a name written here (or on the note being corrected) that the list does not hold yet
    const typed = value.trim()
    if (typed && !rows.some((o) => o.value.toLowerCase() === typed.toLowerCase()))
      rows.unshift({ value: typed, label: typed, group: t('facilityPick.written') })
    return rows
  }, [list, value, t])

  // null: a database before 0260 (while the list is on its way the picker already stands)
  if (!known || list === null)
    return (
      <Field
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        maxLength={200}
        required={required}
        wrapperClassName={wrapperClassName}
      />
    )
  // the list's own spelling when the name typed differs only by its capitals
  const chosen = options.find((o) => o.value.toLowerCase() === value.trim().toLowerCase())
  return (
    <SearchSelect
      label={label}
      value={chosen?.value ?? ''}
      onChange={onChange}
      options={options}
      emptyLabel={t('facilityPick.choose')}
      required={required}
      wrapperClassName={wrapperClassName}
      limit={80}
      chosenSub={false}
      onWrite={(text) => onChange(text.slice(0, 200))}
      writeLabel={(text) => t('facilityPick.write', { name: text })}
    />
  )
}
