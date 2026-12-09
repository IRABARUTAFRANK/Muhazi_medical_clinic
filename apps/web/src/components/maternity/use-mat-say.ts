import { useTranslation } from 'react-i18next'
import { ApiError } from '@/lib/api/errors'

/** A refusal of the database (or of the sample clinic) in the reader's words. */
export const useMatSay = () => {
  const { t, i18n } = useTranslation()
  return (e: unknown) => {
    const hint = e instanceof ApiError ? e.hint : ((e as { hint?: string } | null)?.hint ?? null)
    if (hint && i18n.exists(`maternity.err.${hint}`)) return t(`maternity.err.${hint}`)
    return e instanceof Error ? e.message : String(e)
  }
}
