import { ROLE_HOME, type NavItem, type StaffUser } from '@mmc/shared'
import { desksNow, desksReady, TREATING_DESKS, type DeskId, type MyDesks } from '@/lib/api/desks'
import { isBookable } from '@/lib/api/calendar'
import type { NavCountKey } from '@/lib/api/nav-counts'
import {
  maternityKnown,
  permsNow,
  permsReady,
  transferFormsKnown,
  transferMoreKnown,
  transferSwitchKnown,
} from '@/lib/api/permissions'
import { isRoomStore, sampleStock } from '@/lib/api/stock'
import { queryClient } from '@/lib/query-client'
import { reportsFor } from '@/lib/reports/catalog'
import { buildReportContext } from '@/lib/reports/context'
import { isDoctorUser } from '@/lib/roles'
import { supabase } from '@/lib/supabase'
import { useSession } from '@/store/session'

/* ---------------------------------------------------------------- groups (the sidebar's sections) */

/** The sidebar is grouped: the day's work, the patients, money, stock, the clinic's management
 *  and the inbox, in that order. The order inside a group is the role's own menu order. */
export type NavGroupId = 'work' | 'patients' | 'finance' | 'stock' | 'manage' | 'inbox'

/** The groups in display order with their label keys (`nav.groups.*`). */
export const NAV_GROUPS: readonly { id: NavGroupId; labelKey: string }[] = [
  { id: 'work', labelKey: 'nav.groups.work' },
  { id: 'patients', labelKey: 'nav.groups.patients' },
  { id: 'finance', labelKey: 'nav.groups.finance' },
  { id: 'stock', labelKey: 'nav.groups.stock' },
  { id: 'manage', labelKey: 'nav.groups.manage' },
  { id: 'inbox', labelKey: 'nav.groups.inbox' },
]

const GROUP_OF: Record<string, NavGroupId> = {
  patients: 'patients',
  history: 'patients',
  'record-access': 'patients',
  // 0274: every transfer kept, with its form
  transfers: 'patients',
  documents: 'patients',
  bills: 'finance',
  payments: 'finance',
  prices: 'finance',
  finance: 'finance',
  // the published price lists and the insurers: their own page under Management
  'price-lists': 'manage',
  // 0223: the laboratory's reference book (exams, findings, normal values)
  'lab-catalogue': 'manage',
  stock: 'stock',
  analytics: 'manage',
  reports: 'manage',
  staff: 'manage',
  settings: 'manage',
  notifications: 'inbox',
}

/** The group a menu entry belongs to; anything not listed (home, dashboard, queue, visits, vitals,
 *  register, appointments, calendar, lab, worklist, results, prescriptions…) is the day's work. */
export const navGroupOf = (id: string): NavGroupId => GROUP_OF[id] ?? 'work'

/** The menu split into its groups, in display order, empty groups left out. */
export const groupNav = (
  items: NavItem[],
): { id: NavGroupId; labelKey: string; items: NavItem[] }[] =>
  NAV_GROUPS.map((g) => ({ ...g, items: items.filter((n) => navGroupOf(n.id) === g.id) })).filter(
    (g) => g.items.length > 0,
  )

/** 0223: the lab catalogue (every exam with its findings and normal values): the manager's and
 *  the laboratory's menu; anyone signed in may open its address to read it. */
const LAB_CATALOGUE: NavItem = {
  id: 'lab-catalogue',
  labelKey: 'nav.labCatalogue',
  icon: 'flask-conical',
  to: '/app/lab-catalogue',
}

/** Every role's rail ends with the notifications page (inbox, filters; manager: sent). */
const NOTICES: NavItem = {
  id: 'notifications',
  labelKey: 'nav.notifications',
  icon: 'bell',
  to: '/app/notifications',
}

/** Activity history: the manager's covers everyone, everybody else's their own work. */
const HISTORY: NavItem = {
  id: 'history',
  labelKey: 'nav.history',
  icon: 'history',
  to: '/app/history',
}

