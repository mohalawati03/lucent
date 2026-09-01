import { cache } from "react"

import { getSessionUser } from "@/lib/auth"
import {
  isThemeChoice,
  readThemeChoice,
  type ThemeChoice,
} from "@/lib/preferences"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The palette a person gets, resolved the way language is (§5): the users row
 * first, because it is the preference that travelled with the person from
 * whichever machine they last set it on (0030), then the cookie, which is still
 * a choice somebody made — on the login page, or in a portal, where a landlord
 * has no users row to write to.
 *
 * Lives in its own module rather than in lib/preferences because lib/auth
 * imports lib/preferences; this file imports both and keeps the graph acyclic.
 *
 * Two deliberate softnesses:
 *
 *   - The row read is its own tolerant query, not part of getSessionUser's
 *     profile select: until 0030 is applied by the migration runner the column
 *     does not exist on live, and a select naming it would take the whole
 *     session down with it. Here a failed read just falls back to the cookie.
 *
 *   - A stored 'system' yields to the cookie. Every row is backfilled to
 *     'system' on the day 0030 lands, which is indistinguishable from "never
 *     chose"; a person who had already chosen dark through the cookie must not
 *     be reset by the backfill.
 *
 * Cached per request: the root layout stamps the attribute and the preference
 * controls render their pressed state from the same answer.
 */
export const resolveThemeChoice = cache(async (): Promise<ThemeChoice> => {
  const cookie = await readThemeChoice()

  try {
    const user = await getSessionUser()
    if (!user) return cookie

    const supabase = await createServerSupabase()
    const { data, error } = await supabase
      .from("users")
      .select("theme")
      .eq("id", user.id)
      .maybeSingle()

    if (error) return cookie

    const stored = (data as { theme?: string | null } | null)?.theme
    if (isThemeChoice(stored) && stored !== "system") return stored
  } catch {
    // A theme is never worth failing a render over.
  }

  return cookie
})
