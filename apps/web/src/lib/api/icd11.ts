/**
 * 0218: the ICD-11 search. WHO serves ICD-11 through its ICD API, which needs the clinic's own
 * key; the Edge Function `icd11` holds that key and searches for the browser (only the words
 * typed are sent, never anything about a patient). Until the key is set the answer is
 * `configured: false` and the doctor types the ICD-11 code by hand. Sample mode: a short list
 * of common diagnoses, so the screens can be tried.
 */
import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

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
  const { data, error } = await supabase.functions.invoke('icd11', {
    body: { q: text, lang: lang === 'fr' ? 'fr' : 'en' },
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
  return {
    configured: true,
    items: (j.items ?? [])
      .filter((x) => x && typeof x.code === 'string' && typeof x.title === 'string')
      .map((x) => ({ code: x.code, title: x.title })),
    error: j.error ?? null,
  }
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
