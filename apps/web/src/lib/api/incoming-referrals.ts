import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { apiError, isMissingFunction } from './errors'
import type { DocPatient, DocPerson } from './patients'
import { sampleFacilityUsed, type FeedbackOutcome } from './transfers'

/**
 * 0262 · A patient who arrives with another facility's transfer form (Frank, 2026-12-08: "yes" to
 * recording the patients referred to the clinic and printing the feedback to send back). What the
 * paper says is typed in once per visit, numbered REF-YYYY-NNNNNN; who treats writes the clinic's
 * answer (the form's "Referral feedback" and "Counter-referral"), printed and sent back to the
 * facility that referred.
 * Live: record_incoming_referral, update_incoming_referral, write_referral_feedback,
 * visit_incoming_referral, incoming_referrals_list (migration 20270323).
 */
export const REFERRAL_KINDS = ['emergency', 'routine', 'follow_up'] as const
export type ReferralKind = (typeof REFERRAL_KINDS)[number]

/** What the other facility's paper says, as typed (only the facility is required). */
export interface ReferralDetails {
  facility: string
  unit: string
  /** The number of their transfer form. */
  theirNumber: string
  /** The day they decided to refer (yyyy-mm-dd). */
  decidedOn: string
  kind: ReferralKind
  reason: string
  findings: string
  diagnosis: string
  treatment: string
  provider: string
  qualification: string
  phone: string
}

/** The clinic's answer, as its form holds it (dates yyyy-mm-dd). */
export interface ReferralAnswer {
  seenOn: string
  dischargedOn: string
  diagnosis: string
  treatment: string
  outcome: FeedbackOutcome | ''
  recommendations: string
  referBackTo: string
  contact: string
}

export interface ReferralFeedback {
  seenOn: string | null
  dischargedOn: string | null
  diagnosis: string | null
  treatment: string | null
  outcome: FeedbackOutcome | null
  recommendations: string | null
  referBackTo: string | null
  contact: string | null
  /** Who wrote the answer (who signs the paper). */
  by: DocPerson | null
  byPhone?: string | null
  at: string
}

export interface IncomingReferral {
  id: string
  number: string
  encounterId: string
  patientId: string
  patient: string
  fileNumber: string
  visitReference: string | null
  /** When it was typed in. */
  at: string
  arrivedAt?: string | null
  closedAt?: string | null
  facility: string
  unit: string | null
  theirNumber: string | null
  decidedOn: string | null
  kind: ReferralKind
  recordedBy: string | null
  correctedAt: string | null
  correctedBy: string | null
  /** The clinic's answer is written. */
  answered: boolean
  mayCorrect: boolean
  mayAnswer: boolean
  /** False: the reader learns who sent the patient, not why (no clinical words). */
  full: boolean
  reason?: string | null
  findings?: string | null
  diagnosis?: string | null
  treatment?: string | null
  provider?: string | null
  qualification?: string | null
  phone?: string | null
  feedback?: ReferralFeedback | null
  patientDoc?: Partial<DocPatient> | null
  /** The register only. */
  canRead?: boolean
  outcome?: FeedbackOutcome | null
}

const toReferral = (v: unknown): IncomingReferral | null => {
  if (!v || typeof v !== 'object') return null
  const d = v as IncomingReferral
  return {
    ...d,
    full: d.full === true,
    answered: d.answered === true,
    mayCorrect: d.mayCorrect === true,
    mayAnswer: d.mayAnswer === true,
  }
}

const detailsJson = (d: ReferralDetails) => ({
  facility: d.facility.trim(),
  unit: d.unit.trim() || null,
  theirNumber: d.theirNumber.trim() || null,
  decidedOn: d.decidedOn || null,
  kind: d.kind,
  reason: d.reason.trim() || null,
  findings: d.findings.trim() || null,
  diagnosis: d.diagnosis.trim() || null,
  treatment: d.treatment.trim() || null,
  provider: d.provider.trim() || null,
  qualification: d.qualification.trim() || null,
  phone: d.phone.trim() || null,
})
const answerJson = (f: ReferralAnswer) => ({
  seenOn: f.seenOn || null,
  dischargedOn: f.dischargedOn || null,
  diagnosis: f.diagnosis.trim() || null,
  treatment: f.treatment.trim() || null,
  outcome: f.outcome || null,
  recommendations: f.recommendations.trim() || null,
  referBackTo: f.referBackTo.trim() || null,
  contact: f.contact.trim() || null,
})

