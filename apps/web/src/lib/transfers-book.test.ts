import { describe, expect, it } from 'vitest'
import { BOOK_START, finds, periodDays, readByYears, yearParts } from './transfers-book'

describe('the Transfers page: periods and search (0274)', () => {
  it('a period is counted back from today', () => {
    expect(periodDays('month', '2026-12-11')).toEqual({ from: '2026-12-01', to: '2026-12-11' })
    expect(periodDays('quarter', '2026-12-11')).toEqual({ from: '2026-10-01', to: '2026-12-11' })
    expect(periodDays('quarter', '2027-01-20')).toEqual({ from: '2026-11-01', to: '2027-01-20' })
    expect(periodDays('year', '2026-12-11')).toEqual({ from: '2026-01-01', to: '2026-12-11' })
    expect(periodDays('all', '2026-12-11')).toEqual({ from: BOOK_START, to: '2026-12-11' })
  })

  it('chosen dates are taken as they are, in the right order, today when empty', () => {
    expect(periodDays('dates', '2026-12-11', { from: '2026-03-02', to: '2026-04-01' })).toEqual({
      from: '2026-03-02',
      to: '2026-04-01',
    })
    expect(periodDays('dates', '2026-12-11', { from: '2026-04-01', to: '2026-03-02' })).toEqual({
      from: '2026-03-02',
      to: '2026-04-01',
    })
    expect(periodDays('dates', '2026-12-11', { from: '', to: '' })).toEqual({
      from: '2026-12-11',
      to: '2026-12-11',
    })
  })

  it('a long period is cut into its calendar years', () => {
    expect(yearParts('2025-01-01', '2027-02-03')).toEqual([
      { from: '2025-01-01', to: '2025-12-31' },
      { from: '2026-01-01', to: '2026-12-31' },
      { from: '2027-01-01', to: '2027-02-03' },
    ])
    expect(yearParts('2026-10-01', '2026-12-11')).toEqual([
      { from: '2026-10-01', to: '2026-12-11' },
    ])
    expect(yearParts('2026-12-11', '2026-10-01')).toEqual([])
  })

  it('every year is read once and the rows come newest first, none twice', async () => {
    const asked: string[] = []
    const rows = await readByYears(
      async (from, to) => {
        asked.push(`${from}/${to}`)
        return from.startsWith('2025')
          ? [{ id: 'a', at: '2025-06-01T08:00:00Z' }]
          : [
              { id: 'c', at: '2026-12-10T08:00:00Z' },
              { id: 'b', at: '2026-02-01T08:00:00Z' },
              { id: 'c', at: '2026-12-10T08:00:00Z' },
            ]
      },
      '2025-01-01',
      '2026-12-11',
    )
    expect(asked).toEqual(['2025-01-01/2025-12-31', '2026-01-01/2026-12-11'])
    expect(rows.map((r) => r.id)).toEqual(['c', 'b', 'a'])
  })

  it('a search finds every word typed, whatever the capitals and the accents', () => {
    const says = ['Mukamana Alice', 'MMC-000124', 'TRF-2026-000003', 'Hôpital de Gahini', null]
    expect(finds(says, '')).toBe(true)
    expect(finds(says, 'alice')).toBe(true)
    expect(finds(says, 'ALICE gahini')).toBe(true)
    expect(finds(says, 'hopital')).toBe(true)
    expect(finds(says, '000003')).toBe(true)
    expect(finds(says, 'alice kibungo')).toBe(false)
  })
})
