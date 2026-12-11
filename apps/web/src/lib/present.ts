/**
 * 0280 · Is a detail of a patient's file really there? (Frank, 2026-12-11, of a paper that
 * printed "Next of kin: XXxxxxx": "when some data are not present only leave there with a '-'
 * character, not those characters".)
 *
 * A box that had to be filled in is sometimes filled with anything: "xxxx", "XXxxxxx", "---",
 * "...", "?", "N/A", a telephone of zeros. A paper does not print that as an answer: `said`
 * gives null for it, and the paper shows a dash (or, on a paper to fill in by hand, a line to
 * write on). The file itself is not changed: the screen still shows what was typed, so that it
 * can be corrected there.
 */

// only the letter x and signs: "xx", "XXxxxxx", "--", "…", "?", "x-x"
const FILLER = /^[x\s\-–—_.…·,;:*?!/\\|#()]+$/i
// "N/A", "n.a.", "NA"
const NOT_APPLICABLE = /^n\s*[/.]?\s*a\.?$/i

export function said(text: string | number | null | undefined): string | null {
  const s = String(text ?? '').trim()
  if (!s) return null
  if (FILLER.test(s) || NOT_APPLICABLE.test(s)) return null
  // figures only, all of them zero: "0000000000", "000 000"
  if (/\d/.test(s) && !/[1-9]/.test(s) && !/\p{L}/u.test(s)) return null
  return s
}
