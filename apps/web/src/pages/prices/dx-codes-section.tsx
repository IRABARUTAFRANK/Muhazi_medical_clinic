import { useMemo, useRef, useState } from 'react'
import {
  BookCheck,
  Download,
  FileSpreadsheet,
  History,
  ListTree,
  Stethoscope,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatNumber } from '@mmc/shared'
import { tileClass, type Hue } from '@/components/dash/kit-style'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardBody, CardHeader, Row } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { ShownList } from '@/components/ui/list-tools'
import { ListContents } from '@/components/ui/list-contents'
import { useDxCodeListActions, useDxCodeListContent, useDxCodeLists } from '@/lib/api/dx-code-list'
import { useConfirm } from '@/lib/confirm'
import { DOCUMENT_ACCEPT } from '@/lib/document-grids'
import { icd10ChapterOf, useIcd10 } from '@/lib/dx-code'
import {
  dxCodesCsv,
  DxCodeFileError,
  readDxCodeFile,
  type ParsedDxCodeFile,
} from '@/lib/dx-code-file'
import { cn } from '@/lib/utils'

const errorBox =
  'border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[14px] font-medium'
const when = (iso: string | null) => (iso ? formatDate(new Date(iso)) : '')
/** Words compared without their capitals or spacing ("TYPHOID FEVER" = "Typhoid  fever"). */
const fold = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * 0220 · Price lists & insurers › Diagnosis codes: the ICD-10 list the doctors choose a code
 * from, uploaded like the medicine lists. The list in use (the one that came with the app, or
 * the last upload) can be downloaded, changed in Excel and uploaded again; choosing a file shows
 * what it changes (new codes, words that change, codes that leave, rows left out) before "Use
 * this list" makes it the list of every doctor. The manager can go back to the app's own list.
 */
