import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toggled } from '@/lib/api/favorites'
import { useSession } from '@/store/session'
import { SearchSelect, type SearchOption } from './search-select'

// no database in these tests: the favourites are kept in this browser, as in the sample app
vi.mock('@/lib/supabase', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  supabase: null,
}))

const OPTIONS: SearchOption[] = [
  { value: 'amox', label: 'Amoxicillin 500 mg', sub: 'capsule' },
  { value: 'para', label: 'Paracetamol 500 mg' },
  { value: 'cipro', label: 'Ciprofloxacin 500 mg' },
]

function mount(props: Partial<Parameters<typeof SearchSelect>[0]> = {}) {
  const onChange = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SearchSelect
        label="Medicine"
        value=""
        onChange={onChange}
        options={OPTIONS}
        emptyLabel="Choose a medicine"
        favorites="medicine"
        {...props}
      />
    </QueryClientProvider>,
  )
  return { onChange }
}
const favourites = () => screen.queryByRole('group', { name: 'Favourites' })
const openList = () => fireEvent.click(screen.getByRole('combobox'))

describe('favourites in a picker (0217)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    Element.prototype.scrollIntoView = vi.fn()
    useSession.setState({
      user: { id: 'u-fav', username: 'd', name: 'Dr. Test', role: 'doctor' },
    } as never)
  })
  afterEach(cleanup)

  it('a right-click on a line adds it; it shows under the field; a click on it chooses it', async () => {
    const { onChange } = mount()
    expect(favourites()).toBeNull()
    openList()
    fireEvent.contextMenu(screen.getByRole('option', { name: /Amoxicillin/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to favourites' }))
    await waitFor(() => expect(favourites()).not.toBeNull())
    const chip = within(favourites()!).getByRole('button', { name: 'Amoxicillin 500 mg' })
    fireEvent.click(chip)
    expect(onChange).toHaveBeenCalledWith('amox')
  })

  it('the star of a line adds and removes it without choosing the line', async () => {
    const { onChange } = mount()
    openList()
    fireEvent.click(screen.getByRole('button', { name: 'Add to favourites: Paracetamol 500 mg' }))
    await waitFor(() => expect(favourites()).not.toBeNull())
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove from favourites: Paracetamol 500 mg' }),
    )
    await waitFor(() => expect(favourites()).toBeNull())
  })

  it('a right-click on a favourite under the field removes it', async () => {
    mount()
    openList()
    fireEvent.click(screen.getByRole('button', { name: 'Add to favourites: Ciprofloxacin 500 mg' }))
    await waitFor(() => expect(favourites()).not.toBeNull())
    fireEvent.contextMenu(
      within(favourites()!).getByRole('button', { name: 'Ciprofloxacin 500 mg' }),
    )
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove from favourites' }))
    await waitFor(() => expect(favourites()).toBeNull())
  })

  it('a favourite that is no longer in the list does not show', async () => {
    window.localStorage.setItem(
      'mmc.favorites.u-fav',
      JSON.stringify({ medicine: ['gone', 'para'], test: [], treatment: [] }),
    )
    mount()
    await waitFor(() => expect(favourites()).not.toBeNull())
    expect(within(favourites()!).getAllByRole('button')).toHaveLength(1)
  })

  it('a picker without favourites has no star and no menu', () => {
    mount({ favorites: undefined })
    openList()
    expect(screen.queryByRole('button', { name: /favourites/ })).toBeNull()
    fireEvent.contextMenu(screen.getByRole('option', { name: /Amoxicillin/ }))
    expect(screen.queryByRole('menuitem')).toBeNull()
  })

  it('a list with a line added keeps the order added; removing leaves the others', () => {
    expect(toggled(['a', 'b'], 'c', true)).toEqual(['a', 'b', 'c'])
    expect(toggled(['a', 'b'], 'a', true)).toEqual(['b', 'a'])
    expect(toggled(['a', 'b'], 'a', false)).toEqual(['b'])
  })
})

describe('the name of the field (0268)', () => {
  beforeEach(() => {
    window.localStorage.clear()
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(cleanup)

  it('a click on the name goes to the field and does not open the list', () => {
    mount({ favorites: undefined })
    fireEvent.click(screen.getByText('Medicine'))
    const field = screen.getByRole('combobox', { name: 'Medicine' })
    expect(field.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(document.activeElement).toBe(field)
    // the field itself still opens it
    fireEvent.click(field)
    expect(field.getAttribute('aria-expanded')).toBe('true')
  })
})
