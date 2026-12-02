/**
 * 0218: the ICD-11 search. WHO serves ICD-11 through its ICD API, which needs the clinic's own
 * key; the Edge Function `icd11` holds that key and searches for the browser (only the words
 * typed are sent, never anything about a patient). Until the key is set the answer is
 * `configured: false` and the doctor types the ICD-11 code by hand. Sample mode: a short list
 * of common diagnoses, so the screens can be tried.
 *
 * 0222: ICD-11 is kept at the clinic. The search asks the clinic's own database first
 * (icd11_search): the same words asked before are answered there, and once the whole WHO list
 * is kept every match is. WHO is asked only when the database says so (`ask`: the whole list is
 * not kept yet, or nothing matches); what WHO answers is kept by the Edge Function. When WHO
 * cannot be reached, what the clinic keeps is shown, and said. The manager's page shows what is
 * kept and fetches the whole list in steps (icd11_status, `action: "sync"`).
 */
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'

export interface Icd11Item {
  code: string
  title: string
}
export interface Icd11Answer {
  /** False: the clinic's WHO key is not set (or the function is not deployed) yet. */
  configured: boolean
  items: Icd11Item[]
  /** The search could not be made just now (no internet, WHO not answering). */
  error?: string | null
  /** Where the lines come from: the clinic's own copy, or WHO just now. */
  source?: 'clinic' | 'who'
  /** WHO could not be asked just now: the lines are those kept at the clinic. */
  whoDown?: boolean
}

/** What the clinic's own copy answers: its lines, and whether WHO still has to be asked. */
export interface Icd11Kept {
  items: Icd11Item[]
  ask: boolean
}

/** A few ICD-11 codes for the sample app (ICD-11 MMS). */
const SAMPLE: Icd11Item[] = [
  { code: '1F40', title: 'Malaria due to Plasmodium falciparum' },
  { code: '1F4Z', title: 'Malaria, unspecified' },
  { code: '1A07', title: 'Typhoid fever' },
  { code: '1A40', title: 'Gastroenteritis or colitis without specification of infectious agent' },
  { code: 'CA40', title: 'Pneumonia' },
  // two codes joined, as WHO answers for a disease with its cause: wider than the others
  { code: '1C12.0/CA40.0Y', title: 'Pneumonia due to whooping cough due to Bordetella pertussis' },
  { code: 'CA07.0', title: 'Acute upper respiratory infection, site unspecified' },
  { code: 'CA23', title: 'Asthma' },
  { code: 'BA00', title: 'Essential hypertension' },
  { code: '5A11', title: 'Type 2 diabetes mellitus' },
  { code: 'GC08', title: 'Urinary tract infection, site not specified' },
  { code: 'DA42', title: 'Gastritis' },
  { code: '8A80', title: 'Migraine' },
  { code: 'ME84', title: 'Spinal pain' },
  { code: 'MG26', title: 'Fever of other or unknown origin' },
]

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const itemsOf = (list: unknown): Icd11Item[] =>
  (Array.isArray(list) ? list : [])
    .filter(
      (x): x is Icd11Item =>
        !!x && typeof x.code === 'string' && typeof x.title === 'string' && x.code !== '',
    )
    .map((x) => ({ code: x.code, title: x.title }))

/** True once the database said it keeps no ICD-11 yet (before its 0222 update). */
let noKept = false

/** The clinic's own copy (null: this database keeps none yet, or it could not be asked). */
async function searchKept(text: string, lang: string): Promise<Icd11Kept | null> {
  if (!supabase || noKept) return null
  const { data, error } = await supabase.rpc('icd11_search', { p_q: text, p_lang: lang })
  if (error) {
    if (isMissingFunction(error)) noKept = true
    return null
  }
  const d = (data ?? {}) as { items?: unknown; ask?: unknown }
  return { items: itemsOf(d.items), ask: d.ask !== false }
}

/** WHO, through the Edge Function (which keeps what WHO answers). */
async function searchWho(text: string, lang: string): Promise<Icd11Answer> {
  if (!supabase) return { configured: false, items: [] }
  const { data, error } = await supabase.functions.invoke('icd11', {
    body: { q: text, lang },
  })
  if (error) {
    // not deployed yet (404), or the function refused: the code is typed by hand meanwhile
    const status = (error as { context?: { status?: number } }).context?.status
    if (status === 404) return { configured: false, items: [] }
    let message = error.message
    try {
      const j = (await (error as { context?: Response }).context?.json?.()) as
        { error?: string } | undefined
      if (j?.error) message = j.error
    } catch {
      // the answer had no body to read
    }
    return { configured: true, items: [], error: message }
  }
  const j = (data ?? {}) as Partial<Icd11Answer> & { error?: string }
  if (j.configured === false) return { configured: false, items: [] }
  return { configured: true, items: itemsOf(j.items), error: j.error ?? null }
}

/**
 * What the doctor is shown, from the clinic's copy and from WHO: WHO's lines when it answered
 * with some; else the clinic's (said to be the clinic's when WHO could not be asked); else what
 * WHO said (nothing found, not connected, or why it failed).
 */