/** Record access (0088): requests to see past records, emergency accesses and (manager) who
 *  opened past records. The manager answers, and whoever the manager allowed to (0095). */
const RECORD_ACCESS: NavItem = {
  id: 'record-access',
  labelKey: 'nav.recordAccess',
  icon: 'shield-check',
  to: '/app/record-access',
}

/**
 * Manager rail (the dashboard is the manager's home page, doc §12.3). The manager runs the
 * whole clinic, so every operation has its own entry, in the order a patient moves: register →
 * triage → in the clinic (open visits) → patient files, then the clinic's own management (prices,
 * employees, settings). 0128: Register and Triage only with those desks, and a doctor's work when
 * the manager's departments give a treating desk (managerMenu).
 */
export const MANAGER_NAV: NavItem[] = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: 'layout-dashboard', to: '/app/dashboard' },
  // the detailed views behind the dashboard cards (one view at a time)
  { id: 'analytics', labelKey: 'nav.analytics', icon: 'bar-chart-3', to: '/app/analytics' },
  // the report centre: every report as a table to filter, print and export (0110)
  { id: 'reports', labelKey: 'nav.reports', icon: 'printer', to: '/app/reports' },
  { id: 'register', labelKey: 'nav.register', icon: 'user-plus', to: '/app/register' },
  { id: 'vitals', labelKey: 'nav.triage', icon: 'activity', to: '/app/vitals' },
  { id: 'visits', labelKey: 'nav.inClinic', icon: 'stethoscope', to: '/app/visits' },
  { id: 'appointments', labelKey: 'nav.bookings', icon: 'calendar', to: '/app/appointments' },
  { id: 'calendar', labelKey: 'nav.doctorCalendars', icon: 'calendar-days', to: '/app/calendar' },
  // the bookings made with the manager themself (they keep a calendar too, 0094)
  { id: 'my-bookings', labelKey: 'nav.myBookings', icon: 'calendar-check', to: '/app/my-bookings' },
  { id: 'patients', labelKey: 'nav.patients', icon: 'users', to: '/app/patients' },
  // the documents of every patient treated in a period, printed together (0102)
  { id: 'documents', labelKey: 'nav.documents', icon: 'file-text', to: '/app/documents' },
  { id: 'lab', labelKey: 'nav.worklist', icon: 'flask-conical', to: '/app/lab' },
  { id: 'bills', labelKey: 'nav.bills', icon: 'wallet', to: '/app/bills' },
  { id: 'payments', labelKey: 'nav.payments', icon: 'banknote', to: '/app/payments' },
  { id: 'prices', labelKey: 'nav.prices', icon: 'receipt', to: '/app/prices' },
  // 0179: the clinic's accounts: salaries, expenses, the money in against the money out
  { id: 'finance', labelKey: 'nav.finance', icon: 'banknote', to: '/app/finance' },
  { id: 'price-lists', labelKey: 'nav.priceLists', icon: 'library', to: '/app/price-lists' },
  LAB_CATALOGUE,
  { id: 'stock', labelKey: 'nav.stock', icon: 'package', to: '/app/stock' },
  { id: 'staff', labelKey: 'nav.staff', icon: 'id-card', to: '/app/staff' },
  RECORD_ACCESS,
  HISTORY,
  NOTICES,
  { id: 'settings', labelKey: 'nav.settings', icon: 'settings', to: '/app/settings' },
]

/** Front desk: the dashboard, then the patient's path from the door. */
export const RECEPTION_NAV: NavItem[] = [
  { id: 'home', labelKey: 'nav.home', icon: 'layout-dashboard', to: '/app' },
  { id: 'register', labelKey: 'nav.register', icon: 'user-plus', to: '/app/register' },
  // reception types the nurse's paper sheet on the triage screen and sends the patient on
  { id: 'vitals', labelKey: 'nav.triage', icon: 'activity', to: '/app/vitals' },
  { id: 'visits', labelKey: 'nav.inClinic', icon: 'stethoscope', to: '/app/visits' },
  { id: 'appointments', labelKey: 'nav.bookings', icon: 'calendar', to: '/app/appointments' },
  { id: 'patients', labelKey: 'nav.patients', icon: 'users', to: '/app/patients' },
  HISTORY,
  NOTICES,
]

