/**
 * 0220: reads a list of diagnosis codes (ICD-10) the manager uploads, in any kind of file
 * lib/document-grids reads (Excel, CSV or text, a PDF with text, Word, a web page), the way the
 * medicine lists are read. Each row is a code and its words:
 *   - with a header row ("Code", "Description" / "Diagnosis" / "Libellé", and "Chapter" if the
 *     file has one), the columns are found by their names;
 *   - without one, the column whose cells are codes is the code column and the column with the
 *     most text beside it holds the words; a single cell "A01.0 Typhoid fever" is split;
 *   - a line without a code that reads "A00-B99 Certain infectious…" or "Chapter I …" is the
 *     heading of the rows under it.
 * A code written without its point ("A010") gets it ("A01.0"); "*" and "+" marks are dropped.
 * Rows that are not a code with words, and a code met twice, are left out and told.
 */
import { DocumentError, loadDocument, type DocumentProblem, type Grid } from '@/lib/document-grids'
import { pdfToGrid } from '@/lib/price-list-file'

export interface DxCodeRow {
  /** The file's row number. */
  row: number
  code: string
  text: string
  /** The heading the code sits under, when the file says it. */
  chapter: string | null
}
export type DxLeftOutReason = 'badCode' | 'noText' | 'duplicate'
export interface DxLeftOut {
  row: number
  reason: DxLeftOutReason
  value: string
}
export interface ParsedDxCodeFile {
  rows: DxCodeRow[]
  leftOut: DxLeftOut[]
  sheet: string | null
  /** The file's row number of the header (null: the file has none). */
  headerRow: number | null
  /** A title above the list, to suggest a name. */
  title: string | null
}

export type DxCodeFileProblem = Exclude<DocumentProblem, 'noTable'> | 'noCodes'
export class DxCodeFileError extends Error {
  readonly problem: DxCodeFileProblem
  constructor(problem: DxCodeFileProblem) {
    super(problem)
    this.name = 'DxCodeFileError'
    this.problem = problem
  }
}

const ICD10 = /^[A-Z]\d\d(\.[0-9A-Z]{1,4})?$/
/** "a010" → "A01.0", "G01*" → "G01", " A01 .0 " → "A01.0"; '' when it is not a code. */
export function icd10Of(raw: string | null | undefined): string {
  let c = (raw ?? '')
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[*+†‡]+$/, '')
    .replace(/\.$/, '')
  if (/^[A-Z]\d\d[0-9A-Z]{1,4}$/.test(c) && /^[A-Z]\d\d\d/.test(c))
    c = `${c.slice(0, 3)}.${c.slice(3)}`
  return ICD10.test(c) ? c : ''
}

/** "A01.0 Typhoid fever" / "A01.0 - Typhoid fever" in one cell. */
const JOINED = /^([A-Za-z]\d\d(?:\.?[0-9A-Za-z]{1,4})?[*+†]?)\s*[-–—:·]?\s+(\S.*)$/
/** A heading: a range of codes ("A00-B99 …", "(A00–A09) …") or "Chapter I …". */
const HEADING = /^\(?[A-Z]\d\d\s*[-–—]\s*[A-Z]\d\d\)?|^(chapter|chapitre|block|bloc)\b/i

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
const has = (h: string, words: string[]) => h.split(' ').some((p) => words.includes(p))

type Col = 'code' | 'text' | 'chapter'
function columnOf(header: string): Col | null {
  const h = norm(header)
  if (!h || h.length > 60) return null
  if (has(h, ['chapter', 'chapitre', 'group', 'groupe', 'block', 'bloc', 'category', 'categorie']))
    return 'chapter'
  if (has(h, ['code', 'codes', 'icd', 'cim', 'icd10', 'cim10'])) return 'code'
  if (
    has(h, [
      'description',
      'diagnosis',
      'diagnostic',
      'diagnoses',
      'title',
      'titre',
      'name',
      'nom',
      'libelle',
      'designation',
      'term',
      'disease',
      'maladie',
      'text',
      'words',
    ])
  )
    return 'text'
  return null
}

function cellText(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v.replace(/\s+/g, ' ').trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if (Array.isArray(o.richText))
      return cellText((o.richText as { text?: string }[]).map((x) => x.text ?? '').join(''))
    if ('result' in o) return cellText(o.result)
    if ('text' in o) return cellText(o.text)
  }
  return ''
}

