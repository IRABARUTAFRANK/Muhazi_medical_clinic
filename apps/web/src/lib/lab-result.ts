/**
 * 0224: a laboratory result made from the catalogue. The database judges each value when the
 * result is saved (record_lab_result); these helpers judge the same way as the laboratory types,
 * for the live flags of the form, and draw a saved result: its flag, the bar that places a number
 * against its limits, and the colours of a finding read by colour.
 */
import {
  fromShown,
  shownDecimals,
  toShown,
  type LabColors,
  type LabFinding,
  type LabRange,
  type LabScale,
  type LabSex,
} from './lab-catalogue'

/** N normal · L low · H high · LL / HH critical · A abnormal answer · INFO nothing to judge ·
 *  UNRANGED no range for this patient. */
export type LabFlag = 'N' | 'L' | 'H' | 'LL' | 'HH' | 'A' | 'INFO' | 'UNRANGED'

export type { LabColors }
export type LabFormFinding = LabFinding

/** The range kept with a saved value, in the unit the value was reported in. */
export interface SavedRange {
  low: number | null
  high: number | null
  critLow: number | null
  critHigh: number | null
  sex: LabSex
  ageMinDays: number
  ageMaxDays: number | null
  note: string | null
}
export interface SavedFinding {
  code: string
  name: string
  nameFr: string | null
  scale: LabScale
  /** As written on the report ("9.2", "<0.01", "2+", free text). */
  raw: string
  cmp: string | null
  value: number | null
  main: number | null
  unit: string | null
  decimals: number | null
  flag: LabFlag
  range: SavedRange | null
  options: string[] | null
  normalOptions: string[] | null
  colors: LabColors | null
  color: string | null
}
export interface LabResultDetail {
  exam: string
  examName: string
  examNameFr: string | null
  specimen: string | null
  sex: 'M' | 'F' | null
  ageDays: number | null
  comment: string | null
  summary: { total: number; abnormal: number; critical: number }
  findings: SavedFinding[]
  amended: {
    at: string
    by: string | null
    reason: string
    before: { code: string; name: string; raw: string; unit: string | null; flag: LabFlag }[]
  }[]
}

export const isCritical = (f: LabFlag) => f === 'LL' || f === 'HH'
export const isOutside = (f: LabFlag) => f === 'L' || f === 'H' || f === 'A' || isCritical(f)
/** How a flag is coloured everywhere: green, amber, red, or plain. */
export type FlagTone = 'ok' | 'warn' | 'crit' | 'plain'
export const flagTone = (f: LabFlag): FlagTone =>
  f === 'N' ? 'ok' : isCritical(f) ? 'crit' : f === 'INFO' || f === 'UNRANGED' ? 'plain' : 'warn'

// ---------------------------------------------------------------- the range of a patient
const fits = (r: LabRange, sex: 'M' | 'F' | null, ageDays: number | null) =>
  (r.sex === 'ALL' || r.sex === sex) &&
  (ageDays == null
    ? r.ageMinDays === 0 && r.ageMaxDays == null
    : r.ageMinDays <= ageDays && (r.ageMaxDays == null || ageDays <= r.ageMaxDays))

/** The ranges of a finding that apply to the patient (sex and age), the sex's own first. */
export function rangesFor(f: LabFinding, sex: 'M' | 'F' | null, ageDays: number | null) {
  return f.ranges
    .map((r, i) => ({ r, i }))
    .filter(({ r }) => fits(r, sex, ageDays))
    .sort(
      (a, b) =>
        Number(b.r.note == null) - Number(a.r.note == null) ||
        Number(b.r.sex === sex) - Number(a.r.sex === sex) ||
        a.i - b.i,
    )
    .map(({ r }) => r)
}
/** What tells the patient's ranges apart ("fasting", "random"…): the laboratory chooses one. */
export function rangeNotes(f: LabFinding, sex: 'M' | 'F' | null, ageDays: number | null): string[] {
  const notes = [...new Set(rangesFor(f, sex, ageDays).map((r) => r.note ?? ''))]
  return notes.length > 1 ? notes : []
}
/** The range used: the one of the note chosen, else the one without a note, else the first. */
export function pickRange(
  f: LabFinding,
  sex: 'M' | 'F' | null,
  ageDays: number | null,
  note?: string | null,
): LabRange | null {
  const list = rangesFor(f, sex, ageDays)
  if (note) return list.find((r) => (r.note ?? '') === note) ?? null
  return list[0] ?? null
}

