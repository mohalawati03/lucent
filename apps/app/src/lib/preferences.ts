import { cookies } from "next/headers"
import { cache } from "react"

import { getRequestPath } from "@/lib/org"

/**
 * The two things a person chooses for themselves: the language they read and
 * the palette they read it in.
 *
 * Both live in a cookie so the SERVER knows them before it renders a byte.
 * Storing either in localStorage would mean the first paint is a guess and the
 * correction is a flash, which is the one failure this design refuses.
 *
 * Language has a second, better home once there is a session: users.language,
 * written by the server action so the preference follows the person to another
 * device (§5). The cookie mirrors it for the signed-out login page and for
 * portal users, who have no users row at all.
 */

export const THEME_COOKIE = "lucent_theme"
export const LANGUAGE_COOKIE = "lucent_language"

/**
 * The theme choice SHARED across lucentsuite.com and every subdomain (founder,
 * 2026-09-27: "make it based on system … and save the preference"). Set on the
 * parent domain by both the marketing site and this app whenever someone
 * picks light or dark, so the choice made on the website carries into the
 * partner portal, the demo and the workspaces, and back. Not httpOnly: the
 * website applies it before paint from its inline script. Absent everywhere,
 * both apps follow the operating system.
 */
export const SHARED_THEME_COOKIE = "lucent_theme_shared"

/** System first as a value, last in the control: it is what everyone starts on. */
export const themeChoices = ["system", "light", "dark"] as const

export type ThemeChoice = (typeof themeChoices)[number]

export const defaultTheme: ThemeChoice = "system"

export const isThemeChoice = (value: unknown): value is ThemeChoice =>
  typeof value === "string" && (themeChoices as readonly string[]).includes(value)

/**
 * A preference, not a session: it outlives the sign-in it was made in. httpOnly
 * because nothing in the browser reads it, the palette is applied by CSS and
 * the language by the server, and a cookie no script can touch is one fewer
 * thing an injected script can look at.
 */
export const preferenceCookieOptions = {
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
} as const

/**
 * Cached per request: the root layout stamps the attribute and the controls in
 * the sidebar and on both portals each render their own pressed state.
 */
export const readThemeChoice = cache(async (): Promise<ThemeChoice> => {
  try {
    const jar = await cookies()
    const value = jar.get(THEME_COOKIE)?.value
    if (isThemeChoice(value)) return value
    // No choice on this host yet: the one made anywhere on lucentsuite.com.
    const shared = jar.get(SHARED_THEME_COOKIE)?.value
    return isThemeChoice(shared) ? shared : defaultTheme
  } catch {
    return defaultTheme
  }
})

export const readLanguageCookie = async (): Promise<string | undefined> => {
  try {
    return (await cookies()).get(LANGUAGE_COOKIE)?.value
  } catch {
    return undefined
  }
}

/**
 * Changing a preference, or signing in, must not cost the person the page they
 * were on, so a path travels through the form or the ?next= query and ends up in
 * a redirect. Anything that reaches a redirect is an open-redirect vector, so
 * this is the ONE gate every such value passes through, three hand-rolled copies
 * that each checked only "//" are why a crafted link once landed off-site.
 *
 * A relative path only. The subtlety that bit us: a browser strips tab, newline
 * and carriage return from a URL BEFORE parsing it (WHATWG URL), so "/\t/evil"
 * survives a "//" check and then parses as "//evil". Strip those first, then
 * demand a single leading slash that is not followed by another slash or a
 * backslash. Parsing what remains against a throwaway base and requiring the
 * origin come back opaque is the belt to that suspenders.
 */
export const safeReturnPath = (value: unknown, fallback = "/"): string => {
  if (typeof value !== "string") return fallback

  // The characters a browser discards during URL parsing; remove them so the
  // string we validate is the string the browser would act on.
  const cleaned = value.replace(/[\t\n\r]/g, "")

  if (
    !cleaned.startsWith("/") ||
    cleaned.startsWith("//") ||
    cleaned.startsWith("/\\")
  ) {
    return fallback
  }

  try {
    // A same-origin relative path resolves to this exact base; anything that
    // escapes it (a scheme, an authority) resolves elsewhere and is refused.
    const resolved = new URL(cleaned, "http://localhost")
    if (resolved.origin !== "http://localhost") return fallback
    return resolved.pathname + resolved.search + resolved.hash
  } catch {
    return fallback
  }
}

/** The path the browser asked for, ready to be handed back to the action. */
export const currentPath = async (): Promise<string> =>
  safeReturnPath(await getRequestPath())
