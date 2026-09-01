import { NextResponse } from "next/server"

import { resolveLocale } from "@/i18n/locale"
import { getSessionUser, hasProductRole } from "@/lib/auth"
import { runGlobalSearch, type SearchGroup } from "@/lib/search/query"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The endpoint behind the Cmd/Ctrl+K palette (§8.11). A GET route handler rather
 * than a server action, for one reason that matters to §13: the browser fetches
 * it with an AbortController, so each keystroke cancels the request the last one
 * started. A stale response for "moh" never lands after "moham".
 *
 * Auth and scope are the ordinary ones. getSessionUser() resolves the person and
 * their organisation from the session and the host (never from anything the query
 * string carries, §15); the actual result-scoping — cross-org isolation and the
 * staff/cheque boundary — is done in the database by the INVOKER RPC's RLS, not
 * here. A signed-out caller gets 401; a signed-in caller with no property role
 * gets an empty result rather than an error, since the palette may be open before
 * their role has loaded anywhere else.
 */
export const dynamic = "force-dynamic"

const empty = (): NextResponse =>
  NextResponse.json({ groups: [] as SearchGroup[] }, {
    headers: { "cache-control": "no-store" },
  })

export const GET = async (request: Request): Promise<NextResponse> => {
  const user = await getSessionUser()
  if (!user) {
    return NextResponse.json({ groups: [] }, { status: 401, headers: { "cache-control": "no-store" } })
  }

  // Search is a property-workspace feature; a user holding no property role has
  // nothing here to find.
  if (!hasProductRole(user, "property", "staff")) return empty()

  const url = new URL(request.url)
  const query = (url.searchParams.get("q") ?? "").trim()
  if (query.length < 2) return empty()

  const [locale, supabase] = await Promise.all([resolveLocale(), createServerSupabase()])
  const groups = await runGlobalSearch(supabase, query, locale)

  return NextResponse.json({ groups }, { headers: { "cache-control": "no-store" } })
}
