import type { StaffUser } from '../types'

/** Sample staff directory. Any PIN and any six-digit code sign in until real authentication exists. */
export const STAFF: readonly StaffUser[] = [
  {
    id: 'u-rec',
    staffId: 'MMC-S-0001',
    username: 'j.uwimana',
    name: 'Uwimana Josiane',
    role: 'receptionist',
    email: 'j.uwimana@example.com',
  },
  {
    id: 'u-nur',
    staffId: 'MMC-S-0002',
    username: 'c.nyirahabimana',
    name: 'Nyirahabimana Chantal',
    role: 'nurse',
    station: 'Triage',
    email: 'c.nyirahabimana@example.com',
  },
  {
    id: 'u-doc',
    staffId: 'MMC-S-0003',
    username: 'b.mukamana',
    name: 'Dr. Mukamana Béatrice',
    role: 'doctor',
    station: 'Consultation 1',
    email: 'b.mukamana@example.com',
  },
  {
    id: 'u-cash',
    staffId: 'MMC-S-0004',
    username: 's.mugisha',
    name: 'Mugisha Samuel',
    role: 'cashier',
    email: 's.mugisha@example.com',
  },
  {
    id: 'u-mgr',
    staffId: 'MMC-S-0005',
    username: 't.mugabo',
    name: 'Mugabo Théogène',
    // 0128: a doctor (General practitioner) who is also the clinic manager: the manager's menu and
    // home, the doctor's records; works at the desks of the departments placing him
    role: 'manager',
    dbRole: 'doctor',
    isManager: true,
    dashboard: 'manager',
    isDoctor: true,
    email: 't.mugabo@example.com',
  },
  {
    id: 'u-head',
    staffId: 'MMC-S-0006',
    username: 'f.ndayisaba',
    name: 'Dr. Ndayisaba Félix',
    role: 'doctor',
    station: 'Dental',
    dashboard: 'head',
    headOf: 'Dental',
    email: 'f.ndayisaba@example.com',
  },
  {
    id: 'u-sono',
    staffId: 'MMC-S-0007',
    username: 'c.uwase',
    name: 'Uwase Claudine',
    role: 'lab_tech',
    dbRole: 'sonographer',
    station: 'Ultrasound',
    email: 'c.uwase@example.com',
  },
  {
    id: 'u-lab',
    staffId: 'MMC-S-0008',
    username: 'd.uwera',
    name: 'Uwera Diane',
    role: 'lab_tech',
    station: 'Laboratory',
    email: 'd.uwera@example.com',
  },
]

export const findStaffByUsername = (username: string): StaffUser | undefined =>
  STAFF.find((u) => u.username.toLowerCase() === username.trim().toLowerCase())
export const findStaffById = (id: string): StaffUser | undefined => STAFF.find((u) => u.id === id)
export const findStaffByStaffId = (staffId: string): StaffUser | undefined =>
  STAFF.find((u) => u.staffId === normalizeStaffId(staffId))

/**
 * The staff ID as it was typed, without the spaces around it and in capital letters
 * ("mmc-s-0007 " → "MMC-S-0007"). Nothing else is repaired (0251): "MMC-S-07", "MMC-S-7" or a
 * bare "7" are not the ID "MMC-S-0007", and do not open the sign-in page.
 */
export const normalizeStaffId = (raw: string): string => raw.trim().toUpperCase()
export const STAFF_ID_RE = /^MMC-S-[0-9]{4}$/
