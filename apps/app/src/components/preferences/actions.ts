"use server"

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"

import { locales } from "@/i18n/config"
import { getSessionUser } from "@/lib/auth"
import {
  LANGUAGE_COOKIE,
  SHARED_THEME_COOKIE,
  THEME_COOKIE,
  preferenceCookieOptions,
  safeReturnPath,
  themeChoices,
} from "@/lib/preferences"
import { STRIPES_COOKIE } from "@/lib/stripes-preference"
import { publicEnv } from "@/lib/env"
import { isDemoHost } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

/* §15: every server entry point is parsed before it is trusted. All of these
   are reachable by anyone, signed in or not, so each takes the strictest shape
   that still describes it. */
const themeSchema = z.object({ theme: z.enum(themeChoices) })
const languageSchema = z.object({ language: z.enum(locales) })
const stripesSchema = z.object({ stripes: z.enum(["on", "off"]) })

/**
 * The row and the cookie are two copies of one preference and resolution reads
 * the row first, so the one unforgivable outcome is the two disagreeing: the
 * login page then renders from the cookie while every signed-in page renders
 * from the row, and the UI flips between renders. A transient row-write
 * failure gets one retry; a persistent one (a read-only organisation, §11)
 * skips the cookie write too, so both copies keep saying the same thing and
 * the controls re-render showing the choice did not take — surfaced, not
 * silently split. Returns whether the preference was persisted.
 */
const updateUsersRow = async (
  patch: { theme: string } | { language: string },
  tag: string
): Promise<boolean> => {
  const user = await getSessionUser()
  if (!user) return true // portals and the login page: the cookie is the whole of it

  const supabase = await createServerSupabase()
  const write = () => supabase.from("users").update(patch).eq("id", user.id)

  let { error } = await write()
  if (error) ({ error } = await write())
  if (error) {
    console.error(tag, error.message)
    return false
  }
  return true
}

/**
 * The palette used to be a browser preference only ("it never touches the
 * database"). The founder's Phase-1 overhaul overrides that: the theme is now
 * a PERSONAL preference that follows the person to their next login, exactly
 * like language — users.theme (0030) is the source of truth for a signed-in
 * staff user and the cookie mirrors it for the first no-FOUC paint, the login
 * page and the portals, where there is no users row to write to.
 */
const persistThemeChoice = async (theme: "system" | "light" | "dark") => {
  if (!(await updateUsersRow({ theme }, "[preferences:theme]"))) return

  const jar = await cookies()
  jar.set(THEME_COOKIE, theme, preferenceCookieOptions)

  // Shared with the website and every other Lucent host (lib/preferences) —
  // except from the live demo, whose device-side choices die with the tab.
  const h = await headers()
  const host = h.get("x-forwarded-host") ?? h.get("host")
  if (!isDemoHost(host)) {
    jar.set(SHARED_THEME_COOKIE, theme, {
      ...preferenceCookieOptions,
      httpOnly: false,
      domain: `.${publicEnv().rootDomain}`,
    })
  }
}

export async function setThemePreference(formData: FormData) {
  const back = safeReturnPath(formData.get("path"))
  const parsed = themeSchema.safeParse({ theme: formData.get("theme") })

  if (parsed.success) await persistThemeChoice(parsed.data.theme)

  // The attribute the palette hangs off is written by the root layout, so the
  // layout is what has to be rebuilt.
  revalidatePath("/", "layout")
  redirect(back)
}

/**
 * The header toggle's write path: same persistence as setThemePreference,
 * WITHOUT the revalidate + redirect. The toggle has already stamped data-theme
 * on <html> in the same frame as the click (the whole palette is CSS), so the
 * page is already correct and a full re-render would only fight the View
 * Transition the toggle is running. The next server render reads the cookie or
 * the row and agrees with what the client already did.
 */
export async function persistTheme(theme: string) {
  const parsed = themeSchema.safeParse({ theme })
  if (parsed.success) await persistThemeChoice(parsed.data.theme)
}

/**
 * Language is a per-user preference (§5). Signed in, the users row is the
 * source of truth and is written here so the choice follows the person to
 * another device; the cookie mirrors it so the login page they next land on is
 * already in their language. Signed out, and for portal users, who have no
 * users row, the cookie is the whole of it.
 *
 * §15: the row written is the session's own. No user id is accepted from the
 * client, and users_self_update in 0006_rls.sql refuses one anyway.
 */
export async function setLanguagePreference(formData: FormData) {
  const back = safeReturnPath(formData.get("path"))
  const parsed = languageSchema.safeParse({ language: formData.get("language") })

  if (parsed.success) {
    const { language } = parsed.data

    // Paired with the row write for the same reason as the theme: the two
    // copies must never disagree, because resolution reads the row first and
    // the login page reads the cookie.
    if (await updateUsersRow({ language }, "[preferences:language]")) {
      const jar = await cookies()
      jar.set(LANGUAGE_COOKIE, language, preferenceCookieOptions)
    }
  }

  // Every rendered payload the router is holding is in the old language, and
  // the document's dir is about to flip. Nothing cached survives this.
  revalidatePath("/", "layout")
  redirect(back)
}

/**
 * Zebra stripes (founder, note 16): default ON, and a browser preference only —
 * a cookie with no users column behind it, the sidebar-width precedent, so the
 * database stays untouched. The attribute the stripes hang off is written by
 * the root layout, so the layout is what has to be rebuilt before the redirect
 * lands the person back on a page whose tables already agree with the choice.
 */
export async function setStripesPreference(formData: FormData) {
  const back = safeReturnPath(formData.get("path"))
  const parsed = stripesSchema.safeParse({ stripes: formData.get("stripes") })

  if (parsed.success) {
    const jar = await cookies()
    jar.set(STRIPES_COOKIE, parsed.data.stripes, preferenceCookieOptions)
  }

  revalidatePath("/", "layout")
  redirect(back)
}