// ---------------------------------------------------------------- judging a value
const NUMBER = /^(<=|>=|<|>)?\s*(-?\d+(?:[.,]\d+)?)$/

export type Judged =
  | { ok: true; flag: LabFlag; range: LabRange | null; shown: number | null; color: string | null }
  | { ok: false; problem: 'number' | 'impossible' | 'option' }

/** The bands of values of a number read by colour (null: none, or colours by answer). */
export function bandsOf(
  colors: LabColors | null | undefined,
): { upTo: number | null; color: string }[] | null {
  const b = (colors as { bands?: unknown } | null | undefined)?.bands
  return Array.isArray(b) ? (b as { upTo: number | null; color: string }[]) : null
}

/** The colour of a value among a finding's colours (null when it has none). */
export function colorOf(
  colors: LabColors | null | undefined,
  scale: LabScale,
  shown: number | null,
  text: string,
): string | null {
  if (!colors) return null
  if (scale === 'QN') {
    if (!('bands' in colors) || !Array.isArray(colors.bands) || shown == null) return null
    return colors.bands.find((b) => b.upTo == null || shown <= b.upTo)?.color ?? null
  }
  return (colors as Record<string, string>)[text] ?? null
}

/**
 * A value as the laboratory types it, judged for the patient: its flag and the range used. The
 * number is in the unit the finding is reported in. null: nothing typed yet.
 */
export function judge(
  f: LabFormFinding,
  sex: 'M' | 'F' | null,
  ageDays: number | null,
  typed: string,
  note?: string | null,
): Judged | null {
  const raw = typed.trim()
  if (!raw) return null
  if (f.scale === 'QN') {
    const m = NUMBER.exec(raw)
    if (!m) return { ok: false, problem: 'number' }
    const shown = Number(m[2]!.replace(',', '.'))
    const main = fromShown(f, shown)!
    const range = pickRange(f, sex, ageDays, note)
    const color = colorOf(f.colors, 'QN', shown, raw)
    if (!range) return { ok: true, flag: 'UNRANGED', range: null, shown, color }
    if (
      (range.absLow != null && main < range.absLow) ||
      (range.absHigh != null && main > range.absHigh)
    )
      return { ok: false, problem: 'impossible' }
    const flag: LabFlag =
      range.critLow != null && main <= range.critLow
        ? 'LL'
        : range.critHigh != null && main >= range.critHigh
          ? 'HH'
          : range.low != null && main < range.low
            ? 'L'
            : range.high != null && main > range.high
              ? 'H'
              : 'N'
    return { ok: true, flag, range, shown, color }
  }
  if (f.scale === 'ORD' || f.scale === 'NOM') {
    const option = (f.options ?? []).find((o) => o.toLowerCase() === raw.toLowerCase())
    if (!option) return { ok: false, problem: 'option' }
    const flag: LabFlag = f.informational
      ? 'INFO'
      : (f.normalOptions ?? []).includes(option)
        ? 'N'
        : 'A'
    return {
      ok: true,
      flag,
      range: null,
      shown: null,
      color: colorOf(f.colors, f.scale, null, option),
    }
  }
  return { ok: true, flag: 'INFO', range: null, shown: null, color: null }
}

/** A range of the catalogue (main unit) as it is kept with a value (unit reported). */
export function savedRangeOf(f: LabFinding, r: LabRange): SavedRange {
  return {
    low: toShown(f, r.low),
    high: toShown(f, r.high),
    critLow: toShown(f, r.critLow),
    critHigh: toShown(f, r.critHigh),
    sex: r.sex,
    ageMinDays: r.ageMinDays,
    ageMaxDays: r.ageMaxDays,
    note: r.note,
  }
}
export const decimalsOf = (f: LabFinding) => shownDecimals(f)

