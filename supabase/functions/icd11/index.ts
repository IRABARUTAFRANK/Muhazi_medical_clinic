// Muhazi Medical Clinic System — Edge Function `icd11` (0218, 0222)
// A doctor choosing a diagnosis may search ICD-11 (the WHO classification). WHO serves ICD-11
// through its ICD API (https://icd.who.int/icdapi), which asks for a client id and secret the
// clinic gets by registering there. This function keeps them out of the browser: it checks the
// caller is a signed-in, active staff member, gets a token from WHO (kept in memory until it
// expires), searches the ICD-11 MMS linearization and returns the codes with their titles.
// Nothing about a patient is ever sent to WHO: only the words the doctor typed.
//
// 0222: what WHO answers is kept in the clinic's database (icd11_keep_search), so the same
// words are answered there the next time; and the whole list can be kept: `action: "sync"`
// asks WHO for its latest version and, when the clinic's copy is not of that version, reads
// the list entry by entry (WHO gives it as a tree) in short steps, a step per call, until all
// of it is kept. The steps are asked by the manager's page, or by the database's own schedule
// (pg_cron → icd11_cron(), which sends the key of icd11_state instead of a session).
//
//   Deploy:  pnpm sb:deploy icd11   (--no-verify-jwt: the function checks the session itself)
//   Secrets: ICD11_CLIENT_ID, ICD11_CLIENT_SECRET (from https://icd.who.int/icdapi → "View API
//            access key"); optional ICD11_RELEASE (e.g. 2026-01; default: WHO's latest release).
//            SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided.
//
//   POST { q: "malaria", lang?: "en" | "fr" }
//   → { configured: true, release: "2026-01", items: [{ code, title, chapter }] }
//   → { configured: false }            (the clinic has not set its WHO key yet)
//   POST { action: "sync" }            (the manager, or the schedule)
//   → { configured: true, release, upToDate, complete, pending, kept, read }
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')!
const CLIENT_ID = Deno.env.get('ICD11_CLIENT_ID') ?? ''
const CLIENT_SECRET = Deno.env.get('ICD11_CLIENT_SECRET') ?? ''
const RELEASE = (Deno.env.get('ICD11_RELEASE') ?? '').trim()

const TOKEN_URL = 'https://icdaccessmanagement.who.int/connect/token'
const API = 'https://id.who.int/icd/release/11'
const LANGS = ['en', 'fr']
/** A step of the fetch of the whole list stops taking new entries after this long. */
const STEP_MS = 22_000
/** Entries read at the same time (each is one or two requests to WHO). */
const TOGETHER = 6
/** Entries taken from the database at a time. */
const TAKE = 30

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-icd11-key',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

// the WHO token (about an hour) and the release in use, kept while this instance lives
let token: { value: string; until: number } | null = null
let release: string | null = RELEASE || null

async function whoToken(): Promise<string> {
  if (token && token.until > Date.now() + 30_000) return token.value
  const r = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: CLIENT_ID,
      client_secret: CLIENT_SECRET,
      scope: 'icdapi_access',
      grant_type: 'client_credentials',
    }),
  })
  if (!r.ok) throw new Error(`who token ${r.status}`)
  const j = (await r.json()) as { access_token: string; expires_in?: number }
  token = { value: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return token.value
}

const whoHeaders = (bearer: string, lang: string) => ({
  Authorization: `Bearer ${bearer}`,
  Accept: 'application/json',
  'Accept-Language': lang,
  'API-Version': 'v2',
})

/** WHO's latest ICD-11 MMS release ("2026-01"); asked again when `fresh` (the version check). */
async function latestRelease(bearer: string, fresh = false): Promise<string> {
  if (RELEASE) return RELEASE
  if (release && !fresh) return release
  const r = await fetch(`${API}/mms`, { headers: whoHeaders(bearer, 'en') })
  if (!r.ok) throw new Error(`who releases ${r.status}`)
  const j = (await r.json()) as { latestRelease?: string; release?: string[] }
  const uri = j.latestRelease ?? j.release?.[0] ?? ''
  // a full address ("…/release/11/2026-01/mms") or the version alone
  const id = uri.match(/([0-9]{4}-[0-9]{2})(\/|$)/)?.[1]
  if (!id) throw new Error('who releases: no release id')
  release = id
  return id
}

const plain = (s: string) => s.replace(/<[^>]+>/g, '').trim()