/** Nursing: the dashboard, triage first, then everyone in the clinic and the files. A nurse who
 *  holds a room store (the ward) also gets "My store" (see withMyStore). */
export const NURSE_NAV: NavItem[] = [
  { id: 'home', labelKey: 'nav.home', icon: 'layout-dashboard', to: '/app' },
  { id: 'vitals', labelKey: 'nav.triage', icon: 'activity', to: '/app/vitals' },
  { id: 'register', labelKey: 'nav.register', icon: 'user-plus', to: '/app/register' },
  { id: 'visits', labelKey: 'nav.inClinic', icon: 'stethoscope', to: '/app/visits' },
  { id: 'patients', labelKey: 'nav.patients', icon: 'users', to: '/app/patients' },
  HISTORY,
  NOTICES,
]

/** Register a patient and start the visit: reception's entry, also in the nurse's and (0197) the
 *  doctor's menu. */
const REGISTER: NavItem = RECEPTION_NAV[1]!

/** The person's own calendar (hours, days off; bookings for the people patients are booked
 *  with). Since 0256 in everyone's menu: it is also how the staff and the manager follow who
 *  works when. */
const CALENDAR: NavItem = {
  id: 'calendar',
  labelKey: 'nav.calendar',
  icon: 'calendar-days',
  to: '/app/calendar',
}
/** The bookings made with the person (to answer, coming, earlier): everyone patients are booked
 *  with, right after Calendar. */
const MY_BOOKINGS: NavItem = {
  id: 'my-bookings',
  labelKey: 'nav.myBookings',
  icon: 'calendar-check',
  to: '/app/my-bookings',
}
/** My bookings right after the calendar entry, for someone patients are booked with. */
const withMyBookings = (user: StaffUser, items: NavItem[]): NavItem[] => {
  const at = items.findIndex((n) => n.to === '/app/calendar')
  if (at < 0 || !isBookable(user) || items.some((n) => n.to === MY_BOOKINGS.to)) return items
  return [...items.slice(0, at + 1), MY_BOOKINGS, ...items.slice(at + 1)]
}
/** Everyone in the clinic now, by desk. */
const IN_CLINIC: NavItem = {
  id: 'visits',
  labelKey: 'nav.inClinic',
  icon: 'stethoscope',
  to: '/app/visits',
}
/** 0197: the patients who stay in a bed, apart from the day's visits. */
const BEDS: NavItem = {
  id: 'beds',
  labelKey: 'nav.patientsInBeds',
  icon: 'bed',
  to: '/app/beds',
}
/** "Patients in beds" for the doctors, the nurses, the manager and the cashier (what is owed):
 *  right after In clinic, else before Patients. */
const withBeds = (user: StaffUser, items: NavItem[]): NavItem[] => {
  const who =
    user.dashboard === 'manager' ||
    user.role === 'manager' ||
    user.role === 'nurse' ||
    user.role === 'cashier' ||
    isDoctorUser(user)
  if (!who || items.some((n) => n.to === BEDS.to)) return items
  const clinic = items.findIndex((n) => n.to === '/app/visits')
  const patients = items.findIndex((n) => n.to === '/app/patients')
  const at = clinic >= 0 ? clinic + 1 : patients >= 0 ? patients : items.length
  return [...items.slice(0, at), BEDS, ...items.slice(at)]
}
/** 0265: the pregnancies followed, the women in labour, the babies born at the clinic. */
const MATERNITY: NavItem = {
  id: 'maternity',
  labelKey: 'nav.maternity',
  icon: 'baby',
  to: '/app/maternity',
}
/** "Maternity" for whoever records births (Who may do what) and the manager: after Patients in
 *  beds, else after In clinic, else before Patients. Not on a database that does not know it. */
