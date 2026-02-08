import { useCallback, useEffect, useMemo, useState } from 'react'

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'terraEditTheme'
const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)'

function getSystemTheme(): Theme {
  if (typeof window === 'undefined') return 'light'
  if (typeof window.matchMedia !== 'function') return 'light'
  return window.matchMedia(SYSTEM_DARK_QUERY).matches ? 'dark' : 'light'
}

function getStoredTheme(): Theme | null {
  if (typeof window === 'undefined') return null

  const stored = window.localStorage.getItem(STORAGE_KEY)
  if (stored === 'light' || stored === 'dark') {
    return stored
  }
  return null
}

function applyTheme(theme: Theme) {
  const root = document.documentElement
  root.classList.toggle('dark', theme === 'dark')
  root.style.colorScheme = theme
}

export function useTheme() {
  const [theme, setThemeState] = useState<Theme>(() => getStoredTheme() ?? getSystemTheme())
  const [syncWithSystem, setSyncWithSystem] = useState(() => getStoredTheme() === null)

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    if (!syncWithSystem) return
    if (typeof window.matchMedia !== 'function') return

    const media = window.matchMedia(SYSTEM_DARK_QUERY)
    const handleChange = (event: MediaQueryListEvent) => {
      setThemeState(event.matches ? 'dark' : 'light')
    }

    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [syncWithSystem])

  const setTheme = useCallback((nextTheme: Theme) => {
    setThemeState(nextTheme)
    setSyncWithSystem(false)
    window.localStorage.setItem(STORAGE_KEY, nextTheme)
  }, [])

  const toggleTheme = useCallback(() => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }, [theme, setTheme])

  const resetThemeToSystem = useCallback(() => {
    setSyncWithSystem(true)
    window.localStorage.removeItem(STORAGE_KEY)
    setThemeState(getSystemTheme())
  }, [])

  const isDark = useMemo(() => theme === 'dark', [theme])

  return {
    theme,
    isDark,
    setTheme,
    toggleTheme,
    resetThemeToSystem,
  }
}