export const EMPTY_REFERRAL: ReferralDetails = {
  facility: '',
  unit: '',
  theirNumber: '',
  decidedOn: '',
  kind: 'routine',
  reason: '',
  findings: '',
  diagnosis: '',
  treatment: '',
  provider: '',
  qualification: '',
  phone: '',
}
/** A saved referral back into its form (to correct it). */
export const referralDetailsOf = (r: IncomingReferral): ReferralDetails => ({
  facility: r.facility,
  unit: r.unit ?? '',
  theirNumber: r.theirNumber ?? '',
  decidedOn: r.decidedOn ?? '',
  kind: r.kind,
  reason: r.reason ?? '',
  findings: r.findings ?? '',
  diagnosis: r.diagnosis ?? '',
  treatment: r.treatment ?? '',
  provider: r.provider ?? '',
  qualification: r.qualification ?? '',
  phone: r.phone ?? '',
})
/** A saved answer back into its form (to change it), or an empty one. */
export const referralAnswerOf = (f: ReferralFeedback | null | undefined): ReferralAnswer => ({
  seenOn: f?.seenOn ?? '',
  dischargedOn: f?.dischargedOn ?? '',
  diagnosis: f?.diagnosis ?? '',
  treatment: f?.treatment ?? '',
  outcome: f?.outcome ?? '',
  recommendations: f?.recommendations ?? '',
  referBackTo: f?.referBackTo ?? '',
  contact: f?.contact ?? '',
})

// ---------------------------------------------------------------- sample mode (no Supabase)
const sampleRows = new Map<string, IncomingReferral>()
let sampleSeq = 0
const SAMPLE_WRITER: DocPerson = {
  id: 'u-doc',
  name: 'Dr. Mukamana Béatrice',
  role: 'doctor',
  specialty: 'General practitioner',
  registrationNo: '2017/0458',
  registrationBody: 'RMDC',
}
let sampleSeeded = false
function seedSample() {
  if (sampleSeeded) return
  sampleSeeded = true
  const at = new Date()
  at.setDate(at.getDate() - 2)
  at.setHours(9, 40, 0, 0)
  const day = at.toISOString().slice(0, 10)
  const row: IncomingReferral = {
    id: 'ref-s1',
    number: `REF-${at.getFullYear()}-000001`,
    encounterId: 'sample-ref-1',
    patientId: 'p-102',
    patient: 'Uwimana Diane',
    fileNumber: 'MMC-000102',
    visitReference: null,
    at: at.toISOString(),
    arrivedAt: at.toISOString(),
    closedAt: new Date(at.getTime() + 3 * 3_600_000).toISOString(),
    facility: 'Kiramuruzi Health Centre',
    unit: 'Outpatient',
    theirNumber: 'T-0412',
    decidedOn: day,
    kind: 'routine',
    recordedBy: 'Uwase Aline',
    correctedAt: null,
    correctedBy: null,
    answered: true,
    mayCorrect: true,
    mayAnswer: true,
    full: true,
    reason: 'Lower abdominal pain for two weeks; an ultrasound is asked.',
    findings: 'Tender lower abdomen, no fever.',
    diagnosis: 'Pelvic pain, cause to find',
    treatment: 'Paracetamol 500 mg',
    provider: 'Nurse Mukeshimana Odette',
    qualification: 'A1 nurse',
    phone: '0788 220 417',
    feedback: {
      seenOn: day,
      dischargedOn: day,
      diagnosis: 'Simple ovarian cyst, 3 cm',
      treatment: 'Pelvic ultrasound done. Ibuprofen 400 mg three times a day for 5 days.',
      outcome: 'follow_up',
      recommendations: 'Ultrasound again in 8 weeks; sooner if the pain grows.',
      referBackTo: 'Kiramuruzi Health Centre',
      contact: SAMPLE_WRITER.name,
      by: SAMPLE_WRITER,
      byPhone: '0788 300 114',
      at: new Date(at.getTime() + 3 * 3_600_000).toISOString(),
    },
    patientDoc: null,
  }
  sampleRows.set(row.encounterId, row)
  sampleFacilityUsed(row.facility)
  sampleSeq = 1
}

const KEY = (encounterId: string) => ['visit', encounterId, 'incoming-referral'] as const

/** The referral a visit came with (null: none, or a database before 0262). */
export function useVisitReferral(encounterId: string, enabled = true) {
  return useQuery({
    queryKey: KEY(encounterId),
    enabled: enabled && !!encounterId,
    queryFn: async (): Promise<IncomingReferral | null> => {
      if (!supabase) return sampleRows.get(encounterId) ?? null
      const { data, error } = await supabase.rpc('visit_incoming_referral', {
        p_encounter_id: encounterId,
      })
      if (error) {
        if (isMissingFunction(error)) return null
        throw apiError(error)
      }
      return toReferral(data)
    },
  })
}

