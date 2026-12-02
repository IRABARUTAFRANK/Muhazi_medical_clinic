import { useMemo, useState } from 'react'
import { BookOpenText, ChevronRight, Layers, Ruler, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber, formatRwf, type StaffUser } from '@mmc/shared'
import { PageBanner } from '@/components/dash/page-banner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { controlClass } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { ShownList } from '@/components/ui/list-tools'
import { Seg } from '@/components/ui/seg'
import { Select } from '@/components/ui/select'
import { StaffShell } from '@/components/staff/staff-shell'
import { useLabCatalogue, useLabCatalogueActions } from '@/lib/api/lab-catalogue'
import { useConfirm } from '@/lib/confirm'
import { labFold, LAB_SECTIONS, type LabExamLine } from '@/lib/lab-catalogue'
import { navForUser } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { LabExamPanel } from './lab-exam-panel'
import { LabLinksCard } from './lab-links-card'

type Place = 'all' | 'clinic' | 'referral'

/**
 * 0223 · Lab catalogue: every laboratory exam with what the laboratory measures for it (its
 * findings), how each is written down and the normal values by sex and age. The page is a
 * reference book to search (by any name, in English or French, or by the Ministry's code) and,
 * for the laboratory, the place where the ranges are corrected and the units chosen. An exam
 * opens in a side panel.
 */
export function LabCataloguePage({ user }: { user: StaffUser }) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { data: cat, isLoading, error } = useLabCatalogue()
  const actions = useLabCatalogueActions()
  const [q, setQ] = useState('')
  const [section, setSection] = useState('')
  const [place, setPlace] = useState<Place>('all')
  const [toCheck, setToCheck] = useState(false)
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // a reference book: by name
  const exams = useMemo(
    () => [...(cat?.exams ?? [])].sort((x, y) => x.name.localeCompare(y.name)),
    [cat],
  )
  const words = labFold(q).split(' ').filter(Boolean)
  const shown = exams.filter(
    (e) =>
      (!section || e.discipline === section) &&
      (place === 'all' || e.place === place) &&
      (!toCheck || e.toCheck) &&
      words.every((w) => e.hay.includes(w)),
  )
  const sections = LAB_SECTIONS.map((s) => ({
    id: s,
    count: exams.filter((e) => e.discipline === s).length,
  })).filter((s) => s.count > 0)
  const nameOf = new Map(exams.map((e) => [e.code, e]))
  const filtered = !!(q.trim() || section || place !== 'all' || toCheck)

  const allUnits = async (alt: boolean) => {
    if (!cat) return
    if (
      !(await confirm({
        title: t(alt ? 'labCat.units.intlTitle' : 'labCat.units.usualTitle'),
        body: t('labCat.units.confirmBody', { n: formatNumber(cat.units.choice) }),
        confirmLabel: t('labCat.units.confirmYes'),
      }))
    )
      return
    setActionError(null)
    try {
      const n = await actions.setAllUnits.mutateAsync(alt)
      setNotice(t('labCat.units.done', { count: n, n: formatNumber(n) }))
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="lab-catalogue">
      <main className="pc:px-6 pc:pb-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <PageBanner
          icon={BookOpenText}
          tint="teal"
          title={t('labCat.title')}
          lead={t('labCat.lead')}
          meta={
            cat ? (
              <>
                <Badge tone="blue" dot={false}>
                  {t('labCat.count', { count: exams.length, n: formatNumber(exams.length) })}
                </Badge>
                <Badge tone="green" dot={false}>
                  {t('labCat.atClinic', {
                    n: formatNumber(exams.filter((e) => e.place === 'clinic').length),
                  })}
                </Badge>
              </>
            ) : undefined
          }
        />
        {(error || actionError) && (
          <Flash key={actionError ?? 'load'} tone="error" onClose={() => setActionError(null)}>
            {actionError ?? error?.message}
          </Flash>
        )}
        {notice && (
          <Flash key={notice} onClose={() => setNotice(null)}>
            {notice}
          </Flash>
        )}
        {!isLoading && cat === null && (
          <Card>
            <CardBody>
              <p className="text-ink-2 m-0 text-[14px]">{t('labCat.notReady')}</p>
            </CardBody>
          </Card>
        )}
        {cat && (
          <>
            <p className="bg-amber-bg text-ink border-amber/30 m-0 max-w-[90ch] rounded-md border px-3 py-2 text-[14px]">
              <strong className="text-amber">{t('labCat.confirmTitle')}</strong>{' '}
              {t('labCat.confirmNote')}
            </p>

            {cat.units.choice > 0 && (
              <Card className="overflow-hidden">
                <CardHeader icon={Ruler} hue="navy">
                  <span className="min-w-0 flex-1">{t('labCat.units.title')}</span>
                </CardHeader>
                <CardBody className="flex flex-col gap-3">
                  <p className="text-ink-2 m-0 max-w-[90ch] text-[14px]">
                    {t('labCat.units.lead', {
                      choice: formatNumber(cat.units.choice),
                      alt: formatNumber(cat.units.alt),
                      usual: formatNumber(cat.units.choice - cat.units.alt),
                    })}
                  </p>
                  {cat.mayEdit && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="tint-blue"
                        disabled={actions.setAllUnits.isPending || cat.units.alt === 0}
                        onClick={() => void allUnits(false)}
                      >
                        {t('labCat.units.usual')}
                      </Button>
                      <Button
                        variant="tint-blue"
                        disabled={
                          actions.setAllUnits.isPending || cat.units.alt === cat.units.choice
                        }
                        onClick={() => void allUnits(true)}
                      >
                        {t('labCat.units.intl')}
                      </Button>
                    </div>
                  )}
                </CardBody>
              </Card>
            )}

            {!filtered && (
              <LabLinksCard
                mayEdit={cat.mayEdit}
                exams={exams}
                onOpen={setOpen}
                onError={setActionError}
              />
            )}

            <div className="flex flex-col gap-2">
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
                  placeholder={t('labCat.search')}
                  aria-label={t('labCat.searchAria')}
                  autoComplete="off"
                  spellCheck={false}
                  className={cn(controlClass, 'w-full pl-9')}
                />
              </div>
              <div className="flex min-w-0 flex-wrap items-end gap-x-3 gap-y-2">
                <Select
                  label={t('labCat.sectionLabel')}
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  wrapperClassName="min-w-[min(240px,100%)]"
                >
                  <option value="">
                    {t('labCat.allSections', { n: formatNumber(exams.length) })}
                  </option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {t(`labCat.section.${s.id}`)} ({s.count})
                    </option>
                  ))}
                </Select>
                <Seg
                  label={t('labCat.placeLabel')}
                  value={place}
                  onChange={setPlace}
                  options={[
                    { value: 'all', label: t('labCat.place.all') },
                    { value: 'clinic', label: t('labCat.place.clinic') },
                    { value: 'referral', label: t('labCat.place.referral') },
                  ]}
                />
                <button
                  type="button"
                  aria-pressed={toCheck}
                  onClick={() => setToCheck((v) => !v)}
                  className={cn(
                    'focus-visible:ring-primary/30 inline-flex min-h-9 cursor-pointer items-center rounded-md border px-3 text-[13px] font-medium outline-none focus-visible:ring-2',
                    toCheck
                      ? 'border-amber/50 bg-amber-bg text-amber'
                      : 'border-border bg-card text-ink-2 hover:bg-hover',
                  )}
                >
                  {t('labCat.toCheckFilter')}
                </button>
              </div>
              <span role="status" className="text-ink-3 text-[13px]">
                {shown.length === exams.length
                  ? t('labCat.count', { count: exams.length, n: formatNumber(exams.length) })
                  : t('labCat.countOf', {
                      shown: formatNumber(shown.length),
                      n: formatNumber(exams.length),
                    })}
              </span>
            </div>

            {!filtered && cat.profiles.length > 0 && (
              <Card className="overflow-hidden">
                <CardHeader icon={Layers} hue="violet">
                  <span className="min-w-0 flex-1">{t('labCat.profiles.title')}</span>
                </CardHeader>
                <CardBody className="flex flex-col gap-2">
                  <p className="text-ink-2 m-0 max-w-[90ch] text-[14px]">
                    {t('labCat.profiles.lead')}
                  </p>
                  <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-2 p-0">
                    {cat.profiles.map((p) => (
                      <li
                        key={p.code}
                        className="border-border bg-surface/60 flex min-w-0 flex-col gap-1 rounded-md border px-3 py-2"
                      >
                        <span className="text-ink text-[14px] font-semibold">{p.name}</span>
                        {p.nameFr && <span className="text-ink-3 text-[13px]">{p.nameFr}</span>}
                        <span className="flex flex-wrap gap-1">
                          {p.exams.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setOpen(c)}
                              className="border-border bg-card text-primary hover:bg-primary-tint cursor-pointer rounded border px-1.5 py-0.5 text-[12.5px] font-medium"
                            >
                              {nameOf.get(c)?.name ?? c}
                            </button>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            )}

            {shown.length === 0 ? (
              <p className="text-ink-3 m-0 py-6 text-[14px]">{t('labCat.none')}</p>
            ) : (
              <Card className="overflow-hidden">
                <ShownList items={shown} step={40} footerClassName="px-4 py-2">
                  {(rows) => (
                    <ul className="m-0 list-none p-0">
                      {rows.map((e) => (
                        <ExamRow key={e.code} exam={e} onOpen={() => setOpen(e.code)} />
                      ))}
                    </ul>
                  )}
                </ShownList>
              </Card>
            )}
          </>
        )}
      </main>
      {open && cat && (
        <LabExamPanel code={open} mayEdit={cat.mayEdit} onClose={() => setOpen(null)} />
      )}
    </StaffShell>
  )
}

