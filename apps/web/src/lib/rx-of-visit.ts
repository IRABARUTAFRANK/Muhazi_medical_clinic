import {
  stageOf,
  type DocPerson,
  type Prescription,
  type PrescriptionNumber,
  type VisitClinical,
} from '@/lib/api/patients'
import type { RxDoc, RxDocMedicine } from '@/lib/prescription-doc'

/**
 * The prescription a visit prints (0104): only the medicines the patient buys at an outside
 * pharmacy, never one given at the clinic. One builder for the visit's "Print prescription" and
 * for the Prescriptions page (0254: the same paper shown or printed again), so the two can never
 * differ.
 */

export type RxPerson = RxDoc['prescriber']

/** The lines a prescription paper carries: standing, bought outside, covered by its number. */
export function rxLinesOf(lines: readonly Prescription[], rx: PrescriptionNumber | null) {
  return lines.filter(
    (r) => !r.cancelledAt && (!rx || rx.lineIds.includes(r.id)) && r.supply === 'outside',
  )
}

/** The visit's definitive diagnosis (step 5), the primary one first; never a possible one. */
export function primaryDxOf(data: Pick<VisitClinical, 'diagnoses'> | null | undefined) {
  const list = (data?.diagnoses ?? []).filter((d) => !d.removedAt && stageOf(d) === 'definitive')
  return list.find((d) => d.type === 'primary') ?? list[0]
}

export function rxDocOfVisit(o: {
  data: VisitClinical
  /** The visit's lines when fresher than `data.prescriptions` (read again after a number). */
  lines?: readonly Prescription[]
  /** The prescription's own number (null on a database before 0084). */
  rx: PrescriptionNumber | null
  patient: { name: string; fileNumber: string; ageSex?: string | null; weight?: string | null }
  clinic: RxDoc['clinic']
  /** The person printing, used when nobody else is known to have written it. */
  me: RxPerson
  /** A staff member as a document names them. */
  docPerson: (p: DocPerson) => RxPerson
  /** "Doctor": the title of a writer known by name only. */
  doctorTitle: string
  printedBy: string
  showRegistration: boolean
}): RxDoc {
  const { data, rx, patient } = o
  const forPharmacy = rxLinesOf(o.lines ?? data.prescriptions, rx)
  const toDoc = (r: Prescription): RxDocMedicine => ({
    name: r.item,
    quantity: r.quantity,
    // codes: the prescription writes them out in plain words
    dose: r.dose,
    route: r.route,
    frequency: r.frequency,
    days: r.days,
    instructions: r.instructions,
  })
  const dx = primaryDxOf(data)
  const p = data.patient
  // the clinician who wrote it, not whoever prints it
  const writer = rx?.prescriber ?? forPharmacy.find((r) => r.prescriber)?.prescriber ?? null
  const by = forPharmacy[0]?.by
  const prescriber = writer
    ? o.docPerson(writer)
    : by && by !== o.printedBy
      ? { name: by, title: o.doctorTitle }
      : o.me
  return {
    // before 0084 the document makes RX-{file no.}-{date and time} of this one
    number:
      rx?.number ??
      `${patient.fileNumber}-${(forPharmacy[0]?.at ?? new Date().toISOString()).slice(0, 10).replace(/-/g, '')}`,
    date: rx ? new Date(rx.issuedAt) : new Date(),
    clinic: o.clinic,
    patient: {
      name: patient.name,
      fileNumber: patient.fileNumber,
      ageSex: patient.ageSex,
      birthDate: p?.birthDate ?? null,
      sex: p?.sex ?? null,
      weight: p?.weightKg ?? patient.weight ?? null,
      phone: p?.phone ?? null,
      insurer: p?.insurer ?? null,
      memberNo: p?.memberNo ?? null,
    },
    // 0130: no ICD-10 code (the visit no longer asks for one)
    diagnosis: dx ? { text: dx.text, provisional: dx.provisional } : null,
    medicines: forPharmacy.map(toDoc),
    givenHere: [],
    outside: true,
    prescriber,
    showRegistration: o.showRegistration,
    printedBy: o.printedBy,
  }
}
