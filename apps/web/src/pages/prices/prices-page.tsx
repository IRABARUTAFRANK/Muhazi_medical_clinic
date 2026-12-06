import { useEffect, useRef, useState, type FormEvent } from 'react'
import {
  Building2,
  Check,
  Copy,
  Eye,
  EyeOff,
  FolderPlus,
  Layers,
  Library,
  Pencil,
  Plus,
  Receipt,
  Search,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Tags,
  Trash2,
  Wrench,
} from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import {
  CATEGORY_IDS,
  formatNumber,
  formatRwf,
  isoDate,
  type CategoryId,
  type StaffUser,
} from '@mmc/shared'
import { headerBand, tintClass, type Tint } from '@/components/dash/kit-style'
import { PageBanner } from '@/components/dash/page-banner'
import { AdjustField } from '@/components/ui/adjust-field'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardBody, CardHeader, Row } from '@/components/ui/card'
import { Chip } from '@/components/ui/chip'
import { Field } from '@/components/ui/field'
import { Seg } from '@/components/ui/seg'
import { Select } from '@/components/ui/select'
import { SidePanel } from '@/components/ui/side-panel'
import { StaffShell } from '@/components/staff/staff-shell'
import { allowanceAsPct, type AdjustMode } from '@/lib/adjust'
import {
  useCatalogueActions,
  useInsurers,
  treatmentName,
  useServiceBilling,
  useTreatments,
  type Insurer,
  categoryName,
  groupOfCategory,
  handlingLabel,
  useCategories,
  type Treatment,
} from '@/lib/api/catalogue'
import { suggestNames } from '@/lib/medical-glossary'
import { CatalogueTools } from './catalogue-tools'
import { CategoriesCard } from './categories-card'
import { MedicinesSection } from './medicines-section'
import { InsurerLinesFields } from './insurer-lines'
import { useInsurerLines } from './insurer-lines-state'
import { usePriceListActions } from '@/lib/api/price-lists'
import { useInsuranceEnabled } from '@/lib/api/settings'
import { useDepartmentActions, useDepartments, type Department } from '@/lib/api/staff'
import { navForUser } from '@/lib/nav'
import { cn } from '@/lib/utils'
import { ShownList } from '@/components/ui/list-tools'
import { Flash } from '@/components/ui/flash'
import { useConfirm } from '@/lib/confirm'

const errorBox =
  'border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[14px] font-medium'
/** The forms open in a side panel; the panel's footer submits them by this id. */
const TREATMENT_FORM = 'treatment-form'

/** Each department card gets its own colour, in this order. */
const DEPT_TINTS: Tint[] = ['teal', 'violet', 'mint', 'amber', 'coral', 'navy']
const DEPT_HEAD: Record<Tint, string> = {
  teal: 'bg-primary-tint',
  violet: 'bg-violet-bg',
  mint: 'bg-green-bg',
  amber: 'bg-amber-bg',
  coral: 'bg-red-bg',
  navy: 'bg-blue-bg',
}
const DEPT_TEXT: Record<Tint, string> = {
  teal: 'text-primary',
  violet: 'text-violet',
  mint: 'text-green',
  amber: 'text-amber',
  coral: 'text-red',
  navy: 'text-navy-ink',
}

/**
 * Manager: the treatment catalogue (what the clinic treats, the price, the discount a
 * clinician may give), with search, duplicate, show/hide, delete and bulk price changes.
 * Insurers and their tariffs appear only once the manager switches insurance on (Settings).
 */
