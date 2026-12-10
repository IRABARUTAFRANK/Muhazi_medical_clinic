import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { StaffUser } from '@mmc/shared'
import { queryClient } from '@/lib/query-client'
import { supabase } from '@/lib/supabase'
import { useSession } from '@/store/session'
import type { DbRole } from './staff'
import { apiError } from './errors'

/**
 * Who may do what (Settings → Who may do what): the main features the manager switches on or off
 * for each role, with exceptions for one employee. The database decides (has_perm); the app
 * hides what the person may not do. Live: permission_matrix, set_role_permission,
 * set_staff_permission, my_permissions (migration 0054).
 */
export const MANAGED_FEATURES = [
  'payment.take',
  'visit.start',
  'vitals.write',
  'charge.write',
  'clinical.write',
  'orders.write',
  'appointment.approve',
  'stock.write',
  'records.approve',
  // selling to walk-in buyers from a room store (My store) is given by the manager (0109)
  'stock.sell_walkin',
  // changing how one line of an insured visit is charged for the patient (0139)
  'charge.override',
  'visit.leave_owing',
  // setting a waiting-room TV up by signing in on it (0158)
  'display.setup',
  // the finance reports of the report centre (0215): the manager and the cashier at first
  'reports.finance',
  // asking for a standard exam that is on none of the clinic's lists (0239): the manager at first
  'orders.unlisted',
  // printing the result report of a test (0244): the laboratory, ultrasound, the doctors and the
  // manager at first
  'lab.print_result',
  // sending a patient to another facility with a transfer note (0255): the doctors and the manager
  // at first
  'visit.transfer',
  // recording a pregnancy, a birth and a newborn (0265): the midwives, the nurses, the doctors and
  // the manager at first
  'maternity.write',
] as const
export type Feature = (typeof MANAGED_FEATURES)[number]

/** Roles shown in the table (the manager always keeps everything). */
export const MATRIX_ROLES: DbRole[] = [
  'receptionist',
  'nurse',
  'midwife',
  'doctor',
  'cashier',
  'lab_tech',
  'sonographer',
  'pharmacist',
  'administrator',
]

/** 0141: the treating switches, never for the roles that treat no patient (the database refuses). */
export const TREATING_FEATURES: readonly Feature[] = [
  'charge.write',
  'clinical.write',
  'orders.write',
  'orders.unlisted',
  // a result is read by those who treat or test (0244)
  'lab.print_result',
  // a transfer is a clinical decision (0255)
  'visit.transfer',
  // a birth is recorded by those who treat (0265)
  'maternity.write',
]
export const NON_TREATING_ROLES: readonly string[] = ['receptionist', 'cashier', 'administrator']
export const neverTreats = (role: string, f: Feature) =>
  NON_TREATING_ROLES.includes(role) && TREATING_FEATURES.includes(f)
/** 0144: letting a patient go with money due is never the administrator's (the database refuses). */
export const neverMoney = (role: string, f: Feature) =>
  role === 'administrator' && f === 'visit.leave_owing'
/** Why a switch is never offered to a role (perms.neverTreats / perms.neverMoney), or null. */
export const neverReason = (role: string, f: Feature): 'neverTreats' | 'neverMoney' | null =>
  neverTreats(role, f) ? 'neverTreats' : neverMoney(role, f) ? 'neverMoney' : null

