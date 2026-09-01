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

const storedTheme = (): Theme => {
  if (typeof window === "undefined") return "light"
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "dark" ? "dark" : "light"
  } catch {
    return "light"
  }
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
