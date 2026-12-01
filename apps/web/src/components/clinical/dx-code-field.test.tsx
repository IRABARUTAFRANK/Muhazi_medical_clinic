import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { icd11Favorite, loadIcd10List, parseIcd11Favorite } from '@/lib/dx-code'
import { useSession } from '@/store/session'
import { DxCodeField } from './dx-code-field'

// no database in these tests: the sample ICD-11 list, favourites kept in this browser
vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  supabase: null,
}))

// the whole suite run at once is slow on a small PC: these wait for lists to load and searches
const SLOW = 30_000

function mount(code = '') {
  const onChange = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <DxCodeField code={code} onChange={onChange} />
    </QueryClientProvider>,
  )
  return { onChange }
}
const favourites = () => screen.queryByRole('group', { name: 'Favourites' })
const search = async (words: string) => {
  fireEvent.click(screen.getByRole('button', { name: 'ICD-11' }))
  fireEvent.change(screen.getByLabelText('Search ICD-11 (WHO)'), { target: { value: words } })
  await screen.findByRole('list', { name: 'ICD-11 results' }, { timeout: 15_000 })
}

describe('diagnosis codes as favourites (0220)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    Element.prototype.scrollIntoView = vi.fn()
    // the segmented control measures its buttons
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as never
    useSession.setState({
      user: { id: 'u-dx', username: 'd', name: 'Dr. Test', role: 'doctor' },
    } as never)
  })
  afterEach(cleanup)

  it('an ICD-11 favourite holds the code and its title', () => {
    const v = icd11Favorite(' 1f40 ', 'Malaria due to  Plasmodium falciparum')
    expect(v).toBe('1F40 Malaria due to Plasmodium falciparum')
    expect(parseIcd11Favorite(v)).toEqual({
      code: '1F40',
      title: 'Malaria due to Plasmodium falciparum',
    })
    expect(parseIcd11Favorite('CA23')).toEqual({ code: 'CA23', title: '' })
    expect(icd11Favorite('CA23', 'x'.repeat(400)).length).toBe(200)
  })

  it(
    'the star of an ICD-11 result keeps it; it shows under the search; a click chooses it',
    async () => {
      const { onChange } = mount()
      await search('asthma')
      expect(favourites()).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Add to favourites: CA23 Asthma' }))
      await waitFor(() => expect(favourites()).not.toBeNull())
      expect(onChange).not.toHaveBeenCalled()
      fireEvent.click(within(favourites()!).getByRole('button', { name: 'CA23 · Asthma' }))
      expect(onChange).toHaveBeenCalledWith('CA23', 'Asthma')
      // the star again takes it off
      fireEvent.click(screen.getByRole('button', { name: 'Remove from favourites: CA23 Asthma' }))
      await waitFor(() => expect(favourites()).toBeNull())
    },
    SLOW,
  )

  it(
    'a right-click on a result adds it, and on the favourite removes it',
    async () => {
      mount()
      await search('migraine')
      fireEvent.contextMenu(screen.getByText('Migraine'))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Add to favourites' }))
      await waitFor(() => expect(favourites()).not.toBeNull())
      fireEvent.contextMenu(within(favourites()!).getByRole('button', { name: '8A80 · Migraine' }))
      fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from favourites' }))
      await waitFor(() => expect(favourites()).toBeNull())
    },
    SLOW,
  )

  it('the ICD-10 list has its favourites too: a starred code shows under the list', async () => {
    const { onChange } = mount()
    fireEvent.click(screen.getByRole('button', { name: 'ICD-10' }))
    const field = await screen.findByRole('combobox')
    await waitFor(() => expect((field as HTMLButtonElement).disabled).toBe(false), {
      timeout: 15_000,
    })
    fireEvent.click(field)
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'A01.0' } })
    fireEvent.click(await screen.findByRole('button', { name: /^Add to favourites: A01\.0/ }))
    await waitFor(() => expect(favourites()).not.toBeNull())
    onChange.mockClear()
    fireEvent.click(within(favourites()!).getByRole('button', { name: /^A01\.0/ }))
    expect(onChange).toHaveBeenCalledWith('A01.0', 'Typhoid fever')
    // (the 6,518 lines of the list are loaded and searched: slower than the other tests)
  }, 30_000)

  it(
    'with no list uploaded, the list in use is the one that came with the app',
    async () => {
      const list = await loadIcd10List()
      expect(list.name).toBeNull()
      expect(list.entries.length).toBe(6518)
    },
    SLOW,
  )
})
