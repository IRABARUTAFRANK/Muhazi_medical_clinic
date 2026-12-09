import { describe, expect, it } from 'vitest'
import { resources } from '@mmc/shared/i18n'
import type { Birth } from '@/lib/api/maternity'
import {
  addDays,
  babyMarks,
  birthFigures,
  daysBetween,
  expectedDate,
  nextContact,
  nowKigali,
  readingMarks,
  todayKigali,
  visitsAfter,
  visitToWrite,
  weeksOn,
} from './maternity'
import {
  cleanMat,
  MAT_FORMS,
  matFields,
  matFilled,
  matLines,
  matWords,
  toMatValues,
} from './maternity-forms'

describe('dates of a pregnancy', () => {
  it('counts the weeks and days from the last period', () => {
    expect(weeksOn('2026-01-01', '2026-01-01')).toEqual({ weeks: 0, days: 0 })
    expect(weeksOn('2026-01-01', '2026-03-28')).toEqual({ weeks: 12, days: 2 })
    expect(weeksOn('2026-01-01', '2026-10-08')).toEqual({ weeks: 40, days: 0 })
  })
  it('gives nothing without a date, before it, or long after', () => {
    expect(weeksOn(null, '2026-03-01')).toBeNull()
    expect(weeksOn('2026-03-02', '2026-03-01')).toBeNull()
    expect(weeksOn('2025-01-01', '2026-03-01')).toBeNull()
  })
  it('expects the birth 280 days after the last period', () => {
    expect(expectedDate('2026-01-01')).toBe('2026-10-08')
    expect(expectedDate(null)).toBeNull()
    expect(daysBetween('2026-01-01', expectedDate('2026-01-01')!)).toBe(280)
  })
  it('adds days across months and a leap day', () => {
    expect(addDays('2028-02-28', 2)).toBe('2028-03-01')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('reads the day and the hour in Kigali', () => {
    const lateEvening = new Date('2026-12-09T22:30:00Z')
    expect(todayKigali(lateEvening)).toBe('2026-12-10')
    expect(nowKigali(lateEvening)).toBe('2026-12-10T00:30')
  })
})

describe('antenatal contacts', () => {
  const lmp = '2026-01-01'
  it('asks the first contact today, also for a woman who starts late', () => {
    expect(nextContact(lmp, 0, '2026-02-01')).toEqual({ no: 1, dueOn: '2026-02-01', late: false })
    expect(nextContact(lmp, 0, '2026-06-01')).toEqual({ no: 1, dueOn: '2026-06-01', late: true })
  })
  it('sets the second contact at 20 weeks and marks it late two weeks after', () => {
    expect(nextContact(lmp, 1, '2026-04-01')).toEqual({ no: 2, dueOn: '2026-05-21', late: false })
    expect(nextContact(lmp, 1, '2026-06-04')).toEqual({ no: 2, dueOn: '2026-06-04', late: false })
    expect(nextContact(lmp, 1, '2026-06-05')?.late).toBe(true)
  })
  it('stops after the eighth contact or without the date', () => {
    expect(nextContact(lmp, 8, '2026-10-01')).toBeNull()
    expect(nextContact(null, 0, '2026-10-01')).toBeNull()
  })
})

describe('visits after birth', () => {
  const born = '2026-12-01'
  const states = (done: number[], today: string) =>
    visitsAfter(born, done, today).map((v) => v.state)
  it('sets them on day 3, day 7 and at 6 weeks', () => {
    expect(visitsAfter(born, [], born).map((v) => v.dueOn)).toEqual([
      '2026-12-04',
      '2026-12-08',
      '2027-01-12',
    ])
  })
  it('says later, due, late and done', () => {
    expect(states([], '2026-12-02')).toEqual(['later', 'later', 'later'])
    expect(states([], '2026-12-04')).toEqual(['due', 'later', 'later'])
    expect(states([], '2026-12-08')).toEqual(['late', 'due', 'later'])
    expect(states([1], '2026-12-16')).toEqual(['done', 'late', 'later'])
    expect(states([1, 2, 3], '2027-03-01')).toEqual(['done', 'done', 'done'])
  })
  it('picks the visit to write today', () => {
    expect(visitToWrite(born, [], '2026-12-02')).toBe(1)
    expect(visitToWrite(born, [1], '2026-12-09')).toBe(2)
    expect(visitToWrite(born, [1, 2], '2026-12-20')).toBe(3)
    expect(visitToWrite(born, [1, 2, 3], '2027-03-01')).toBe(3)
  })
})

describe('marks', () => {
  it('marks a baby born early, small, or with a low score', () => {
    expect(babyMarks({ weightG: 3200, apgar5: 9, outcome: 'alive' }, 39)).toEqual([])
    expect(babyMarks({ weightG: 2400, apgar5: 9, outcome: 'alive' }, 36)).toEqual([
      'early',
      'small',
    ])
    expect(babyMarks({ weightG: 1900, apgar5: 6, outcome: 'alive' }, null)).toEqual([
      'verySmall',
      'lowScore',
    ])
  })
  it('marks nothing on a stillborn baby', () => {
    expect(babyMarks({ weightG: 1500, apgar5: 0, outcome: 'stillborn_fresh' }, 30)).toEqual([])
  })
  it('marks a cold or hot newborn and fast breathing', () => {
    expect(readingMarks({ temp: '36.4', breathing: '48' })).toEqual(['cold'])
    expect(readingMarks({ temp: '37,8', breathing: '64' })).toEqual(['hot', 'fastBreathing'])
    expect(readingMarks({ temp: '36.5', breathing: '60' })).toEqual([])
    expect(readingMarks({})).toEqual([])
  })
})

describe('figures of the births of a period', () => {
  const baby = (o: Record<string, unknown>) => ({
    outcome: 'alive',
    sex: 'female',
    weightG: 3000,
    apgar5: 9,
    leftAs: 'home',
    details: {},
    ...o,
  })
  const birth = (o: Record<string, unknown>) =>
    ({ mode: 'svd', weeks: 39, motherLeft: 'home', babies: [baby({})], ...o }) as unknown as Birth
  it('counts births, babies and how they were born', () => {
    const f = birthFigures([
      birth({}),
      birth({ mode: 'cs_emergency', weeks: 35, babies: [baby({ sex: 'male', weightG: 2200 })] }),
      birth({
        mode: 'vacuum',
        motherLeft: 'transferred',
        babies: [
          baby({ apgar5: 5, details: { vaccines: ['bcg'] } }),
          baby({ outcome: 'stillborn_fresh', weightG: 1800 }),
        ],
      }),
    ])
    expect(f).toMatchObject({
      births: 3,
      babies: 4,
      alive: 3,
      stillborn: 1,
      girls: 2,
      boys: 1,
      normal: 1,
      assisted: 1,
      caesarean: 1,
      multiple: 1,
      small: 1,
      early: 1,
      lowScore: 1,
      mothersTransferred: 1,
      vaccinated: 1,
    })
    expect(f.meanWeight).toBe(Math.round((3000 + 2200 + 3000) / 3))
  })
  it('gives no mean weight without a baby', () => {
    expect(birthFigures([]).meanWeight).toBeNull()
  })
})

describe('the forms', () => {
  it('keep only what is filled in', () => {
    expect(matFilled('')).toBe(false)
    expect(matFilled([])).toBe(false)
    expect(matFilled('0')).toBe(true)
    expect(cleanMat({ a: ' 12 ', b: '', c: [], d: ['x'] })).toEqual({ a: '12', d: ['x'] })
    expect(toMatValues(null)).toEqual({})
  })
  it('say an answer in words', () => {
    const t = (k: string) => k
    const mode = matFields('delivery').find((f) => f.key === 'mode')!
    expect(matWords(t, mode, 'svd')).toBe('maternity.o.mode.svd')
    const vaccines = matFields('newborn').find((f) => f.key === 'vaccines')!
    expect(matWords(t, vaccines, ['bcg', 'polio0'])).toBe(
      'maternity.o.vaccines.bcg, maternity.o.vaccines.polio0',
    )
    expect(matWords(t, mode, '')).toBe('')
  })
  it('have their words in the three languages', () => {
    const missing: string[] = []
    for (const lang of ['en', 'fr', 'rw'] as const) {
      const words = (resources[lang].translation as unknown as { maternity: Words }).maternity
      const has = (path: string[]) =>
        typeof path.reduce<unknown>((o, k) => (o as Words | undefined)?.[k], words) === 'string'
      for (const [form, sections] of Object.entries(MAT_FORMS)) {
        for (const s of sections) {
          if (s.id && !has(['s', s.id])) missing.push(`${lang} s.${s.id}`)
          for (const f of s.fields) {
            if (!has(['f', f.key])) missing.push(`${lang} ${form} f.${f.key}`)
            if (f.unit && !has(['units', f.unit])) missing.push(`${lang} units.${f.unit}`)
            if (!f.raw)
              for (const o of f.options ?? [])
                if (!has(['o', f.set ?? f.key, o]))
                  missing.push(`${lang} ${form} o.${f.set ?? f.key}.${o}`)
          }
        }
      }
    }
    expect(missing).toEqual([])
  })
})

interface Words {
  [key: string]: string | Words
}

describe('what is written, read back', () => {
  const t = (k: string) => k
  it('reads a day and an hour the local way', () => {
    const at = matFields('labour').find((f) => f.kind === 'datetime')!
    expect(matWords(t, at, '2026-12-09T11:48')).toBe('09/12/2026 11:48')
    const next = matFields('contact').find((f) => f.kind === 'date')!
    expect(matWords(t, next, '2026-12-12')).toBe('12/12/2026')
  })
  it('reads the two figures of a blood pressure as one', () => {
    const lines = matLines(t, 'contact', { bpSys: '118', bpDia: '76', weight: '71' })
    expect(lines).toContainEqual(['maternity.col.bp (maternity.units.mmHg)', '118/76'])
    expect(lines.some(([label]) => label.includes('bpDia') || label.includes('bpSys'))).toBe(false)
    expect(matLines(t, 'contact', { bpDia: '76' })).toEqual([
      ['maternity.col.bp (maternity.units.mmHg)', '–/76'],
    ])
    expect(matLines(t, 'contact', {})).toEqual([])
  })
})
