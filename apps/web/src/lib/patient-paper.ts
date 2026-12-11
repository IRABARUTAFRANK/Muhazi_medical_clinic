import type { DocPatient, PatientFile } from '@/lib/api/patients'
import type { TransferAddress } from '@/lib/api/transfers'
import { said } from '@/lib/present'

/**
 * 0278 · What a patient's file holds for a paper printed without a visit (the blank transfer
 * forms of Reports; Frank, 2026-12-11: "I chose a patient and only few things were added while
 * we have his profile and address and contacts in the system"): where the patient lives, the
 * next of kin and their telephone, the telephone, the health insurance and member number, the
 * allergies.
 *
 * The weight is left to write: it is measured on the day of the transfer. A reader who is sent
 * the identity only (the safety details are then not the real ones) gets nothing said about
 * allergies.
 */
export interface PatientOnPaper {
  address: TransferAddress | null
  kin: string | null
  kinPhone: string | null
  doc: Partial<DocPatient>
}

// 0280: what was typed only to fill a box ("XXxxxxx") is not an answer
const clean = said

export function patientOnPaper(
  file: PatientFile | null | undefined,
  /** What the search already knows (date of birth, sex, telephone). */
  basic: Partial<DocPatient>,
): PatientOnPaper {
  if (!file) return { address: null, kin: null, kinPhone: null, doc: basic }
  const p = file.patient
  const place = {
    district: clean(p.district),
    sector: clean(p.sector),
    cell: clean(p.cell),
    village: clean(p.village),
  }
  const doc: Partial<DocPatient> = {
    ...basic,
    phone: clean(p.phone_1) ?? clean(p.phone_2) ?? basic.phone ?? null,
  }
  const d = file.document
  if (d) {
    doc.insurer = d.insurer
    doc.insurerType = d.insurerType
    doc.memberNo = d.memberNo
    if (!file.safetyHidden) {
      doc.allergies = d.allergies
      doc.allergiesNone = d.allergiesNone
    }
  }
  const kin = clean(p.emergency_name)
  return {
    address: Object.values(place).some(Boolean) ? place : null,
    kin,
    kinPhone: kin ? clean(p.emergency_phone) : null,
    doc,
  }
}
