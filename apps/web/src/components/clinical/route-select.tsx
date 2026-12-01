import { useTranslation } from 'react-i18next'
import { Select } from '@/components/ui/select'
import { ROUTES, routeCode, routeLabel, routeMeaning } from '@/lib/routes'

/**
 * How a medicine is given (0215): the list holds the abbreviations clinics use (PO, IV, IM, SC,
 * SL, PR…), nothing else; under it, the full term and plain meaning of the one chosen, for
 * whoever is new to an abbreviation. A route saved before 0215 ("oral") shows as its
 * abbreviation.
 */
export function RouteSelect({
  value,
  onChange,
  optional = false,
}: {
  value: string
  onChange: (route: string) => void
  /** A first empty line ("—"): the route may be left out. */
  optional?: boolean
}) {
  const { t } = useTranslation()
  const code = routeCode(value) ?? ''
  const meaning = routeMeaning(t, code)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Select label={t('clinical.route')} value={code} onChange={(e) => onChange(e.target.value)}>
        {optional && <option value="">—</option>}
        {ROUTES.map((r) => (
          <option key={r} value={r} title={routeMeaning(t, r)}>
            {routeLabel(t, r)}
          </option>
        ))}
      </Select>
      {meaning && (
        <span className="text-ink-3 text-xs" aria-live="polite">
          {meaning}
        </span>
      )}
    </div>
  )
}