// ---------------------------------------------------------------- the bar of a number
export type Zone = 'LL' | 'L' | 'N' | 'H' | 'HH'
export interface RangeBar {
  /** The zones from left to right with their share of the bar (they add up to 100). */
  zones: { zone: Zone; width: number }[]
  /** Where the value sits, in per cent of the bar. */
  at: number
}
/**
 * The bar that places a number against its limits: critical low, low, normal, high, critical
 * high, each zone a fixed share of the bar whatever the numbers (so a platelet count and a pH
 * read the same way), the value placed inside its zone. null when the range has no normal limit.
 */
export function rangeBar(value: number, r: SavedRange): RangeBar | null {
  if (r.low == null && r.high == null) return null
  const zones: Zone[] = []
  if (r.low != null) {
    if (r.critLow != null && r.critLow < r.low) zones.push('LL')
    zones.push('L')
  }
  zones.push('N')
  if (r.high != null) {
    zones.push('H')
    if (r.critHigh != null && r.critHigh > r.high) zones.push('HH')
  }
  const side = zones.length - 1
  const normal = side === 0 ? 100 : side <= 2 ? 100 - side * 22 : 40
  const each = side === 0 ? 0 : (100 - normal) / side
  const laid = zones.map((zone) => ({ zone, width: zone === 'N' ? normal : each }))
  // the size of "one normal width" in the value's unit: how far outside a value is drawn
  const span =
    r.low != null && r.high != null ? r.high - r.low : Math.abs(r.high ?? r.low ?? 1) || 1
  const clamp = (x: number) => Math.max(0.04, Math.min(0.96, x))
  const inZone = (zone: Zone): number => {
    switch (zone) {
      case 'LL':
        return clamp(1 - (r.critLow! - value) / span)
      case 'L': {
        const floor = zones.includes('LL') ? r.critLow! : r.low! - span
        return clamp((value - floor) / (r.low! - floor || 1))
      }
      case 'N': {
        const lo = r.low ?? r.high! - span
        const hi = r.high ?? r.low! + span
        return clamp((value - lo) / (hi - lo || 1))
      }
      case 'H': {
        const ceil = zones.includes('HH') ? r.critHigh! : r.high! + span
        return clamp((value - r.high!) / (ceil - r.high! || 1))
      }
      case 'HH':
        return clamp((value - r.critHigh!) / span)
    }
  }
  const zone: Zone =
    zones.includes('LL') && value <= r.critLow!
      ? 'LL'
      : r.low != null && value < r.low
        ? 'L'
        : zones.includes('HH') && value >= r.critHigh!
          ? 'HH'
          : r.high != null && value > r.high
            ? 'H'
            : 'N'
  let before = 0
  for (const z of laid) {
    if (z.zone === zone) return { zones: laid, at: before + inZone(zone) * z.width }
    before += z.width
  }
  return { zones: laid, at: 50 }
}

/**
 * The colours of a finding read by colour, as on the chart of the strip: every answer (or every
 * band of values) with its colour, `on` for the one that was read. `say`: an answer in the
 * person's language. The screen and the printed report draw the same pads from this (0245).
 */
export function colourPads(
  finding: Pick<SavedFinding, 'colors' | 'options' | 'raw' | 'value'>,
  say: (answer: string) => string = (x) => x,
): { label: string; color: string; on: boolean }[] {
  const colors = finding.colors
  if (!colors) return []
  if ('bands' in colors && Array.isArray(colors.bands))
    return colors.bands.map((b, i, all) => {
      const from = i === 0 ? null : all[i - 1]!.upTo
      const on =
        finding.value != null &&
        (b.upTo == null || finding.value <= b.upTo) &&
        (from == null || finding.value > from)
      // the pad of the value read carries the value itself
      return { label: on ? finding.raw : '', color: b.color, on }
    })
  const byAnswer = colors as Record<string, string>
  return (finding.options ?? Object.keys(colors))
    .filter((o) => byAnswer[o])
    .map((o) => ({ label: say(o), color: byAnswer[o]!, on: o === finding.raw }))
}

/** Black or white, whichever reads on a colour (for the label of a colour pad). */
export function inkOn(hex: string): '#111111' | '#ffffff' {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return '#111111'
  const [r, g, b] = [m[1]!, m[2]!, m[3]!].map((x) => parseInt(x, 16) / 255)
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  const l = 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!)
  return l > 0.42 ? '#111111' : '#ffffff'
}