// ---------------------------------------------------------------- the whole list
interface WhoText {
  '@value'?: string
}
interface WhoEntity {
  code?: string
  classKind?: string
  title?: WhoText
  child?: string[]
  indexTerm?: { label?: WhoText }[]
}
interface Taken {
  uri: string
  chapter: string | null
}

/** WHO names its entries with http addresses; they are read over https, at WHO only. */
const whoUrl = (uri: string): string | null => {
  const u = uri.replace(/^http:\/\//, 'https://')
  return u.startsWith(`${API}/`) ? u : null
}

async function readEntity(bearer: string, uri: string, lang: string): Promise<WhoEntity | null> {
  const url = whoUrl(uri)
  if (!url) return {}
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = await fetch(url, { headers: whoHeaders(bearer, lang) })
    if (r.ok) return (await r.json()) as WhoEntity
    // gone from this version, or not in this language: nothing to keep, nothing to try again
    if (r.status === 404) return {}
    if (r.status === 401) token = null
    // asked too fast, or WHO busy: once more after a breath
    await r.body?.cancel()
    if (r.status !== 429 && r.status < 500) break
    await new Promise((ok) => setTimeout(ok, 800))
  }
  return null
}

/** One entry of the list as the database keeps it (null: WHO did not answer, try it later). */
async function entryOf(bearer: string, t: Taken) {
  const en = await readEntity(bearer, t.uri, 'en')
  if (!en) return null
  const code = (en.code ?? '').trim()
  const titleEn = plain(en.title?.['@value'] ?? '')
  const chapter = en.classKind === 'chapter' ? titleEn || t.chapter : t.chapter
  let titleFr: string | null = null
  if (code) {
    const fr = await readEntity(bearer, t.uri, 'fr')
    titleFr = plain(fr?.title?.['@value'] ?? '') || null
    // WHO answers in English when it has no French for an entry: not a French title
    if (titleFr === titleEn) titleFr = null
  }
  const terms = (en.indexTerm ?? [])
    .map((x) => plain(x.label?.['@value'] ?? ''))
    .filter((x) => x && x !== titleEn)
    .join('; ')
    .slice(0, 4000)
  return {
    uri: t.uri,
    code,
    titleEn,
    titleFr,
    terms: code ? terms : '',
    chapter,
    children: (en.child ?? []).filter((c) => typeof c === 'string'),
  }
}

async function sync(admin: SupabaseClient): Promise<Response> {
  const started = Date.now()
  const note = (error: string | null, latest: string | null = null) =>
    admin.rpc('icd11_note_check', {
      p_latest: latest,
      p_url: `${SUPABASE_URL}/functions/v1/icd11`,
      p_error: error,
    })
  try {
    const bearer = await whoToken()
    const rel = await latestRelease(bearer, true)
    // (a note the database refuses is told: it used to pass without a word)
    const { error: noteError } = await note(null, rel)
    if (noteError) throw new Error(noteError.message)
    const { data: what, error: beginError } = await admin.rpc('icd11_sync_begin', {
      p_release: rel,
    })
    if (beginError) throw new Error(beginError.message)
    if (what === 'upToDate')
      return json(200, {
        configured: true,
        release: rel,
        upToDate: true,
        complete: true,
        pending: 0,
      })
    if (what === 'roots') {
      const r = await fetch(`${API}/${rel}/mms`, { headers: whoHeaders(bearer, 'en') })
      if (!r.ok) throw new Error(`the WHO list answered ${r.status}`)
      const top = (await r.json()) as { child?: string[] }
      if (!top.child?.length) throw new Error('the WHO list has no chapters')
      const { error } = await admin.rpc('icd11_sync_roots', { p_release: rel, p_uris: top.child })
      if (error) throw new Error(error.message)
    }
    let last: { pending?: number; complete?: boolean; kept?: number; stale?: boolean } = {}
    let read = 0
    while (Date.now() - started < STEP_MS) {
      const { data: taken, error: takeError } = await admin.rpc('icd11_sync_take', { p_n: TAKE })
      if (takeError) throw new Error(takeError.message)
      const list = (taken ?? []) as Taken[]
      if (list.length === 0) break
      const done: NonNullable<Awaited<ReturnType<typeof entryOf>>>[] = []
      for (let i = 0; i < list.length; i += TOGETHER) {
        const part = await Promise.all(
          list.slice(i, i + TOGETHER).map((t) => entryOf(bearer, t).catch(() => null)),
        )
        for (const e of part) if (e) done.push(e)
      }
      read += done.length
      const { data: saved, error: saveError } = await admin.rpc('icd11_sync_save', {
        p_release: rel,
        p_done: done,
      })
      if (saveError) throw new Error(saveError.message)
      last = (saved ?? {}) as typeof last
      if (last.complete || last.stale) break
      // WHO answered nothing of this lot: stop this step, the next one tries again
      if (done.length === 0) throw new Error('the WHO service did not answer')
    }
    return json(200, {
      configured: true,
      release: rel,
      upToDate: false,
      complete: !!last.complete,
      pending: last.pending ?? null,
      kept: last.kept ?? null,
      read,
    })
  } catch (e) {
    const message = e instanceof Error ? e.message : 'the WHO service did not answer'
    await note(message)
    return json(502, { error: message })
  }
}