/** The codes of one sheet or table (null: it holds no list of codes). */
export function readDxGrid(grid: Grid): ParsedDxCodeFile | null {
  const rows = grid.rows.map((r) => ({ n: r.n, cells: r.cells.map(cellText) }))
  // a header row among the first 40: it names a code column and a column of words
  let header: { at: number; cols: Map<Col, number> } | null = null
  for (const [at, r] of rows.slice(0, 40).entries()) {
    const cols = new Map<Col, number>()
    r.cells.forEach((c, i) => {
      const col = c ? columnOf(c) : null
      if (col && !cols.has(col)) cols.set(col, i)
    })
    // a row of the list itself is never the header ("A01 | Typhoid fever")
    if (cols.has('code') && cols.has('text') && !r.cells.some((c) => icd10Of(c))) {
      header = { at, cols }
      break
    }
  }
  const body = header ? rows.slice(header.at + 1) : rows
  let codeCol = header?.cols.get('code') ?? -1
  let textCol = header?.cols.get('text') ?? -1
  const chapterCol = header?.cols.get('chapter') ?? -1
  if (!header) {
    // no header: the column whose cells are codes, and the one with the most text beside it
    const hits = new Map<number, number>()
    const sample = body.slice(0, 400)
    for (const r of sample)
      r.cells.forEach((c, i) => {
        if (icd10Of(c)) hits.set(i, (hits.get(i) ?? 0) + 1)
      })
    const best = [...hits.entries()].sort((a, b) => b[1] - a[1])[0]
    if (best && best[1] >= Math.min(3, sample.length)) {
      codeCol = best[0]
      const weight = new Map<number, number>()
      for (const r of sample)
        if (icd10Of(r.cells[codeCol]))
          r.cells.forEach((c, i) => {
            if (i !== codeCol && c) weight.set(i, (weight.get(i) ?? 0) + c.length)
          })
      textCol = [...weight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1
    }
  }

  const out: DxCodeRow[] = []
  const leftOut: DxLeftOut[] = []
  const seen = new Set<string>()
  let heading: string | null = null
  for (const r of body) {
    const filled = r.cells.filter(Boolean)
    if (filled.length === 0) continue
    let rawCode = codeCol >= 0 ? (r.cells[codeCol] ?? '') : ''
    let text = textCol >= 0 ? (r.cells[textCol] ?? '') : ''
    // one cell holding the code and its words
    const joined = JOINED.exec(rawCode || (codeCol < 0 ? filled[0]! : ''))
    if (joined && icd10Of(joined[1]) && !HEADING.test(joined[0])) {
      rawCode = joined[1]!
      text ||= joined[2]!
    }
    const code = icd10Of(rawCode)
    if (!code) {
      const line = filled.join(' ')
      if (HEADING.test(line) || (filled.length === 1 && !rawCode && line.length <= 200)) {
        // a heading of the list ("A00-B99 Certain infectious and parasitic diseases")
        if (HEADING.test(line)) heading = line.slice(0, 200)
        continue
      }
      // a row of the table that is not a code (its code cell says something else)
      if (rawCode && codeCol >= 0) leftOut.push({ row: r.n, reason: 'badCode', value: rawCode })
      continue
    }
    if (!text && textCol < 0)
      text =
        r.cells
          .filter((c, i) => c && i !== codeCol && i !== chapterCol)
          .sort((a, b) => b.length - a.length)[0] ?? ''
    text = text.slice(0, 300).trim()
    if (!text) {
      leftOut.push({ row: r.n, reason: 'noText', value: code })
      continue
    }
    if (seen.has(code)) {
      leftOut.push({ row: r.n, reason: 'duplicate', value: code })
      continue
    }
    seen.add(code)
    const chapter = (chapterCol >= 0 ? r.cells[chapterCol] : '') || heading
    out.push({ row: r.n, code, text, chapter: chapter ? chapter.slice(0, 200) : null })
  }
  if (out.length === 0) return null
  const above = header ? rows.slice(0, header.at) : rows.slice(0, 5)
  const title =
    [
      ...(grid.above ?? []),
      ...above.flatMap((r) => (r.cells.some((c) => icd10Of(c)) ? [] : r.cells)),
    ]
      .map((x) => x.trim())
      .find((x) => x.length > 8 && x.length <= 120 && !HEADING.test(x)) ?? null
  return {
    rows: out,
    leftOut,
    sheet: grid.name,
    headerRow: header ? rows[header.at]!.n : null,
    title,
  }
}

/** Reads the file the manager chose. Throws DxCodeFileError with what went wrong. */
export async function readDxCodeFile(file: File): Promise<ParsedDxCodeFile> {
  let grids: Grid[]
  try {
    grids = (await loadDocument(file, pdfToGrid)).grids
  } catch (e) {
    const problem = e instanceof DocumentError ? e.problem : 'unreadable'
    throw new DxCodeFileError(problem === 'noTable' ? 'noCodes' : problem)
  }
  // the sheet with the most codes is the list; the others are its notes
  let best: ParsedDxCodeFile | null = null
  for (const g of grids) {
    const parsed = readDxGrid(g)
    if (parsed && (!best || parsed.rows.length > best.rows.length)) best = parsed
  }
  if (!best) throw new DxCodeFileError('noCodes')
  return best
}

const csvCell = (s: string) => (/[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
/** The list as a CSV file Excel opens (Code, Description, Chapter), to change and upload again. */
export function dxCodesCsv(
  rows: readonly { code: string; text: string; chapter?: string | null }[],
  headers: [string, string, string],
): string {
  const lines = [headers.map(csvCell).join(',')]
  for (const r of rows) lines.push([r.code, r.text, r.chapter ?? ''].map(csvCell).join(','))
  // the mark at the start tells Excel the accents are UTF-8
  return `\uFEFF${lines.join('\r\n')}\r\n`
}
