/**
 * 0274 · The "Transfers" page (Frank: "a part where you may access all the transfers that were
 * made and their reports and associated patient and all details"): every transfer the clinic
 * keeps, found again by period and by words. The three kinds are the three registers the
 * database already serves: written for another facility (TRF-…), between two services of the
 * clinic (ITF-…), and the forms patients arrived with (REF-…).
 *
 * The registers answer for a period and hold at most 2,000 rows each, so a long period is read
 * year by year (see yearParts): nothing is left out of "Since the beginning".
 */
export const BOOK_KINDS = ['out', 'inside', 'received'] as const
export type BookKind = (typeof BOOK_KINDS)[number]

export const BOOK_PERIODS = ['month', 'quarter', 'year', 'all', 'dates'] as const
export type BookPeriod = (typeof BOOK_PERIODS)[number]

/** Before the first transfer the system could hold (the transfer note came in 2026). */
export const BOOK_START = '2025-01-01'

const pad = (n: number) => String(n).padStart(2, '0')

/** The days a period covers (yyyy-mm-dd, both included), counted back from `today`. */
export function periodDays(
  period: BookPeriod,
  today: string,
  chosen?: { from: string; to: string },
): { from: string; to: string } {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  if (period === 'month') return { from: `${today.slice(0, 8)}01`, to: today }
  if (period === 'quarter') {
    // this month and the two before it
    const first = new Date(Date.UTC(y, m - 3, 1))
    return { from: `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-01`, to: today }
  }
  if (period === 'year') return { from: `${y}-01-01`, to: today }
  if (period === 'dates') {
    const from = chosen?.from || today
    const to = chosen?.to || today
    return from <= to ? { from, to } : { from: to, to: from }
  }
  return { from: BOOK_START, to: today }
}

/** A period cut into its calendar years, oldest first (one reading of a register each). */
export function yearParts(from: string, to: string): { from: string; to: string }[] {
  if (!from || !to || from > to) return []
  const parts: { from: string; to: string }[] = []
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) {
    const a = `${y}-01-01`
    const b = `${y}-12-31`
    parts.push({ from: a < from ? from : a, to: b > to ? to : b })
  }
  return parts
}

/** Reads a register over a long period, year by year, newest first. */
export async function readByYears<T extends { id: string; at: string }>(
  read: (from: string, to: string) => Promise<T[]>,
  from: string,
  to: string,
): Promise<T[]> {
  const lists = await Promise.all(yearParts(from, to).map((p) => read(p.from, p.to)))
  const seen = new Set<string>()
  return lists
    .flat()
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .sort((a, b) => b.at.localeCompare(a.at))
}

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Does a row answer the words typed? Every word must be somewhere in what the row says. */
export function finds(says: readonly (string | null | undefined)[], query: string): boolean {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return true
  const hay = plain(says.filter(Boolean).join(' · '))
  return words.every((w) => hay.includes(w))
}
