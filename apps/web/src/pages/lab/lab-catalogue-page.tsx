import { useMemo, useState } from 'react'
import {
  BookOpenText,
  Check,
  ChevronRight,
  Layers,
  Link2,
  Ruler,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatNumber, formatRwf, type StaffUser } from '@mmc/shared'
import { PageBanner } from '@/components/dash/page-banner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { controlClass } from '@/components/ui/field'
import { Flash } from '@/components/ui/flash'
import { ShownList } from '@/components/ui/list-tools'
import { Select } from '@/components/ui/select'
import { StaffShell } from '@/components/staff/staff-shell'
import { useLabCatalogue, useLabCatalogueActions } from '@/lib/api/lab-catalogue'
import { useLabLinks } from '@/lib/api/lab-results'
import { useUnpricedTests } from '@/lib/api/unpriced'
import { useConfirm } from '@/lib/confirm'
import { labFold, LAB_SECTIONS, type LabExamLine } from '@/lib/lab-catalogue'
import { navForUser } from '@/lib/nav'
import { useLabWords } from '@/lib/lab-words'
import { cn } from '@/lib/utils'
import { LabExamPanel } from './lab-exam-panel'
import { LabLinksCard } from './lab-links-card'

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
  const [toCheck, setToCheck] = useState(false)
  // 0237: the exams a test of the clinic's price list opens the form of
  const [soldOnly, setSoldOnly] = useState(false)
  const { data: links } = useLabLinks()
  const sold = useMemo(
    () => new Set((links ?? []).map((l) => l.exam).filter((c): c is string => !!c)),
    [links],
  )
  // 0239: the standard exams on none of the clinic's lists (no uploaded list has them and no
  // test the clinic sells opens them): a list of their own, and a mark wherever they show
  const { data: offered } = useUnpricedTests()
  const standard = useMemo(
    () =>
      new Set(
        (offered ?? []).filter((x) => x.standard && x.examCode).map((x) => x.examCode as string),
      ),
    [offered],
  )
  const [standardQ, setStandardQ] = useState('')
  const jump = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  const [open, setOpen] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // a reference book: by name, in the person's language (0242), found by that name too
  const lw = useLabWords()
  const exams = useMemo(
    () =>
      [...(cat?.exams ?? [])]
        .map((e) => {
          const said = lw.name(e.name, e.nameFr)
          return { ...e, said, hay: said === e.name ? e.hay : `${e.hay} ${labFold(said)}` }
        })
        .sort((x, y) => x.said.localeCompare(y.said)),
    [cat, lw],
  )
  const words = labFold(q).split(' ').filter(Boolean)
  const shown = exams.filter(
    (e) =>
      (!section || e.discipline === section) &&
      (!toCheck || e.toCheck) &&
      (!soldOnly || sold.has(e.code)) &&
      words.every((w) => e.hay.includes(w)),
  )
  const sections = LAB_SECTIONS.map((s) => ({
    id: s,
    count: exams.filter((e) => e.discipline === s).length,
  })).filter((s) => s.count > 0)
  const nameOf = new Map(exams.map((e) => [e.code, e]))
  const standardExams = exams.filter((e) => standard.has(e.code))
  const standardWords = labFold(standardQ).split(' ').filter(Boolean)
  const standardShown = standardExams.filter((e) => standardWords.every((w) => e.hay.includes(w)))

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
                {/* 0232: every exam is done at the clinic's own laboratory */}
                <Badge tone="green" dot={false}>
                  {t('labCat.allHere')}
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

            {/* 0237 · the page holds three lists: what each is, and the way to each */}
            <nav
              aria-label={t('labCat.nav.label')}
              className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(230px,100%),1fr))] gap-2"
            >
              {(
                [
                  ['lab-links', Link2, 'links', links?.length ?? 0],
                  ['lab-profiles', Layers, 'profiles', cat.profiles.length],
                  ['lab-standard', ShieldAlert, 'standard', standardExams.length],
                  ['lab-exams', BookOpenText, 'exams', exams.length],
                ] as const
              ).map(([id, Icon, key, n]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => jump(id)}
                  className="border-border bg-card hover:border-primary hover:bg-primary-tint focus-visible:ring-primary/30 flex min-w-0 cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left outline-none focus-visible:ring-2"
                >
                  <Icon size={18} aria-hidden="true" className="text-primary mt-0.5 flex-none" />
                  <span className="min-w-0">
                    <span className="text-ink block text-[14px] font-semibold break-words">
                      {t(`labCat.nav.${key}`, { n: formatNumber(n) })}
                    </span>
                    <span className="text-ink-3 block text-[13px] break-words">
                      {t(`labCat.nav.${key}Sub`)}
                    </span>
                  </span>
                </button>
              ))}
            </nav>

            <div id="lab-links" className="scroll-mt-4">
              <LabLinksCard
                mayEdit={cat.mayEdit}
                exams={exams}
                standard={standard}
                onOpen={setOpen}
                onError={setActionError}
              />
            </div>

            {cat.profiles.length > 0 && (
              <Card id="lab-profiles" className="overflow-hidden">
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
                        <span className="text-ink text-[14px] font-semibold">
                          {lw.name(p.name, p.nameFr)}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {p.exams.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setOpen(c)}
                              title={sold.has(c) ? t('labCat.sold') : t('labCat.notSold')}
                              className={cn(
                                'border-border hover:bg-primary-tint inline-flex max-w-full cursor-pointer items-center gap-1 rounded border px-1.5 py-0.5 text-left text-[12.5px] font-medium',
                                sold.has(c) ? 'bg-card text-primary' : 'bg-surface text-ink-3',
                              )}
                            >
                              {sold.has(c) && (
                                <Check
                                  size={12}
                                  aria-hidden="true"
                                  className="text-green flex-none"
                                />
                              )}
                              <span className="min-w-0 break-words">
                                {nameOf.get(c)?.said ?? c}
                              </span>
                              <span className="sr-only">
                                {' '}
                                ({sold.has(c) ? t('labCat.sold') : t('labCat.notSold')})
                              </span>
                            </button>
                          ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardBody>
              </Card>
            )}

            {/* 0239 · the standard exams on none of the clinic's lists, said as such */}
            <Card id="lab-standard" className="overflow-hidden">
              <CardHeader icon={ShieldAlert} hue="amber">
                <span className="min-w-0 flex-1">{t('labCat.standard.title')}</span>
                <Badge tone={standardExams.length ? 'yellow' : 'green'} dot={false}>
                  {t('labCat.count', {
                    count: standardExams.length,
                    n: formatNumber(standardExams.length),
                  })}
                </Badge>
              </CardHeader>
              {/* 0241: no explanation here (the owner: long text puts the staff off); the button at
                  the top of the page and each exam's panel say what these are. A short list has
                  no body at all: the exams follow the heading */}
              {(standardExams.length === 0 || standardExams.length > 8) && (
                <CardBody className="flex flex-col gap-3">
                  {standardExams.length === 0 ? (
                    <p className="border-green/30 bg-green-bg text-green m-0 rounded-md border px-3 py-2 text-[14px] font-medium">
                      {t('labCat.standard.none')}
                    </p>
                  ) : (
                    standardExams.length > 8 && (
                      <div className="flex flex-col gap-1.5">
                        <div className="relative min-w-0">
                          <Search
                            size={16}
                            aria-hidden="true"
                            className="text-ink-3 pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                          />
                          <input
                            type="search"
                            value={standardQ}
                            onChange={(e) => setStandardQ(e.target.value)}
                            placeholder={t('labCat.standard.search')}
                            aria-label={t('labCat.standard.search')}
                            autoComplete="off"
                            spellCheck={false}
                            className={cn(controlClass, 'w-full pl-9')}
                          />
                        </div>
                        {standardWords.length > 0 && (
                          <span role="status" className="text-ink-3 text-[13px]">
                            {standardShown.length === 0
                              ? t('labCat.none')
                              : t('labCat.countOf', {
                                  shown: formatNumber(standardShown.length),
                                  n: formatNumber(standardExams.length),
                                })}
                          </span>
                        )}
                      </div>
                    )
                  )}
                </CardBody>
              )}
              {standardShown.length > 0 && (
                <div className={cn(standardExams.length > 8 && 'border-border border-t')}>
                  <ShownList
                    key={standardWords.join(' ')}
                    items={standardShown}
                    step={12}
                    footerClassName="px-4 py-2"
                  >
                    {(rows) => (
                      <ul className="m-0 list-none p-0">
                        {rows.map((e) => (
                          <ExamRow
                            key={e.code}
                            exam={e}
                            sold={false}
                            standard
                            onOpen={() => setOpen(e.code)}
                          />
                        ))}
                      </ul>
                    )}
                  </ShownList>
                </div>
              )}
            </Card>

            {/* 0237 · the catalogue itself, under its own heading: what it is, then the search */}
            <Card id="lab-exams" className="overflow-hidden">
              <CardHeader icon={BookOpenText} hue="teal">
                <span className="min-w-0 flex-1">{t('labCat.exams.title')}</span>
                <Badge tone="blue" dot={false}>
                  {t('labCat.count', { count: exams.length, n: formatNumber(exams.length) })}
                </Badge>
                <Badge tone="green" dot={false}>
                  {t('labCat.exams.sold', { n: formatNumber(sold.size) })}
                </Badge>
              </CardHeader>
              <CardBody className="flex flex-col gap-3">
                <p className="text-ink-2 m-0 max-w-[90ch] text-[14px]">{t('labCat.exams.lead')}</p>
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
                    <button
                      type="button"
                      aria-pressed={soldOnly}
                      onClick={() => setSoldOnly((v) => !v)}
                      className={cn(
                        'focus-visible:ring-primary/30 inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md border px-3 text-[13px] font-medium outline-none focus-visible:ring-2',
                        soldOnly
                          ? 'border-green/40 bg-green-bg text-green'
                          : 'border-border bg-card text-ink-2 hover:bg-hover',
                      )}
                    >
                      <Check size={14} aria-hidden="true" />
                      {t('labCat.soldFilter')}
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
              </CardBody>
              {shown.length === 0 ? (
                <p className="text-ink-3 border-border m-0 border-t px-4 py-6 text-[14px]">
                  {t('labCat.none')}
                </p>
              ) : (
                <div className="border-border border-t">
                  <ShownList items={shown} step={40} footerClassName="px-4 py-2">
                    {(rows) => (
                      <ul className="m-0 list-none p-0">
                        {rows.map((e) => (
                          <ExamRow
                            key={e.code}
                            exam={e}
                            sold={sold.has(e.code)}
                            standard={standard.has(e.code)}
                            onOpen={() => setOpen(e.code)}
                          />
                        ))}
                      </ul>
                    )}
                  </ShownList>
                </div>
              )}
            </Card>
          </>
        )}
      </main>
      {open && cat && (
        <LabExamPanel
          code={open}
          mayEdit={cat.mayEdit}
          standard={standard.has(open)}
          onClose={() => setOpen(null)}
        />
      )}
    </StaffShell>
  )
}

function ExamRow({
  exam: e,
  sold,
  standard,
  onOpen,
}: {
  exam: LabExamLine
  /** A test of the clinic's price list opens the form of this exam. */
  sold: boolean
  /** 0239: a standard exam on none of the clinic's lists. */
  standard?: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const lw = useLabWords()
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
            {lw.name(e.name, e.nameFr)}
          </span>
        </span>
        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Badge tone="grey" dot={false}>
            {t(`labCat.format.${e.format}`)}
          </Badge>
          <Badge tone="grey" dot={false}>
            {t('labCat.findings', { count: e.findings, n: e.findings })}
          </Badge>
          {sold && (
            <Badge tone="green" dot={false}>
              {t('labCat.sold')}
            </Badge>
          )}
          {standard && (
            <Badge tone="yellow" dot={false}>
              {t('labCat.standard.badge')}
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
            <span
              className="text-ink-2 text-[13px] whitespace-nowrap tabular-nums"
              title={t('labCat.mohPriceHint')}
            >
              {t('labCat.mohPrice', { price: formatRwf(e.price) })}
            </span>
          )}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="text-ink-3 flex-none" />
      </button>
    </li>
  )
}