/** The clinic's defaults (also used before the database knows these settings). */
const DEFAULTS: Record<Feature, string[]> = {
  'payment.take': ['cashier', 'receptionist', 'administrator'],
  'visit.start': ['receptionist', 'administrator', 'nurse', 'midwife', 'doctor', 'manager'],
  'vitals.write': ['receptionist', 'administrator', 'nurse', 'midwife', 'doctor', 'manager'],
  'charge.write': [
    'nurse',
    'midwife',
    'doctor',
    'sonographer',
    'lab_tech',
    'pharmacist',
    'manager',
  ],
  'clinical.write': ['nurse', 'midwife', 'doctor', 'manager'],
  'orders.write': ['doctor', 'sonographer', 'lab_tech', 'manager'],
  // booking requests are reception's work; the manager oversees them (0068)
  'appointment.approve': ['receptionist', 'administrator'],
  'stock.write': ['lab_tech', 'pharmacist', 'manager'],
  // answering record-access requests is the manager's alone until they give the right (0095)
  'records.approve': ['manager'],
  // no role by default: the manager gives it to a room store holder (0109)
  'stock.sell_walkin': ['manager'],
  // not covered, as a private patient, another price or coverage on one line: the cashier and the manager
  'charge.override': ['cashier', 'manager'],
  'visit.leave_owing': ['manager', 'cashier', 'receptionist', 'doctor'],
  'display.setup': ['manager', 'receptionist'],
  'reports.finance': ['manager', 'cashier'],
  // nobody but the manager until they give it (to the doctors, or to one person)
  'orders.unlisted': ['manager'],
  // the people who read a result at their work; a nurse once the manager gives it
  'lab.print_result': ['lab_tech', 'sonographer', 'doctor', 'manager'],
  // the doctors decide a transfer; a nurse or a midwife once the manager gives it
  'visit.transfer': ['doctor', 'manager'],
  // everyone who may assist a birth; the manager locks it for a role or for one person
  'maternity.write': ['nurse', 'midwife', 'doctor', 'manager'],
}
const defaultsFor = (role: string) => MANAGED_FEATURES.filter((f) => DEFAULTS[f].includes(role))

/** Does the person's role have this feature by default? (The "switched off for you" notes.) */
export const roleHasByDefault = (role: string, f: Feature): boolean => DEFAULTS[f].includes(role)

/** The i18n id of a feature in the "not allowed" notes (perms.blocked.what.*). */
export const FEATURE_KEY: Record<Feature, string> = {
  'payment.take': 'paymentTake',
  'visit.start': 'visitStart',
  'vitals.write': 'vitalsWrite',
  'charge.write': 'chargeWrite',
  'clinical.write': 'clinicalWrite',
  'orders.write': 'ordersWrite',
  'appointment.approve': 'appointmentApprove',
  'stock.write': 'stockWrite',
  'records.approve': 'recordsApprove',
  'stock.sell_walkin': 'stockSellWalkin',
  'charge.override': 'chargeOverride',
  'visit.leave_owing': 'visitLeaveOwing',
  'display.setup': 'displaySetup',
  'reports.finance': 'reportsFinance',
  'orders.unlisted': 'ordersUnlisted',
  'lab.print_result': 'labPrintResult',
  'visit.transfer': 'visitTransfer',
  'maternity.write': 'maternityWrite',
}

export interface PermissionException {
  profileId: string
  name: string
  role: string
  permission: Feature
  allowed: boolean
  at: string
}
export interface PermissionMatrix {
  roles: Record<string, Feature[]>
  exceptions: PermissionException[]
}

