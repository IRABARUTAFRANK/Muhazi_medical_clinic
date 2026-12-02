import { describe, expect, it } from 'vitest'
import {
  ageParts,
  criticalText,
  draftOf,
  impossibleText,
  labFold,
  rangeOf,
  shownDecimals,
  shownUnit,
  spanText,
  toShown,
  unitChoiceOf,
  withUnit,
  type LabFinding,
  type LabRange,
} from './lab-catalogue'

const finding = (over: Partial<LabFinding> = {}): LabFinding => ({
  id: 'f',
  code: 'HGB',
  name: 'Haemoglobin',
  nameFr: 'Hémoglobine',
  loinc: '718-7',
  scale: 'QN',
  unit: 'g/dL',
  altUnit: 'g/L',
  altFactor: 10,
  reportAlt: false,
  decimals: 1,
  options: null,
  normalOptions: null,
  informational: false,
  hint: null,
  rangeNote: null,
  source: 'WHO 2024',
  confidence: 'high',
  ranges: [],
  ...over,
})
const men: LabRange = {
  id: 'r',
  sex: 'M',
  ageMinDays: 5475,
  ageMaxDays: null,
  low: 13,
  high: 17,
  critLow: 7,
  critHigh: 20,
  absLow: 1,
  absHigh: 25,
  note: null,
}

describe('the lab catalogue as the screens show it (0223)', () => {
  it('an age in days is written in days, months or years', () => {
    expect(ageParts(0)).toEqual({ n: 0, unit: 'd' })
    expect(ageParts(7)).toEqual({ n: 7, unit: 'd' })
    expect(ageParts(30)).toEqual({ n: 1, unit: 'mo' })
    expect(ageParts(180)).toEqual({ n: 6, unit: 'mo' })
    expect(ageParts(365)).toEqual({ n: 1, unit: 'y' })
    expect(ageParts(730)).toEqual({ n: 2, unit: 'y' })
    expect(ageParts(5475)).toEqual({ n: 15, unit: 'y' })
    expect(ageParts(6570)).toEqual({ n: 18, unit: 'y' })
  })

  it('a finding is shown in the unit the laboratory chose, its ranges with it', () => {
    const usual = finding()
    expect(shownUnit(usual)).toBe('g/dL')
    expect(spanText(usual, men.low, men.high)).toBe('13.0 – 17.0')
    expect(criticalText(usual, men)).toBe('≤ 7.0 · ≥ 20.0')
    expect(impossibleText(usual, men)).toBe('< 1.0 · > 25.0')
    const intl = finding({ reportAlt: true })
    expect(shownUnit(intl)).toBe('g/L')
    expect(shownDecimals(intl)).toBe(0)
    expect(spanText(intl, men.low, men.high)).toBe('130 – 170')
    expect(criticalText(intl, men)).toBe('≤ 70 · ≥ 200')
  })

  it('glucose in mg/dL without decimals is mmol/L with two', () => {
    const glu = finding({
      unit: 'mg/dL',
      altUnit: 'mmol/L',
      altFactor: 0.0555,
      decimals: 0,
      reportAlt: true,
    })
    expect(shownDecimals(glu)).toBe(2)
    expect(toShown(glu, 99)).toBe(5.49)
    expect(spanText(glu, 70, 99)).toBe('3.89 – 5.49')
    expect(spanText(glu, null, 200)).toBe('≤ 11.10')
    expect(spanText(glu, 40, null)).toBe('≥ 2.22')
  })

  it('a range typed in the unit shown is kept in the main unit, and shown back the same', () => {
    const intl = finding({ reportAlt: true })
    const d = draftOf(intl, men)
    expect([d.fromN, d.fromUnit, d.toN, d.low, d.high]).toEqual(['15', 'y', '', '130', '170'])
    const r = rangeOf(intl, { ...d, low: '135', high: '175' })
    expect(r.ok && [r.value.low, r.value.high, r.value.ageMinDays, r.value.ageMaxDays]).toEqual([
      13.5,
      17.5,
      5475,
      null,
    ])
    // "from 2 years to under 6 years" ends the day before the sixth birthday
    const child = rangeOf(finding(), {
      ...draftOf(finding(), null),
      fromN: '2',
      toN: '6',
      low: '11',
      high: '14',
    })
    expect(child.ok && [child.value.ageMinDays, child.value.ageMaxDays, child.value.sex]).toEqual([
      730,
      2189,
      'ALL',
    ])
    // months, and a comma for the decimal point
    const baby = rangeOf(finding(), {
      ...draftOf(finding(), null),
      fromN: '1',
      fromUnit: 'mo',
      toN: '6',
      toUnit: 'mo',
      low: '9,5',
      high: '14',
    })
    expect(baby.ok && [baby.value.ageMinDays, baby.value.ageMaxDays, baby.value.low]).toEqual([
      30, 179, 9.5,
    ])
  })

  it('what is wrong with a range is told before it is sent', () => {
    const f = finding()
    const blank = draftOf(f, null)
    expect(rangeOf(f, blank)).toEqual({ ok: false, problem: 'empty' })
    expect(rangeOf(f, { ...blank, low: 'abc' })).toEqual({ ok: false, problem: 'number' })
    expect(rangeOf(f, { ...blank, low: '18', high: '17' })).toEqual({ ok: false, problem: 'order' })
    expect(rangeOf(f, { ...blank, low: '12', high: '16', critLow: '13' })).toEqual({
      ok: false,
      problem: 'order',
    })
    expect(rangeOf(f, { ...blank, low: '12', fromN: '6', toN: '2' })).toEqual({
      ok: false,
      problem: 'age',
    })
    expect(rangeOf(f, { ...blank, low: '12', fromN: 'x' })).toEqual({ ok: false, problem: 'age' })
    // only an upper limit is a range ("up to 200")
    expect(rangeOf(f, { ...blank, high: '200' }).ok).toBe(true)
  })

  it('the search ignores accents and capitals', () => {
    expect(labFold('  Numération  Formule sanguine ')).toBe('numeration formule sanguine')
    expect(labFold('Glycémie')).toBe('glycemie')
  })
})

describe('the unit of one value (0232)', () => {
  const glucose = { unit: 'mg/dL', altUnit: 'mmol/L', altFactor: 0.0555, reportAlt: true }
  const sodium = { unit: 'mmol/L', altUnit: null, altFactor: null, reportAlt: false }

  it('reads the finding in the unit chosen for the value', () => {
    expect(shownUnit(withUnit(glucose, 'main'))).toBe('mg/dL')
    expect(shownUnit(withUnit(glucose, 'alt'))).toBe('mmol/L')
    // no choice: the laboratory's unit
    expect(shownUnit(withUnit(glucose, null))).toBe('mmol/L')
    expect(unitChoiceOf(glucose)).toBe('alt')
    expect(unitChoiceOf({ ...glucose, reportAlt: false })).toBe('main')
  })

  it('leaves a finding with one unit as it is', () => {
    expect(withUnit(sodium, 'alt')).toBe(sodium)
    expect(unitChoiceOf(sodium)).toBe('main')
  })
})
