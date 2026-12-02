import { useEffect, useRef, useState } from 'react'
import { CloudDownload, DatabaseZap, ListTree, RefreshCw, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatDate, formatNumber } from '@mmc/shared'
import { tileClass, type Hue } from '@/components/dash/kit-style'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Working } from '@/components/ui/busy'
import { Card, CardBody, CardHeader } from '@/components/ui/card'
import { useIcd11Status, useIcd11Sync } from '@/lib/api/icd11'
import { clock, useElapsed } from '@/lib/elapsed'
import { cn } from '@/lib/utils'
import { Icd11ListPanel } from './icd11-list-panel'

const when = (iso: string | null) => (iso ? formatDate(new Date(iso)) : '')
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
/** Steps asked in a row before the page stops by itself (a whole list is some 150 steps). */
const MAX_STEPS = 600

/**
 * 0222 · Price lists & insurers › Diagnosis codes: ICD-11 kept at the clinic. Every code found
 * at WHO is kept, and the whole WHO list can be: the card says how many codes are kept, which
 * WHO version the whole list is of, and WHO's latest version when it was last asked. The button
 * asks WHO now and, when the clinic's copy is not of the latest version, fetches the list in
 * steps (the page asks one step after the other; stopped, it goes on later where it was). Where
 * the database can schedule, the same is done by itself and the card says so.
 */
