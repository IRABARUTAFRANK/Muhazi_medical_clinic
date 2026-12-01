// Muhazi Medical Clinic System — Edge Function `icd11` (0218)
// A doctor choosing a diagnosis may search ICD-11 (the WHO classification). WHO serves ICD-11
// through its ICD API (https://icd.who.int/icdapi), which asks for a client id and secret the
// clinic gets by registering there. This function keeps them out of the browser: it checks the
// caller is a signed-in, active staff member, gets a token from WHO (kept in memory until it
// expires), searches the ICD-11 MMS linearization and returns the codes with their titles.
// Nothing about a patient is ever sent to WHO: only the words the doctor typed.
//
//   Deploy:  pnpm sb:deploy icd11   (--no-verify-jwt: the function checks the session itself)
//   Secrets: ICD11_CLIENT_ID, ICD11_CLIENT_SECRET (from https://icd.who.int/icdapi → "View API
//            access key"); optional ICD11_RELEASE (e.g. 2026-01; default: WHO's latest release).
//            SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided.
//
//   POST { q: "malaria", lang?: "en" | "fr" }
//   → { configured: true, release: "2026-01", items: [{ code, title, chapter }] }
//   → { configured: false }            (the clinic has not set its WHO key yet)
import { createClient } from 'jsr:@supabase/supabase-js@2'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY =
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')!
const CLIENT_ID = Deno.env.get('ICD11_CLIENT_ID') ?? ''
const CLIENT_SECRET = Deno.env.get('ICD11_CLIENT_SECRET') ?? ''
const RELEASE = (Deno.env.get('ICD11_RELEASE') ?? '').trim()

const TOKEN_URL = 'https://icdaccessmanagement.who.int/connect/token'
const API = 'https://id.who.int/icd/release/11'
const LANGS = ['en', 'fr']

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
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

/** WHO's latest ICD-11 MMS release ("2026-01"), asked once. */
async function latestRelease(bearer: string): Promise<string> {
  if (release) return release
  const r = await fetch(`${API}/mms`, { headers: whoHeaders(bearer, 'en') })
  if (!r.ok) throw new Error(`who releases ${r.status}`)
  const j = (await r.json()) as { latestRelease?: string; release?: string[] }
  const uri = j.latestRelease ?? j.release?.[0] ?? ''
  const id = uri.match(/release\/11\/([0-9]{4}-[0-9]{2})\//)?.[1]
  if (!id) throw new Error('who releases: no release id')
  release = id
  return id
}

const plain = (s: string) => s.replace(/<[^>]+>/g, '').trim()

interface Body {
  q?: string
  lang?: string
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'POST only' })

  // Who is calling? A signed-in, active staff member.
  const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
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

  let body: Body
  try {
    body = (await req.json()) as Body
  } catch {
    return json(400, { error: 'invalid request' })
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
    return json(200, { configured: true, release: rel, items })
  } catch (e) {
    return json(502, { error: e instanceof Error ? e.message : 'the WHO service did not answer' })
  }
})
