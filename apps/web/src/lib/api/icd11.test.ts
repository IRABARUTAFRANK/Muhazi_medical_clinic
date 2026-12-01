import { beforeEach, describe, expect, it, vi } from 'vitest'

// the clinic's database and the Edge Function, as two fakes the tests set the answers of
const rpc = vi.fn()
const invoke = vi.fn()
vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
  },
}))

const MALARIA = { code: '1F40', title: 'Malaria due to Plasmodium falciparum' }
const TYPHOID = { code: '1A07', title: 'Typhoid fever' }

describe('ICD-11 kept at the clinic: where a search is answered (0222)', () => {
  beforeEach(() => {
    vi.resetModules()
    rpc.mockReset()
    invoke.mockReset()
  })

  it('the clinic answers and says WHO need not be asked: WHO is not asked', async () => {
    const { searchIcd11 } = await import('./icd11')
    rpc.mockResolvedValue({ data: { items: [MALARIA], ask: false }, error: null })
    const a = await searchIcd11(' malaria ', 'en')
    expect(rpc).toHaveBeenCalledWith('icd11_search', { p_q: 'malaria', p_lang: 'en' })
    expect(invoke).not.toHaveBeenCalled()
    expect(a).toEqual({ configured: true, items: [MALARIA], source: 'clinic' })
  })

  it('the whole list is not kept yet: WHO is asked and its lines are shown', async () => {
    const { searchIcd11 } = await import('./icd11')
    rpc.mockResolvedValue({ data: { items: [MALARIA], ask: true }, error: null })
    invoke.mockResolvedValue({
      data: { configured: true, items: [MALARIA, TYPHOID] },
      error: null,
    })
    const a = await searchIcd11('fever', 'fr')
    expect(invoke).toHaveBeenCalledWith('icd11', { body: { q: 'fever', lang: 'fr' } })
    expect(a.items).toEqual([MALARIA, TYPHOID])
    expect(a.source).toBe('who')
    expect(a.whoDown).toBeUndefined()
  })

  it('WHO cannot be reached: the codes kept at the clinic are shown, and it is said', async () => {
    const { searchIcd11 } = await import('./icd11')
    rpc.mockResolvedValue({ data: { items: [MALARIA], ask: true }, error: null })
    invoke.mockResolvedValue({ data: null, error: { message: 'Failed to send a request' } })
    const a = await searchIcd11('malaria', 'en')
    expect(a).toEqual({ configured: true, items: [MALARIA], source: 'clinic', whoDown: true })
  })

  it('WHO cannot be reached and nothing is kept: the reason is told', async () => {
    const { searchIcd11 } = await import('./icd11')
    rpc.mockResolvedValue({ data: { items: [], ask: true }, error: null })
    invoke.mockResolvedValue({ data: null, error: { message: 'Failed to send a request' } })
    const a = await searchIcd11('malaria', 'en')
    expect(a.items).toEqual([])
    expect(a.error).toBe('Failed to send a request')
  })

  it('the WHO key is not set but the clinic keeps matching codes: they are shown', async () => {
    const { settleIcd11 } = await import('./icd11')
    expect(settleIcd11({ items: [MALARIA], ask: true }, { configured: false, items: [] })).toEqual({
      configured: true,
      items: [MALARIA],
      source: 'clinic',
      whoDown: true,
    })
    // nothing kept: the "not connected" note as before
    expect(settleIcd11({ items: [], ask: true }, { configured: false, items: [] })).toEqual({
      configured: false,
      items: [],
    })
    // WHO answered that nothing matches, the clinic has a line: the clinic's line, WHO not down
    expect(
      settleIcd11({ items: [TYPHOID], ask: true }, { configured: true, items: [], error: null }),
    ).toEqual({ configured: true, items: [TYPHOID], source: 'clinic', whoDown: false })
  })

  it('a database that keeps no ICD-11 yet: WHO is asked as before, and the database only once', async () => {
    const { searchIcd11 } = await import('./icd11')
    rpc.mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.icd11_search' },
    })
    invoke.mockResolvedValue({ data: { configured: true, items: [MALARIA] }, error: null })
    expect((await searchIcd11('malaria', 'en')).items).toEqual([MALARIA])
    await searchIcd11('typhoid', 'en')
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledTimes(2)
  })
})
