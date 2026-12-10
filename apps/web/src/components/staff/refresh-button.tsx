import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Check, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { newerVersionReady } from '@/lib/app-version'
import { useConfirm } from '@/lib/confirm'
import { cn } from '@/lib/utils'

/**
 * 0270 · "Refresh", in the top bar of every staff screen (Frank, 2026-12-10: "a refresh button
 * so that I may refresh and see updated info and version in the system").
 *
 * One press reads everything on the screen again from the clinic's database, without loading the
 * page again: what is being typed stays. It also asks the server whether a newer version of the
 * system was published; if so the person is asked first, because loading it starts the page
 * again and what is typed and not saved would be lost.
 */
export function RefreshButton() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const confirm = useConfirm()
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  const refresh = async () => {
    if (state === 'busy') return
    setState('busy')
    const started = Date.now()
    const [newer] = await Promise.all([
      newerVersionReady(),
      qc.invalidateQueries().catch(() => undefined),
    ])
    // the turn of the arrows is seen even when the answer comes at once
    const left = 600 - (Date.now() - started)
    if (left > 0) await new Promise((r) => setTimeout(r, left))
    if (
      newer &&
      (await confirm({
        title: t('refresh.newTitle'),
        body: t('refresh.newBody'),
        confirmLabel: t('refresh.load'),
      }))
    ) {
      window.location.reload()
      return
    }
    setState('done')
    timer.current = setTimeout(() => setState('idle'), 1800)
  }

  const label = t(
    state === 'busy' ? 'refresh.busy' : state === 'done' ? 'refresh.done' : 'refresh.button',
  )
  return (
    <button
      type="button"
      aria-label={label}
      title={state === 'idle' ? t('refresh.hint') : label}
      aria-busy={state === 'busy'}
      onClick={() => void refresh()}
      className={cn(
        'hover:bg-hover hover:text-ink focus-visible:ring-primary/20 inline-flex size-10 flex-none items-center justify-center rounded-[10px] border-0 bg-transparent transition-colors duration-120 focus-visible:ring-2 focus-visible:outline-none',
        state === 'busy' ? 'text-primary' : state === 'done' ? 'text-green' : 'text-ink-2',
      )}
    >
      {state === 'done' ? (
        <Check size={19} strokeWidth={2.6} aria-hidden="true" />
      ) : (
        <RefreshCw
          size={19}
          aria-hidden="true"
          className={cn(state === 'busy' && 'animate-spin motion-reduce:animate-none')}
        />
      )}
      <span role="status" className="sr-only">
        {state === 'idle' ? '' : label}
      </span>
    </button>
  )
}