export function Icd11KeptCard({ onNotice }: { onNotice: (text: string) => void }) {
  const { t } = useTranslation()
  const { data: status, error: statusError } = useIcd11Status()
  const step = useIcd11Sync()
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState(false)
  /** WHO did not answer a step: which try is running, and what it said. */
  const [retry, setRetry] = useState<{ n: number; message: string } | null>(null)
  const [stopping, setStopping] = useState(false)
  const elapsed = useElapsed(running)
  const stop = useRef(false)
  useEffect(
    () => () => {
      stop.current = true
    },
    [],
  )
  // a database that keeps no ICD-11 yet (before its update): nothing to show
  if (!status) {
    return statusError ? (
      <p role="alert" className="text-red m-0 text-[14px]">
        {statusError.message}
      </p>
    ) : null
  }

  const run = async () => {
    stop.current = false
    setError(null)
    setRetry(null)
    setStopping(false)
    setRunning(true)
    let fails = 0
    try {
      for (let i = 0; i < MAX_STEPS && !stop.current; i++) {
        const r = await step()
        if (!r.configured) {
          setError(t('dxCode.icd11NotConnected'))
          return
        }
        if (r.error) {
          // WHO busy or the line cut: twice more after a breath, then told
          if (++fails >= 3) {
            setError(t('dxCode.kept.error', { message: r.error }))
            return
          }
          setRetry({ n: fails + 1, message: r.error })
          await wait(4000)
          continue
        }
        fails = 0
        setRetry(null)
        if (r.upToDate) {
          onNotice(t('dxCode.kept.already', { release: r.release ?? '' }))
          return
        }
        if (r.complete) {
          onNotice(t('dxCode.kept.done', { release: r.release ?? '' }))
          return
        }
      }
    } finally {
      setRunning(false)
      setRetry(null)
      setStopping(false)
    }
  }

  const fetching = status.syncRelease
  const newer = !!status.release && !!status.latest && status.release !== status.latest
  const tiles: { label: string; value: string; sub: string; hue: Hue; busy?: boolean }[] = [
    {
      label: t('dxCode.kept.codes'),
      value: formatNumber(status.kept),
      sub: t('dxCode.kept.searches', { count: status.searches, n: formatNumber(status.searches) }),
      hue: 'teal',
    },
    {
      label: t('dxCode.kept.whole'),
      value:
        running && !status.release
          ? t('dxCode.kept.wholeFetching')
          : (status.release ?? t('dxCode.kept.wholeNone')),
      sub: status.release
        ? t('dxCode.kept.wholeOn', {
            n: formatNumber(status.whole),
            date: when(status.completeAt),
          })
        : t('dxCode.kept.wholeNoneSub'),
      hue: status.release ? 'mint' : 'amber',
      busy: running,
    },
    {
      label: t('dxCode.kept.latest'),
      value:
        status.latest ?? (running ? t('dxCode.kept.latestAsking') : t('dxCode.kept.latestNone')),
      sub: status.checkedAt ? t('dxCode.kept.checkedOn', { date: when(status.checkedAt) }) : '',
      hue: 'violet',
      busy: running && !status.latest,
    },
  ]

  return (
    <Card className="overflow-hidden">
      <CardHeader icon={DatabaseZap} hue="navy">
        <span className="min-w-0 flex-1">{t('dxCode.kept.title')}</span>
        {status.release && !newer && !fetching && (
          <Badge tone="green">{t('dxCode.kept.upToDateBadge')}</Badge>
        )}
        {newer && !fetching && <Badge tone="yellow">{t('dxCode.kept.newerBadge')}</Badge>}
      </CardHeader>
      <CardBody className="flex flex-col gap-3">
        <p className="text-ink-2 m-0 text-[14px]">{t('dxCode.kept.lead')}</p>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2">
          {tiles.map((x) => (
            <div
              key={x.label}
              className={cn(
                'rounded-lg2 flex min-w-0 flex-col border p-3',
                tileClass[x.hue],
                x.busy && 'busy-sheen',
              )}
            >
              <span className="text-ink-2 text-[13px]">{x.label}</span>
              <span className="text-ink text-[22px] leading-tight font-semibold break-words tabular-nums">
                {x.value}
              </span>
              {x.sub && <span className="text-ink-3 text-[13px] break-words">{x.sub}</span>}
            </div>
          ))}
        </div>
        {running ? (
          // 0229 · the fetch shows itself: in colour and in motion, with what is read so far
          <Working
            hue={retry ? 'amber' : 'blue'}
            title={
              stopping
                ? t('dxCode.kept.stopping')
                : fetching
                  ? t('dxCode.kept.fetchingTitle', { release: fetching })
                  : t('dxCode.kept.asking')
            }
            detail={
              retry
                ? t('dxCode.kept.retrying', { n: retry.n, message: retry.message })
                : fetching
                  ? t('dxCode.kept.fetchingCount', {
                      read: formatNumber(status.read),
                      pending: formatNumber(status.pending),
                    })
                  : t('dxCode.kept.askingSub')
            }
            aside={clock(elapsed)}
          >
            <span className="text-ink-3 text-[13px]">{t('dxCode.kept.running')}</span>
          </Working>
        ) : fetching ? (
          <p className="border-navy/20 bg-blue-bg/60 text-ink m-0 rounded-md border px-3 py-2 text-[14px] font-medium">
            {t('dxCode.kept.partly', {
              release: fetching,
              read: formatNumber(status.read),
              pending: formatNumber(status.pending),
            })}
          </p>
        ) : newer ? (
          <p className="bg-amber-bg text-amber border-amber/30 m-0 rounded-md border px-3 py-2 text-[14px] font-medium">
            {t('dxCode.kept.newer', { latest: status.latest, release: status.release })}
          </p>
        ) : status.release ? (
          <p className="text-ink-2 m-0 text-[14px]">{t('dxCode.kept.upToDate')}</p>
        ) : (
          <p className="text-ink-2 m-0 text-[14px]">{t('dxCode.kept.notWhole')}</p>
        )}
        {(error || (!running && status.error)) && (
          <p
            role="alert"
            className="border-red/30 bg-red-bg text-red m-0 rounded-md border px-3 py-2 text-[14px] font-medium"
          >
            {error ?? t('dxCode.kept.error', { message: status.error })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {/* 0231 · what is kept, line by line */}
          {status.kept > 0 && (
            <Button type="button" variant="tint-grey" onClick={() => setViewing(true)}>
              <ListTree size={16} aria-hidden="true" />
              {t('listView.open')}
            </Button>
          )}
          {running ? (
            <Button
              type="button"
              variant="tint-grey"
              disabled={stopping}
              onClick={() => {
                stop.current = true
                setStopping(true)
              }}
            >
              <Square size={15} aria-hidden="true" />
              {t('dxCode.kept.stop')}
            </Button>
          ) : (
            <Button type="button" variant="tint-blue" onClick={() => void run()}>
              {status.release && !newer && !fetching ? (
                <RefreshCw size={16} aria-hidden="true" />
              ) : (
                <CloudDownload size={16} aria-hidden="true" />
              )}
              {fetching
                ? t('dxCode.kept.goOn')
                : newer
                  ? t('dxCode.kept.fetchNew', { latest: status.latest })
                  : status.release
                    ? t('dxCode.kept.check')
                    : t('dxCode.kept.fetch')}
            </Button>
          )}
        </div>
        <p className="text-ink-3 m-0 text-[13px]">
          {status.scheduled ? t('dxCode.kept.scheduled') : t('dxCode.kept.notScheduled')}
        </p>
      </CardBody>
      {viewing && <Icd11ListPanel onClose={() => setViewing(false)} />}
    </Card>
  )
}