// ---------------------------------------------------------------- sample mode (no Supabase)
// The defaults, changed by the sample Settings page. Kept in this browser (localStorage) so a
// second tab signed in as someone else follows the switches as a live tab follows the database.
const SAMPLE_KEY = 'mmc.sample.permissions'
const sampleRoles: Record<string, Feature[]> = Object.fromEntries(
  MATRIX_ROLES.map((r) => [r, defaultsFor(r)]),
)
const sampleExceptions: PermissionException[] = []
function loadSample() {
  try {
    const raw = window.localStorage.getItem(SAMPLE_KEY)
    if (!raw) return
    const j = JSON.parse(raw) as Partial<PermissionMatrix>
    // a switch added since the sample was saved keeps its default (0215)
    const known =
      (j as { known?: string[] }).known ??
      MANAGED_FEATURES.filter(
        (f) =>
          f !== 'reports.finance' &&
          f !== 'orders.unlisted' &&
          f !== 'lab.print_result' &&
          f !== 'visit.transfer' &&
          f !== 'maternity.write',
      )
    for (const [r, list] of Object.entries(j.roles ?? {}))
      sampleRoles[r] = [
        ...list.filter((f) => (MANAGED_FEATURES as readonly string[]).includes(f)),
        ...defaultsFor(r).filter((f) => !known.includes(f)),
      ]
    sampleExceptions.splice(0, sampleExceptions.length, ...(j.exceptions ?? []))
  } catch {
    // no storage (a private window): the switches of this tab only
  }
}
function saveSample() {
  try {
    window.localStorage.setItem(
      SAMPLE_KEY,
      JSON.stringify({ roles: sampleRoles, exceptions: sampleExceptions, known: MANAGED_FEATURES }),
    )
  } catch {
    // no storage: kept in this tab only
  }
}

/** Sample mode: what one person may do (their exception first, else their role's switch). */
export function samplePermsOf(userId: string, role: string): Set<Feature> {
  loadSample()
  const base = new Set(role === 'manager' ? defaultsFor('manager') : (sampleRoles[role] ?? []))
  for (const e of sampleExceptions.filter((x) => x.profileId === userId)) {
    if (e.allowed) base.add(e.permission)
    else base.delete(e.permission)
  }
  return base
}

// ---------------------------------------------------------------- what I may do (one source)
type Who = Pick<StaffUser, 'id' | 'role' | 'dbRole'>
/** The database role (a sonographer is 'lab_tech' in the UI, not in the switches). */
const roleOf = (user: Who) => user.dbRole ?? user.role
const mineKey = (userId: string) => ['permissions', 'mine', userId] as const

/** The mark a database of 0215 or later adds to my_permissions. */
const KNOWS_FINANCE = '@reports.finance'
/** The mark a database of 0239 or later adds: it knows the switch of the exams on no list. */
const KNOWS_UNLISTED = '@orders.unlisted'
/** The mark a database of 0244 or later adds: it knows the switch of the printed test result. */
const KNOWS_PRINT_RESULT = '@lab.print_result'
let printResultKnown = true
/**
 * Does the database know "Print a test result" (0244)? Without it the laboratory's worklist keeps
 * its Print button for everyone, as before, and the other screens offer none (they need the
 * database's lab_report_orders).
 */
export const printResultSwitchKnown = () => printResultKnown
/** The mark a database of 0255 or later adds: it knows the transfer to another facility. */
const KNOWS_TRANSFER = '@visit.transfer'
let transferKnown = true
/** Does the database know the transfer of a patient (0255)? Without it the screens offer none. */
export const transferSwitchKnown = () => transferKnown
const KNOWS_TRANSFER_FORMS = '@transfer.forms'
let transferFormsKnownNow = true
/**
 * Does the database know the Ministry's transfer forms (0258 + 0259: the new parts of the note,
 * the receiving facility's answer, the internal transfer)? Without it the screens offer none.
 */
export const transferFormsKnown = () => transferFormsKnownNow
const KNOWS_TRANSFER_MORE = '@transfer.more'
let transferMoreKnownNow = true
/**
 * Does the database know the rest of the transfer forms (0260 + 0261 + 0262: the list of
 * facilities, the newborn and the pregnancy forms, the referrals received)?
 */
export const transferMoreKnown = () => transferMoreKnownNow
const KNOWS_TRANSFER_SERVICE = '@transfer.service'
let transferServiceKnownNow = true
/**
 * Does the database keep the service that refers as the note's writer chooses it, and which
 * transport for "Other" (0271)? Without it the note keeps its writer's department, as before.
 */
export const transferServiceKnown = () => transferServiceKnownNow
const KNOWS_MATERNITY = '@maternity'
let maternityKnownNow = true
/**
 * Does the database know maternity (0265 + 0266 + 0267: pregnancies followed, births, babies born
 * at the clinic)? Without it the screens offer none of it.
 */
