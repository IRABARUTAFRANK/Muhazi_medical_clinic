/*
 * 0265 + 0266 + 0267 · What maternity works out from what is typed: the weeks of a pregnancy, its
 * expected date, when the next antenatal contact and the visits after birth are due, the marks on
 * a baby (small, early, a low score) and on a reading (cold, hot, fast breathing), and the figures
 * of a period's births.
 *
 * The numbers are the Ministry of Health's (National Neonatal Care Protocol, 2020) and the WHO's:
 *   - eight antenatal contacts: by 12 weeks, then at 20, 26, 30, 34, 36, 38 and 40 weeks;
 *   - visits after birth: day 3, between day 7 and day 14, and at 6 weeks;
 *   - born before 37 weeks = early; under 2,500 g = small, under 2,000 g = to follow closely;
 *   - a newborn's temperature 36.5 to 37.5 °C; more than 60 breaths a minute = fast;
 *   - a score at 5 minutes under 7 = low.
 * They mark what to look at; they decide nothing.
 */
import type { Baby, Birth } from '@/lib/api/maternity'

const DAY = 86_400_000
const dayOf = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).getTime()
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10)

/** Today's date in Kigali (yyyy-mm-dd). */
export const todayKigali = (now = new Date()): string => iso(now.getTime() + 2 * 3_600_000)
/** Now in Kigali as a form takes it (yyyy-mm-ddThh:mm). */
export const nowKigali = (now = new Date()): string =>
  new Date(now.getTime() + 2 * 3_600_000).toISOString().slice(0, 16)

export const addDays = (d: string, days: number): string => iso(dayOf(d) + days * DAY)
export const daysBetween = (from: string, to: string): number =>
  Math.round((dayOf(to) - dayOf(from)) / DAY)

/** Weeks and days of pregnancy on a day, from the first day of the last period. */
export function weeksOn(
  lmp: string | null | undefined,
  on: string,
): { weeks: number; days: number } | null {
  if (!lmp) return null
  const d = daysBetween(lmp, on)
  if (d < 0 || d > 330) return null
  return { weeks: Math.floor(d / 7), days: d % 7 }
}

/** The expected date of birth: 280 days after the first day of the last period. */
export const expectedDate = (lmp: string | null | undefined): string | null =>
  lmp ? addDays(lmp, 280) : null

/** The weeks at which the eight antenatal contacts are due. */
export const CONTACT_WEEKS = [12, 20, 26, 30, 34, 36, 38, 40] as const

/**
 * The next antenatal contact: its number and the day it is due (the first one at once: "by 12
 * weeks"). null after the eighth, or without the date of the last period.
 */
export function nextContact(
  lmp: string | null | undefined,
  done: number,
  today: string,
): { no: number; dueOn: string; late: boolean } | null {
  if (!lmp || done >= CONTACT_WEEKS.length) return null
  const week = CONTACT_WEEKS[done]!
  const dueOn = addDays(lmp, week * 7)
  // a woman who starts late is due now, not in the past
  const from = done === 0 ? today : dueOn
  return { no: done + 1, dueOn: from < today ? today : from, late: daysBetween(dueOn, today) > 14 }
}

/** The visits after birth: 1 on day 3, 2 between day 7 and day 14, 3 at 6 weeks. */
export const AFTER_VISITS = [
  { no: 1, day: 3, until: 6 },
  { no: 2, day: 7, until: 14 },
  { no: 3, day: 42, until: 56 },
] as const
export type VisitState = 'done' | 'due' | 'late' | 'later'
export interface VisitDue {
  no: number
  dueOn: string
  state: VisitState
}
/** Each visit after birth of someone born (or who gave birth) on a day: done, due, late or later. */
export function visitsAfter(bornOn: string, done: readonly number[], today: string): VisitDue[] {
  return AFTER_VISITS.map((v) => {
    const dueOn = addDays(bornOn, v.day)
    const state: VisitState = done.includes(v.no)
      ? 'done'
      : today < dueOn
        ? 'later'
        : today > addDays(bornOn, v.until)
          ? 'late'
          : 'due'
    return { no: v.no, dueOn, state }
  })
}
/** The visit after birth to write today (the first one not done that is due or late), else the next. */
export const visitToWrite = (bornOn: string, done: readonly number[], today: string): number => {
  const all = visitsAfter(bornOn, done, today)
  return (
    all.find((v) => v.state === 'due' || v.state === 'late')?.no ??
    all.find((v) => v.state === 'later')?.no ??
    3
  )
}

