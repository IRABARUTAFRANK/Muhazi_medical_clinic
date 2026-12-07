import { Moon, Sun } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { usePrefs } from '@/store/prefs'

/**
 * Light / dark in one click, in the top bar of every staff screen (0250): a moon while the
 * screens are light, a sun while they are dark. The same switch stays in the person's menu
 * ("Switch to dark theme"); the choice is kept on this computer.
 */
export function ThemeToggle() {
  const { t } = useTranslation()
  const theme = usePrefs((s) => s.theme)
  const toggleTheme = usePrefs((s) => s.toggleTheme)
  const dark = theme !== 'light'
  const label = t(dark ? 'common.toLight' : 'common.toDim')
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={dark}
      onClick={toggleTheme}
      className="text-ink-2 hover:bg-hover hover:text-ink focus-visible:ring-primary/20 inline-flex size-10 flex-none items-center justify-center rounded-[10px] border-0 bg-transparent transition-colors duration-120 focus-visible:ring-2 focus-visible:outline-none"
    >
      {dark ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
    </button>
  )
}
