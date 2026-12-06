import { describe, expect, it } from 'vitest'
import type { LabFinding, LabRange } from './lab-catalogue'
import {
  colorOf,
  colourPads,
  flagTone,
  inkOn,
  judge,
  pickRange,
  rangeBar,
  rangeNotes,
  type SavedRange,
} from './lab-result'

const range = (over: Partial<LabRange>): LabRange => ({
  id: Math.random().toString(36).slice(2),
  sex: 'ALL',
  ageMinDays: 0,
  ageMaxDays: null,
  low: null,
  high: null,
  critLow: null,
  critHigh: null,
  absLow: null,
  absHigh: null,
  note: null,
  ...over,
})
const finding = (over: Partial<LabFinding>): LabFinding => ({
  id: 'f',
  code: 'X',
  name: 'X',
  nameFr: null,
  loinc: null,
  scale: 'QN',
  unit: 'g/dL',
  altUnit: null,
  altFactor: null,
  reportAlt: false,
  decimals: 1,
  options: null,
  normalOptions: null,
  informational: false,
  hint: null,
  rangeNote: null,
  source: null,
  confidence: 'high',
  ranges: [],
  ...over,
})
const Y = 365
const HGB = finding({
  code: 'HGB',
  name: 'Haemoglobin',
  altUnit: 'g/L',
  altFactor: 10,
  ranges: [
    range({
      ageMinDays: 0,
      ageMaxDays: 15 * Y - 1,
      low: 11,
      high: 14,
      critLow: 7,
      critHigh: 20,
      absLow: 1,
      absHigh: 25,
    }),
    range({
      sex: 'M',
      ageMinDays: 15 * Y,
      low: 13,
      high: 17,
      critLow: 7,
      critHigh: 20,
      absLow: 1,
      absHigh: 25,
    }),
    range({
      sex: 'F',
      ageMinDays: 15 * Y,
      low: 12,
      high: 15.5,
      critLow: 7,
      critHigh: 20,
      absLow: 1,
      absHigh: 25,
    }),
    range({
      sex: 'F',
      ageMinDays: 12 * Y,
      ageMaxDays: 55 * Y,
      low: 11,
      high: 14,
      critLow: 7,
      critHigh: 20,
      absLow: 1,
      absHigh: 25,
      note: 'pregnant, 1st trimester',
    }),
  ],
})