export function settleIcd11(kept: Icd11Kept | null, who: Icd11Answer): Icd11Answer {
  const answered = who.configured && !who.error
  if (answered && who.items.length > 0) return { ...who, source: 'who' }
  if (kept && kept.items.length > 0)
    return { configured: true, items: kept.items, source: 'clinic', whoDown: !answered }
  return who
}

export async function searchIcd11(q: string, lang: string): Promise<Icd11Answer> {
  const text = q.trim()
  if (text.length < 2) return { configured: true, items: [] }
  if (!supabase) {
    const words = fold(text).split(/\s+/).filter(Boolean)
    return {
      configured: true,
      items: SAMPLE.filter((x) => words.every((w) => fold(`${x.code} ${x.title}`).includes(w))),
    }
  }
  const language = lang === 'fr' ? 'fr' : 'en'
  const kept = await searchKept(text, language)
  if (kept && !kept.ask) return { configured: true, items: kept.items, source: 'clinic' }
  return settleIcd11(kept, await searchWho(text, language))
}

/** The search as the doctor types (asked once the typing pauses: the caller passes that text). */
export function useIcd11Search(q: string, lang: string, enabled = true) {
  const text = q.trim()
  return useQuery({
    queryKey: ['icd11', lang, text.toLowerCase()],
    enabled: enabled && text.length >= 2,
    staleTime: 10 * 60_000,
    retry: false,
    queryFn: () => searchIcd11(text, lang),
  })
}

// ---------------------------------------------------------------- what is kept (the manager)
export interface Icd11Status {
  /** Codes kept at the clinic, and those of them that are of the whole list. */
  kept: number
  whole: number
  /** Searches whose answer is kept. */
  searches: number
  /** The WHO version the whole list is of (null: the whole list is not kept). */
  release: string | null
  completeAt: string | null
  /** WHO's latest version when it was last asked, and when that was. */
  latest: string | null
  checkedAt: string | null
  /** A fetch of the whole list under way: its version, entries still to read and read. */
  syncRelease: string | null
  pending: number
  read: number
  error: string | null
  /** The database asks WHO by itself (a weekly check, a new list in the background). */
  scheduled: boolean
}
export interface Icd11Step {
  configured: boolean
  upToDate: boolean
  complete: boolean
  release: string | null
  error: string | null
}

const STATUS_KEY = ['icd11', 'status'] as const
const text = (v: unknown) => (typeof v === 'string' && v ? v : null)

// sample mode: a fetch of three steps
const sample: Icd11Status = {
  kept: SAMPLE.length,
  whole: 0,
  searches: 6,
  release: null,
  completeAt: null,
  latest: null,
  checkedAt: null,
  syncRelease: null,
  pending: 0,
  read: 0,
  error: null,
  scheduled: false,
}

/** What the clinic keeps of ICD-11 (null: this database keeps none yet). */
export function useIcd11Status() {
  return useQuery({
    queryKey: STATUS_KEY,
    // a fetch under way (here or by the schedule) is followed
    refetchInterval: (q) => (q.state.data?.syncRelease ? 20_000 : false),
    queryFn: async (): Promise<Icd11Status | null> => {
      if (!supabase) return { ...sample }
      const { data, error } = await supabase.rpc('icd11_status')
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      const d = (data ?? {}) as Record<string, unknown>
      return {
        kept: Number(d.kept ?? 0),
        whole: Number(d.whole ?? 0),
        searches: Number(d.searches ?? 0),
        release: text(d.release),
        completeAt: text(d.completeAt),
        latest: text(d.latest),
        checkedAt: text(d.checkedAt),
        syncRelease: text(d.syncRelease),
        pending: Number(d.pending ?? 0),
        read: Number(d.read ?? 0),
        error: text(d.error),
        scheduled: d.scheduled === true,
      }
    },
  })
}

/**
 * One step of the update of the whole list: WHO is asked for its latest version and, when the
 * clinic's copy is not of that version, a part of the list is read and kept. Called again and
 * again until `complete` (or `upToDate`).
 */