const withMaternity = (user: StaffUser, items: NavItem[]): NavItem[] => {
  const who =
    user.dashboard === 'manager' || user.role === 'manager' || permsNow(user).has('maternity.write')
  if (!who || !maternityKnown() || items.some((n) => n.to === MATERNITY.to)) return items
  const beds = items.findIndex((n) => n.to === BEDS.to)
  const clinic = items.findIndex((n) => n.to === '/app/visits')
  const patients = items.findIndex((n) => n.to === '/app/patients')
  const at =
    beds >= 0 ? beds + 1 : clinic >= 0 ? clinic + 1 : patients >= 0 ? patients : items.length
  return [...items.slice(0, at), MATERNITY, ...items.slice(at)]
}
/** 0274: every transfer the clinic keeps, with its form, its patient and its visit. */
const TRANSFERS: NavItem = {
  id: 'transfers',
  labelKey: 'nav.transfers',
  icon: 'ambulance',
  to: '/app/transfers',
}
/** Who may read one of the three registers of transfers (the database decides again): the notes
 *  for another facility, the forms between services, the forms patients arrived with. */
const readsTransfers = (user: StaffUser): boolean => {
  const manager = user.dashboard === 'manager' || user.role === 'manager'
  const mine = permsNow(user)
  return (
    (transferSwitchKnown() && (manager || mine.has('visit.transfer'))) ||
    (transferFormsKnown() && (manager || mine.has('clinical.write'))) ||
    (transferMoreKnown() && (manager || mine.has('clinical.write') || mine.has('visit.start')))
  )
}
/** "Transfers" right after Patients, else at the end of the menu. */
const withTransfers = (user: StaffUser, items: NavItem[]): NavItem[] => {
  if (!readsTransfers(user) || items.some((n) => n.to === TRANSFERS.to)) return items
  const patients = items.findIndex((n) => n.to === '/app/patients')
  const at = patients >= 0 ? patients + 1 : items.length
  return [...items.slice(0, at), TRANSFERS, ...items.slice(at)]
}
/** Patient files: the pharmacy and the laboratory look a patient up too. */
const PATIENTS: NavItem = {
  id: 'patients',
  labelKey: 'nav.patients',
  icon: 'users',
  to: '/app/patients',
}

/** A head of department also opens the dashboard (their department's figures). */
const HEAD_DASHBOARD: NavItem = {
  id: 'dashboard',
  labelKey: 'nav.dashboard',
  icon: 'layout-dashboard',
  to: '/app/dashboard',
}
/** …and the detailed views of their department (no money). */
const HEAD_ANALYTICS: NavItem = {
  id: 'analytics',
  labelKey: 'nav.analytics',
  icon: 'bar-chart-3',
  to: '/app/analytics',
}
const withHeadDashboard = (user: StaffUser, items: NavItem[]): NavItem[] =>
  user.dashboard === 'head' ? [items[0]!, HEAD_DASHBOARD, HEAD_ANALYTICS, ...items.slice(1)] : items

/** Every desk dashboard has its own Analytics (0102): the figures behind its cards, in its own
 *  order. Right after Home (a head's comes with their dashboard, see withHeadDashboard). */
const DESK_ANALYTICS: NavItem = {
  id: 'analytics',
  labelKey: 'nav.analytics',
  icon: 'bar-chart-3',
  to: '/app/analytics',
}
const withDeskAnalytics = (user: StaffUser, items: NavItem[]): NavItem[] =>
  user.dashboard === 'head' || items.some((n) => n.to === DESK_ANALYTICS.to)
    ? items
    : [items[0]!, DESK_ANALYTICS, ...items.slice(1)]

/** Navigation items for the user: the role's menu, shaped by the desks they work at and by what
 *  the manager allows them (Settings → Who may do what). The manager's menu never changes. Each
 *  entry carries the key of the count it shows (withCounts). */
export const navForUser = (user: StaffUser): NavItem[] =>
  withCounts(
    user,
    withTransfers(user, withMaternity(user, withBeds(user, forDoctorsOnly(user, menuOf(user))))),
  )

