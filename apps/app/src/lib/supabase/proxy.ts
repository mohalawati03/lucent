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