interface Body {
  q?: string
  lang?: string
  action?: string
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  let body: Body
  try {
    body = (await req.json()) as Body
  } catch {
    return json(400, { error: 'invalid request' })
  }

  // The database's own schedule comes with the key kept in icd11_state, for the list only.
  const key = req.headers.get('x-icd11-key') ?? ''
  if (key) {
    const { data: ok } = await admin.rpc('icd11_key_ok', { p_key: key })
    if (ok !== true || body.action !== 'sync') return json(403, { error: 'not allowed' })
    if (!CLIENT_ID || !CLIENT_SECRET) return json(200, { configured: false })
    return sync(admin)
  }

  // Who is calling? A signed-in, active staff member.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!jwt) return json(401, { error: 'not signed in' })
  const { data: caller, error: callerError } = await admin.auth.getUser(jwt)
  if (callerError || !caller.user) return json(401, { error: 'session expired, sign in again' })
  const { data: me } = await admin
    .from('profiles')
    .select('active')
    .eq('id', caller.user.id)
    .maybeSingle()
  if (!me?.active) return json(403, { error: 'not allowed' })

  if (!CLIENT_ID || !CLIENT_SECRET) return json(200, { configured: false })

  if (body.action === 'sync') {
    // the list is the manager's to update (or whoever keeps the catalogue): asked as the caller
    const asCaller = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${jwt}` } },
    })
    const { data: may } = await asCaller.rpc('icd11_may_update')
    if (may !== true) return json(403, { error: 'not allowed' })
    return sync(admin)
  }

  const q = (body.q ?? '').trim().slice(0, 120)
  if (q.length < 2) return json(200, { configured: true, release, items: [] })
  const lang = LANGS.includes(body.lang ?? '') ? body.lang! : 'en'

  try {
    const bearer = await whoToken()
    const rel = await latestRelease(bearer)
    const url = new URL(`${API}/${rel}/mms/search`)
    url.searchParams.set('q', q)
    url.searchParams.set('flatResults', 'true')
    url.searchParams.set('highlightingEnabled', 'false')
    url.searchParams.set('useFlexisearch', 'false')
    url.searchParams.set('medicalCodingMode', 'true')
    const r = await fetch(url, { headers: whoHeaders(bearer, lang) })
    if (r.status === 401) {
      // the token was refused: ask a new one next time
      token = null
      return json(502, { error: 'the WHO service refused the clinic’s key' })
    }
    if (!r.ok) return json(502, { error: `the WHO service answered ${r.status}` })
    const j = (await r.json()) as {
      destinationEntities?: { theCode?: string; title?: string; chapter?: string }[]
      error?: boolean
      errorMessage?: string
    }
    if (j.error) return json(502, { error: j.errorMessage ?? 'the WHO search failed' })
    const seen = new Set<string>()
    const items = (j.destinationEntities ?? [])
      .map((e) => ({
        code: (e.theCode ?? '').trim(),
        title: plain(e.title ?? ''),
        chapter: e.chapter ?? null,
      }))
      // a line without a code is a grouping, not a diagnosis to record
      .filter((e) => e.code && e.title && !seen.has(e.code) && !!seen.add(e.code))
      .slice(0, 40)
    // kept at the clinic, so the same words are answered there the next time (0222); a
    // database that cannot keep them yet changes nothing to the answer
    if (items.length > 0) {
      try {
        await admin.rpc('icd11_keep_search', {
          p_q: q,
          p_lang: lang,
          p_release: rel,
          p_items: items,
        })
      } catch {
        // not kept this time
      }
    }
    return json(200, { configured: true, release: rel, items })
  } catch (e) {
    return json(502, { error: e instanceof Error ? e.message : 'the WHO service did not answer' })
  }
})
