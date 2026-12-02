/**
 * 0223: the laboratory catalogue as the screens read it. An exam has findings; a finding that is
 * a number has a unit (and, for many, a second unit with the factor between the two: the
 * laboratory chooses which one it reports in) and normal values by sex and age.
 * The database keeps every range in the finding's main unit; these helpers show and take them in
 * the unit the laboratory chose.
 */
import type { TFunction } from 'i18next'

export type LabScale = 'QN' | 'ORD' | 'NOM' | 'NAR'
export type LabSex = 'M' | 'F' | 'ALL'

/** The colours of a finding read by colour: one per answer, or bands of values for a number. */
export type LabColors = Record<string, string> | { bands: { upTo: number | null; color: string }[] }

export interface LabRange {
  id: string
  sex: LabSex
  ageMinDays: number
  /** null: for life. */
  ageMaxDays: number | null
  low: number | null
  high: number | null
  critLow: number | null
  critHigh: number | null
  absLow: number | null
  absHigh: number | null
  note: string | null
}

export interface LabFinding {
  id: string
  code: string
  name: string
  nameFr: string | null
  loinc: string | null
  scale: LabScale
  unit: string | null
  altUnit: string | null
  altFactor: number | null
  /** The laboratory reports this finding in its other unit. */
  reportAlt: boolean
  decimals: number | null
  options: string[] | null
  normalOptions: string[] | null
  informational: boolean
  hint: string | null
  rangeNote: string | null
  source: string | null
  confidence: 'high' | 'medium' | 'low' | null
  /** 0224: the colours of a finding read by colour (a strip pad, a named colour). */
  colors?: LabColors | null
  ranges: LabRange[]
}

export interface LabChange {
  at: string
  by: string | null
  finding: string | null
  what: string
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
}

export interface LabExamDetail {
  code: string
  name: string
  nameFr: string | null
  discipline: string
  specimen: string | null
  method: string | null
  format: string
  place: 'clinic' | 'referral'
  loinc: string | null
  conclusion: string | null
  notes: string | null
  formOf: string | null
  aliases: string[]
  active: boolean
  tariff: { code: string; name: string; price: number | null }[]
  findings: LabFinding[]
  changes: LabChange[]
}

/** One line of the list (the findings are read when the exam is opened). */
export interface LabExamLine {
  code: string
  name: string
  nameFr: string | null
  discipline: string
  format: string
  place: 'clinic' | 'referral'
  active: boolean
  /** Everything the exam can be found by, folded (names, other names, Ministry lines, findings). */
  hay: string
  findings: number
  /** A number whose range depends on the method: to check with the laboratory's own analyser. */
  toCheck: boolean
  price: number | null
}

export interface LabProfile {
  code: string
  name: string
  nameFr: string | null
  aliases: string[]
  note: string | null
  exams: string[]
}

export interface LabCatalogue {
  mayEdit: boolean
  exams: LabExamLine[]
  profiles: LabProfile[]
  /** Findings that can be reported in two units, and how many use the other one. */
  units: { choice: number; alt: number }
}

/** Words as searched: small letters, no accents, one space. */
export const labFold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

// ---------------------------------------------------------------- ages
export type AgeUnit = 'd' | 'mo' | 'y'
export const AGE_DAYS: Record<AgeUnit, number> = { d: 1, mo: 30, y: 365 }

/** An age in days as the catalogue writes ages: days under a month, months under two years
 *  (unless a whole number of years), else years. */
export function ageParts(days: number): { n: number; unit: AgeUnit } {
  if (days < 30) return { n: days, unit: 'd' }
  if (days % 365 === 0) return { n: days / 365, unit: 'y' }
  if (days < 730 && days % 30 === 0) return { n: days / 30, unit: 'mo' }
  if (days < 730) return { n: Math.round(days / 30), unit: 'mo' }
  return { n: Math.round((days / 365) * 10) / 10, unit: 'y' }
}
export const ageText = (t: TFunction, days: number) => {
  const a = ageParts(days)
  return t(`labCat.age.${a.unit}`, { count: a.n, n: a.n })
}
/** A patient's age: days under a month, whole months under two years, then whole years. */
export const patientAge = (t: TFunction, days: number) => {
  const a: { n: number; unit: AgeUnit } =
    days < 30
      ? { n: days, unit: 'd' }
      : days < 730
        ? { n: Math.floor(days / 30), unit: 'mo' }
        : { n: Math.floor(days / 365), unit: 'y' }
  return t(`labCat.age.${a.unit}`, { count: a.n, n: a.n })
}
/** "All ages", "From 18 years", "Under 7 days", "1 month to under 6 months". */
export function ageSpan(t: TFunction, r: Pick<LabRange, 'ageMinDays' | 'ageMaxDays'>): string {
  if (r.ageMaxDays == null)
    return r.ageMinDays === 0
      ? t('labCat.age.all')
      : t('labCat.age.from', { age: ageText(t, r.ageMinDays) })
  // the upper end is included: "to under" the day after it
  const until = ageText(t, r.ageMaxDays + 1)
  return r.ageMinDays === 0
    ? t('labCat.age.under', { age: until })
    : t('labCat.age.span', { from: ageText(t, r.ageMinDays), to: until })
}
export const sexText = (t: TFunction, sex: LabSex) => t(`labCat.sex.${sex}`)

