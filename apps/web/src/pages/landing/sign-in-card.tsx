import { useState, type FormEvent } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { normalizeStaffId, STAFF_ID_RE } from '@mmc/shared'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { useSession } from '@/store/session'

/**
 * Step 1 of the staff sign-in, on the public landing page: the employee types the staff ID the
 * manager gave them. Only a known, active ID opens the login page (username + PIN, then the
 * e-mailed code). Nothing about the employee is shown here. The white form sits in the navy
 * "Staff sign in" panel of the homepage (0247), which carries its title and its note.
 */
export function SignInCard() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const checkStaffId = useSession((s) => s.checkStaffId)
  const [staffId, setStaffId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const id = normalizeStaffId(staffId)
      // the ID exactly as the manager gave it: a shortened one ("MMC-S-07") is not asked about
      const ok = STAFF_ID_RE.test(id) && (await checkStaffId(id))
      if (!ok) {
        setError(t('landing.signin.notStaff'))
        return
      }
      void navigate({ to: '/login', search: { staff: id } })
    } catch {
      setError(t('landing.signin.checkFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form
      id="signin"
      onSubmit={onSubmit}
      aria-label={t('landing.signin.title')}
      className="text-ink flex min-w-0 scroll-mt-44 flex-col gap-3.5 rounded-xl bg-white p-5 sm:p-6"
    >
      <Field
        label={t('landing.signin.staffId')}
        value={staffId}
        onChange={(e) => setStaffId(e.target.value.toUpperCase())}
        autoComplete="off"
        autoCapitalize="characters"
        className="font-semibold tracking-[.08em] uppercase"
        required
      />
      <p className="text-ink-3 m-0 text-xs">{t('landing.signin.staffIdHint')}</p>
      {error && (
        <p
          role="alert"
          className="bg-red-bg text-red m-0 rounded-lg px-3 py-2 text-[13px] font-semibold"
        >
          {error}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" disabled={busy}>
        {busy ? t('landing.signin.checking') : t('landing.signin.continue')}
        <ArrowRight size={18} aria-hidden="true" />
      </Button>
    </form>
  )
}