/** Reads once the referral a visit came with (the Transfers page opens one from its list). */
export async function fetchVisitReferral(encounterId: string): Promise<IncomingReferral | null> {
  if (!supabase) {
    seedSample()
    return sampleRows.get(encounterId) ?? null
  }
  const { data, error } = await supabase.rpc('visit_incoming_referral', {
    p_encounter_id: encounterId,
  })
  if (error) throw apiError(error)
  return toReferral(data)
}

/** The register of patients referred to the clinic in a period (yyyy-mm-dd), newest first. */
export async function fetchIncomingReferrals(
  from: string,
  to: string,
): Promise<IncomingReferral[]> {
  if (!supabase) {
    seedSample()
    return [...sampleRows.values()]
      .filter((r) => r.at.slice(0, 10) >= from && r.at.slice(0, 10) <= to)
      .sort((a, b) => b.at.localeCompare(a.at))
      .map((r) => ({ ...r, canRead: true, outcome: r.feedback?.outcome ?? null }))
  }
  const { data, error } = await supabase.rpc('incoming_referrals_list', { p_from: from, p_to: to })
  if (error) throw apiError(error)
  return ((data ?? []) as unknown[])
    .map(toReferral)
    .filter((r): r is IncomingReferral => r !== null)
}

export function useReferralActions(encounterId: string) {
  const qc = useQueryClient()
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: KEY(encounterId) })
    // a name written for the first time is on the list from now on
    void qc.invalidateQueries({ queryKey: ['health-facilities'] })
  }
  /** What the paper says, typed in (reception, who treats or the manager). */
  const record = useMutation({
    mutationFn: async (i: {
      details: ReferralDetails
      /** Sample mode only: who the patient is and who types. */
      sample?: { patientId: string; patient: string; fileNumber: string; by: string }
    }): Promise<IncomingReferral> => {
      if (!supabase) {
        seedSample()
        const now = new Date().toISOString()
        const r: IncomingReferral = {
          id: `ref-${++sampleSeq}`,
          number: `REF-${new Date().getFullYear()}-${String(sampleSeq).padStart(6, '0')}`,
          encounterId,
          patientId: i.sample?.patientId ?? '',
          patient: i.sample?.patient ?? '',
          fileNumber: i.sample?.fileNumber ?? '',
          visitReference: null,
          at: now,
          arrivedAt: new Date(Date.now() - 40 * 60_000).toISOString(),
          closedAt: null,
          ...detailsJson(i.details),
          recordedBy: i.sample?.by ?? null,
          correctedAt: null,
          correctedBy: null,
          answered: false,
          mayCorrect: true,
          mayAnswer: true,
          full: true,
          feedback: null,
          patientDoc: null,
        }
        sampleRows.set(encounterId, r)
        sampleFacilityUsed(r.facility)
        return r
      }
      const { data, error } = await supabase.rpc('record_incoming_referral', {
        p_encounter_id: encounterId,
        p_details: detailsJson(i.details),
      })
      if (error) throw apiError(error)
      return toReferral(data) as IncomingReferral
    },
    onSuccess: refresh,
  })
  /** A mistake in what was typed from the paper, corrected. */
  const correct = useMutation({
    mutationFn: async (i: {
      id: string
      details: ReferralDetails
      by?: string
    }): Promise<IncomingReferral> => {
      if (!supabase) {
        const old = sampleRows.get(encounterId)
        if (!old) throw new Error('referral not found')
        const r: IncomingReferral = {
          ...old,
          ...detailsJson(i.details),
          correctedAt: new Date().toISOString(),
          correctedBy: i.by ?? null,
        }
        sampleRows.set(encounterId, r)
        return r
      }
      const { data, error } = await supabase.rpc('update_incoming_referral', {
        p_id: i.id,
        p_details: detailsJson(i.details),
      })
      if (error) throw apiError(error)
      return toReferral(data) as IncomingReferral
    },
    onSuccess: refresh,
  })
  /** The clinic's answer to the facility that referred (who treats, or the manager). */
  const answer = useMutation({
    mutationFn: async (i: { id: string; answer: ReferralAnswer }): Promise<IncomingReferral> => {
      if (!supabase) {
        const old = sampleRows.get(encounterId)
        if (!old) throw new Error('referral not found')
        const r: IncomingReferral = {
          ...old,
          answered: true,
          feedback: {
            ...answerJson(i.answer),
            by: SAMPLE_WRITER,
            byPhone: '0788 300 114',
            at: new Date().toISOString(),
          },
        }
        sampleRows.set(encounterId, r)
        return r
      }
      const { data, error } = await supabase.rpc('write_referral_feedback', {
        p_id: i.id,
        p_feedback: answerJson(i.answer),
      })
      if (error) throw apiError(error)
      return toReferral(data) as IncomingReferral
    },
    onSuccess: refresh,
  })
  return { record, correct, answer }
}