function ExamRow({ exam: e, onOpen }: { exam: LabExamLine; onOpen: () => void }) {
  const { t } = useTranslation()
  return (
    <li className="border-border border-b last:border-b-0">
      <button
        type="button"
        onClick={onOpen}
        className="hover:bg-hover focus-visible:bg-hover flex w-full min-w-0 cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 bg-transparent px-4 py-2.5 text-left outline-none"
      >
        <span className="min-w-[min(240px,100%)] flex-1">
          <span
            className={cn('text-ink block text-[14px] font-semibold', !e.active && 'text-ink-3')}
          >
            {e.name}
          </span>
          {e.nameFr && <span className="text-ink-3 block text-[13px]">{e.nameFr}</span>}
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone="grey" dot={false}>
            {t(`labCat.format.${e.format}`)}
          </Badge>
          <Badge tone="grey" dot={false}>
            {t('labCat.findings', { count: e.findings, n: e.findings })}
          </Badge>
          {e.place === 'clinic' ? (
            <Badge tone="green" dot={false}>
              {t('labCat.place.clinic')}
            </Badge>
          ) : (
            <Badge tone="grey" dot={false}>
              {t('labCat.place.referral')}
            </Badge>
          )}
          {e.toCheck && (
            <Badge tone="yellow" dot={false}>
              {t('labCat.toCheck')}
            </Badge>
          )}
          {!e.active && (
            <Badge tone="red" dot={false}>
              {t('labCat.notOffered')}
            </Badge>
          )}
          {e.price != null && (
            <span className="text-ink-2 text-[13px] tabular-nums">{formatRwf(e.price)}</span>
          )}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="text-ink-3 flex-none" />
      </button>
    </li>
  )
}
