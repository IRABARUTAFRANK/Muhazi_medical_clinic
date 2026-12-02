import { useMemo, useState, type ReactNode } from 'react'
import { ListTree, Search, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '@mmc/shared'
import { controlClass } from './field'
import { ShownList } from './list-tools'
import { Select } from './select'
import { SidePanel } from './side-panel'
import { cn } from '@/lib/utils'
import { LoadingRows } from '@/components/ui/busy'

export interface ListColumn<T> {
  label: string
  cell: (row: T) => ReactNode
  className?: string
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * 0226 · What is inside a list (the diagnosis codes, the official medicine list), line by line,
 * in a side panel: how many lines it has and how many under each heading, then every line, to
 * search (code or words, accents ignored) and to narrow to one heading. For whoever must verify
 * that the list holds what it says: an auditor, the manager after an upload.
 */
export function ListContents<T>({
  open,
  onClose,
  icon,
  title,
  subtitle,
  rows,
  columns,
  keyOf,
  hayOf,
  groupOf,
  groupLabel,
  loading,
}: {
  open: boolean
  onClose: () => void
  icon?: LucideIcon
  title: string
  subtitle?: string
  rows: readonly T[]
  columns: ListColumn<T>[]
  keyOf: (row: T) => string
  /** The words a line is found by. */
  hayOf: (row: T) => string
  /** The heading a line sits under ('' = none). */
  groupOf?: (row: T) => string
  /** What the headings are called ("Chapter", "Group"). */
  groupLabel?: string
  loading?: boolean
}) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('')
  const [showGroups, setShowGroups] = useState(false)
  const hay = useMemo(
    () => new Map(rows.map((r) => [keyOf(r), fold(hayOf(r))])),
    [rows, keyOf, hayOf],
  )
  const groups = useMemo(() => {
    if (!groupOf) return []
    const m = new Map<string, number>()
    for (const r of rows) m.set(groupOf(r), (m.get(groupOf(r)) ?? 0) + 1)
    return [...m.entries()].map(([name, count]) => ({ name, count }))
  }, [rows, groupOf])
  const words = fold(q).split(/\s+/).filter(Boolean)
  const shown = rows.filter(
    (r) =>
      (!group || (groupOf ? groupOf(r) : '') === group) &&
      words.every((w) => hay.get(keyOf(r))!.includes(w)),
  )
  return (
    <SidePanel
      open={open}
      onClose={onClose}
      hue="blue"
      icon={icon ?? ListTree}
      title={title}
      subtitle={subtitle}
    >
      <div className="flex min-w-0 flex-col gap-3">
        {loading ? (
          <LoadingRows rows={6} label={t('listView.loading')} className="p-0" />
        ) : (
          <>
            <p className="text-ink m-0 text-[15px] font-semibold">
              {t('listView.total', { count: rows.length, n: formatNumber(rows.length) })}
              {groups.length > 1 && (
                <span className="text-ink-3 font-normal">
                  {' · '}
                  {t('listView.groups', {
                    count: groups.length,
                    n: formatNumber(groups.length),
                    what: groupLabel ?? t('listView.heading'),
                  })}
                </span>
              )}
            </p>
            {groups.length > 1 && (
              <div className="flex min-w-0 flex-col gap-1">
                <button
                  type="button"
                  aria-expanded={showGroups}
                  onClick={() => setShowGroups((v) => !v)}
                  className="text-primary cursor-pointer self-start bg-transparent text-[13px] font-semibold hover:underline"
                >
                  {t(showGroups ? 'listView.hideGroups' : 'listView.showGroups', {
                    what: groupLabel ?? t('listView.heading'),
                  })}
                </button>
                {showGroups && (
                  <ul className="border-border m-0 max-h-64 list-none overflow-y-auto rounded-md border p-0">
                    {groups.map((g) => (
                      <li key={g.name} className="border-border border-b last:border-b-0">
                        <button
                          type="button"
                          onClick={() => setGroup(g.name === group ? '' : g.name)}
                          aria-pressed={g.name === group}
                          className={cn(
                            'hover:bg-hover flex w-full min-w-0 cursor-pointer items-baseline gap-2 bg-transparent px-3 py-1.5 text-left text-[13px]',
                            g.name === group && 'bg-primary-tint text-primary font-semibold',
                          )}
                        >
                          <span className="min-w-0 flex-1 break-words">
                            {g.name || t('listView.noGroup')}
                          </span>
                          <span className="text-ink-3 flex-none tabular-nums">
                            {formatNumber(g.count)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex min-w-0 flex-wrap items-end gap-2">
              <div className="relative min-w-[min(220px,100%)] flex-1">
                <Search
                  size={16}
                  aria-hidden="true"
                  className="text-ink-3 pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                />
                <input
                  type="search"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t('listView.search')}
                  aria-label={t('listView.search')}
                  autoComplete="off"
                  spellCheck={false}
                  className={cn(controlClass, 'w-full pl-9')}
                />
              </div>
              {groups.length > 1 && (
                <Select
                  label={<span className="sr-only">{groupLabel ?? t('listView.heading')}</span>}
                  value={group}
                  onChange={(e) => setGroup(e.target.value)}
                  wrapperClassName="min-w-[min(200px,100%)] flex-1"
                >
                  <option value="">
                    {t('listView.allGroups', { what: groupLabel ?? t('listView.heading') })}
                  </option>
                  {groups.map((g) => (
                    <option key={g.name} value={g.name}>
                      {(g.name || t('listView.noGroup')).slice(0, 70)} ({g.count})
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <span role="status" className="text-ink-3 text-[13px]">
              {shown.length === rows.length
                ? t('listView.all', { n: formatNumber(rows.length) })
                : t('listView.shown', {
                    shown: formatNumber(shown.length),
                    n: formatNumber(rows.length),
                  })}
            </span>
            {shown.length === 0 ? (
              <p className="text-ink-3 m-0 text-[14px]">{t('listView.none')}</p>
            ) : (
              <ShownList items={shown} step={50} footerClassName="pt-1">
                {(list) => (
                  <div className="border-border overflow-x-auto rounded-md border">
                    <table className="w-full border-collapse text-[13.5px]">
                      <thead>
                        <tr>
                          {columns.map((c) => (
                            <th
                              key={c.label}
                              className={cn(
                                'text-ink-3 bg-surface px-2.5 py-1.5 text-left text-[12px] font-medium tracking-wide whitespace-nowrap uppercase',
                                c.className,
                              )}
                            >
                              {c.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {list.map((r) => (
                          <tr key={keyOf(r)}>
                            {columns.map((c) => (
                              <td
                                key={c.label}
                                className={cn(
                                  'border-border border-t px-2.5 py-1.5 align-top',
                                  c.className,
                                )}
                              >
                                {c.cell(r)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </ShownList>
            )}
          </>
        )}
      </div>
    </SidePanel>
  )
}
