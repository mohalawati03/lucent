import { createServerClient } from "@supabase/ssr"
import { cookies } from "next/headers"

import { hasDemoClaim, hasSandboxClaim, wrapDemoReadOnly, wrapDemoSandbox } from "@/lib/demo"
import { publicEnv } from "@/lib/env"

/**
 * The request-scoped client for server components, server actions and route
 * handlers. It carries the caller's session, so every query it runs is subject
 * to the RLS policies in 0006_rls.sql, that, not application filtering, is
 * what keeps one office out of another's data.
 */
export const createServerSupabase = async () => {
  const cookieStore = await cookies()
  const { supabaseUrl, supabaseAnonKey } = publicEnv()

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    /* Mirrors proxy.ts: the session token is server-read-only, so it rides
       httpOnly + Secure rather than the library's readable defaults. */
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    },
    global: {
      /* FAIL FAST (learned during the 2026-08-28 Supabase outage): GoTrue hung
         while PostgREST stayed healthy, and every render that validated a
         session waited on a socket that never answered — the whole app read as
         "still loading". Fifteen seconds is far beyond any healthy call this
         app makes and far short of forever; when the ceiling trips, the caller
         gets an ordinary failed response to handle instead of a hang. */
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          signal: init?.signal
            ? AbortSignal.any([init.signal, AbortSignal.timeout(15_000)])
            : AbortSignal.timeout(15_000),
        }),
    },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options)
          }
        } catch {
          // A server component cannot write cookies. The proxy refreshes the
          // session on every request, so a dropped write here is harmless.
        }
      },
    },
  })

  /*
   * THE DEMO CHOKE POINT (founder note 3, lib/demo.ts). Every server-side
   * caller in the product builds its client right here, so this is the one
   * seam where the marketing site's live demo becomes read-only without
   * teaching a single action about it. The claim is read out of the ACCESS
   * TOKEN — the thing the database will actually honour — never out of the
   * cookie's editable user object; getSession() is a local cookie decode, not
   * a network round trip. An ordinary session takes the early return with the
   * raw client untouched: no proxy, no wrapping cost, no change of type —
   * wrapDemoReadOnly returns the same client type it was given, so nothing
   * downstream can tell the difference until a demo session tries to write.
   */
  const { data } = await supabase.auth.getSession()
  const accessToken = data.session?.access_token
  if (hasDemoClaim(accessToken)) return wrapDemoReadOnly(supabase)
  // A persona inside a visitor's private demo copy (0046): every data verb
  // stays open — the copy is theirs — and only the auth account's own write
  // verbs refuse. See lib/demo.ts.
  if (hasSandboxClaim(accessToken)) return wrapDemoSandbox(supabase)

  return supabase
}
