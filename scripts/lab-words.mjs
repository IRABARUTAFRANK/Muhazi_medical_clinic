// 0242 · Builds the two word files the screens read to say the Laboratory Test Directory in
// French and Kinyarwanda:
//   node scripts/lab-words.mjs          (pnpm lab:words)
//
// From  supabase/lab-catalogue/catalogue.json   the directory, in English (with its French names)
//       supabase/lab-catalogue/words-fr.json    { "English phrase": "French" }
//       supabase/lab-catalogue/words-rw.json    { "English phrase": "Kinyarwanda" }
// To    apps/web/src/lib/lab-words/fr.json, rw.json   { key: phrase }
//
// A key is a short hash of the English phrase (the same as labWordKey in
// apps/web/src/lib/lab-words.ts). A key that starts with "~" is a name a price list may give an
// exam (its own name, the Ministry's names, its other names), folded, and gives the key of the
// exam's name.
// To correct a translation: change it in words-fr.json or words-rw.json and run this again.
// The script stops when a phrase of the directory has no translation.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (f) => JSON.parse(readFileSync(path.join(root, f), 'utf8'))
const cat = read('supabase/lab-catalogue/catalogue.json')

/** FNV-1a (32 bit) in base 36: labWordKey of apps/web/src/lib/lab-words.ts. */
const key = (text) => {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(36)
}
/** labFold of apps/web/src/lib/lab-catalogue.ts. */
const fold = (s) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

// ---- every phrase of the directory a screen shows (the research notes are not shown)
const phrases = new Set()
/** The French name the directory itself gives a name (the first one, when two exams differ). */
const ownFr = new Map()
const add = (s) => {
  if (typeof s === 'string' && s.trim()) phrases.add(s.trim())
}
const named = (x) => {
  add(x.name)
  if (x.name?.trim() && x.nameFr?.trim() && !ownFr.has(x.name.trim()))
    ownFr.set(x.name.trim(), x.nameFr.trim())
}
for (const p of cat.profiles ?? []) named(p)
for (const e of cat.exams) {
  named(e)
  add(e.specimen)
  add(e.method)
  add(e.conclusion)
  for (const f of e.parameters) {
    named(f)
    add(f.hint)
    add(f.rangeNote)
    for (const o of f.options ?? []) add(o)
    for (const r of f.ranges ?? []) add(r.note)
  }
}

let failed = false
for (const lang of ['fr', 'rw']) {
  const words = read(`supabase/lab-catalogue/words-${lang}.json`)
  const say = (en) => words[en]?.trim() || (lang === 'fr' ? ownFr.get(en) : undefined)
  const missing = [...phrases].filter((p) => !say(p))
  if (missing.length) {
    failed = true
    console.error(`${lang}: ${missing.length} phrase(s) without a translation, for example:`)
    for (const m of missing.slice(0, 15)) console.error(`  ${m.slice(0, 110)}`)
    continue
  }
  const out = new Map()
  const from = new Map()
  for (const p of phrases) {
    const k = key(p)
    if (from.has(k)) throw new Error(`two phrases, one key ${k}: "${from.get(k)}" / "${p}"`)
    from.set(k, p)
    out.set(k, say(p))
  }
  // the names a price list may give an exam; a name two exams share names neither
  const byName = new Map()
  for (const e of cat.exams) {
    const said = key(e.name.trim())
    const names = [e.name, e.nameFr, ...(e.mohNames ?? []), ...(e.aliases ?? [])]
    for (const n of new Set(names.filter(Boolean).map(fold))) {
      if (!n) continue
      const had = byName.get(n)
      byName.set(n, had === undefined || had === said ? said : null)
    }
  }
  let listed = 0
  for (const [n, said] of byName) {
    if (said === null) continue
    out.set(`~${key(n)}`, said)
    listed++
  }
  const lines = [...out].map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`)
  writeFileSync(
    path.join(root, `apps/web/src/lib/lab-words/${lang}.json`),
    `{\n${lines.join(',\n')}\n}\n`,
  )
  const unused = Object.keys(words).filter((w) => !phrases.has(w.trim())).length
  console.log(
    `${lang}: ${phrases.size} phrases, ${listed} names of tests` +
      (unused ? `, ${unused} translation(s) the directory no longer has` : ''),
  )
}
if (failed) process.exit(1)