describe('a laboratory value judged for the patient (0224)', () => {
  it('the range is the one of the patient’s sex and age; a note is chosen, never assumed', () => {
    expect(pickRange(HGB, 'F', 30 * Y)?.low).toBe(12)
    expect(pickRange(HGB, 'M', 30 * Y)?.low).toBe(13)
    expect(pickRange(HGB, 'F', 8 * Y)?.high).toBe(14)
    expect(pickRange(HGB, 'F', 30 * Y, 'pregnant, 1st trimester')?.low).toBe(11)
    expect(rangeNotes(HGB, 'F', 30 * Y)).toEqual(['', 'pregnant, 1st trimester'])
    expect(rangeNotes(HGB, 'M', 30 * Y)).toEqual([])
    // sex not recorded: an adult has no range of everyone's here
    expect(pickRange(HGB, null, 30 * Y)).toBeNull()
    // age not recorded: only a range for all ages applies
    expect(pickRange(HGB, 'F', null)).toBeNull()
  })

  it('normal, low, high and critical: the two normal limits are normal, the critical ones critical', () => {
    const flag = (v: string, sex: 'M' | 'F' = 'F') => {
      const j = judge(HGB, sex, 30 * Y, v)
      return j?.ok ? j.flag : j?.problem
    }
    expect(flag('12')).toBe('N')
    expect(flag('15.5')).toBe('N')
    expect(flag('11.9')).toBe('L')
    expect(flag('15.6')).toBe('H')
    expect(flag('7')).toBe('LL')
    expect(flag('20')).toBe('HH')
    expect(flag('12.5', 'M')).toBe('L')
    expect(flag('9,2')).toBe('L')
    expect(flag('<8')).toBe('L')
    expect(judge(HGB, 'F', 30 * Y, '  ')).toBeNull()
  })

  it('an impossible value and a word for a number are refused', () => {
    expect(judge(HGB, 'F', 30 * Y, '92')).toEqual({ ok: false, problem: 'impossible' })
    expect(judge(HGB, 'F', 30 * Y, '0.5')).toEqual({ ok: false, problem: 'impossible' })
    expect(judge(HGB, 'F', 30 * Y, 'low')).toEqual({ ok: false, problem: 'number' })
  })

  it('a value typed in the other unit is judged against the same limits', () => {
    const gl = { ...HGB, reportAlt: true }
    const j = judge(gl, 'F', 30 * Y, '92')
    expect(j?.ok && [j.flag, j.shown]).toEqual(['L', 92])
    expect(judge(gl, 'F', 30 * Y, '9.2')).toEqual({ ok: false, problem: 'impossible' })
  })

  it('no range for this patient: the value is kept, said to have none', () => {
    const j = judge(HGB, null, 30 * Y, '12')
    expect(j?.ok && j.flag).toBe('UNRANGED')
  })

  it('a grade or a choice: the normal answers are normal, the others abnormal; a colour comes with it', () => {
    const glu = finding({
      scale: 'ORD',
      unit: null,
      options: ['Negative', 'Trace', '1+', '2+'],
      normalOptions: ['Negative'],
      colors: { Negative: '#86cfd6', '2+': '#a9a04c' },
    })
    expect(judge(glu, 'F', 30 * Y, 'negative')).toMatchObject({
      ok: true,
      flag: 'N',
      color: '#86cfd6',
    })
    expect(judge(glu, 'F', 30 * Y, '2+')).toMatchObject({ ok: true, flag: 'A', color: '#a9a04c' })
    expect(judge(glu, 'F', 30 * Y, '5+')).toEqual({ ok: false, problem: 'option' })
    const group = finding({
      scale: 'NOM',
      options: ['A', 'B', 'AB', 'O'],
      normalOptions: [],
      informational: true,
    })
    expect(judge(group, 'F', 30 * Y, 'O')).toMatchObject({ ok: true, flag: 'INFO' })
  })

  it('a number read by colour takes the colour of the band it falls in', () => {
    const ph = {
      bands: [
        { upTo: 5.25, color: '#f08b3d' },
        { upTo: 6.25, color: '#f0c43d' },
        { upTo: null, color: '#2f7ea1' },
      ],
    }
    expect(colorOf(ph, 'QN', 5, '5')).toBe('#f08b3d')
    expect(colorOf(ph, 'QN', 6, '6')).toBe('#f0c43d')
    expect(colorOf(ph, 'QN', 6.25, '6.25')).toBe('#f0c43d')
    expect(colorOf(ph, 'QN', 8.5, '8.5')).toBe('#2f7ea1')
    expect(colorOf(null, 'QN', 6, '6')).toBeNull()
  })

  it('the bar places a value in its zone, whatever the size of the numbers', () => {
    const r: SavedRange = {
      low: 12,
      high: 15.5,
      critLow: 7,
      critHigh: 20,
      sex: 'F',
      ageMinDays: 0,
      ageMaxDays: null,
      note: null,
    }
    const bar = rangeBar(13.75, r)!
    expect(bar.zones.map((z) => z.zone)).toEqual(['LL', 'L', 'N', 'H', 'HH'])
    expect(bar.zones.reduce((s, z) => s + z.width, 0)).toBeCloseTo(100)
    // the middle of the normal range is the middle of the bar
    expect(bar.at).toBeCloseTo(50)
    const at = (v: number) => rangeBar(v, r)!.at
    expect(at(9.2)).toBeGreaterThan(15)
    expect(at(9.2)).toBeLessThan(30)
    expect(at(6)).toBeLessThan(15)
    expect(at(25)).toBeGreaterThan(85)
    expect(at(12)).toBeLessThan(at(13))
    // only an upper limit ("up to 200"): no low side
    const chol: SavedRange = {
      low: null,
      high: 200,
      critLow: null,
      critHigh: null,
      sex: 'ALL',
      ageMinDays: 0,
      ageMaxDays: null,
      note: null,
    }
    expect(rangeBar(150, chol)!.zones.map((z) => z.zone)).toEqual(['N', 'H'])
    expect(rangeBar(260, chol)!.at).toBeGreaterThan(78)
    // nothing to place against
    expect(rangeBar(5, { ...chol, high: null })).toBeNull()
  })

  it('a mark is green, amber or red; the label on a colour stays readable', () => {
    expect(
      ['N', 'L', 'H', 'A', 'LL', 'HH', 'INFO', 'UNRANGED'].map((f) => flagTone(f as never)),
    ).toEqual(['ok', 'warn', 'warn', 'warn', 'crit', 'crit', 'plain', 'plain'])
    expect(inkOn('#1f1b1a')).toBe('#ffffff')
    expect(inkOn('#fbf2b3')).toBe('#111111')
  })

  it('the colours of a finding read by colour: the same pads on screen and on paper (0245)', () => {
    // one colour per answer: the answer read is the one "on", said in the person's language
    expect(
      colourPads(
        {
          colors: { Negative: '#7fd4d0', '2+': '#a8a040' },
          options: ['Negative', 'Trace', '2+'],
          raw: '2+',
          value: null,
        },
        (x) => (x === 'Negative' ? 'Négatif' : x),
      ),
    ).toEqual([
      { label: 'Négatif', color: '#7fd4d0', on: false },
      { label: '2+', color: '#a8a040', on: true },
    ])
    // bands of values: the band of the value carries the value itself
    expect(
      colourPads({
        colors: {
          bands: [
            { upTo: 5, color: '#f2a33a' },
            { upTo: 7, color: '#b7c24a' },
            { upTo: null, color: '#2e7f86' },
          ],
        },
        options: null,
        raw: '6.5',
        value: 6.5,
      }).map((p) => [p.label, p.on]),
    ).toEqual([
      ['', false],
      ['6.5', true],
      ['', false],
    ])
    expect(colourPads({ colors: null, options: null, raw: 'x', value: null })).toEqual([])
  })
})
