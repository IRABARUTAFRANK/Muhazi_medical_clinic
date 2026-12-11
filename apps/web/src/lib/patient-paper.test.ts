import { describe, expect, it } from 'vitest'
import type { DocPatient, PatientFile } from './api/patients'
import { patientOnPaper } from './patient-paper'

const doc: DocPatient = {
  birthDate: '1990-04-02',
  sex: 'female',
  phone: '0788000001',
  allergies: 'Penicillin',
  allergiesNone: false,
  bloodGroup: null,
  insurer: 'RSSB',
  insurerType: 'rama',
  memberNo: 'M-4411',
  coveragePct: 85,
  weightKg: 61,
  weightAt: '2026-11-30',
}

const fileOf = (patient: Record<string, unknown>, more: Partial<PatientFile> = {}): PatientFile =>
  ({
    patient: {
      id: 'p1',
      phone_1: null,
      phone_2: null,
      district: null,
      sector: null,
      cell: null,
      village: null,
      emergency_name: null,
      emergency_phone: null,
      ...patient,
    },
    visits: [],
    vitals: [],
    conditions: [],
    bills: [],
    document: doc,
    ...more,
  }) as unknown as PatientFile

const basic = { birthDate: '1990-04-02', sex: 'female' as const, phone: '0788999999' }

describe('0278 · what the patient’s file gives a paper printed without a visit', () => {
  it('gives the address, the next of kin, the telephone, the insurance and the allergies', () => {
    const k = patientOnPaper(
      fileOf({
        phone_1: ' 0788000001 ',
        district: 'Rwamagana',
        sector: 'Muhazi',
        cell: 'Nyarusange',
        village: ' Kabeza ',
        emergency_name: 'Uwase Claire',
        emergency_phone: '0788000002',
      }),
      basic,
    )
    expect(k.address).toEqual({
      district: 'Rwamagana',
      sector: 'Muhazi',
      cell: 'Nyarusange',
      village: 'Kabeza',
    })
    expect(k.kin).toBe('Uwase Claire')
    expect(k.kinPhone).toBe('0788000002')
    expect(k.doc.phone).toBe('0788000001')
    expect(k.doc.insurer).toBe('RSSB')
    expect(k.doc.memberNo).toBe('M-4411')
    expect(k.doc.allergies).toBe('Penicillin')
    expect(k.doc.birthDate).toBe('1990-04-02')
    // the weight is measured on the day: left to write
    expect(k.doc.weightKg).toBeUndefined()
  })

  it('takes the second telephone, then the one of the search, when the first is empty', () => {
    expect(patientOnPaper(fileOf({ phone_2: '0722000003' }), basic).doc.phone).toBe('0722000003')
    expect(patientOnPaper(fileOf({}), basic).doc.phone).toBe('0788999999')
  })

  it('leaves the address and the next of kin to write when the file holds none', () => {
    const k = patientOnPaper(fileOf({ emergency_phone: '0788000002', sector: '  ' }), basic)
    expect(k.address).toBeNull()
    expect(k.kin).toBeNull()
    // a telephone with no name is not printed as the next of kin’s
    expect(k.kinPhone).toBeNull()
  })

  it('keeps a part of the address when only a part is known', () => {
    expect(patientOnPaper(fileOf({ district: 'Rwamagana' }), basic).address).toEqual({
      district: 'Rwamagana',
      sector: null,
      cell: null,
      village: null,
    })
  })

  it('says nothing about allergies to a reader who is sent the identity only', () => {
    const k = patientOnPaper(fileOf({}, { safetyHidden: true }), basic)
    expect(k.doc.allergies).toBeUndefined()
    expect(k.doc.allergiesNone).toBeUndefined()
    expect(k.doc.insurer).toBe('RSSB')
  })

  it('prints what the search knows while the file is not read', () => {
    expect(patientOnPaper(undefined, basic)).toEqual({
      address: null,
      kin: null,
      kinPhone: null,
      doc: basic,
    })
  })
})