/** 0126: patient records are for doctors: the Patients' documents, Record access and the results
 *  of the tests one asked for leave the menu of someone who is not a doctor (the routes and the
 *  database refuse them too). */
const DOCTORS_ONLY = new Set(['/app/documents', '/app/record-access', '/app/results'])
const forDoctorsOnly = (user: StaffUser, items: NavItem[]): NavItem[] =>
  isDoctorUser(user) ? items : items.filter((n) => !DOCTORS_ONLY.has(n.to.split('?')[0]!))

/**
 * 0128: the clinic manager oversees everything (the manager's menu) but works only at the desks of
 * their departments, like anyone of their profession: Register needs reception, Triage needs triage;
 * a doctor's desk adds My queue, Results and Prescriptions after Reports.
 */
function managerMenu(user: StaffUser): NavItem[] {
  const { desks } = desksOfUser(user)
  const has = (list: readonly DeskId[]) => list.some((d) => desks.includes(d))
  const items = MANAGER_NAV.filter(
    (n) =>
      !(n.to === '/app/register' && !has(['reception'])) &&
      !(n.to === '/app/vitals' && !has(['triage'])),
  )
  if (!has(TREATING_DESKS)) return items
  const work = [doctorEntry('queue'), doctorEntry('results'), doctorEntry('prescriptions')]
  const at = items.findIndex((n) => n.to === '/app/reports')
  const cut = at >= 0 ? at + 1 : 1
  return [...items.slice(0, cut), ...work, ...items.slice(cut)]
}

const menuOf = (user: StaffUser): NavItem[] =>
  user.dashboard === 'manager' || user.role === 'manager'
    ? managerMenu(user)
    : withRecordAccess(
        user,
        withReports(
          user,
          withDeskAnalytics(
            user,
            withHeadDashboard(user, withSwitches(user, withDesks(user, navForStaff(user)))),
          ),
        ),
      )

/* ---------------------------------------------------------------- counts (migration 0121) */

/** The count each entry shows (nav_counts): the entry's page is where that work is. Calendar,
 *  History, Settings and the like show none; Notifications has its own unread count. */
const COUNT_OF: Record<string, NavCountKey> = {
  '/app/queue': 'queue',
  '/app/visits': 'inClinic',
  // 0197: the patients in a bed now (information)
  '/app/beds': 'inBeds',
  '/app/results': 'results',
  '/app/prescriptions': 'prescriptions',
  '/app/my-bookings': 'myBookings',
  '/app/appointments': 'bookings',
  '/app/lab': 'worklist',
  '/app/bills': 'bills',
  '/app/payments': 'payments',
  '/app/record-access': 'recordAccess',
  // the licences and contracts expiring are on the employees page
  '/app/staff': 'documents',
}

/** The count key of one entry. A nurse has no "My queue": her queue is the triage screen. The
 *  stock page is the pharmacy desk (medicines to hand over) or, for a room-store holder, My store
 *  (notes to confirm). Reception's files to complete are on its home page. */
function countKeyOf(user: StaffUser, n: NavItem, hasQueue: boolean): NavCountKey | undefined {
  if (n.to === '/app/stock') return n.labelKey === 'nav.myStore' ? 'stock' : 'pharmacy'
  if (n.to === '/app/vitals') return user.role === 'nurse' && !hasQueue ? 'queue' : undefined
  // reception's files to complete; a nurse's orders to carry out (0127) are on her Home
  if (n.to === '/app')
    return user.role === 'receptionist'
      ? 'filesToComplete'
      : user.role === 'nurse'
        ? 'nurseOrders'
        : undefined
  return COUNT_OF[n.to]
}

/** Each entry with its count key. The database sends only the counts that apply to the person,
 *  so an entry whose count does not apply to them shows nothing. */
function withCounts(user: StaffUser, items: NavItem[]): NavItem[] {
  const hasQueue = items.some((n) => n.to === '/app/queue')
  return items.map((n) => {
    const countKey = countKeyOf(user, n, hasQueue)
    return countKey ? { ...n, countKey } : n
  })
}

