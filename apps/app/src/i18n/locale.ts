import { cache } from "react"

import { getSessionUser } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { readLanguageCookie } from "@/lib/preferences"

import { defaultLocale, isLocale, type Locale } from "./config"

/**
 * Language is a per-user preference and never a URL segment (§5): an Omani
 * manager and an Indian accountant share one workspace and one set of links
 * while reading it in different languages.
 *
 * Resolution runs user row, then cookie, then the organisation's default, then
 * English. The user row is first because it is the preference that travelled
 * with the person, from whichever machine they last set it on. The cookie
 * ranks above the org default because it is still a choice somebody made, on
 * the login page, where there is no user to read yet, or in a portal, where a
 * landlord has no users row to write to.
 *
 * Cached per request because the root layout, the request config and any
 * server component that formats a name all ask for it.
 */
export const resolveLocale = cache(async (): Promise<Locale> => {
  try {
    const user = await getSessionUser()
    if (user && isLocale(user.language)) return user.language

    const cookie = await readLanguageCookie()
    if (isLocale(cookie)) return cookie

    const org = await getOrgContext()
    if (org && isLocale(org.defaultLanguage)) return org.defaultLanguage
  } catch {
    // Signed-out requests and unresolved subdomains still have to render
    // (the 404 page goes through here), so a failed lookup is not fatal.
  }

  return defaultLocale
})
