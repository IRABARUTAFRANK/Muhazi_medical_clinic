import { describe, expect, it } from 'vitest'
import { findStaffByStaffId, normalizeStaffId, STAFF_ID_RE } from '@mmc/shared'

// 0251: the sign-in takes the staff ID exactly as the manager gave it. A shortened ID used to be
// completed ("MMC-S-07" → "MMC-S-0007") and opened the sign-in page of that person.
describe('staff ID typed at sign-in', () => {
  it('keeps the ID as typed, only without spaces around it and in capital letters', () => {
    expect(normalizeStaffId(' mmc-s-0007 ')).toBe('MMC-S-0007')
    expect(normalizeStaffId('MMC-S-0007')).toBe('MMC-S-0007')
  })

  it.each(['MMC-S-07', 'MMC-S-7', '7', '0007', 'MMC-S-00007', 'MMC-S-007', 'MMCS0007'])(
    'does not complete %s into a valid ID',
    (typed) => {
      expect(STAFF_ID_RE.test(normalizeStaffId(typed))).toBe(false)
      expect(findStaffByStaffId(typed)).toBeUndefined()
    },
  )

  it('still finds the person by the whole ID', () => {
    expect(findStaffByStaffId('MMC-S-0001')?.staffId).toBe('MMC-S-0001')
    expect(findStaffByStaffId('mmc-s-0001')?.staffId).toBe('MMC-S-0001')
  })
})
