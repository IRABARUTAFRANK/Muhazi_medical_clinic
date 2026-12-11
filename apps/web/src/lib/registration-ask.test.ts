import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  REG_LINE,
  makeDocLabels,
  openPrintWindow,
  setRegistrationAsker,
  signatureHtml,
  withoutRegistration,
} from './doc-style'

const labels = makeDocLabels((k) => k.split('.').pop() ?? k)
const block = (registrationNo: string | null | undefined) =>
  signatureHtml(
    [{ name: 'Dr. Mukamana Béatrice', qualification: 'Doctor', registrationNo }],
    labels,
  )

/** A window the paper is written in, in place of the browser's. */
const fakeWindow = () => {
  const written: string[] = []
  const w = { document: { open: vi.fn(), write: (s: string) => written.push(s), close: vi.fn() } }
  const open = vi.spyOn(window, 'open').mockReturnValue(w as unknown as Window)
  return { written, open }
}
const settle = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => {
  setRegistrationAsker(null)
  vi.restoreAllMocks()
})

describe('0282 · the registration no. of who signs is asked for before a paper opens', () => {
  it('marks the registration line of a signature block, written or left to write', () => {
    expect(block('RMDC 2017/0458')).toContain(REG_LINE)
    expect(block(null)).toContain(REG_LINE)
    // a paper that does not name a registration no. at all carries no mark
    expect(block(undefined)).not.toContain(REG_LINE)
  })

  it('takes the line off the paper, and nothing else', () => {
    const html = withoutRegistration(block('RMDC 2017/0458'))
    expect(html).not.toContain('RMDC 2017/0458')
    expect(html).not.toContain('registrationNo')
    expect(html).toContain('Dr. Mukamana Béatrice')
    expect(html).toContain('Doctor')
    expect(html).toContain('signature')
    expect(withoutRegistration(block(null))).not.toContain('registrationNo')
  })

  it('asks first, and opens the paper without the number when the box is not ticked', async () => {
    const { written, open } = fakeWindow()
    const ask = vi.fn().mockResolvedValue({ ok: true, show: false })
    setRegistrationAsker(ask)
    expect(openPrintWindow(`<html><body>${block('RMDC 2017/0458')}</body></html>`)).toBe(true)
    expect(open).not.toHaveBeenCalled()
    await settle()
    expect(ask).toHaveBeenCalledWith({ print: false })
    expect(written.join('')).toContain('Dr. Mukamana Béatrice')
    expect(written.join('')).not.toContain('RMDC 2017/0458')
  })

  it('keeps the number when the box is ticked', async () => {
    const { written } = fakeWindow()
    setRegistrationAsker(vi.fn().mockResolvedValue({ ok: true, show: true }))
    openPrintWindow(`<html><body>${block('RMDC 2017/0458')}</body></html>`)
    await settle()
    expect(written.join('')).toContain('RMDC 2017/0458')
  })

  it('opens nothing on “No, go back”', async () => {
    const { open } = fakeWindow()
    setRegistrationAsker(vi.fn().mockResolvedValue({ ok: false, show: false }))
    openPrintWindow(`<html><body>${block('RMDC 2017/0458')}</body></html>`)
    await settle()
    expect(open).not.toHaveBeenCalled()
  })

  it('does not ask for a paper with no registration line', () => {
    const { open } = fakeWindow()
    const ask = vi.fn()
    setRegistrationAsker(ask)
    openPrintWindow(`<html><body>${block(undefined)}</body></html>`)
    expect(ask).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalled()
  })
})
