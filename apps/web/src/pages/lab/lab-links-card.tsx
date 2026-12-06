import { useState } from 'react'
import { Link2, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { controlClass } from '@/components/ui/field'
import { ShownList } from '@/components/ui/list-tools'
import { SearchSelect } from '@/components/ui/search-select'
import { useLabLinks, useSetLabLink, type LabLink } from '@/lib/api/lab-results'
import { labFold, type LabExamLine } from '@/lib/lab-catalogue'
import { useLabWords } from '@/lib/lab-words'
import { formatNumber } from '@mmc/shared'
import { cn } from '@/lib/utils'

/**
 * 0225 · Lab catalogue › the clinic's tests and the form each opens. A test (what is ordered and
 * billed) opens the form of an exam of the catalogue: by the Ministry code the test carries, by
 * a code an insurer's list gives it, by its name, or because the laboratory chose it. The card
 * lists every laboratory test with its exam and how it was found, those without a form first,
 * so the laboratory checks them and corrects one in a click. A test without a form is written
 * as text, as before.
 */
export function LabLinksCard({
  mayEdit,
  exams,
  standard,
  onOpen,
  onError,
}: {
  mayEdit: boolean
  exams: LabExamLine[]
  /** 0239: the standard exams on none of the clinic's lists (said when one is chosen). */
  standard?: Set<string>
  /** Open an exam of the catalogue. */
  onOpen: (code: string) => void
  onError: (message: string) => void
}) {
  const { t } = useTranslation()
  const w = useLabWords()
  const { data: links } = useLabLinks()
  const set = useSetLabLink()
  const [editing, setEditing] = useState<string | null>(null)
  const [pick, setPick] = useState('')
  // 0237: a test is found by its name, its code or the name of its form
  const [q, setQ] = useState('')
  if (!links || links.length === 0) return null
  const without = links.filter((l) => !l.exam).length
  const words = labFold(q).split(' ').filter(Boolean)
  const found = words.length
    ? links.filter((l) => {
        const hay = labFold(
          [l.name, l.tariffCode, l.code, l.examName, w.name(l.examName)].filter(Boolean).join(' '),
        )
        return words.every((w) => hay.includes(w))
      })
    : links
  const save = async (link: LabLink, exam: string) => {
    try {
      await set.mutateAsync({ link, exam })
      setEditing(null)
      setPick('')
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <Card className="overflow-hidden">
      <CardHeader icon={Link2} hue="teal">
        <span className="min-w-0 flex-1">{t('labCat.links.title')}</span>
        <Badge tone="blue" dot={false}>
          {t('labCat.links.total', { count: links.length, n: formatNumber(links.length) })}
        </Badge>
        {without > 0 ? (
          <Badge tone="yellow">{t('labCat.links.without', { count: without })}</Badge>
        ) : (
          <Badge tone="green">{t('labCat.links.allSet')}</Badge>
        )}
      </CardHeader>
      <CardBody className="flex flex-col gap-2">
        <p className="text-ink-2 m-0 max-w-[90ch] text-[14px]">{t('labCat.links.lead')}</p>
        <div className="relative min-w-0">
          <Search
            size={16}
            aria-hidden="true"
            className="text-ink-3 pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('labCat.links.search')}
            aria-label={t('labCat.links.search')}
            autoComplete="off"
            spellCheck={false}
            className={cn(controlClass, 'w-full pl-9')}
          />
        </div>
        {words.length > 0 && (
          <span role="status" className="text-ink-3 text-[13px]">
            {found.length === 0
              ? t('labCat.links.noMatch')
              : t('labCat.links.shown', {
                  shown: formatNumber(found.length),
                  n: formatNumber(links.length),
                })}
          </span>
        )}
        <ShownList key={words.join(' ')} items={found} step={8} footerClassName="pt-1">
          {(rows) => (
            <ul className="border-border m-0 list-none rounded-md border p-0">
              {rows.map((l) => (
                <li
                  key={l.id}
                  className="border-border flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-3 py-2 last:border-b-0"
                >
                  <span className="min-w-[min(200px,100%)] flex-[2_1_200px]">
                    <span className="text-ink block text-[14px] font-semibold break-words">
                      {l.name}
                    </span>
                    {l.tariffCode && (
                      <span className="text-ink-3 block font-mono text-[12.5px]">
                        {l.tariffCode}
                      </span>
                    )}
                  </span>
                  {editing === l.id ? (
                    <span className="flex min-w-[min(260px,100%)] flex-[3_1_260px] flex-wrap items-end gap-2">
                      <SearchSelect
                        label={t('labCat.links.choose', { name: l.name })}
                        value={pick}
                        onChange={setPick}
                        emptyLabel={t('labRes.form.otherExamEmpty')}
                        options={exams
                          .filter((e) => e.active)
                          .map((e) => ({
                            value: e.code,
                            label: w.name(e.name, e.nameFr),
                            // 0239: seen, and linked like any other
                            hint: standard?.has(e.code) ? t('labCat.standard.short') : undefined,
                            keywords: e.hay,
                          }))}
                        wrapperClassName="min-w-[min(240px,100%)] flex-1"
                      />
                      {standard?.has(pick) && (
                        <span className="text-amber basis-full text-[13px] font-medium break-words">
                          {t('labCat.standard.linkNote')}
                        </span>
                      )}
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={!pick || set.isPending}
                        onClick={() => void save(l, pick)}
                      >
                        {t('labRes.form.useExam')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditing(null)
                          setPick('')
                        }}
                      >
                        {t('staff.form.cancel')}
                      </Button>
                    </span>
                  ) : (
                    <>
                      <span className="flex min-w-[min(220px,100%)] flex-[3_1_220px] flex-wrap items-center gap-1.5">
                        {l.exam ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpen(l.exam!)}
                              className="text-primary cursor-pointer bg-transparent text-left text-[14px] font-medium break-words hover:underline"
                            >
                              {w.name(l.examName)}
                            </button>
                            <Badge tone={l.how === 'chosen' ? 'blue' : 'grey'} dot={false}>
                              {t(`labCat.links.how.${l.how ?? 'name'}`)}
                            </Badge>
                          </>
                        ) : (
                          <Badge tone="yellow" dot={false}>
                            {t('labCat.links.none')}
                          </Badge>
                        )}
                      </span>
                      {mayEdit && (
                        <span className="flex flex-none flex-wrap gap-1.5">
                          <Button
                            size="sm"
                            variant="tint-grey"
                            onClick={() => {
                              setEditing(l.id)
                              setPick(l.exam ?? '')
                            }}
                          >
                            {t(l.exam ? 'labCat.links.change' : 'labCat.links.set')}
                          </Button>
                          {l.how === 'chosen' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={set.isPending}
                              onClick={() => void save(l, '')}
                            >
                              {t('labCat.links.undo')}
                            </Button>
                          )}
                        </span>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </ShownList>
      </CardBody>
    </Card>
  )
}
