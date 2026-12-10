import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmContext } from '@/lib/confirm'
import { entryOf } from '@/lib/app-version'
import { RefreshButton } from './refresh-button'

const page = (src: string) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${src}"></script></head><body></body></html>`

function mount(confirm = vi.fn().mockResolvedValue(false)) {
  const client = new QueryClient()
  const invalidate = vi.spyOn(client, 'invalidateQueries')
  render(
    <QueryClientProvider client={client}>
      <ConfirmContext.Provider value={Object.assign(confirm, { input: vi.fn() }) as never}>
        <RefreshButton />
      </ConfirmContext.Provider>
    </QueryClientProvider>,
  )
  return { invalidate, confirm }
}

describe('Refresh in the top bar (0270)', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    document.head.querySelectorAll('script[data-test]').forEach((s) => s.remove())
  })

  it('reads the name of the program’s main file from a page', () => {
    expect(entryOf(page('/assets/index-abc.js'))).toBe('/assets/index-abc.js')
    expect(entryOf('<script src="/assets/x.js" type="module"></script>')).toBe('/assets/x.js')
    expect(entryOf('<p>nothing</p>')).toBeNull()
  })

  it('a press reads everything again; the same version asks nothing', async () => {
    const running = document.createElement('script')
    running.type = 'module'
    running.setAttribute('src', '/assets/index-abc.js')
    running.dataset.test = '1'
    document.head.append(running)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, text: async () => page('/assets/index-abc.js') }),
    )
    const { invalidate, confirm } = mount()
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(screen.getByRole('status').textContent).not.toBe(''))
    expect(invalidate).toHaveBeenCalledTimes(1)
    await waitFor(
      () => expect(screen.getByRole('button').getAttribute('aria-busy')).toBe('false'),
      {
        timeout: 3000,
      },
    )
    expect(confirm).not.toHaveBeenCalled()
  })

  it('a newer version on the server is offered before the page loads again', async () => {
    const running = document.createElement('script')
    running.type = 'module'
    running.setAttribute('src', '/assets/index-abc.js')
    running.dataset.test = '1'
    document.head.append(running)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: true, text: async () => page('/assets/index-NEW.js') }),
    )
    const { confirm } = mount()
    fireEvent.click(screen.getByRole('button'))
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1), { timeout: 3000 })
  })
})