// ---------------------------------------------------------------- units
/** The unit the laboratory reports the finding in. */
/** The unit a value is typed in when it is not the laboratory's own choice (0232). */
export type UnitChoice = 'main' | 'alt'

/** The unit a finding is reported in by the laboratory's choice. */
export const unitChoiceOf = (
  f: Pick<LabFinding, 'altUnit' | 'altFactor' | 'reportAlt'>,
): UnitChoice => (f.reportAlt && f.altUnit && f.altFactor ? 'alt' : 'main')

/**
 * The finding read in the unit chosen for ONE value: everything that follows the unit (the
 * unit shown, the decimals, the normal values, the judgement) takes it from `reportAlt`, so the
 * choice is set there. A finding with one unit, or no choice, is returned as it is.
 */
export function withUnit<T extends Pick<LabFinding, 'altUnit' | 'altFactor' | 'reportAlt'>>(
  f: T,
  unit: UnitChoice | null | undefined,
): T {
  if (!unit || !f.altUnit || !f.altFactor) return f
  const alt = unit === 'alt'
  return f.reportAlt === alt ? f : { ...f, reportAlt: alt }
}

export const shownUnit = (f: Pick<LabFinding, 'unit' | 'altUnit' | 'reportAlt'>) =>
  (f.reportAlt && f.altUnit ? f.altUnit : f.unit) ?? ''

const factorOf = (f: Pick<LabFinding, 'altFactor' | 'altUnit' | 'reportAlt'>) =>
  f.reportAlt && f.altUnit && f.altFactor ? f.altFactor : 1

/** Decimals for the unit shown: those of the main unit, moved by the size of the factor
 *  (g/dL with 1 decimal is g/L with none; mg/dL with none is mmol/L with 2). */
export function shownDecimals(
  f: Pick<LabFinding, 'decimals' | 'altFactor' | 'altUnit' | 'reportAlt'>,
): number {
  const d = f.decimals ?? 2
  const k = factorOf(f)
  if (k === 1) return d
  return Math.max(0, Math.min(4, d - Math.floor(Math.log10(k) + 1e-9)))
}
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d

/** A value kept in the main unit, in the unit shown. */
export function toShown(
  f: Pick<LabFinding, 'decimals' | 'altFactor' | 'altUnit' | 'reportAlt'>,
  v: number | null,
): number | null {
  if (v == null) return null
  const k = factorOf(f)
  return k === 1 ? v : round(v * k, shownDecimals(f))
}
/** A value typed in the unit shown, in the main unit (kept precise enough to show back the same). */
export function fromShown(
  f: Pick<LabFinding, 'decimals' | 'altFactor' | 'altUnit' | 'reportAlt'>,
  v: number | null,
): number | null {
  if (v == null) return null
  const k = factorOf(f)
  return k === 1 ? v : round(v / k, 6)
}
export const numText = (v: number, decimals: number) =>
  v.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

/** "13.0 – 17.0", "≤ 200", "≥ 40" in the unit shown; '' when neither end is set. */
export function spanText(f: LabFinding, lo: number | null, hi: number | null): string {
  const d = shownDecimals(f)
  const a = toShown(f, lo)
  const b = toShown(f, hi)
  if (a != null && b != null) return `${numText(a, d)} – ${numText(b, d)}`
  if (a != null) return `≥ ${numText(a, d)}`
  if (b != null) return `≤ ${numText(b, d)}`
  return ''
}
/** The critical limits of a range ("≤ 7.0 · ≥ 20.0"), '' when it has none. */
export function criticalText(f: LabFinding, r: LabRange): string {
  const d = shownDecimals(f)
  const lo = toShown(f, r.critLow)
  const hi = toShown(f, r.critHigh)
  return [lo != null ? `≤ ${numText(lo, d)}` : '', hi != null ? `≥ ${numText(hi, d)}` : '']
    .filter(Boolean)
    .join(' · ')
}
/** The impossible limits of a range ("< 1.0 · > 25.0"), '' when it has none. */
export function impossibleText(f: LabFinding, r: LabRange): string {
  const d = shownDecimals(f)
  const lo = toShown(f, r.absLow)
  const hi = toShown(f, r.absHigh)
  return [lo != null ? `< ${numText(lo, d)}` : '', hi != null ? `> ${numText(hi, d)}` : '']
    .filter(Boolean)
    .join(' · ')
}

