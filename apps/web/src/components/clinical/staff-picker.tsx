import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { SearchSelect, type SearchOption } from '@/components/ui/search-select'
import { useColleagues } from '@/lib/api/referrals'

/*
 * 0269 · A member of the clinic's staff picked from the list of all of them (Frank, 2026-12-10:
 * "accompanied by must be a drop down with all staff members"), each with their role. The form
 * keeps the name as words: someone who is not of the clinic (the ambulance's nurse) is written,
 * and a name written before stays on the list of a note being corrected.
 */
export function StaffPicker({
  label,
  value,
  onChange,
  wrapperClassName = 'min-w-0',
}: {
  label: string
  value: string
  onChange: (name: string) => void
  wrapperClassName?: string
}) {
  const { t } = useTranslation()
  const { data: staff } = useColleagues()
  const options = useMemo((): SearchOption[] => {
    const rows: SearchOption[] = (staff ?? []).map((p) => ({
      value: p.name,
      label: p.name,
      sub: t(`roles.${p.role}`, { defaultValue: p.role }),
    }))
    const typed = value.trim()
    if (typed && !rows.some((o) => o.value.toLowerCase() === typed.toLowerCase()))
      rows.unshift({ value: typed, label: typed, sub: t('facilityPick.written') })
    return rows
  }, [staff, value, t])
  const chosen = options.find((o) => o.value.toLowerCase() === value.trim().toLowerCase())
  return (
    <SearchSelect
      label={label}
      value={chosen?.value ?? ''}
      onChange={onChange}
      options={options}
      emptyLabel={t('staffPick.choose')}
      wrapperClassName={wrapperClassName}
      limit={80}
      onWrite={(text) => onChange(text.slice(0, 200))}
      writeLabel={(text) => t('facilityPick.write', { name: text })}
    />
  )
}
