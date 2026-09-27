"use client"

import * as React from "react"

/**
 * The site's theme system, in place of next-themes: a light/dark class on
 * <html>, persisted under localStorage "theme" (the same key next-themes
 * used, so every visitor's stored choice carries over), no system option —
 * exactly the configuration the layout used to mount next-themes with.
 *
 * Local because of one React 19 rule: an inline <script> created by a CLIENT
 * component during a navigation re-render logs "Encountered a script tag
 * while rendering React component" (next-themes re-creates its init script
 * on every locale switch, and the console error pointed straight at it).
 * The no-flash init script now lives in the SERVER layout, which is exempt;
 * this provider only manages state from hydration onward.
 */

export type Theme = "light" | "dark"

const STORAGE_KEY = "theme"

/* The choice shared with every lucentsuite.com host (the platform's
   lib/preferences.ts SHARED_THEME_COOKIE — keep the name in sync). */
const SHARED_COOKIE = "lucent_theme_shared"

const systemTheme = (): Theme =>
  window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"

/** An explicit choice: this site's own, else one made on another Lucent host. */
const chosenTheme = (): Theme | null => {
  try {
    const local = window.localStorage.getItem(STORAGE_KEY)
    if (local === "dark" || local === "light") return local
  } catch {
    /* storage disabled */
  }
  const shared = document.cookie.match(/(?:^|; )lucent_theme_shared=(light|dark)/)
  return shared ? (shared[1] as Theme) : null
}

const ThemeContext = React.createContext<{
  theme: Theme
  resolvedTheme: Theme
  setTheme: (theme: Theme) => void
}>({
  theme: "light",
  resolvedTheme: "light",
  setTheme: () => {},
})

export const useTheme = () => React.useContext(ThemeContext)

/* Founder, 2026-09-27: the site follows the operating system until the
   visitor picks, and a pick is remembered — here and on every other Lucent
   host. */
const storedTheme = (): Theme => {
  if (typeof window === "undefined") return "light"
  return chosenTheme() ?? systemTheme()
}

/* Layout effects flush synchronously inside flushSync, which the toggle's
   View-Transition reveal depends on; the server render must not see
   useLayoutEffect, so it falls back to useEffect there. */
const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Lazy init mirrors next-themes: the server renders "light", the client's
  // first render reads the stored choice the init script already painted, so
  // there is never a wrong-theme frame.
  const [theme, setThemeState] = React.useState<Theme>(storedTheme)

  const setTheme = React.useCallback((next: Theme) => {
    setThemeState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Private mode: the choice still applies for this visit.
    }
    const host = window.location.hostname
    const domain = host.endsWith("lucentsuite.com") ? "; domain=.lucentsuite.com" : ""
    document.cookie = `${SHARED_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax${domain}${
      window.location.protocol === "https:" ? "; secure" : ""
    }`
  }, [])

  // Until the visitor picks, the site keeps following the operating system.
  React.useEffect(() => {
    const query = window.matchMedia?.("(prefers-color-scheme: dark)")
    if (!query) return
    const follow = () => {
      if (!chosenTheme()) setThemeState(query.matches ? "dark" : "light")
    }
    query.addEventListener("change", follow)
    return () => query.removeEventListener("change", follow)
  }, [])

  useIsomorphicLayoutEffect(() => {
    const root = document.documentElement
    // disableTransitionOnChange, as next-themes did it: silence every CSS
    // transition for the frame the palette flips on, then let go.
    const still = document.createElement("style")
    still.appendChild(
      document.createTextNode("*,*::before,*::after{transition:none!important}")
    )
    document.head.appendChild(still)
    root.classList.toggle("dark", theme === "dark")
    root.style.colorScheme = theme
    // Force a reflow so the palette lands inside the silenced frame.
    window.getComputedStyle(root)
    const release = window.setTimeout(() => still.remove(), 1)
    return () => {
      window.clearTimeout(release)
      still.remove()
    }
  }, [theme])

  const value = React.useMemo(
    () => ({ theme, resolvedTheme: theme, setTheme }),
    [theme, setTheme]
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