// ---------------------------------------------------------------- a range being written
export interface RangeDraft {
  sex: LabSex
  fromN: string
  fromUnit: AgeUnit
  /** '' = for life. The age the range stops BEFORE ("to under 18 years"). */
  toN: string
  toUnit: AgeUnit
  note: string
  low: string
  high: string
  critLow: string
  critHigh: string
  absLow: string
  absHigh: string
}
const txt = (v: number | null) => (v == null ? '' : String(v))

export function draftOf(f: LabFinding, r: LabRange | null): RangeDraft {
  if (!r)
    return {
      sex: 'ALL',
      fromN: '0',
      fromUnit: 'y',
      toN: '',
      toUnit: 'y',
      note: '',
      low: '',
      high: '',
      critLow: '',
      critHigh: '',
      absLow: '',
      absHigh: '',
    }
  const from = ageParts(r.ageMinDays)
  const to = r.ageMaxDays == null ? null : ageParts(r.ageMaxDays + 1)
  return {
    sex: r.sex,
    fromN: String(from.n),
    fromUnit: from.unit,
    toN: to ? String(to.n) : '',
    toUnit: to ? to.unit : 'y',
    note: r.note ?? '',
    low: txt(toShown(f, r.low)),
    high: txt(toShown(f, r.high)),
    critLow: txt(toShown(f, r.critLow)),
    critHigh: txt(toShown(f, r.critHigh)),
    absLow: txt(toShown(f, r.absLow)),
    absHigh: txt(toShown(f, r.absHigh)),
  }
}

export type RangeProblem = 'age' | 'number' | 'empty' | 'order'
const num = (s: string): number | null | undefined => {
  const v = s.trim().replace(',', '.')
  if (v === '') return null
  return /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : undefined
}
/**
 * The range as the database takes it (values in the finding's main unit), or what is wrong:
 * 'age' the ages are not whole numbers in order, 'number' a limit is not a number, 'empty' no
 * normal value at all, 'order' the six limits are not in order.
 */
export function rangeOf(
  f: LabFinding,
  d: RangeDraft,
): { ok: true; value: Omit<LabRange, 'id'> } | { ok: false; problem: RangeProblem } {
  const fromN = num(d.fromN || '0')
  const toN = num(d.toN)
  if (fromN == null || fromN < 0 || toN === undefined || (toN != null && toN <= 0))
    return { ok: false, problem: 'age' }
  const ageMinDays = Math.round(fromN * AGE_DAYS[d.fromUnit])
  const ageMaxDays = toN == null ? null : Math.round(toN * AGE_DAYS[d.toUnit]) - 1
  if (ageMaxDays != null && ageMaxDays < ageMinDays) return { ok: false, problem: 'age' }
  const six = [d.absLow, d.critLow, d.low, d.high, d.critHigh, d.absHigh].map(num)
  if (six.some((v) => v === undefined)) return { ok: false, problem: 'number' }
  const [absLow, critLow, low, high, critHigh, absHigh] = six as (number | null)[]
  if (low == null && high == null) return { ok: false, problem: 'empty' }
  const set = six.filter((v): v is number => v != null)
  if (set.some((v, i) => i > 0 && v < set[i - 1]!)) return { ok: false, problem: 'order' }
  return {
    ok: true,
    value: {
      sex: d.sex,
      ageMinDays,
      ageMaxDays,
      note: d.note.trim() || null,
      low: fromShown(f, low ?? null),
      high: fromShown(f, high ?? null),
      critLow: fromShown(f, critLow ?? null),
      critHigh: fromShown(f, critHigh ?? null),
      absLow: fromShown(f, absLow ?? null),
      absHigh: fromShown(f, absHigh ?? null),
    },
  }
}

/** The sections of the laboratory in the order the page lists them. */
export const LAB_SECTIONS = [
  'hematology',
  'coagulation',
  'blood-bank',
  'biochemistry',
  'endocrinology',
  'tumour-markers',
  'drug-monitoring',
  'serology',
  'immunology',
  'urinalysis',
  'parasitology',
  'bacteriology',
  'mycology',
  'virology',
  'molecular',
  'cytology',
  'histopathology',
  'flow-cytometry',
  'genetics',
  'other',
] as const