export const maternityKnown = () => maternityKnownNow

async function readMine(user: Who): Promise<Set<Feature>> {
  if (!supabase) return samplePermsOf(user.id, roleOf(user))
  const { data, error } = await supabase.rpc('my_permissions')
  // before migration 0054: the defaults of the role
  if (error) return new Set(defaultsFor(roleOf(user)))
  const list = (data ?? []) as string[]
  const mine = new Set(
    list.filter((f): f is Feature => (MANAGED_FEATURES as readonly string[]).includes(f)),
  )
  // 0215: a database that does not know the finance-reports switch yet (no KNOWS_FINANCE mark)
  // keeps the reports as they were, so nobody loses them between the release and its update
  if (!list.includes(KNOWS_FINANCE)) mine.add('reports.finance')
  // 0239: likewise, a database without the switch asks nobody for it (ordering as it was)
  if (!list.includes(KNOWS_UNLISTED)) mine.add('orders.unlisted')
  // 0244: a database without the switch of the printed result (see printResultSwitchKnown)
  printResultKnown = list.includes(KNOWS_PRINT_RESULT)
  if (!printResultKnown) mine.delete('lab.print_result')
  // 0255: a database without the transfer (see transferSwitchKnown)
  transferKnown = list.includes(KNOWS_TRANSFER)
  if (!transferKnown) mine.delete('visit.transfer')
  // 0258 + 0259: a database without the Ministry's transfer forms (see transferFormsKnown)
  transferFormsKnownNow = list.includes(KNOWS_TRANSFER_FORMS)
  transferMoreKnownNow = list.includes(KNOWS_TRANSFER_MORE)
  transferServiceKnownNow = list.includes(KNOWS_TRANSFER_SERVICE)
  // 0265: a database without maternity (see maternityKnown)
  maternityKnownNow = list.includes(KNOWS_MATERNITY)
  if (!maternityKnownNow) mine.delete('maternity.write')
  return mine
}

const sameSet = (a: Set<Feature>, b: Set<Feature>) =>
  a.size === b.size && [...a].every((f) => b.has(f))

/**
 * Reads the switches; when they changed (the manager switched one), the desks are read again
 * (reception, triage, the treating desks and the worklists follow some switches) and the signed-in
 * user is renewed, so every open screen draws its menu and home blocks again.
 */
async function fetchMine(user: Who): Promise<Set<Feature>> {
  const before = queryClient.getQueryData<Set<Feature>>(mineKey(user.id))
  const now = await readMine(user)
  const was = before ?? new Set(defaultsFor(roleOf(user)))
  if (!sameSet(was, now)) {
    if (before) void queryClient.invalidateQueries({ queryKey: ['desks', 'mine', user.id] })
    window.setTimeout(() => {
      const u = useSession.getState().user
      if (u && u.id === user.id) useSession.setState({ user: { ...u } })
    }, 0)
  }
  return now
}

const mineOptions = (user: Who) => ({
  queryKey: mineKey(user.id),
  queryFn: () => fetchMine(user),
})

/**
 * What the signed-in person may do among the managed features. Read again every minute and when
 * the tab comes back to the front, so a switch the manager changes reaches an open tab without
 * signing out (the staff area keeps one of these mounted: usePermissionsRefresh).
 */
