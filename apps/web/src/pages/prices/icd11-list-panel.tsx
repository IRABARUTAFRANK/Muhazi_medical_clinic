import { useEffect, useState } from 'react'
import { ListTree, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber } from '@mmc/shared'
import { Button } from '@/components/ui/button'
import { Loading, LoadingRows } from '@/components/ui/busy'
import { controlClass } from '@/components/ui/field'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import { ICD11_LIST_STEP, useIcd11List } from '@/lib/api/icd11'
import { cn } from '@/lib/utils'

const th =
  'text-ink-3 bg-surface px-2.5 py-1.5 text-left text-[12px] font-medium tracking-wide whitespace-nowrap uppercase'
const td = 'border-border border-t px-2.5 py-1.5 align-top'

/**
 * 0231 · The ICD-11 codes kept at the clinic, line by line, in a side panel (the owner: "I want
 * also in the system to be able to view the list of those ICD-11 items"). The same look as the
 * other lists (ListContents), but read from the database in parts of 50: the whole WHO list is
 * some 36,000 codes. Words narrow it (code, title, WHO's index terms; every word found), a
 * chapter narrows it, "Show more" asks for the next part.
 */
export function Icd11ListPanel({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const [typed, setTyped] = useState('')
  const [q, setQ] = useState('')
  const [chapter, setChapter] = useState<string | null>(null)
  const [showChapters, setShowChapters] = useState(false)
  // the words are asked for once the typing pauses
  useEffect(() => {
    const id = window.setTimeout(() => setQ(typed), 300)
    return () => window.clearTimeout(id)
  }, [typed])
  const list = useIcd11List(q, chapter, i18n.language)
  // the chapters come with every first part (the last answer stays while new words are asked)
  const first = list.data?.pages[0]
  const chapters = first?.chapters ?? []
  const rows = list.data?.pages.flatMap((p) => p.rows) ?? []
  const total = first?.total ?? 0
  const found = first?.found ?? 0
  const rest = found - rows.length
  const what = t('dxCode.list.csvChapter')

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="blue"
      icon={ListTree}
      title={t('dxCode.kept.listTitle')}
      subtitle={
        first
          ? first.release
            ? t('dxCode.kept.listOf', { release: first.release })
            : t('dxCode.kept.listPartly')
          : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        {list.error && (
          <p
            role="alert"
            className="border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[14px] font-medium"
          >
            {list.error.message}
          </p>
        )}
        {!first && !list.error ? (
          <LoadingRows rows={6} label={t('listView.loading')} className="p-0" />
        ) : first ? (
          <>
            <p className="text-ink m-0 text-[15px] font-semibold">
              {t('listView.total', { count: total, n: formatNumber(total) })}
              {chapters.length > 1 && (
                <span className="text-ink-3 font-normal">
                  {' · '}
                  {t('listView.groups', {
                    count: chapters.length,
                    n: formatNumber(chapters.length),
                    what,
                  })}
                </span>
              )}
            </p>
            {chapters.length > 1 && (
              <div className="flex min-w-0 flex-col gap-1">
                <button
                  type="button"
                  aria-expanded={showChapters}
                  onClick={() => setShowChapters((v) => !v)}
                  className="text-primary cursor-pointer self-start bg-transparent text-[13px] font-semibold hover:underline"
                >
                  {t(showChapters ? 'listView.hideGroups' : 'listView.showGroups', { what })}
                </button>
                {showChapters && (
                  <ul className="border-border m-0 max-h-64 list-none overflow-y-auto rounded-md border p-0">
                    {chapters.map((c) => (
                      <li key={c.name} className="border-border border-b last:border-b-0">
                        <button
                          type="button"
                          onClick={() => setChapter(c.name === chapter ? null : c.name)}
                          aria-pressed={c.name === chapter}
                          className={cn(
                            'hover:bg-hover flex w-full min-w-0 cursor-pointer items-baseline gap-2 bg-transparent px-3 py-1.5 text-left text-[13px]',
                            c.name === chapter && 'bg-primary-tint text-primary font-semibold',
                          )}
                        >
                          <span className="min-w-0 flex-1 break-words">
                            {c.name || t('listView.noGroup')}
                          </span>
                          <span className="text-ink-3 flex-none tabular-nums">
                            {formatNumber(c.n)}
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
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={t('listView.search')}
                  aria-label={t('listView.search')}
                  autoComplete="off"
                  spellCheck={false}
                  className={cn(controlClass, 'w-full pl-9')}
                />
              </div>
              {chapters.length > 1 && (
                <Select
                  label={<span className="sr-only">{what}</span>}
                  value={chapter ?? '*'}
                  onChange={(e) => setChapter(e.target.value === '*' ? null : e.target.value)}
                  wrapperClassName="min-w-[min(200px,100%)] flex-1"
                >
                  <option value="*">{t('listView.allGroups', { what })}</option>
                  {chapters.map((c) => (
                    <option key={c.name} value={c.name}>
                      {(c.name || t('listView.noGroup')).slice(0, 70)} ({formatNumber(c.n)})
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <span
              role="status"
              className="text-ink-3 flex min-h-6 flex-wrap items-center gap-2 text-[13px]"
            >
              {found === total
                ? t('listView.all', { n: formatNumber(total) })
                : t('listView.shown', { shown: formatNumber(found), n: formatNumber(total) })}
              {list.isFetching && !list.isFetchingNextPage && <Loading />}
            </span>
            {rows.length === 0 ? (
              <p className="text-ink-3 m-0 text-[14px]">{t('listView.none')}</p>
            ) : (
              <div className="border-border overflow-x-auto rounded-md border">
                <table className="w-full border-collapse text-[13.5px]">
                  <thead>
                    <tr>
                      <th className={th}>{t('dxCode.list.csvCode')}</th>
                      <th className={th}>{t('dxCode.list.csvText')}</th>
                      <th className={cn(th, 'max-[640px]:hidden')}>{what}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.code}>
                        <td className={cn(td, 'max-w-40 font-mono font-semibold break-all')}>
                          {r.code}
                        </td>
                        <td className={cn(td, 'break-words')}>
                          {r.title}
                          {!r.whole && (
                            <span className="text-ink-3 block text-[12.5px]">
                              {t('dxCode.kept.listFromSearch')}
                            </span>
                          )}
                        </td>
                        <td className={cn(td, 'text-ink-3 max-[640px]:hidden')}>{r.chapter}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {rest > 0 && (
              <Button
                variant="tint-grey"
                size="sm"
                className="self-start"
                loading={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {t('list.showMore', {
                  count: Math.min(ICD11_LIST_STEP, rest),
                  rest: formatNumber(rest),
                })}
              </Button>
            )}
          </>
        ) : null}
      </div>
    </SidePanel>
  )
}
