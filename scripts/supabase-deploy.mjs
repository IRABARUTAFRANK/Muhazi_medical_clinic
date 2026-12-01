/**
 * Deploys the Edge Functions with the Supabase CLI (downloaded by npx; no Docker needed):
 *   manage-staff     manager actions (needs the caller's session → JWT verified by the gateway)
 *   staff-otp        PIN-gated sign-in code request (public endpoint, --no-verify-jwt)
 *   send-auth-email  Auth "Send Email" hook (called by Supabase Auth, --no-verify-jwt)
 *   visit-edit-code  e-mails the code that unlocks a finished visit (checks the session itself)
 *   icd11            the ICD-11 search at WHO; with ICD11_CLIENT_ID and ICD11_CLIENT_SECRET in
 *                    .env, deploying it also stores the clinic's WHO key as function secrets
 *
 *   SUPABASE_ACCESS_TOKEN=sbp_… node scripts/supabase-deploy.mjs [function …]
 *   (the token can live in the root .env)
 */
import { spawnSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
try {
  const env = await readFile(path.join(root, '.env'), 'utf8')
  for (const line of env.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1')
  }
} catch {
  /* no .env */
}

const token = process.env.SUPABASE_ACCESS_TOKEN
const url = process.env.SUPABASE_URL || ''
const ref = url.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1]
if (!token || !ref) {
  console.error('Set SUPABASE_ACCESS_TOKEN and SUPABASE_URL in .env first.')
  process.exit(1)
}

const FUNCTIONS = {
  'manage-staff': [],
  'staff-otp': ['--no-verify-jwt'],
  'send-auth-email': ['--no-verify-jwt'],
  // checks the caller's session itself (admin.auth.getUser), so the gateway does not
  'visit-edit-code': ['--no-verify-jwt'],
  // the TV asks for a Kinyarwanda sentence as audio (0165); it is not signed in
  'rw-voice': ['--no-verify-jwt'],
  // the ICD-11 search at WHO (0218); checks the caller's session itself
  icd11: ['--no-verify-jwt'],
}
const asked = process.argv.slice(2)
const unknown = asked.filter((a) => !(a in FUNCTIONS))
if (unknown.length) {
  // a wrong name must not deploy everything else by mistake
  console.error(
    `Unknown function(s): ${unknown.join(', ')}. Known: ${Object.keys(FUNCTIONS).join(', ')}`,
  )
  process.exit(1)
}
const names = asked.length ? asked : Object.keys(FUNCTIONS)

let failed = 0
for (const name of names) {
  console.log(`\n→ deploying ${name}`)
  const r = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    [
      '--yes',
      'supabase@latest',
      'functions',
      'deploy',
      name,
      // (--project-ref is deprecated in the CLI and goes away in its v4)
      `--remote=${ref}`,
      '--use-api',
      // the CLI asks for confirmation before a hosted deploy; this script is run on purpose
      '--yes',
      ...FUNCTIONS[name],
    ],
    {
      cwd: root,
      stdio: 'inherit',
      shell: process.platform === 'win32',
      env: { ...process.env, SUPABASE_ACCESS_TOKEN: token },
    },
  )
  if (r.status !== 0) failed += 1
}

// The clinic's WHO key for the ICD-11 search: read from .env and stored as function secrets,
// so it never sits in the code or in the browser. Only the names are printed.
if (names.includes('icd11')) {
  const id = (process.env.ICD11_CLIENT_ID || '').trim()
  const secret = (process.env.ICD11_CLIENT_SECRET || '').trim()
  if (id && secret) {
    const secrets = [
      { name: 'ICD11_CLIENT_ID', value: id },
      { name: 'ICD11_CLIENT_SECRET', value: secret },
    ]
    const release = (process.env.ICD11_RELEASE || '').trim()
    if (release) secrets.push({ name: 'ICD11_RELEASE', value: release })
    const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/secrets`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(secrets),
    })
    if (r.ok) console.log('\nWHO key stored for icd11:', secrets.map((s) => s.name).join(', '))
    else {
      failed += 1
      console.error(`\nThe WHO key was not stored (${r.status}): ${(await r.text()).slice(0, 300)}`)
    }
  } else if (id || secret) {
    failed += 1
    console.error('\nICD11_CLIENT_ID and ICD11_CLIENT_SECRET must both be in .env: one is missing.')
  } else {
    console.log(
      '\nNo ICD11_CLIENT_ID / ICD11_CLIENT_SECRET in .env: the ICD-11 search stays unconnected ' +
        '(the code is typed by hand) unless the key was stored before.',
    )
  }
}
console.log(failed ? `\n${failed} deployment(s) failed` : '\nall functions deployed')
// not process.exit(): on Windows it crashes Node ("Assertion failed … UV_HANDLE_CLOSING") while
// the connection that stored the key is still closing; the script ends by itself a moment later
process.exitCode = failed ? 1 : 0
