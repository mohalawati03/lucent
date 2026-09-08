import { createServerClient, type CookieOptions } from "@supabase/ssr"
import type { NextRequest, NextResponse } from "next/server"

import { publicEnv } from "@/lib/env"

type PendingCookie = { name: string; value: string; options: CookieOptions }

/**
 * The proxy's job is to refresh an expiring session so that every server
 * component downstream sees a valid one. Refreshed tokens are written straight
 * back onto the incoming request (so this request already sees them) and
 * collected for the outgoing response (so the browser keeps them).
 */
export const createProxySupabase = (request: NextRequest) => {
  const pending: PendingCookie[] = []
  const { supabaseUrl, supabaseAnonKey } = publicEnv()

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    /* The session cookie is the key to all tenant data and is only ever read
       server-side (no createBrowserClient exists anywhere in this app), so
       nothing justifies the @supabase/ssr defaults of httpOnly:false and no
       Secure flag: an injected script could read the token wholesale. Locked
       down here and in server.ts — both call sites or the weaker one wins. */
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        for (const cookie of cookiesToSet) {
          request.cookies.set(cookie.name, cookie.value)
          pending.push(cookie)
        }
      },
    },
  })

  const applyCookies = (response: NextResponse) => {
    for (const { name, value, options } of pending) {
      response.cookies.set(name, value, options)
    }
  }

  return { supabase, applyCookies }
}