/** The report centre (0110): the reports the person may run, printed as tables. */
const REPORTS: NavItem = {
  id: 'reports',
  labelKey: 'nav.reports',
  icon: 'printer',
  to: '/app/reports',
}
/**
 * Reports, right after Analytics, for whoever has at least one report: their rights read from
 * the same answers as the rest of the menu (the switches, the desks, the room stores held).
 */
function withReports(user: StaffUser, items: NavItem[]): NavItem[] {
  if (items.some((n) => n.to === REPORTS.to)) return items
  const may = permsNow(user)
  const desks = desksNow(user)
  const ctx = buildReportContext(user, {
    can: (f) => may.has(f as never),
    canDesk: (d) => desks.includes(d as DeskId),
    holdsStore: holdsRoomStore(user),
    sample: !supabase,
  })
  if (reportsFor(ctx).length === 0) return items
  const at = items.findIndex((n) => n.to === '/app/analytics')
  const history = items.findIndex((n) => n.to === '/app/history')
  const cut = at >= 0 ? at + 1 : history >= 0 ? history : items.length
  return [...items.slice(0, cut), REPORTS, ...items.slice(cut)]
}

/** Whoever the manager allowed to answer the requests to see past records (Settings → Who may
 *  do what, records.approve; 0095) gets Record access, before History and the notices. */
function withRecordAccess(user: StaffUser, items: NavItem[]): NavItem[] {
  if (!permsNow(user).has('records.approve') || items.some((n) => n.to === RECORD_ACCESS.to))
    return items
  const at = items.findIndex((n) => n.to === '/app/history')
  const cut = at >= 0 ? at : items.length
  return [...items.slice(0, cut), RECORD_ACCESS, ...items.slice(cut)]
}

/* ---------------------------------------------------------------- switches (Who may do what) */

const BILLS: NavItem = { id: 'bills', labelKey: 'nav.bills', icon: 'wallet', to: '/app/bills' }
const PAYMENTS: NavItem = {
  id: 'payments',
  labelKey: 'nav.payments',
  icon: 'banknote',
  to: '/app/payments',
}
const BOOKINGS: NavItem = {
  id: 'appointments',
  labelKey: 'nav.bookings',
  icon: 'calendar',
  to: '/app/appointments',
}

/**
 * The menu follows the manager's switches, read again every minute (permsNow):
 *   off  an entry that only serves the feature goes: Triage without "Record vital signs", Register
 *        without "Start visits" (Patients stays, to find a patient);
 *   on   a role whose menu lacks it gets it: Bills and Payments with "Take payments", Bookings
 *        with "Answer booking requests".
 * The cashier keeps Bills and Payments when switched off: what was taken stays readable there.
 */
function withSwitches(user: StaffUser, items: NavItem[]): NavItem[] {
  const may = permsNow(user)
  const kept = items.filter(
    (n) =>
      !(n.to === '/app/vitals' && !may.has('vitals.write')) &&
      !(n.to === '/app/register' && !may.has('visit.start')),
  )
  const has = (to: string) => kept.some((n) => n.to === to)
  const added: NavItem[] = [
    ...(may.has('appointment.approve') && !has('/app/appointments') ? [BOOKINGS] : []),
    ...(may.has('payment.take') && user.role !== 'cashier' && !has('/app/bills')
      ? [BILLS, PAYMENTS]
      : []),
  ]
  if (!added.length) return kept
  // before History and the notices, which close every menu
  const at = kept.findIndex((n) => n.to === '/app/history')
  const cut = at >= 0 ? at : kept.length
  return [...kept.slice(0, cut), ...added, ...kept.slice(cut)]
}

/* ---------------------------------------------------------------- desks (migration 0085) */

/** The desks where a doctor sees patients (the doctor's queue, tests ordered, prescriptions). */
export const DOCTOR_DESKS: readonly DeskId[] = [
  'consultation',
  'dental',
  'physio',
  'surgery',
  'circ',
]

