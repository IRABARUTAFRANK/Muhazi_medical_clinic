import { describe, expect, it } from 'vitest'
import { csvRows, type Grid } from './document-grids'
import { dxCodesCsv, icd10Of, readDxGrid } from './dx-code-file'

const grid = (rows: unknown[][], name: string | null = null): Grid => ({
  name,
  rows: rows.map((cells, i) => ({ n: i + 1, cells })),
})

describe('a list of diagnosis codes read from a file (0220)', () => {
  it('a code is put in its shape: capitals, its point, no mark at the end', () => {
    expect(icd10Of(' a01.0 ')).toBe('A01.0')
    expect(icd10Of('A010')).toBe('A01.0')
    expect(icd10Of('A01')).toBe('A01')
    expect(icd10Of('G01*')).toBe('G01')
    expect(icd10Of('A17.0+')).toBe('A17.0')
    expect(icd10Of('Code')).toBe('')
    expect(icd10Of('1F40')).toBe('')
    expect(icd10Of('A00-B99')).toBe('')
    expect(icd10Of(null)).toBe('')
  })

  it('with a header row the columns are found by their names, in any order', () => {
    const p = readDxGrid(
      grid(
        [
          ['Rwanda ICD-10 diagnostic codes 2027'],
          ['Description', 'Chapter', 'Code'],
          ['Cholera', 'Certain infectious diseases', 'A00'],
          ['Typhoid fever', 'Certain infectious diseases', 'a01.0'],
          ['Essential hypertension', 'Diseases of the circulatory system', 'I10'],
        ],
        'List',
      ),
    )!
    expect(p.headerRow).toBe(2)
    expect(p.title).toBe('Rwanda ICD-10 diagnostic codes 2027')
    expect(p.sheet).toBe('List')
    expect(p.rows).toEqual([
      { row: 3, code: 'A00', text: 'Cholera', chapter: 'Certain infectious diseases' },
      { row: 4, code: 'A01.0', text: 'Typhoid fever', chapter: 'Certain infectious diseases' },
      {
        row: 5,
        code: 'I10',
        text: 'Essential hypertension',
        chapter: 'Diseases of the circulatory system',
      },
    ])
    expect(p.leftOut).toEqual([])
  })

  it('without a header, the column of codes and the column with the most text are taken', () => {
    const p = readDxGrid(
      grid([
        [1, 'A00', 'CHOLERA', 'x'],
        [2, 'A010', 'TYPHOID FEVER', 'x'],
        [3, 'B50.9', 'PLASMODIUM FALCIPARUM MALARIA, UNSPECIFIED', 'x'],
      ]),
    )!
    expect(p.headerRow).toBeNull()
    expect(p.rows.map((r) => [r.code, r.text, r.chapter])).toEqual([
      ['A00', 'CHOLERA', null],
      ['A01.0', 'TYPHOID FEVER', null],
      ['B50.9', 'PLASMODIUM FALCIPARUM MALARIA, UNSPECIFIED', null],
    ])
  })

  it('a heading line names the chapter of the rows under it; code and words in one cell are split', () => {
    const p = readDxGrid(
      grid([
        ['A00-B99 CERTAIN INFECTIOUS AND PARASITIC DISEASES'],
        ['A00 CHOLERA'],
        ['A01.0 - TYPHOID FEVER'],
        ['I00-I99 DISEASES OF THE CIRCULATORY SYSTEM'],
        ['I10 ESSENTIAL (PRIMARY) HYPERTENSION'],
      ]),
    )!
    expect(p.rows.map((r) => [r.code, r.text, r.chapter])).toEqual([
      ['A00', 'CHOLERA', 'A00-B99 CERTAIN INFECTIOUS AND PARASITIC DISEASES'],
      ['A01.0', 'TYPHOID FEVER', 'A00-B99 CERTAIN INFECTIOUS AND PARASITIC DISEASES'],
      ['I10', 'ESSENTIAL (PRIMARY) HYPERTENSION', 'I00-I99 DISEASES OF THE CIRCULATORY SYSTEM'],
    ])
  })

  it('rows that are not a code with words, and a code met twice, are left out and told', () => {
    const p = readDxGrid(
      grid([
        ['Code', 'Diagnosis'],
        ['A00', 'Cholera'],
        ['A01.0', ''],
        ['malaria', 'Malaria'],
        ['A00', 'Cholera again'],
        ['', ''],
        ['B50.9', 'Malaria'],
      ]),
    )!
    expect(p.rows.map((r) => r.code)).toEqual(['A00', 'B50.9'])
    expect(p.leftOut).toEqual([
      { row: 3, reason: 'noText', value: 'A01.0' },
      { row: 4, reason: 'badCode', value: 'malaria' },
      { row: 5, reason: 'duplicate', value: 'A00' },
    ])
  })

  it('a sheet without codes is not a list', () => {
    expect(readDxGrid(grid([['Notes'], ['Printed on 01/01/2027'], ['Page 1']]))).toBeNull()
  })

  it('the list downloaded as CSV is read back the same (commas and quotes kept)', () => {
    const rows = [
      { code: 'A00', text: 'CHOLERA', chapter: 'Certain infectious diseases' },
      {
        code: 'A01.4',
        text: 'PARATYPHOID FEVER, UNSPECIFIED',
        chapter: 'Certain infectious diseases',
      },
      { code: 'Q99.0', text: 'CHIMERA 46,XX/46,XY "TRUE"', chapter: null },
    ]
    const csv = dxCodesCsv(rows, ['Code', 'Description', 'Chapter'])
    expect(csv.startsWith('\uFEFFCode,Description,Chapter\r\n')).toBe(true)
    const back = readDxGrid({ name: null, rows: csvRows(csv) })!
    expect(back.rows.map((r) => ({ code: r.code, text: r.text, chapter: r.chapter }))).toEqual(rows)
    expect(back.leftOut).toEqual([])
  })
})