export function PricesPage({ user }: { user: StaffUser }) {
  const { t, i18n } = useTranslation()
  const { data: treatments = [], error: tError } = useTreatments()
  const { data: insurers = [], error: iError } = useInsurers()
  const actions = useCatalogueActions()
  const confirm = useConfirm()
  // insurance on (Settings → Insurance): the insurers, their tariffs and prices on the treatments
  const insurance = useInsuranceEnabled()
  const [editing, setEditing] = useState<Treatment | 'new' | null>(null)
  const [copyFrom, setCopyFrom] = useState<Treatment | null>(null)
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')
  const [managingCats, setManagingCats] = useState(false)
  const { data: categories = [] } = useCategories()
  const catLabel = (x: Treatment) => {
    const c = categories.find((k) => k.id === x.categoryId)
    return c ? categoryName(c, i18n.language) : t(`prices.groups.${x.group}`)
  }
  const [showHidden, setShowHidden] = useState(true)
  const [unpricedOnly, setUnpricedOnly] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [view, setView] = useState<'dept' | 'group'>('dept')
  const [presetDept, setPresetDept] = useState<string | null>(null)
  const [newDept, setNewDept] = useState<string | null>(null)
  const [tools, setTools] = useState(false)
  // One panel at a time under the banner (they used to stack, so a second one opened out of
  // sight below the first); the page scrolls to the one opened.
  const panelsTop = useRef<HTMLDivElement>(null)
  const closePanels = () => {
    setAdjusting(false)
    setNewDept(null)
    setManagingCats(false)
    setTools(false)
  }
  const openPanel = (which: 'adjust' | 'dept' | 'cats' | 'tools', isOpen: boolean) => {
    closePanels()
    setEditing(null)
    if (isOpen) return
    if (which === 'adjust') setAdjusting(true)
    else if (which === 'dept') setNewDept('')
    else if (which === 'cats') setManagingCats(true)
    else setTools(true)
  }
  const deptOpen = newDept !== null
  const anyPanel = adjusting || deptOpen || managingCats || tools
  useEffect(() => {
    if (anyPanel) panelsTop.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [anyPanel, adjusting, deptOpen, managingCats, tools])
  const { data: departments = [] } = useDepartments()
  const deptActions = useDepartmentActions()
  const today = new Date()
  const monthStart = isoDate(new Date(today.getFullYear(), today.getMonth(), 1))
  const { data: billing = {} } = useServiceBilling(monthStart, isoDate(today))

  const activeInsurers = insurance ? insurers.filter((i) => i.active) : []
  const q = query.trim().toLowerCase()
  const visible = treatments.filter(
    (x) =>
      (!categoryFilter || x.categoryId === categoryFilter) &&
      // 0145: the treatments still to price (made from a list, inactive until priced)
      (!unpricedOnly || x.cashPrice == null) &&
      (showHidden || unpricedOnly || x.active) &&
      (!q ||
        `${x.nameEn} ${x.nameKin ?? ''} ${x.nameFr ?? ''} ${x.code}`.toLowerCase().includes(q)),
  )
  const shownCategories = categories.filter((c) => visible.some((x) => x.categoryId === c.id))
  const known = new Set(departments.map((d) => d.id))
  // A treatment shows in the card of every department that gives it.
  const deptsOf = (x: Treatment) => x.departmentIds.filter((id) => known.has(id))
  const filtering = !!q || !!categoryFilter
  const deptCards: { id: string; dept: Department | null; items: Treatment[] }[] = [
    ...departments.map((d) => ({
      id: d.id,
      dept: d,
      items: visible.filter((x) => deptsOf(x).includes(d.id)),
    })),
    { id: '', dept: null, items: visible.filter((x) => deptsOf(x).length === 0) },
  ].filter((c) => c.items.length > 0 || (!filtering && c.dept !== null))

  const addTo = (deptId: string | null) => {
    setCopyFrom(null)
    setPresetDept(deptId)
    closePanels()
    setEditing('new')
  }
  const createDept = async () => {
    const name = (newDept ?? '').trim()
    if (name.length < 2) return
    if (
      !(await confirm({
        title: t('confirm.prices.addDeptTitle', { name }),
        confirmLabel: t('confirm.prices.addDeptYes'),
      }))
    )
      return
    void run(
      async () => {
        await deptActions.save.mutateAsync({ name, description: '', roles: [], services: [] })
        setNewDept(null)
      },
      t('prices.dept.created', { name }),
    )
  }

  const renderRows = (items: Treatment[]) => (
    <ShownList step={10} footerClassName="px-4 py-2" items={items}>
      {(rows) =>
        rows.map((x) => {
          const used = billing[x.id]
          return (
            <Row
              key={x.id}
              className={cn(
                'flex-wrap gap-x-3 gap-y-1 py-2',
                !x.active && 'opacity-60',
                editing !== 'new' && editing?.id === x.id && 'bg-primary-tint/50',
              )}
            >
              <span className="min-w-[min(200px,100%)] flex-1">
                <span className="text-ink block font-semibold">
                  {treatmentName(x, i18n.language)}
                </span>
                <span className="text-ink-3 text-xs">
                  {x.code}
                  {view === 'dept' ? ` · ${catLabel(x)}` : ''}
                  {view === 'group' && x.departmentNames.length > 0
                    ? ` · ${x.departmentNames.join(', ')}`
                    : ''}
                  {view === 'dept' && x.departmentNames.length > 1
                    ? ` · ${t('prices.dept.alsoIn', { count: x.departmentNames.length })}`
                    : ''}
                  {x.nameKin ? ` · ${x.nameKin}` : ''}
                  {x.nameFr ? ` · ${x.nameFr}` : ''}
                </span>
              </span>
              <span className="text-primary text-[16px] font-semibold tabular-nums">
                {x.cashPrice == null
                  ? t('prices.noPrice')
                  : x.cashPrice === 0
                    ? t('price.free')
                    : formatRwf(x.cashPrice)}
              </span>
              {/* 0135: the Ministry's price, or the clinic's own beside it */}
              {x.listPrice != null &&
                (x.ownPrice == null ? (
                  <Chip
                    className="bg-blue-bg text-navy-ink border-transparent"
                    title={x.listName ?? ''}
                  >
                    {t('prices.listPrice.follows')}
                  </Chip>
                ) : (
                  <Chip
                    className="bg-amber-bg text-amber border-transparent"
                    title={x.listName ?? ''}
                  >
                    {t('prices.listPrice.own', { price: formatRwf(x.listPrice) })}
                  </Chip>
                ))}
              {used && used.count > 0 && (
                <Chip
                  className="bg-violet-bg text-violet border-transparent"
                  title={t('prices.dept.billedTitle')}
                >
                  {t('prices.dept.billed', {
                    count: used.count,
                    amount: formatNumber(used.amount),
                  })}
                </Chip>
              )}
              {activeInsurers.map((i) =>
                x.payerPrices[i.id] != null ? (
                  <Chip key={i.id}>
                    {i.code}: {formatRwf(x.payerPrices[i.id]!)}
                  </Chip>
                ) : null,
              )}
              <Chip title={t('prices.maxDiscountTitle')}>
                {t('prices.maxDiscount', { pct: x.maxDiscountPct })}
              </Chip>
              {x.allowManualPrice && (
                <Chip title={t('prices.form.allowManualHint')}>{t('prices.typedPrice')}</Chip>
              )}
              {!x.active && <Badge tone="grey">{t('prices.inactive')}</Badge>}
              {x.code === 'BED-STAY' && (
                <Badge tone="blue" title={t('prices.builtInBedHint')}>
                  {t('prices.builtIn')}
                </Badge>
              )}
              <span className="flex flex-wrap gap-1">
                <Button
                  size="sm"
                  onClick={() => {
                    closePanels()
                    setEditing(x)
                  }}
                >
                  <Pencil size={14} aria-hidden="true" />
                  {t('prices.edit')}
                </Button>
                <Button
                  size="sm"
                  variant="tint-grey"
                  title={t('prices.duplicate')}
                  aria-label={t('prices.duplicate')}
                  onClick={() => {
                    setCopyFrom(x)
                    // the copy keeps every department of the original
                    setPresetDept(null)
                    closePanels()
                    setEditing('new')
                  }}
                >
                  <Copy size={14} aria-hidden="true" />
                </Button>
                {/* the built-in bed line cannot be hidden or deleted (bed nights are billed under it) */}
                {x.code !== 'BED-STAY' && (
                  <>
                    <Button
                      size="sm"
                      variant="tint-amber"
                      title={t(x.active ? 'prices.hide' : 'prices.show')}
                      aria-label={t(x.active ? 'prices.hide' : 'prices.show')}
                      onClick={() => void toggle(x)}
                    >
                      {x.active ? (
                        <EyeOff size={14} aria-hidden="true" />
                      ) : (
                        <Eye size={14} aria-hidden="true" />
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="tint-coral"
                      title={t('prices.delete')}
                      aria-label={t('prices.delete')}
                      onClick={() => void remove(x)}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </Button>
                  </>
                )}
              </span>
            </Row>
          )
        })
      }
    </ShownList>
  )

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setActionError(null)
    setNotice(null)
    try {
      await fn()
      setNotice(done)
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    }
  }
  const remove = async (x: Treatment) => {
    if (
      !(await confirm({
        title: t('confirm.prices.deleteTreatmentTitle', { name: treatmentName(x, i18n.language) }),
        body: t('confirm.prices.deleteTreatmentBody'),
        confirmLabel: t('confirm.prices.deleteYes'),
        tone: 'danger',
      }))
    )
      return
    void run(
      () => actions.deleteTreatment.mutateAsync(x.id),
      t('prices.deleted', { name: x.nameEn }),
    )
  }
  const toggle = async (x: Treatment) => {
    const name = treatmentName(x, i18n.language)
    if (
      !(await confirm({
        title: t(x.active ? 'confirm.prices.hideTitle' : 'confirm.prices.showTitle', { name }),
        body: t(x.active ? 'confirm.prices.hideBody' : 'confirm.prices.showBody'),
        confirmLabel: t(x.active ? 'confirm.prices.hideYes' : 'confirm.prices.showYes'),
      }))
    )
      return
    void run(
      () => actions.setTreatmentActive.mutateAsync({ treatment: x, active: !x.active }),
      t(x.active ? 'prices.hidden' : 'prices.shown', { name: x.nameEn }),
    )
  }

  return (
    <StaffShell user={user} nav={navForUser(user)} activeId="prices">
      <main className="pc:px-6 pc:pb-6 flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-4">
        <PageBanner
          icon={Receipt}
          tint="amber"
          title={t(insurance ? 'prices.title' : 'prices.titleCash')}
          lead={t(insurance ? 'prices.lead' : 'prices.leadCash')}
        >
          <Button variant="tint-grey" onClick={() => openPanel('adjust', adjusting)}>
            <SlidersHorizontal size={18} aria-hidden="true" />
            {t('prices.adjust.open')}
          </Button>
          <Button variant="tint-grey" onClick={() => openPanel('dept', newDept !== null)}>
            <FolderPlus size={18} aria-hidden="true" />
            {t('prices.dept.new')}
          </Button>
          <Button variant="tint-grey" onClick={() => openPanel('cats', managingCats)}>
            <Tags size={18} aria-hidden="true" />
            {t('prices.cat.open')}
          </Button>
          <Button variant="tint-grey" onClick={() => openPanel('tools', tools)}>
            <Wrench size={18} aria-hidden="true" />
            {t('prices.tools.open')}
          </Button>
          <Button variant="primary" onClick={() => addTo(null)}>
            <Plus size={18} aria-hidden="true" />
            {t('prices.newTreatment')}
          </Button>
        </PageBanner>

        <div ref={panelsTop} className="-mt-2 scroll-mt-4" aria-hidden="true" />
        {managingCats && (
          <CategoriesCard
            treatments={treatments}
            onDone={(text) => {
              setNotice(text)
              setActionError(null)
            }}
            onClose={() => setManagingCats(false)}
          />
        )}

        {tools && (
          <CatalogueTools
            departments={departments}
            onDone={(text) => {
              setNotice(text)
              setActionError(null)
            }}
            onClose={() => setTools(false)}
          />
        )}

        {newDept !== null && (
          <Card>
            <CardBody className="flex-row flex-wrap items-end gap-3">
              <Field
                label={t('prices.dept.name')}
                value={newDept}
                autoFocus
                placeholder={t('prices.dept.namePh')}
                onChange={(e) => setNewDept(e.target.value)}
                wrapperClassName="min-w-[min(240px,100%)] flex-1"
              />
              <Button
                variant="primary"
                disabled={newDept.trim().length < 2 || deptActions.save.isPending}
                onClick={() => void createDept()}
              >
                <FolderPlus size={16} aria-hidden="true" />
                {t('prices.dept.create')}
              </Button>
              <Button variant="ghost" onClick={() => setNewDept(null)}>
                {t('staff.form.cancel')}
              </Button>
              <p className="text-ink-3 m-0 basis-full text-[13px]">{t('prices.dept.newHint')}</p>
            </CardBody>
          </Card>
        )}

        {(tError || iError || actionError) && (
          <Flash key={actionError ?? 'load'} tone="error" onClose={() => setActionError(null)}>
            {actionError ?? (tError ?? iError)?.message}
          </Flash>
        )}
        {notice && (
          <Flash key={notice} onClose={() => setNotice(null)}>
            {notice}
          </Flash>
        )}

        {adjusting && (
          <AdjustPricesCard
            onClose={() => setAdjusting(false)}
            onDone={(n) => {
              setAdjusting(false)
              setNotice(t('prices.adjust.done', { count: n }))
            }}
          />
        )}

        {editing && (
          <TreatmentForm
            key={editing === 'new' ? `new-${copyFrom?.id ?? ''}-${presetDept ?? ''}` : editing.id}
            treatment={editing === 'new' ? null : editing}
            copyFrom={editing === 'new' ? copyFrom : null}
            insurers={activeInsurers}
            departments={departments}
            presetDepartment={editing === 'new' ? presetDept : null}
            onClose={() => {
              setEditing(null)
              setCopyFrom(null)
              setPresetDept(null)
            }}
          />
        )}

        {/* Search and filter */}
        <Card>
          {/* a wrapping row: the search and the category keep a readable width, the ticks and
              the view chooser go to the next line when the row is too narrow for them */}
          <CardBody className="flex-row flex-wrap items-end gap-3">
            <Field
              wrapperClassName="min-w-[min(240px,100%)] flex-[2_1_0%]"
              label={t('prices.search')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('prices.searchPh')}
            />
            <Select
              wrapperClassName="min-w-[min(200px,100%)] flex-[1_1_0%]"
              label={t('prices.form.group')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="">{t('prices.allGroups')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryName(c, i18n.language)}
                </option>
              ))}
            </Select>
            {/* the two ticks stay together */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <label className="flex min-h-9 items-center gap-2 text-[14px] font-medium">
                <input
                  type="checkbox"
                  className="accent-primary size-[18px] flex-none"
                  checked={showHidden}
                  onChange={(e) => setShowHidden(e.target.checked)}
                />
                {t('prices.showHidden')}
              </label>
              <label className="flex min-h-9 items-center gap-2 text-[14px] font-medium">
                <input
                  type="checkbox"
                  className="accent-primary size-[18px] flex-none"
                  checked={unpricedOnly}
                  onChange={(e) => setUnpricedOnly(e.target.checked)}
                />
                {t('prices.unpricedOnly', {
                  count: treatments.filter((x) => x.cashPrice == null).length,
                })}
              </label>
            </div>
            <Seg
              label={t('prices.dept.viewBy')}
              value={view}
              onChange={setView}
              options={[
                { value: 'dept', label: t('prices.dept.byDept') },
                { value: 'group', label: t('prices.dept.byType') },
              ]}
            />
          </CardBody>
        </Card>

        {visible.length === 0 && (
          <Card>
            <CardBody>
              <p className="text-ink-3 m-0 text-[13px]">
                <Search size={14} aria-hidden="true" className="mr-1 inline" />
                {t('prices.noMatch')}
              </p>
            </CardBody>
          </Card>
        )}

        {/* By department: every department with its services and prices, then those without one */}
        {view === 'dept' &&
          deptCards.map((c, n) => {
            const tint = DEPT_TINTS[n % DEPT_TINTS.length]!
            const prices = c.items
              .map((x) => x.cashPrice)
              .filter((v): v is number => v != null && v > 0)
            const billed = c.items.reduce(
              (acc, x) => ({
                count: acc.count + (billing[x.id]?.count ?? 0),
                amount: acc.amount + (billing[x.id]?.amount ?? 0),
              }),
              { count: 0, amount: 0 },
            )
            return (
              <Card key={c.id || 'none'} className="overflow-hidden">
                <div
                  className={cn(
                    'border-border flex flex-wrap items-center gap-3 border-b px-4 py-3',
                    DEPT_HEAD[tint],
                  )}
                >
                  <span
                    className={cn(
                      'inline-flex size-8 flex-none items-center justify-center rounded',
                      tintClass[tint],
                      'bg-card',
                    )}
                  >
                    {c.dept ? (
                      <Building2 size={18} aria-hidden="true" />
                    ) : (
                      <Layers size={18} aria-hidden="true" />
                    )}
                  </span>
                  <span className="min-w-[min(180px,100%)] flex-1">
                    <span className={cn('block text-[16px] font-semibold', DEPT_TEXT[tint])}>
                      {c.dept?.name ?? t('prices.dept.none')}
                    </span>
                    <span className="text-ink-2 block text-[14px]">
                      {c.dept
                        ? c.dept.description ||
                          t('prices.dept.servicesCount', { count: c.items.length })
                        : t('prices.dept.noneHint')}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <Chip className="bg-card">
                      {t('prices.dept.servicesCount', { count: c.items.length })}
                    </Chip>
                    {prices.length > 0 && (
                      <Chip className="bg-card">
                        {Math.min(...prices) === Math.max(...prices)
                          ? formatRwf(prices[0]!)
                          : `${formatRwf(Math.min(...prices))} – ${formatNumber(Math.max(...prices))}`}
                      </Chip>
                    )}
                    <Chip className="bg-card" title={t('prices.dept.billedTitle')}>
                      {t('prices.dept.month', { amount: formatRwf(billed.amount) })}
                    </Chip>
                  </span>
                  {/* at the right end of its line, also when it goes to a line of its own (0243) */}
                  <Button
                    size="sm"
                    variant="primary"
                    className="sm:ml-auto"
                    onClick={() => addTo(c.dept?.id ?? null)}
                  >
                    <Plus size={14} aria-hidden="true" />
                    {t('prices.dept.add')}
                  </Button>
                </div>
                {c.items.length === 0 ? (
                  <p className="text-ink-3 m-0 px-4 py-3 text-[13px]">{t('prices.dept.empty')}</p>
                ) : (
                  renderRows(c.items)
                )}
              </Card>
            )
          })}
        {view === 'dept' && departments.length === 0 && (
          <Card>
            <CardBody className="flex-row items-center gap-3">
              <Building2 size={18} aria-hidden="true" className="text-violet flex-none" />
              <p className="text-ink-2 m-0 text-[14px]">{t('prices.dept.noDepartments')}</p>
            </CardBody>
          </Card>
        )}

        {/* By type of treatment */}
        {view === 'group' &&
          shownCategories.map((c) => (
            <Card key={c.id}>
              <CardHeader icon={Tag} className={headerBand('mint')}>
                <span className="inline-flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  {categoryName(c, i18n.language)}
                  <Chip>{handlingLabel(c, t)}</Chip>
                </span>
                <span className="text-ink-3 text-xs">
                  {visible.filter((x) => x.categoryId === c.id).length}
                </span>
              </CardHeader>
              {renderRows(visible.filter((x) => x.categoryId === c.id))}
            </Card>
          ))}

        {/* Medicines and supplies with their price */}
        <MedicinesSection onNotice={setNotice} />

        {/* the published price lists, the insurers and the official medicine list: their own page */}
        <Card>
          <CardBody className="flex-row flex-wrap items-center gap-3">
            <Library size={18} aria-hidden="true" className="text-violet flex-none" />
            <p className="text-ink-2 m-0 min-w-[min(14rem,100%)] flex-1 text-[14px]">
              {t('prices.movedToLists')}
            </p>
            <Link
              to="/app/price-lists"
              className={buttonVariants({ variant: 'tint-violet', size: 'sm' })}
            >
              {t('prices.openLists')}
            </Link>
          </CardBody>
        </Card>
      </main>
    </StaffShell>
  )
}

function AdjustPricesCard({
  onClose,
  onDone,
}: {
  onClose: () => void
  onDone: (changed: number) => void
}) {
  const { t, i18n } = useTranslation()
  const actions = useCatalogueActions()
  const confirm = useConfirm()
  const { data: treatments = [] } = useTreatments()
  const { data: categories = [] } = useCategories()
  const [category, setCategory] = useState('')
  const [mode, setMode] = useState<'multiply' | 'percent' | 'amount'>('multiply')
  const [value, setValue] = useState('')
  const [round, setRound] = useState(100)
  const [error, setError] = useState<string | null>(null)

  const v = Number(value.replace(',', '.'))
  const valid =
    value.trim() !== '' &&
    Number.isFinite(v) &&
    (mode === 'multiply' ? v > 0 && v <= 10 : mode === 'percent' ? v > -100 && v <= 900 : true)
  const affected = treatments.filter(
    (x) =>
      (!category || x.categoryId === category) &&
      x.cashPrice != null &&
      x.cashPrice > 0 &&
      // a treatment following the Ministry's list keeps the list's price
      (x.listPrice == null || x.ownPrice != null),
  )
  // The price after the change, before rounding; then rounded to the nearest step.
  const changed = (p: number) =>
    Math.max(0, mode === 'multiply' ? p * v : mode === 'percent' ? (p * (100 + v)) / 100 : p + v)
  const apply = (p: number) => Math.max(0, Math.round(changed(p) / round) * round)
  const rows = affected.slice(0, 5)
  const unchanged = valid ? affected.filter((x) => apply(x.cashPrice!) === x.cashPrice) : []
  // The first treatment whose price the rounding moves: explained in words.
  const shown = rows.find((x) => apply(x.cashPrice!) !== Math.round(changed(x.cashPrice!)))
  const explain = (() => {
    if (!shown || round === 1) return null
    const exact = changed(shown.cashPrice!)
    const low = Math.floor(exact / round) * round
    const high = low + round
    const to = apply(shown.cashPrice!)
    return t('prices.adjust.explain', {
      exact: formatNumber(Math.round(exact * 10) / 10),
      low: formatNumber(low),
      high: formatNumber(high),
      dLow: formatNumber(Math.round((exact - low) * 10) / 10),
      dHigh: formatNumber(Math.round((high - exact) * 10) / 10),
      to: formatNumber(to),
      step: formatNumber(round),
    })
  })()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!valid) return setError(t('prices.adjust.invalid'))
    // The change in short form, e.g. "× 1.5", "+10 %", "−200 RWF".
    const sign = v < 0 ? '−' : '+'
    const change =
      mode === 'multiply'
        ? `× ${v}`
        : mode === 'percent'
          ? `${sign}${Math.abs(v)} %`
          : `${sign}${formatNumber(Math.abs(v))} RWF`
    const group = categories.find((c) => c.id === category)
    if (
      !(await confirm({
        title: group
          ? t('confirm.prices.adjustTitle', {
              count: affected.length,
              group: categoryName(group, i18n.language),
              change,
            })
          : t('confirm.prices.adjustAllTitle', { count: affected.length, change }),
        body: t('confirm.prices.adjustBody'),
        confirmLabel: t('confirm.prices.adjustYes'),
        tone: 'danger',
      }))
    )
      return
    try {
      const n = await actions.adjustPrices.mutateAsync({
        category: category || null,
        mode,
        value: v,
        round,
      })
      onDone(n)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  return (
    <Card className="border-primary">
      <CardHeader icon={SlidersHorizontal} className={headerBand('mint')}>
        {t('prices.adjust.title')}
      </CardHeader>
      <form onSubmit={(e) => void submit(e)}>
        <CardBody className="gap-3">
          <p className="text-ink-2 m-0 text-[14px]">{t('prices.adjust.lead')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 2xl:grid-cols-4">
            <Select
              label={t('prices.adjust.which')}
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">{t('prices.allGroups')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryName(c, i18n.language)}
                </option>
              ))}
            </Select>
            <Select
              label={t('prices.adjust.how')}
              value={mode}
              onChange={(e) => setMode(e.target.value as typeof mode)}
            >
              <option value="multiply">{t('prices.adjust.modes.multiply')}</option>
              <option value="percent">{t('prices.adjust.modes.percent')}</option>
              <option value="amount">{t('prices.adjust.modes.amount')}</option>
            </Select>
            <Field
              label={t(`prices.adjust.value.${mode}`)}
              inputMode="decimal"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={mode === 'multiply' ? '1.1' : mode === 'percent' ? '10' : '500'}
              required
            />
            <Select
              label={t('prices.adjust.round')}
              value={round}
              onChange={(e) => setRound(Number(e.target.value))}
            >
              {[1, 10, 50, 100, 500].map((r) => (
                <option key={r} value={r}>
                  {r === 1
                    ? t('prices.adjust.noRound')
                    : t('prices.adjust.nearest', { step: formatNumber(r) })}
                </option>
              ))}
            </Select>
          </div>
          {valid && rows.length > 0 && (
            <div className="border-border max-h-[55vh] overflow-auto overscroll-contain rounded-md border">
              <table className="w-full text-[14px] tabular-nums">
                <thead className="bg-surface text-ink-2 sticky top-0 z-1 text-left">
                  <tr>
                    <th className="px-3 py-2 font-semibold">{t('prices.adjust.cols.treatment')}</th>
                    <th className="px-3 py-2 text-right font-semibold">
                      {t('prices.adjust.cols.now')}
                    </th>
                    {round > 1 && (
                      <th className="px-3 py-2 text-right font-semibold">
                        {t('prices.adjust.cols.changed')}
                      </th>
                    )}
                    <th className="px-3 py-2 text-right font-semibold">
                      {round > 1
                        ? t('prices.adjust.cols.rounded', { step: formatNumber(round) })
                        : t('prices.adjust.cols.new')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((x) => {
                    const to = apply(x.cashPrice!)
                    return (
                      <tr key={x.id} className="border-border border-t">
                        <td className="px-3 py-1.5">{treatmentName(x, i18n.language)}</td>
                        <td className="text-ink-3 px-3 py-1.5 text-right">
                          {formatNumber(x.cashPrice!)}
                        </td>
                        {round > 1 && (
                          <td className="text-ink-2 px-3 py-1.5 text-right">
                            {formatNumber(Math.round(changed(x.cashPrice!) * 10) / 10)}
                          </td>
                        )}
                        <td
                          className={cn(
                            'px-3 py-1.5 text-right font-semibold',
                            to === x.cashPrice ? 'text-amber' : 'text-primary',
                          )}
                        >
                          {formatNumber(to)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              {affected.length > rows.length && (
                <p className="text-ink-3 m-0 px-3 py-1.5 text-xs">
                  {t('prices.adjust.more', { count: affected.length - rows.length })}
                </p>
              )}
            </div>
          )}
          {valid && explain && <p className="text-ink-2 m-0 text-[14px]">{explain}</p>}
          {valid && unchanged.length > 0 && (
            <p className="border-amber/30 bg-amber-bg text-amber m-0 rounded-md border px-3 py-2 text-[14px] font-medium">
              {t('prices.adjust.unchanged', { count: unchanged.length })}
            </p>
          )}
          {error && (
            <p role="alert" className={errorBox}>
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={actions.adjustPrices.isPending}>
              {t('prices.adjust.apply')}
            </Button>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('staff.form.cancel')}
            </Button>
          </div>
        </CardBody>
      </form>
    </Card>
  )
}

/* ---------------------------------------------------------------- treatment form */

function TreatmentForm({
  treatment,
  copyFrom,
  insurers,
  departments,
  presetDepartment,
  onClose,
}: {
  treatment: Treatment | null
  copyFrom: Treatment | null
  insurers: Insurer[]
  departments: Department[]
  /** "Add a service" from a department card places the new service there. */
  presetDepartment: string | null
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const actions = useCatalogueActions()
  const confirm = useConfirm()
  const base = treatment ?? copyFrom
  const [nameEn, setNameEn] = useState(
    treatment?.nameEn ?? (copyFrom ? t('prices.copyOf', { name: copyFrom.nameEn }) : ''),
  )
  const [nameKin, setNameKin] = useState(base?.nameKin ?? '')
  const [nameFr, setNameFr] = useState(base?.nameFr ?? '')
  // Other-language names follow the English one until the user edits them.
  const [kinTouched, setKinTouched] = useState(!!base?.nameKin)
  const [frTouched, setFrTouched] = useState(!!base?.nameFr)
  const [suggested, setSuggested] = useState(false)
  const { data: categories = [] } = useCategories()
  const [categoryId, setCategoryId] = useState<string>(
    base?.categoryId ?? categories.find((c) => c.baseGroup === 'consultation')?.id ?? '',
  )
  const chosenCategory =
    categories.find((c) => c.id === categoryId) ?? categories.find((c) => c.kind === 'treatment')
  const [category, setCategory] = useState<CategoryId | ''>(base?.bookingCategory ?? '')
  const [price, setPrice] = useState(base?.cashPrice != null ? String(base.cashPrice) : '')
  const [discountMode, setDiscountMode] = useState<AdjustMode>('pct')
  const [maxDiscount, setMaxDiscount] = useState(String(base?.maxDiscountPct ?? 0))
  const [allowManual, setAllowManual] = useState(base?.allowManualPrice ?? false)
  const [active, setActive] = useState(base?.active ?? true)
  const [depts, setDepts] = useState<string[]>(
    treatment?.departmentIds ??
      (presetDepartment ? [presetDepartment] : (copyFrom?.departmentIds ?? [])),
  )
  const toggleDept = (id: string) =>
    setDepts((d) => (d.includes(id) ? d.filter((x) => x !== id) : [...d, id]))
  // each insurer on it: its own price, and the clinic's exception on it (0139)
  const lines = useInsurerLines({
    serviceId: treatment?.id ?? null,
    insurers,
    startPrices: base?.payerPrices ?? {},
  })
  const listActions = usePriceListActions()
  const [error, setError] = useState<string | null>(null)

  const p = Number(price)
  const pct = allowanceAsPct(discountMode, maxDiscount, Number.isFinite(p) ? p : 0)

  const onEnglish = (v: string) => {
    setNameEn(v)
    const s = suggestNames(v)
    if (!kinTouched) setNameKin(s?.rw ?? '')
    if (!frTouched) setNameFr(s?.fr ?? '')
    setSuggested(!!s && (!kinTouched || !frTouched))
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!nameEn.trim()) return setError(t('prices.errors.name'))
    if (!Number.isFinite(p) || p < 0) return setError(t('prices.errors.price'))
    if (pct == null) return setError(t('prices.errors.discount'))
    if (
      !(await confirm({
        title: t(
          treatment ? 'confirm.prices.saveTreatmentTitle' : 'confirm.prices.addTreatmentTitle',
          { name: nameEn.trim(), price: formatRwf(Math.round(p)) },
        ),
        body: treatment ? t('confirm.prices.saveTreatmentBody') : undefined,
        confirmLabel: t('confirm.prices.saveYes'),
      }))
    )
      return
    try {
      await actions.saveTreatment.mutateAsync({
        id: treatment?.id,
        nameEn,
        nameKin,
        nameFr,
        group: chosenCategory ? groupOfCategory(chosenCategory) : 'other',
        categoryId: chosenCategory?.id,
        bookingCategory: category || null,
        cashPrice: Math.round(p),
        maxDiscountPct: pct,
        allowManualPrice: allowManual,
        active,
        payerPrices: Object.fromEntries(insurers.map((i) => [i.id, lines.priceOf(i.id)])),
        departmentIds: depts,
      })
      for (const c of lines.changes())
        if (c.cover)
          await listActions.saveException.mutateAsync({
            payerId: c.payerId,
            ...c.cover,
            bookId: null,
          })
      onClose()
    } catch (err) {
      setError(t('prices.errors.generic', { message: err instanceof Error ? err.message : '' }))
    }
  }

  return (
    <SidePanel
      open
      onClose={onClose}
      hue="mint"
      icon={treatment ? Pencil : Plus}
      title={
        treatment
          ? t('prices.form.editTitle', { name: treatment.nameEn })
          : presetDepartment
            ? t('prices.dept.addTo', {
                name: departments.find((d) => d.id === presetDepartment)?.name ?? '',
              })
            : t('prices.newTreatment')
      }
      subtitle={treatment ? treatment.code : undefined}
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('staff.form.cancel')}
          </Button>
          <Button
            type="submit"
            form={TREATMENT_FORM}
            variant="primary"
            disabled={actions.saveTreatment.isPending}
          >
            {actions.saveTreatment.isPending ? t('settings.saving') : t('prices.form.save')}
          </Button>
        </>
      }
    >
      <form id={TREATMENT_FORM} onSubmit={(e) => void submit(e)}>
        <CardBody className="gap-3 p-0">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field
              label={t('prices.form.nameEn')}
              value={nameEn}
              onChange={(e) => onEnglish(e.target.value)}
              placeholder={t('prices.form.namePh')}
              required
            />
            <Field
              label={t('prices.form.nameKin')}
              value={nameKin}
              onChange={(e) => {
                setNameKin(e.target.value)
                setKinTouched(true)
              }}
            />
            <Field
              label={t('prices.form.nameFr')}
              value={nameFr}
              onChange={(e) => {
                setNameFr(e.target.value)
                setFrTouched(true)
              }}
            />
          </div>
          {suggested && (
            <p className="text-ink-3 m-0 -mt-1 inline-flex items-center gap-1 text-xs">
              <Sparkles size={12} aria-hidden="true" />
              {t('prices.form.suggested')}
            </p>
          )}
          <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
            <legend className="text-ink-2 mb-1 text-[14px] font-semibold">
              {t('prices.dept.fieldMany')}
            </legend>
            {departments.length === 0 ? (
              <p className="text-ink-3 m-0 text-xs">{t('prices.dept.noDepartments')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {departments.map((d) => {
                  const on = depts.includes(d.id)
                  return (
                    <button
                      key={d.id}
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      onClick={() => toggleDept(d.id)}
                      className={cn(
                        'inline-flex min-h-8 items-center gap-1.5 rounded-md border px-3 text-[14px] font-medium',
                        on
                          ? 'border-primary bg-primary text-on-primary'
                          : 'border-border bg-card text-ink-2 hover:bg-hover',
                      )}
                    >
                      {on ? (
                        <Check size={14} aria-hidden="true" />
                      ) : (
                        <Building2 size={14} aria-hidden="true" />
                      )}
                      {d.name}
                    </button>
                  )
                })}
              </div>
            )}
            <p className="text-ink-3 m-0 text-xs">{t('prices.dept.fieldHint')}</p>
          </fieldset>
          {/* inside the side panel: two per row, so a category name is read whole */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label={t('prices.form.group')}
              value={chosenCategory?.id ?? ''}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              {categories
                .filter((c) => c.kind !== 'bed' || c.id === base?.categoryId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {categoryName(c, i18n.language)}
                    {c.orderStation || c.kind === 'bed' ? ` · ${handlingLabel(c, t)}` : ''}
                  </option>
                ))}
            </Select>
            <Select
              label={t('prices.form.category')}
              value={category}
              onChange={(e) => setCategory(e.target.value as CategoryId | '')}
            >
              <option value="">{t('prices.form.categoryNone')}</option>
              {CATEGORY_IDS.map((c) => (
                <option key={c} value={c}>
                  {t(`categories.${c}`)}
                </option>
              ))}
            </Select>
            <Field
              label={t('prices.form.cashPrice')}
              inputMode="numeric"
              value={price}
              onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ''))}
              placeholder={treatment?.listPrice != null ? String(treatment.listPrice) : '8000'}
              required
            />
            <AdjustField
              label={t('prices.form.maxDiscount')}
              mode={discountMode}
              modes={['pct', 'rwf', 'x']}
              value={maxDiscount}
              onMode={setDiscountMode}
              onChange={setMaxDiscount}
              invalid={pct == null}
              hint={
                pct == null
                  ? t('prices.errors.discount')
                  : pct > 0 && p > 0
                    ? t('prices.form.maxDiscountIs', {
                        pct,
                        amount: formatRwf(Math.round((p * pct) / 100)),
                      })
                    : t('prices.form.maxDiscountNone')
              }
            />
          </div>
          {treatment?.listPrice != null && (
            <p className="border-navy/20 bg-blue-bg/60 text-ink-2 m-0 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 text-[13px]">
              <span className="min-w-0 flex-1">
                {t('prices.listPrice.line', {
                  price: formatRwf(treatment.listPrice),
                  list: treatment.listName ?? '',
                })}{' '}
                {String(treatment.listPrice) === price
                  ? t('prices.listPrice.followsNow')
                  : t('prices.listPrice.ownNow')}
              </span>
              {String(treatment.listPrice) !== price && (
                <Button
                  type="button"
                  size="sm"
                  variant="tint-blue"
                  onClick={() => setPrice(String(treatment.listPrice))}
                >
                  {t('prices.listPrice.use')}
                </Button>
              )}
            </p>
          )}
          {insurers.length > 0 && (
            <InsurerLinesFields lines={lines} insurers={insurers} isNew={!treatment} />
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="border-border flex items-start gap-3 rounded-md border p-3">
              <input
                type="checkbox"
                className="accent-primary mt-0.5 size-[18px] flex-none"
                checked={allowManual}
                onChange={(e) => setAllowManual(e.target.checked)}
              />
              <span>
                <span className="block text-[14px] font-semibold">
                  {t('prices.form.allowManual')}
                </span>
                <span className="text-ink-3 block text-xs">{t('prices.form.allowManualHint')}</span>
              </span>
            </label>
            <label className="border-border flex items-start gap-3 rounded-md border p-3">
              <input
                type="checkbox"
                className="accent-primary mt-0.5 size-[18px] flex-none"
                checked={active}
                onChange={(e) => setActive(e.target.checked)}
              />
              <span>
                <span className="block text-[14px] font-semibold">{t('prices.form.active')}</span>
                <span className="text-ink-3 block text-xs">{t('prices.form.activeHint')}</span>
              </span>
            </label>
          </div>
          {error && (
            <p role="alert" className={errorBox}>
              {error}
            </p>
          )}
        </CardBody>
      </form>
    </SidePanel>
  )
}

/* ---------------------------------------------------------------- insurer form */