/** The lab worklist (the laboratory or ultrasound desk of someone whose role menu lacks it). */
const LAB_WORKLIST: NavItem = {
  id: 'worklist',
  labelKey: 'nav.labWorklist',
  icon: 'flask-conical',
  to: '/app/lab',
}
/** The pharmacy desk (hand over, counter sale, the pharmacy's stock): the stock page. */
const PHARMACY_DESK: NavItem = {
  id: 'stock',
  labelKey: 'nav.pharmacy',
  icon: 'pill',
  to: '/app/stock',
}
const doctorEntry = (id: 'queue' | 'results' | 'prescriptions'): NavItem =>
  ROLE_HOME.doctor.nav.find((n) => n.id === id)!

/**
 * The menu entries that belong to a desk, in the order they are added after Home:
 *   keep  the role's own entry stays while the person has one of these desks;
 *   add   someone whose role menu lacks it gets it when a department of theirs (or the manager's
 *         exception for them) gives one of these desks.
 * A desk the person has only because their role always had it (no department gives it) adds
 * nothing: on the day departments start deciding, nobody's menu changes.
 */
const DESK_ENTRIES: { item: NavItem; keep: readonly DeskId[]; add: readonly DeskId[] }[] = [
  { item: RECEPTION_NAV[1]!, keep: ['reception'], add: ['reception'] },
  { item: RECEPTION_NAV[2]!, keep: ['triage'], add: ['triage'] },
  { item: doctorEntry('queue'), keep: TREATING_DESKS, add: DOCTOR_DESKS },
  { item: doctorEntry('results'), keep: TREATING_DESKS, add: DOCTOR_DESKS },
  { item: doctorEntry('prescriptions'), keep: TREATING_DESKS, add: DOCTOR_DESKS },
  { item: LAB_WORKLIST, keep: ['laboratory', 'ultrasound'], add: ['laboratory', 'ultrasound'] },
  { item: PHARMACY_DESK, keep: ['pharmacy'], add: ['pharmacy'] },
]

/** The desks a department of the person gives, or the manager's "keeps the pharmacy stock" mark
 *  (0170): the ones that add entries to the menu and blocks to the home page. A desk kept on day
 *  one or decided by the role adds nothing (the menu stays as before). */
export const extraDesks = (mine: Pick<MyDesks, 'desks' | 'via'> | undefined): DeskId[] =>
  (mine?.desks ?? []).filter((d) => mine?.via[d] === 'department' || mine?.via[d] === 'keeper')

/**
 * The desks of the person now, read during render from the query cache (desksNow fetches them
 * the first time and redraws the menus when they change). Until the first answer: today's rule
 * of the role, and nothing extra.
 */
export function desksOfUser(user: StaffUser): { desks: DeskId[]; extra: DeskId[] } {
  const desks = desksNow(user)
  const mine = queryClient.getQueryData<MyDesks>(['desks', 'mine', user.id])
  return { desks, extra: extraDesks(mine) }
}

/** The role's menu without the desk entries the person does not work at, plus those their
 *  departments give (right after Home). The cashier's menu is money only: never changed. */
function withDesks(user: StaffUser, items: NavItem[]): NavItem[] {
  if (user.role === 'cashier') return items
  const { desks, extra } = desksOfUser(user)
  const has = (list: readonly DeskId[]) => list.some((d) => desks.includes(d))
  const kept = items.filter((n) => {
    const entry = DESK_ENTRIES.find((e) => e.item.to === n.to)
    // the pharmacist's own "Stock" is the pharmacy desk
    return !entry || has(entry.keep)
  })
  const added = DESK_ENTRIES.filter(
    (e) => !kept.some((n) => n.to === e.item.to) && e.add.some((d) => extra.includes(d)),
  ).map((e) => e.item)
  return added.length ? [kept[0]!, ...added, ...kept.slice(1)] : kept
}

