import type { CSSProperties } from 'react'
import { Check, CircleDot, Clock } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { formatRwf, formatTime } from '@mmc/shared'
import { useVisitJourney, type Journey } from '@/lib/api/journey'
import { useNow } from '@/lib/hooks'
import { cn } from '@/lib/utils'
import './visit-motion.css'

type State = 'done' | 'now' | 'next'

interface Stop {
  key: string
  state: State
  title: string
  detail: string
}

const at = (iso: string | null | undefined) => (iso ? formatTime(new Date(iso)) : '')

/**
 * The visit's track: one line in the order things happened, e.g. started → vitals → consultation
 * → laboratory → consultation → treatment finished → pharmacy → paid → left. Done stops in time
 * order, then where the patient is now (highlighted), then what is still to come. Each stop says
 * who and when. Reception follows a patient it has sent on here; every desk sees the same line.
 */
export function VisitTrack({
  encounterId,
  className,
}: {
  encounterId: string
  className?: string
}) {
  const { t } = useTranslation()
  const now = useNow(30_000)
  const { data: j } = useVisitJourney(encounterId)
  if (!j) return null
  const stops = trackOf(j, now, t)
  return (
    <nav aria-label={t('track.title')} className={cn('min-w-0', className)}>
      {/* a grid (0243): every stop the same width, each row starting at the same edge; two per
          row on a phone (one on the smallest), as many as fit on a wider screen */}
      <ol className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] gap-y-2 p-0 sm:grid-cols-[repeat(auto-fill,minmax(11.5rem,1fr))]">
        {stops.map((s, i) => (
          <li
            key={s.key}
            className="anim-enter flex min-w-0 items-stretch"
            style={{ '--i': i } as CSSProperties}
            aria-current={s.state === 'now' ? 'step' : undefined}
          >
            <span
              className={cn(
                'flex min-w-0 flex-1 items-start gap-2 rounded-md border px-2.5 py-1.5 transition-colors duration-120',
                s.state === 'done' && 'border-green/30 bg-green-bg',
                s.state === 'now' && 'border-primary bg-primary-tint',
                s.state === 'next' && 'border-border bg-card border-dashed',
              )}
            >
              <span
                className={cn(
                  'mt-0.5 inline-flex size-5 flex-none items-center justify-center rounded-full',
                  s.state === 'done' && 'bg-green-dot text-white',
                  s.state === 'now' && 'bg-primary anim-pulse-dot text-on-primary',
                  s.state === 'next' && 'bg-hover text-ink-3',
                )}
              >
                {s.state === 'done' ? (
                  <Check size={12} strokeWidth={3} aria-hidden="true" />
                ) : s.state === 'now' ? (
                  <CircleDot size={12} aria-hidden="true" />
                ) : (
                  <Clock size={11} aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0">
                <span
                  className={cn(
                    'block text-[14px] leading-snug font-semibold [overflow-wrap:anywhere]',
                    s.state === 'next' && 'text-ink-3',
                  )}
                >
                  {s.title}
                </span>
                {s.detail && (
                  <span className="text-ink-3 block text-[12px] leading-snug [overflow-wrap:anywhere]">
                    {s.detail}
                  </span>
                )}
              </span>
            </span>
            {/* the line on to the next stop: it draws itself in up to where the patient is now */}
            {i < stops.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  'mt-[15px] h-0.5 w-2.5 flex-none sm:w-4',
                  stops[i + 1]!.state === 'next' ? 'bg-border' : 'bg-green-dot anim-progress',
                )}
              />
            )}
          </li>
        ))}
      </ol>
    </nav>
  )
}

type TFn = (key: string, opts?: Record<string, unknown>) => string

/**
 * The stops of a visit, from visit_journey, in the order they happened: what is done (by time),
 * then where the patient is now, then what is still to come. A visit has no fixed route: the
 * patient may go to the lab and back, finish the treatment, then the pharmacy, then pay.
 */
