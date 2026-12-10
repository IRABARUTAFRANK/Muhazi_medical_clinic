/*
 * 0270 · Which version of the system runs in this browser, and whether the server has a newer
 * one: the page names the program's main file, and that name changes with every version.
 */

/** The address of the program's main file, as a page of the system names it. */
export const entryOf = (html: string): string | null =>
  /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1] ??
  /<script[^>]+src="([^"]+)"[^>]+type="module"/.exec(html)?.[1] ??
  null

/** Has the server a newer program than the one running? (false when it cannot be asked) */
export async function newerVersionReady(): Promise<boolean> {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src]')
  const running = mine?.getAttribute('src')
  if (!running) return false
  try {
    const res = await fetch(`/index.html?now=${Date.now()}`, { cache: 'no-store' })
    if (!res.ok) return false
    const served = entryOf(await res.text())
    return !!served && served !== running
  } catch {
    return false
  }
}