/**
 * Whether the person holds a room store, as last read from the database (my_stores). The menu
 * is built during render, so the answer comes from the query cache: the first time it is asked
 * for, it is fetched, and when the answer changes the signed-in user is renewed so every open
 * screen draws its menu again (the same way a role changed by the manager reaches the menu).
 */
const holdsKey = (userId: string) => ['stock', 'rooms', 'nav-holds', userId] as const
async function readHolds(): Promise<boolean> {
  if (!supabase)
    return sampleStock.locations.some(
      (l) => l.active !== false && isRoomStore(l) && sampleStock.holds(l.id),
    )
  const { data, error } = await supabase.rpc('my_stores')
  // an older database (no room stores yet) or a failed read: no entry
  if (error) return false
  return Array.isArray(data) && data.length > 0
}
function holdsRoomStore(user: StaffUser): boolean {
  const key = holdsKey(user.id)
  queueMicrotask(() => {
    void queryClient.prefetchQuery({
      queryKey: key,
      staleTime: 5 * 60_000,
      queryFn: async () => {
        const before = queryClient.getQueryData<boolean>(key) ?? false
        const now = await readHolds()
        if (now !== before)
          window.setTimeout(() => {
            const u = useSession.getState().user
            if (u && u.id === user.id) useSession.setState({ user: { ...u } })
          }, 0)
        return now
      },
    })
  })
  return queryClient.getQueryData<boolean>(key) ?? false
}
/**
 * Route guard: is this page in the person's own menu? Waits for the switches, the desks and the
 * room stores (the same answers the menu is drawn from), so a page the menu does not offer cannot
 * be opened by typing its address. The database still refuses the data either way.
 */
export async function menuAllows(user: StaffUser, path: string): Promise<boolean> {
  if (DOCTORS_ONLY.has(path) && !isDoctorUser(user)) return false
  if (user.dashboard === 'manager' || user.role === 'manager') return true
  await Promise.all([
    permsReady(user).catch(() => null),
    desksReady(user).catch(() => null),
    queryClient
      .ensureQueryData({ queryKey: holdsKey(user.id), staleTime: 5 * 60_000, queryFn: readHolds })
      .catch(() => false),
  ])
  return navForUser(user).some((n) => n.to.split('?')[0] === path)
}

const navForStaff = (user: StaffUser): NavItem[] => withMyBookings(user, roleNav(user))

const roleNav = (user: StaffUser): NavItem[] =>
  user.dashboard === 'manager' || user.role === 'manager'
    ? MANAGER_NAV
    : user.role === 'receptionist'
      ? // 0256: everyone keeps a working calendar (before the patients' files)
        [...RECEPTION_NAV.slice(0, 5), CALENDAR, ...RECEPTION_NAV.slice(5)]
      : user.role === 'nurse'
        ? // a nurse keeps a calendar and is booked like a doctor (0094)
          [...NURSE_NAV.slice(0, 2), CALENDAR, ...NURSE_NAV.slice(2)]
        : user.role === 'pharmacist'
          ? [...ROLE_HOME.pharmacist.nav, CALENDAR, PATIENTS, HISTORY, NOTICES]
          : user.role === 'lab_tech'
            ? // sonographers keep their own calendar (as nurses do) and have no stock to manage
              user.dbRole === 'sonographer'
              ? [...ROLE_HOME.lab_tech.nav, CALENDAR, PATIENTS, HISTORY, NOTICES]
              : [...ROLE_HOME.lab_tech.nav, LAB_CATALOGUE, CALENDAR, PATIENTS, HISTORY, NOTICES]
            : user.role === 'doctor'
              ? // 0197: a doctor registers patients too (Register right before In clinic, as in the
                // nurse's menu). Like everyone's, the entry stays only with the reception desk
                // (withDesks) and the "Start visits" switch (withSwitches).
                [...ROLE_HOME.doctor.nav, REGISTER, IN_CLINIC, PATIENTS, HISTORY, NOTICES]
              : // the cashier looks a patient up to collect what a past visit still owes
                [...ROLE_HOME.cashier.nav, CALENDAR, PATIENTS, HISTORY, NOTICES]