export type BabyMark = 'early' | 'small' | 'verySmall' | 'lowScore'
/** What to look at on a baby: born early, small, a low score at 5 minutes. */
export function babyMarks(
  b: Pick<Baby, 'weightG' | 'apgar5' | 'outcome'>,
  weeks: number | null | undefined,
): BabyMark[] {
  if (b.outcome !== 'alive') return []
  const marks: BabyMark[] = []
  if (weeks != null && weeks > 0 && weeks < 37) marks.push('early')
  if (b.weightG != null && b.weightG < 2000) marks.push('verySmall')
  else if (b.weightG != null && b.weightG < 2500) marks.push('small')
  if (b.apgar5 != null && b.apgar5 < 7) marks.push('lowScore')
  return marks
}

export type ReadingMark = 'cold' | 'hot' | 'fastBreathing'
const num = (v: unknown): number | null => {
  const x = Number(String(v ?? '').replace(',', '.'))
  return v === undefined || v === null || v === '' || Number.isNaN(x) ? null : x
}
/** What to look at on a newborn's round: cold, hot, breathing fast. */
export function readingMarks(details: Record<string, unknown>): ReadingMark[] {
  const marks: ReadingMark[] = []
  const temp = num(details.temp)
  const breathing = num(details.breathing)
  if (temp != null && temp < 36.5) marks.push('cold')
  if (temp != null && temp > 37.5) marks.push('hot')
  if (breathing != null && breathing > 60) marks.push('fastBreathing')
  return marks
}

export const isCaesarean = (mode: string | null | undefined) =>
  mode === 'cs_planned' || mode === 'cs_emergency'

export interface BirthFigures {
  births: number
  babies: number
  alive: number
  stillborn: number
  girls: number
  boys: number
  normal: number
  assisted: number
  caesarean: number
  /** Births of more than one baby. */
  multiple: number
  small: number
  early: number
  lowScore: number
  babiesTransferred: number
  babiesDied: number
  mothersTransferred: number
  mothersDied: number
  /** Babies born alive with a vaccine at birth written. */
  vaccinated: number
  /** Mean weight of the babies born alive (g), or null. */
  meanWeight: number | null
}

/** The figures of a list of births (a month, a year, any period). */
export function birthFigures(births: readonly Birth[]): BirthFigures {
  const f: BirthFigures = {
    births: births.length,
    babies: 0,
    alive: 0,
    stillborn: 0,
    girls: 0,
    boys: 0,
    normal: 0,
    assisted: 0,
    caesarean: 0,
    multiple: 0,
    small: 0,
    early: 0,
    lowScore: 0,
    babiesTransferred: 0,
    babiesDied: 0,
    mothersTransferred: 0,
    mothersDied: 0,
    vaccinated: 0,
    meanWeight: null,
  }
  let weight = 0
  let weighed = 0
  for (const b of births) {
    if (isCaesarean(b.mode)) f.caesarean++
    else if (b.mode === 'svd') f.normal++
    else if (b.mode) f.assisted++
    if (b.babies.length > 1) f.multiple++
    if (b.motherLeft === 'transferred') f.mothersTransferred++
    if (b.motherLeft === 'died') f.mothersDied++
    for (const k of b.babies) {
      f.babies++
      if (k.outcome !== 'alive') {
        f.stillborn++
        continue
      }
      f.alive++
      if (k.sex === 'female') f.girls++
      if (k.sex === 'male') f.boys++
      const marks = babyMarks(k, b.weeks)
      if (marks.includes('small') || marks.includes('verySmall')) f.small++
      if (marks.includes('early')) f.early++
      if (marks.includes('lowScore')) f.lowScore++
      if (k.leftAs === 'transferred') f.babiesTransferred++
      if (k.leftAs === 'died') f.babiesDied++
      const vaccines = k.details?.vaccines
      if (Array.isArray(vaccines) && vaccines.length > 0) f.vaccinated++
      if (k.weightG != null) {
        weight += k.weightG
        weighed++
      }
    }
  }
  f.meanWeight = weighed ? Math.round(weight / weighed) : null
  return f
}