export function DxCodesSection({ onNotice }: { onNotice: (text: string) => void }) {
  const { t } = useTranslation()
  const confirm = useConfirm()
  const { data: lists = [], error: listError } = useDxCodeLists()
  const { data: inUse } = useIcd10(true)
  const actions = useDxCodeListActions()
  const fileInput = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedDxCodeFile | null>(null)
  const [reading, setReading] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const current = lists.find((l) => l.status === 'current') ?? null
  // 0226: what is inside a list, line by line: the one in use ('use'), or an earlier upload (its id)
  const [viewing, setViewing] = useState<string | null>(null)
  const earlier = useDxCodeListContent(viewing && viewing !== 'use' ? viewing : null)
  const past = lists.filter((l) => l.status === 'past')
  const entries = inUse?.entries

  // what the file changes, against the list in use
  const diff = useMemo(() => {
    if (!parsed || !entries) return null
    const old = new Map(entries.map((e) => [e.code, e.text]))
    const kept = new Set(parsed.rows.map((r) => r.code))
    const changed: { code: string; old: string; text: string }[] = []
    let added = 0
    let same = 0
    for (const r of parsed.rows) {
      const o = old.get(r.code)
      if (o === undefined) added++
      else if (fold(o) !== fold(r.text)) changed.push({ code: r.code, old: o, text: r.text })
      else same++
    }
    const removed = entries.filter((e) => !kept.has(e.code))
    return { added, same, changed, removed }
  }, [parsed, entries])

  const removeFile = () => {
    setError(null)
    setFileError(null)
    setParsed(null)
    setFileName('')
    setName('')
    if (fileInput.current) fileInput.current.value = ''
  }

  const choose = async (file: File | null) => {
    setError(null)
    setFileError(null)
    setParsed(null)
    setFileName(file?.name ?? '')
    if (!file) return
    setReading(true)
    try {
      const p = await readDxCodeFile(file)
      setParsed(p)
      setName((p.title ?? file.name.replace(/\.[a-z0-9]+$/i, '')).slice(0, 120))
    } catch (e) {
      const problem = e instanceof DxCodeFileError ? e.problem : 'unreadable'
      setFileError(
        problem === 'noCodes' ? t('dxCode.list.noCodes') : t(`prices.refList.fileErr.${problem}`),
      )
    } finally {
      setReading(false)
    }
  }

  const use = async () => {
    if (!parsed || !diff) return
    setError(null)
    const listName = name.replace(/\s+/g, ' ').trim()
    if (!listName) {
      setError(t('dxCode.list.needName'))
      return
    }
    if (
      !(await confirm({
        title: t('dxCode.list.confirmTitle', { name: listName }),
        body: [
          t('dxCode.list.confirmBody', {
            count: parsed.rows.length,
            n: formatNumber(parsed.rows.length),
          }),
          diff.removed.length > 0
            ? t('dxCode.list.confirmRemoved', {
                count: diff.removed.length,
                n: formatNumber(diff.removed.length),
              })
            : '',
        ]
          .filter(Boolean)
          .join(' '),
        confirmLabel: t('prices.refList.confirmYes'),
      }))
    )
      return
    try {
      // a code whose file names no chapter sits under the usual chapter of ICD-10
      const usual = await icd10ChapterOf()
      const chapters: string[] = []
      const at = new Map<string, number>()
      const codes = parsed.rows.map((r): [string, string, number | null] => {
        const ch = r.chapter ?? usual(r.code)
        if (!ch) return [r.code, r.text, null]
        let i = at.get(ch)
        if (i === undefined) {
          i = chapters.length
          chapters.push(ch)
          at.set(ch, i)
        }
        return [r.code, r.text, i]
      })
      await actions.use.mutateAsync({ name: listName, chapters, codes })
      onNotice(
        t('dxCode.list.done', {
          name: listName,
          count: codes.length,
          n: formatNumber(codes.length),
        }),
      )
      removeFile()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const restore = async () => {
    if (!current) return
    if (
      !(await confirm({
        title: t('dxCode.list.restoreTitle'),
        body: t('dxCode.list.restoreBody', { name: current.name }),
        confirmLabel: t('dxCode.list.restoreYes'),
      }))
    )
      return
    setError(null)
    try {
      await actions.restore.mutateAsync()
      onNotice(t('dxCode.list.restored'))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const download = () => {
    if (!entries) return
    const csv = dxCodesCsv(entries, [
      t('dxCode.list.csvCode'),
      t('dxCode.list.csvText'),
      t('dxCode.list.csvChapter'),
    ])
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'icd10-list.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  const tiles: { label: string; value: number; hue: Hue }[] = diff
    ? [
        { label: t('dxCode.list.tile.new'), value: diff.added, hue: 'mint' },
        { label: t('dxCode.list.tile.changed'), value: diff.changed.length, hue: 'amber' },
        { label: t('dxCode.list.tile.removed'), value: diff.removed.length, hue: 'coral' },
        { label: t('dxCode.list.tile.same'), value: diff.same, hue: 'teal' },
        {
          label: t('prices.refList.tile.errors'),
          value: parsed?.leftOut.length ?? 0,
          hue: 'violet',
        },
      ]
    : []

  return (
    <Card className="overflow-hidden">
      <CardHeader icon={Stethoscope} hue="navy">
        <span className="min-w-0 flex-1">{t('dxCode.list.title')}</span>
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        <p className="text-ink-2 m-0 text-[14px]">{t('dxCode.list.lead')}</p>
        {listError && (
          <p role="alert" className={errorBox}>
            {listError.message}
          </p>
        )}
        <div className="border-navy/20 bg-blue-bg/50 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2.5">
          <span className="min-w-[min(200px,100%)] flex-1">
            <span className="text-ink block text-[16px] font-semibold break-words">
              {inUse ? (inUse.name ?? t('dxCode.builtinName')) : t('dxCode.loading')}
            </span>
            <span className="text-ink-3 block text-[13px]">
              {[
                entries
                  ? t('dxCode.list.rows', {
                      count: entries.length,
                      n: formatNumber(entries.length),
                    })
                  : '',
                inUse && !inUse.name
                  ? t('prices.refList.loaded')
                  : current?.uploadedAt
                    ? current.uploadedBy
                      ? t('prices.refList.uploadedBy', {
                          name: current.uploadedBy,
                          date: when(current.uploadedAt),
                        })
                      : t('prices.refList.uploadedOn', { date: when(current.uploadedAt) })
                    : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <Badge tone="green">{t('prices.refList.inUse')}</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={!entries}
            onClick={() => setViewing('use')}
          >
            <ListTree size={16} aria-hidden="true" />
            {t('listView.open')}
          </Button>
          <Button type="button" variant="tint-blue" disabled={!entries} onClick={download}>
            <Download size={16} aria-hidden="true" />
            {t('dxCode.list.download')}
          </Button>
          {current && (
            <Button
              type="button"
              variant="tint-grey"
              disabled={actions.restore.isPending}
              onClick={() => void restore()}
            >
              <Undo2 size={16} aria-hidden="true" />
              {t('dxCode.list.restore')}
            </Button>
          )}
        </div>
        <p className="text-ink-3 m-0 text-[13px]">{t('dxCode.list.downloadHint')}</p>
        {past.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-ink-2 inline-flex items-center gap-1.5 text-[13px] font-semibold">
              <History size={14} aria-hidden="true" />
              {t('prices.refList.past')}
            </span>
            <ShownList items={past} step={3} footerClassName="pt-1">
              {(rows) =>
                rows.map((l) => (
                  <Row key={l.id} className="flex-wrap gap-x-3 gap-y-1 px-0 py-1.5">
                    <span className="min-w-[min(200px,100%)] flex-1">
                      <span className="text-ink block text-[14px] font-semibold break-words">
                        {l.name}
                      </span>
                      <span className="text-ink-3 block text-[13px]">
                        {[
                          t('dxCode.list.rows', { count: l.rows, n: formatNumber(l.rows) }),
                          l.uploadedBy
                            ? t('prices.refList.uploadedBy', {
                                name: l.uploadedBy,
                                date: when(l.uploadedAt),
                              })
                            : t('prices.refList.uploadedOn', { date: when(l.uploadedAt) }),
                        ].join(' · ')}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="tint-grey"
                      onClick={() => setViewing(l.id)}
                    >
                      <ListTree size={14} aria-hidden="true" />
                      {t('listView.openShort')}
                    </Button>
                  </Row>
                ))
              }
            </ShownList>
          </div>
        )}
      </CardBody>
      {viewing && (
        <ListContents
          open
          onClose={() => setViewing(null)}
          title={
            viewing === 'use'
              ? (inUse?.name ?? t('dxCode.builtinName'))
              : (lists.find((l) => l.id === viewing)?.name ?? '')
          }
          subtitle={t(viewing === 'use' ? 'listView.inUse' : 'listView.earlier')}
          loading={viewing !== 'use' && earlier.isLoading}
          rows={viewing === 'use' ? (entries ?? []) : (earlier.data ?? [])}
          keyOf={(r) => r.code}
          hayOf={(r) => `${r.code} ${r.text}`}
          groupOf={(r) => r.chapter}
          groupLabel={t('dxCode.list.csvChapter')}
          columns={[
            {
              label: t('dxCode.list.csvCode'),
              cell: (r) => (
                <span className="font-mono font-semibold whitespace-nowrap">{r.code}</span>
              ),
            },
            { label: t('dxCode.list.csvText'), cell: (r) => r.text },
            {
              label: t('dxCode.list.csvChapter'),
              cell: (r) => <span className="text-ink-3">{r.chapter}</span>,
              className: 'max-[640px]:hidden',
            },
          ]}
        />
      )}

      <div className="border-border bg-surface/60 flex flex-col gap-3 border-t px-4 py-3">
        <span className="text-navy-ink inline-flex items-center gap-2 text-[15px] font-semibold">
          <Upload size={16} aria-hidden="true" />
          {t('prices.refList.upload')}
        </span>
        <div className="flex flex-col gap-1">
          <span className="text-ink-2 text-[13px] font-medium">{t('prices.refList.file')}</span>
          <div className="flex items-stretch gap-2">
            <label
              className={cn(
                'border-border bg-card hover:border-navy/40 flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-md border border-dashed px-3 py-2.5',
                reading && 'pointer-events-none opacity-60',
              )}
            >
              <input
                ref={fileInput}
                type="file"
                accept={DOCUMENT_ACCEPT}
                className="sr-only"
                onChange={(e) => void choose(e.target.files?.[0] ?? null)}
              />
              <span className="bg-blue-bg text-navy-ink grid size-10 flex-none place-items-center rounded-md">
                <FileSpreadsheet size={20} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="text-ink block text-[14px] font-semibold break-words">
                  {reading ? t('prices.refList.reading') : fileName || t('prices.refList.choose')}
                </span>
                <span className="text-ink-3 block text-[13px]">
                  {fileName ? t('dxCode.list.fileChange') : t('dxCode.list.fileHint')}
                </span>
              </span>
            </label>
            {fileName && !reading && (
              <Button
                type="button"
                variant="tint-grey"
                className="h-auto self-stretch"
                onClick={removeFile}
                title={t('prices.refList.removeFile')}
              >
                <X size={16} aria-hidden="true" />
                <span className="max-[480px]:sr-only">{t('prices.refList.removeFile')}</span>
              </Button>
            )}
          </div>
        </div>
        {fileError && (
          <p role="alert" className={errorBox}>
            {fileError}
          </p>
        )}
        {parsed && (
          <>
            <p className="border-navy/20 bg-blue-bg/60 text-ink m-0 rounded-md border px-3 py-2 text-[13px] font-semibold">
              {t('dxCode.list.read', {
                count: parsed.rows.length,
                n: formatNumber(parsed.rows.length),
                sheet: parsed.sheet ?? fileName,
              })}
            </p>
            {diff && (
              <div className="grid grid-cols-[repeat(auto-fit,minmax(140px,1fr))] gap-2">
                {tiles.map((x) => (
                  <div
                    key={x.label}
                    className={cn('rounded-lg2 flex min-w-0 flex-col border p-3', tileClass[x.hue])}
                  >
                    <span className="text-ink-2 text-[13px]">{x.label}</span>
                    <span className="text-ink text-[26px] leading-tight font-semibold tabular-nums">
                      {formatNumber(x.value)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {diff && diff.changed.length > 0 && (
              <section className="flex min-w-0 flex-col gap-1">
                <h3 className="text-ink m-0 text-[15px] font-semibold">
                  {t('dxCode.list.changedTitle')}
                </h3>
                <ShownList items={diff.changed} step={8} footerClassName="pt-1">
                  {(rows) =>
                    rows.map((c) => (
                      <Row key={c.code} className="flex-wrap gap-x-2 gap-y-0.5 px-0 py-1.5">
                        <span className="text-primary w-16 flex-none text-[14px] font-semibold tabular-nums">
                          {c.code}
                        </span>
                        <span className="min-w-[min(220px,100%)] flex-1 text-[14px]">
                          <span className="text-ink block break-words">{c.text}</span>
                          <span className="text-ink-3 block text-[13px] break-words line-through">
                            {c.old}
                          </span>
                        </span>
                      </Row>
                    ))
                  }
                </ShownList>
              </section>
            )}
            {diff && diff.removed.length > 0 && (
              <section className="flex min-w-0 flex-col gap-1">
                <h3 className="text-ink m-0 text-[15px] font-semibold">
                  {t('dxCode.list.removedTitle')}
                </h3>
                <p className="text-ink-3 m-0 text-[13px]">{t('dxCode.list.removedHint')}</p>
                <ShownList items={diff.removed} step={8} footerClassName="pt-1">
                  {(rows) =>
                    rows.map((r) => (
                      <Row key={r.code} className="gap-x-2 px-0 py-1.5">
                        <span className="text-primary w-16 flex-none text-[14px] font-semibold tabular-nums">
                          {r.code}
                        </span>
                        <span className="text-ink min-w-0 flex-1 text-[14px] break-words">
                          {r.text}
                        </span>
                      </Row>
                    ))
                  }
                </ShownList>
              </section>
            )}
            {parsed.leftOut.length > 0 && (
              <section className="flex min-w-0 flex-col gap-1">
                <h3 className="text-ink m-0 text-[15px] font-semibold">
                  {t('prices.refList.errorsTitle')}
                </h3>
                <p className="text-ink-3 m-0 text-[13px]">{t('prices.refList.errorsHint')}</p>
                <ShownList items={parsed.leftOut} step={8} footerClassName="pt-1">
                  {(rows) =>
                    rows.map((r, i) => (
                      <Row key={`${r.row}-${i}`} className="flex-wrap gap-x-2 gap-y-1 px-0 py-1.5">
                        <Badge tone="red">{t('prices.refList.rowN', { n: r.row })}</Badge>
                        <span className="text-ink text-[14px]">
                          {t(`dxCode.list.reason.${r.reason}`)}
                        </span>
                        <span className="text-ink-3 min-w-0 text-[13px] break-words">
                          “{r.value.slice(0, 60)}”
                        </span>
                      </Row>
                    ))
                  }
                </ShownList>
              </section>
            )}
            <Field
              label={t('prices.refList.name')}
              value={name}
              maxLength={120}
              placeholder={t('dxCode.list.namePh')}
              onChange={(e) => setName(e.target.value)}
            />
          </>
        )}
        {error && (
          <p role="alert" className={errorBox}>
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="primary"
            disabled={!parsed || !diff || reading || actions.use.isPending}
            onClick={() => void use()}
          >
            <BookCheck size={16} aria-hidden="true" />
            {t('dxCode.list.use')}
          </Button>
          <span className="text-ink-3 min-w-0 text-[13px]">{t('dxCode.list.useNote')}</span>
        </div>
        <p className="text-ink-3 border-border m-0 border-t pt-3 text-[13px]">
          {t('dxCode.list.icd11Note')}
        </p>
      </div>
    </Card>
  )
}
