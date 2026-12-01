/**
 * 0215: how a medicine is given, by the abbreviation clinics and hospitals use (the owner:
 * "we must only use symbols like they use officially: IV, PO, IM, SC…"). The abbreviation is
 * what is stored, listed and printed; its full term and plain meaning (clinical.routeMeans.*)
 * are shown beside the list for whoever is new to one. A route saved before 0215 (oral, topical,
 * rectal, inhaled) is read as its abbreviation.
 */
type TFn = (key: string, opts?: Record<string, unknown>) => string

export const ROUTES = [
  'PO',
  'IV',
  'IVD',
  'IM',
  'SC',
  'ID',
  'SL',
  'PR',
  'PV',
  'INH',
  'NEB',
  'TOP',
  'OU',
  'OD',
  'OS',
  'AU',
  'AD',
  'AS',
  'NG',
  'other',
] as const
export type RouteCode = (typeof ROUTES)[number]

/** The route new forms start on. */
export const DEFAULT_ROUTE: string = 'PO'

/** Other spellings of a route: those saved before 0215, and the second abbreviation of a pair. */
const ALIASES: Record<string, RouteCode> = {
  ORAL: 'PO',
  TOPICAL: 'TOP',
  RECTAL: 'PR',
  INHALED: 'INH',
  VAGINAL: 'PV',
  IVI: 'IVD',
  SUBQ: 'SC',
  SQ: 'SC',
  NGT: 'NG',
  OTHER: 'other',
}

/** The abbreviation of a stored route (null when none); a text that is no route stays as typed. */
export function routeCode(route: string | null | undefined): string | null {
  const v = route?.trim()
  if (!v) return null
  const up = v.toUpperCase()
  if ((ROUTES as readonly string[]).includes(up)) return up
  return ALIASES[up] ?? v
}

/** What is shown and printed: the abbreviation ("PO", "IV"); "Other" in the screen's language. */
export function routeLabel(t: TFn, route: string | null | undefined): string {
  const code = routeCode(route)
  if (!code) return ''
  return code === 'other' ? t('clinical.routes.other') : code
}

/** The full term and plain meaning of an abbreviation ("Per os: by mouth…"), '' when unknown. */
export function routeMeaning(t: TFn, route: string | null | undefined): string {
  const code = routeCode(route)
  if (!code || code === 'other' || !(ROUTES as readonly string[]).includes(code)) return ''
  return t(`clinical.routeMeans.${code}`, { defaultValue: '' })
}

/** The verb of a printed direction by route (rxDoc.verbs.*): take, inject, apply, insert… */
const VERBS: Partial<Record<RouteCode, string>> = {
  IV: 'IV',
  IVD: 'IV',
  IM: 'IM',
  SC: 'SC',
  ID: 'SC',
  TOP: 'topical',
  PR: 'rectal',
  PV: 'rectal',
  INH: 'inhale',
  NEB: 'inhale',
  OU: 'drops',
  OD: 'drops',
  OS: 'drops',
  AU: 'drops',
  AD: 'drops',
  AS: 'drops',
  NG: 'give',
}
export const routeVerbKey = (route: string | null | undefined): string =>
  VERBS[routeCode(route) as RouteCode] ?? 'default'