function trackOf(j: Journey, now: number, t: TFn): Stop[] {
  const closed = j.status !== 'open'
  const station = (s: string) => t(`register.stations.${s}`, { defaultValue: s })
  const service = (s?: string | null) =>
    !s ? '' : s === 'pharmacy' ? station('pharmacy') : t(`categories.${s}`, { defaultValue: s })
  const mins = (from: string) => Math.max(0, Math.round((now - new Date(from).getTime()) / 60_000))
  const ms = (iso: string) => new Date(iso).getTime()
  type Ev = Stop & { at: number }
  const done: Ev[] = []
  const current: Ev[] = []
  const next: Stop[] = []

  done.push({
    key: 'start',
    state: 'done',
    at: ms(j.arrivedAt),
    title: t('track.started', { time: at(j.arrivedAt) }),
    detail: service(j.service),
  })
  // the first measurements
  const firstVitals = [...(j.vitals ?? [])].sort((x, y) => x.at.localeCompare(y.at))[0]
  if (firstVitals)
    done.push({
      key: 'vitals',
      state: 'done',
      at: ms(firstVitals.at),
      title: t('track.vitals'),
      detail: [firstVitals.by, at(firstVitals.at)].filter(Boolean).join(' · '),
    })
  // each desk: copies of "several desks at once" that another desk took are left out (finished
  // without anyone starting, at the same moment as a desk that did)
  const near = (a: string | null, b: string | null) => !!a && !!b && Math.abs(ms(a) - ms(b)) < 5000
  const steps = j.steps.filter(
    (s) =>
      s.startedAt ||
      !s.finishedAt ||
      // not the copy of "several desks at once" that another desk took …
      (!j.steps.some((o) => o !== s && o.startedAt && near(o.queuedAt, s.queuedAt)) &&
        // … nor a place closed and opened again at the same desk at once (one stay, shown once)
        !j.steps.some((o) => o !== s && o.station === s.station && near(o.queuedAt, s.finishedAt))),
  )
  steps.forEach((s, i) => {
    const who = s.takenBy ?? s.assignedTo ?? s.department ?? null
    const desk = station(s.station)
    const what = service(s.service && s.station !== 'triage' ? s.service : null)
    // "Minor surgery · Minor surgery": the service is named only when it says more than the desk
    const title = [desk, what && what !== desk ? what : null].filter(Boolean).join(' · ')
    if (s.finishedAt)
      done.push({
        key: `step-${i}`,
        state: 'done',
        at: ms(s.startedAt ?? s.queuedAt), // in the order the desks saw the patient
        title,
        detail: [who, `${at(s.startedAt ?? s.queuedAt)}–${at(s.finishedAt)}`]
          .filter(Boolean)
          .join(' · '),
      })
    else
      current.push({
        key: `step-${i}`,
        state: 'now',
        at: ms(s.queuedAt),
        title,
        detail: s.startedAt
          ? t('track.with', { name: who ?? '', time: at(s.startedAt) })
          : [
              who ? t('track.for', { name: who }) : t('track.anyone'),
              t('track.waiting', { count: mins(s.queuedAt) }),
            ].join(' · '),
      })
  })
  // 0088: a patient handed over between colleagues (the note is on the visit's full journey)
  ;(j.handovers ?? []).forEach((h) => {
    const pair = `${h.from} → ${h.to}`
    if (h.status === 'pending')
      current.push({
        key: `handover-${h.id}`,
        state: 'now',
        at: ms(h.at),
        title: t('track.handoverWaiting'),
        detail: `${pair} · ${at(h.at)}`,
      })
    else
      done.push({
        key: `handover-${h.id}`,
        state: 'done',
        at: ms(h.at),
        title: t(`track.handover.${h.status}`),
        detail: [
          pair,
          at(h.answeredAt ?? h.at),
          h.status === 'declined' && h.reason ? `“${h.reason}”` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      })
  })
  // treatment finished: the doctor's "Finish visit", or the visit's end
  const treated = j.treatmentDoneAt ?? (closed ? j.closedAt : null)
  if (treated)
    done.push({
      key: 'treated',
      state: 'done',
      at: ms(treated),
      title: t('track.treated'),
      detail: at(treated),
    })
  else
    next.push({
      key: 'treated',
      state: 'next',
      title: t('track.treated'),
      detail: t('track.notYet'),
    })
  // each payment when it was made, then what is still owed
  ;(j.payments ?? []).forEach((p, i) =>
    done.push({
      key: `pay-${i}`,
      state: 'done',
      at: ms(p.at),
      // while the visit is open, a payment is "so far": later desks add to the same bill (0144)
      title: t(closed ? 'track.paid' : 'track.paidSoFar'),
      detail: [formatRwf(Number(p.amount)), at(p.at)].filter(Boolean).join(' · '),
    }),
  )
  const total = Number(j.bill?.total ?? 0)
  const balance = Number(j.bill?.balance ?? 0)
  if (balance > 0)
    next.push({ key: 'owed', state: 'next', title: t('track.pending'), detail: formatRwf(balance) })
  else if (total === 0 && !(j.payments ?? []).length && !closed)
    next.push({
      key: 'owed',
      state: 'next',
      title: t('track.payment'),
      detail: t('track.nothingToPay'),
    })
  // the end of the visit: always last
  const left: Stop = {
    key: 'left',
    state: closed ? 'done' : 'next',
    title: t('track.left'),
    detail: closed
      ? [at(j.closedAt), j.leftReason ? `“${j.leftReason}”` : null].filter(Boolean).join(' · ')
      : t('track.inClinic'),
  }
  // finish_visit sends the patient to the pharmacy or the cashier at the same instant: on a tie,
  // "Treatment finished" comes before the desk that follows it
  const byTime = (x: Ev, y: Ev) =>
    x.at - y.at || (x.key === 'treated' ? 0 : 1) - (y.key === 'treated' ? 0 : 1)
  const plain = ({ key, state, title, detail }: Ev): Stop => ({ key, state, title, detail })
  return [...done.sort(byTime).map(plain), ...current.sort(byTime).map(plain), ...next, left]
}