export function useIcd11Sync() {
  const qc = useQueryClient()
  return async (): Promise<Icd11Step> => {
    try {
      if (!supabase) {
        await new Promise((ok) => setTimeout(ok, 700))
        const now = new Date().toISOString()
        if (sample.release === '2026-01')
          return {
            configured: true,
            upToDate: true,
            complete: true,
            release: '2026-01',
            error: null,
          }
        sample.latest = '2026-01'
        sample.checkedAt = now
        sample.syncRelease = '2026-01'
        sample.read += 12_400
        sample.pending = Math.max(0, 37_200 - sample.read)
        sample.whole = Math.round(sample.read * 0.96)
        sample.kept = sample.whole + 2
        if (sample.pending > 0)
          return {
            configured: true,
            upToDate: false,
            complete: false,
            release: '2026-01',
            error: null,
          }
        Object.assign(sample, { release: '2026-01', completeAt: now, syncRelease: null, read: 0 })
        return {
          configured: true,
          upToDate: false,
          complete: true,
          release: '2026-01',
          error: null,
        }
      }
      const { data, error } = await supabase.functions.invoke('icd11', { body: { action: 'sync' } })
      if (error) {
        const status = (error as { context?: { status?: number } }).context?.status
        if (status === 404)
          return { configured: false, upToDate: false, complete: false, release: null, error: null }
        let message = error.message
        try {
          const j = (await (error as { context?: Response }).context?.json?.()) as
            { error?: string } | undefined
          if (j?.error) message = j.error
        } catch {
          // the answer had no body to read
        }
        return { configured: true, upToDate: false, complete: false, release: null, error: message }
      }
      const j = (data ?? {}) as Record<string, unknown>
      return {
        configured: j.configured !== false,
        upToDate: j.upToDate === true,
        complete: j.complete === true,
        release: text(j.release),
        error: text(j.error),
      }
    } finally {
      await qc.invalidateQueries({ queryKey: STATUS_KEY })
    }
  }
}

/** A line of the ICD-11 list kept at the clinic. */
export interface Icd11ListRow {
  code: string
  title: string
  chapter: string
  /** Of the whole WHO list (false: kept only because a search met it). */
  whole: boolean
}
export interface Icd11ListPart {
  /** Codes kept in all, and those the words and the chapter leave. */
  total: number
  found: number
  rows: Icd11ListRow[]
  release: string | null
  /** With the first part only: the chapters and how many codes each holds. */
  chapters: { name: string; n: number }[] | null
}

/** Lines asked for at a time. */
export const ICD11_LIST_STEP = 50

/** The chapter of a sample code, by its first character (ICD-11 MMS). */
const SAMPLE_CHAPTER: Record<string, string> = {
  '1': 'Certain infectious or parasitic diseases',
  '5': 'Endocrine, nutritional or metabolic diseases',
  '8': 'Diseases of the nervous system',
  B: 'Diseases of the circulatory system',
  C: 'Diseases of the respiratory system',
  D: 'Diseases of the digestive system',
  G: 'Diseases of the genitourinary system',
  M: 'Symptoms, signs or clinical findings, not elsewhere classified',
}

/**
 * 0231 · The ICD-11 codes kept at the clinic, read in parts of 50 in the order of the codes,
 * narrowed by words (every word found in the code, the titles or the index terms) and to one
 * chapter. The whole list is some 36,000 codes: the next part is asked for when wanted.
 */
export function useIcd11List(q: string, chapter: string | null, lang: string, enabled = true) {
  const words = q.trim()
  return useInfiniteQuery({
    queryKey: ['icd11', 'list', words, chapter, lang],
    enabled,
    staleTime: 60_000,
    // what was shown stays while other words or another chapter are asked for
    placeholderData: keepPreviousData,
    initialPageParam: 0,
    queryFn: async ({ pageParam }): Promise<Icd11ListPart> => {
      if (!supabase) {
        const all = SAMPLE.map((s) => ({
          ...s,
          chapter: SAMPLE_CHAPTER[s.code[0] ?? ''] ?? '',
          whole: true,
        })).sort((a, b) => a.code.localeCompare(b.code))
        const w = fold(words).split(/\s+/).filter(Boolean)
        const left = all.filter(
          (r) =>
            (chapter == null || r.chapter === chapter) &&
            w.every((x) => fold(`${r.code} ${r.title}`).includes(x)),
        )
        const counts = new Map<string, number>()
        for (const r of all) counts.set(r.chapter, (counts.get(r.chapter) ?? 0) + 1)
        return {
          total: all.length,
          found: left.length,
          rows: left.slice(pageParam, pageParam + ICD11_LIST_STEP),
          release: sample.release,
          chapters: pageParam === 0 ? [...counts].map(([name, n]) => ({ name, n })) : null,
        }
      }
      const { data, error } = await supabase.rpc('icd11_list', {
        p_q: words,
        p_chapter: chapter,
        p_lang: lang === 'fr' ? 'fr' : 'en',
        p_offset: pageParam,
        p_limit: ICD11_LIST_STEP,
      })
      if (error) throw apiError(error)
      const j = (data ?? {}) as Record<string, unknown>
      const rows = (Array.isArray(j.rows) ? j.rows : []) as Record<string, unknown>[]
      return {
        total: Number(j.total ?? 0),
        found: Number(j.found ?? 0),
        rows: rows.map((r) => ({
          code: String(r.code ?? ''),
          title: String(r.title ?? ''),
          chapter: String(r.chapter ?? ''),
          whole: r.whole === true,
        })),
        release: text(j.release),
        chapters: Array.isArray(j.chapters)
          ? (j.chapters as Record<string, unknown>[]).map((c) => ({
              name: String(c.name ?? ''),
              n: Number(c.n ?? 0),
            }))
          : null,
      }
    },
    getNextPageParam: (last, all) => {
      const got = all.reduce((n, p) => n + p.rows.length, 0)
      return got < last.found ? got : undefined
    },
  })
}