export function useMyPermissions(user: StaffUser) {
  return useQuery({
    ...mineOptions(user),
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
}

/** Keeps the signed-in person's switches fresh while the staff area is open (routes/app). */
export function usePermissionsRefresh() {
  const user = useSession((s) => s.user)
  useQuery({
    ...mineOptions(user ?? { id: '', role: 'cashier' }),
    enabled: !!user,
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  })
}

/**
 * The person's switches read during render (menus, the desk rules), from the query cache: the
 * first time it is asked for, it is fetched (fetchMine then redraws the menus if they differ).
 * Until the first answer: the defaults of the role.
 */
export function permsNow(user: Who): Set<Feature> {
  queueMicrotask(() => {
    void queryClient.prefetchQuery({ ...mineOptions(user), staleTime: 30_000 })
  })
  return (
    queryClient.getQueryData<Set<Feature>>(mineKey(user.id)) ?? new Set(defaultsFor(roleOf(user)))
  )
}

/** The switches, waiting for the database the first time (a page guard after a reload). */
export async function permsReady(user: Who): Promise<Set<Feature>> {
  try {
    return await queryClient.ensureQueryData({ ...mineOptions(user), staleTime: 30_000 })
  } catch {
    return new Set(defaultsFor(roleOf(user)))
  }
}

/** can('payment.take'): true while loading if the role has it by default (no flicker). */
export function useCan(user: StaffUser) {
  const { data } = useMyPermissions(user)
  // while loading: the defaults of the person's database role (a sonographer is not a lab tech)
  return (f: Feature) => (data ? data.has(f) : DEFAULTS[f].includes(roleOf(user)))
}

/**
 * switchedOff('vitals.write'): the person's role normally does this, but the manager has not
 * allowed it now (for the role or for them). The screens then say so instead of staying silent.
 */
export function useSwitchedOff(user: StaffUser) {
  const can = useCan(user)
  return (f: Feature) => !can(f) && user.role !== 'manager' && roleHasByDefault(roleOf(user), f)
}

export function usePermissionMatrix() {
  return useQuery({
    queryKey: ['permissions', 'matrix'],
    queryFn: async (): Promise<PermissionMatrix> => {
      if (!supabase) {
        loadSample()
        return { roles: { ...sampleRoles }, exceptions: [...sampleExceptions] }
      }
      const { data, error } = await supabase.rpc('permission_matrix')
      if (error) throw apiError(error)
      const m = (data ?? {}) as Partial<PermissionMatrix>
      return { roles: m.roles ?? {}, exceptions: m.exceptions ?? [] }
    },
  })
}

export function usePermissionActions() {
  const qc = useQueryClient()
  // the switches of everyone (this tab too) and the desks that follow some of them
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['permissions'] })
    await qc.invalidateQueries({ queryKey: ['desks'] })
  }
  const setRole = useMutation({
    mutationFn: async (i: { role: DbRole; permission: Feature; allowed: boolean }) => {
      if (!supabase) {
        loadSample()
        const list = new Set(sampleRoles[i.role] ?? [])
        if (i.allowed) list.add(i.permission)
        else list.delete(i.permission)
        sampleRoles[i.role] = [...list]
        saveSample()
        return
      }
      const { error } = await supabase.rpc('set_role_permission', {
        p_role: i.role,
        p_permission: i.permission,
        p_allowed: i.allowed,
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })
  /** allowed: true / false = an exception; null = as their role. */
  const setStaff = useMutation({
    mutationFn: async (i: {
      profileId: string
      name: string
      role: string
      permission: Feature
      allowed: boolean | null
    }) => {
      if (!supabase) {
        loadSample()
        const k = sampleExceptions.findIndex(
          (e) => e.profileId === i.profileId && e.permission === i.permission,
        )
        if (k >= 0) sampleExceptions.splice(k, 1)
        if (i.allowed !== null)
          sampleExceptions.push({
            profileId: i.profileId,
            name: i.name,
            role: i.role,
            permission: i.permission,
            allowed: i.allowed,
            at: new Date().toISOString(),
          })
        saveSample()
        return
      }
      const { error } = await supabase.rpc('set_staff_permission', {
        p_profile_id: i.profileId,
        p_permission: i.permission,
        p_allowed: i.allowed,
      })
      if (error) throw apiError(error)
    },
    onSuccess: refresh,
  })
  return { setRole, setStaff }
}
