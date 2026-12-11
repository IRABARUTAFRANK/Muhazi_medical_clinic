import i18next from 'i18next'
import { resources } from '@mmc/shared/i18n'
import { beforeAll, describe, expect, it } from 'vitest'
import type { IncomingReferral } from './api/incoming-referrals'
import { FEEDBACK_OUTCOMES } from './api/transfers'
import type { Letterhead, TFn } from './doc-style'
import { buildReferralFeedbackHtml } from './referral-feedback-doc'

const words: Record<string, TFn> = {}
beforeAll(async () => {
  for (const lng of ['en', 'fr', 'rw']) {
    const i = i18next.createInstance()
    await i.init({ lng, resources, interpolation: { escapeValue: false } })
    words[lng] = (key, vars) => i.t(key, vars ?? {}) as string
  }
})

const clinic: Letterhead = {
  legalName: 'Muhazi Medical Clinic',
  addressLine: 'Kiramuruzi, Gatsibo District',
  phone: '+250 788 000 000',
  email: null,
  tin: null,
  mohLicence: null,
  fdaLicence: null,
  poBox: null,
  logoUrl: '',
  openingHours: null,
}
const empty: IncomingReferral = {
  id: '',
  number: '',
  encounterId: '',
  patientId: '',
  patient: '',
  fileNumber: '',
  visitReference: null,
  at: '',
  facility: '',
  unit: null,
  theirNumber: null,
  decidedOn: null,
  kind: 'routine',
  recordedBy: null,
  correctedAt: null,
  correctedBy: null,
  answered: false,
  mayCorrect: false,
  mayAnswer: false,
  full: true,
  feedback: null,
}
const sheet = (html: string) => html.slice(html.indexOf('lh-name'), html.indexOf('<script'))
const blank = (lang = 'en', referral: IncomingReferral = empty) =>
  sheet(
    buildReferralFeedbackHtml(
      { referral, clinic, blank: true },
      { t: words[lang], lang },
      { printedAt: new Date('2026-12-11T08:00:00Z') },
    ),
  )

describe('the referral feedback to fill in by hand (0275)', () => {
  it('every part is a line to write on and the outcome is circles to tick', () => {
    const html = blank()
    expect(html).toContain('Referral feedback and counter-referral')
    for (const o of FEEDBACK_OUTCOMES)
      expect(html).toContain(words.en!(`patientTransfer.outcomes.${o}`))
    expect((html.match(/class="tf-o"/g) ?? []).length).toBeGreaterThanOrEqual(
      FEEDBACK_OUTCOMES.length,
    )
    expect((html.match(/class="tf-lines"/g) ?? []).length).toBeGreaterThanOrEqual(6)
    expect((html.match(/class="blank"/g) ?? []).length).toBeGreaterThan(6)
    expect(html).not.toMatch(/undefined|null|NaN|Invalid|REF-/)
    // no type of transfer is claimed on a blank paper
    expect(html).not.toContain(words.en!('patientTransfer.urgencies.routine'))
  })

  it('what was chosen is printed: the facility that sent the patient, the patient', () => {
    const html = blank('en', {
      ...empty,
      facility: 'Kiziguro District Hospital',
      patient: 'Mukamana Alice',
      fileNumber: 'MMC-000124',
      patientDoc: { birthDate: '1995-03-12', sex: 'female', phone: '0788 123 456' },
    })
    for (const said of [
      'Kiziguro District Hospital',
      'Mukamana Alice',
      'MMC-000124',
      '0788 123 456',
    ])
      expect(html, said).toContain(said)
    expect(html).toContain('class="tf-lines"')
  })

  it('a unit picked from the clinic’s services is read in the reader’s language (0276)', () => {
    const picked = { ...empty, facility: 'Kiziguro District Hospital', unit: 'dental' }
    expect(blank('en', picked)).toContain(`<div class="v">${words.en!('categories.dental')}</div>`)
    expect(blank('fr', picked)).toContain(`<div class="v">${words.fr!('categories.dental')}</div>`)
    // a unit the clinic does not have stays as it was written
    expect(blank('fr', { ...picked, unit: 'Paediatrics' })).toContain(
      '<div class="v">Paediatrics</div>',
    )
  })

  it('is printed in French and in Kinyarwanda with nothing left in English keys', () => {
    for (const lang of ['fr', 'rw']) {
      const html = blank(lang)
      expect(html).toContain(words[lang]!('incomingReferral.doc.title'))
      expect(html).not.toMatch(/patientTransfer\.|incomingReferral\./)
    }
  })
})
