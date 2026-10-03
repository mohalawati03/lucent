import type { NextFetchEvent, NextRequest } from "next/server"
import createMiddleware from "next-intl/middleware"

import { routing } from "./i18n/routing"

const intl = createMiddleware(routing)

/**
 * The referral programme's link (0047): lucentsuite.com/?ref=CODE on any page.
 *
 *   • The FIRST code a browser arrives with is remembered for sixty days
 *     (lucent_ref). A later link never overwrites it — first touch wins — and
 *     the checkout reads it back when the visitor pays.
 *   • A random device id (lucent_vid) lets the platform tell one person
 *     clicking twice from two people, without storing anything about them.
 *   • The visit is counted on the platform, server to server, after the
 *     response is on its way (waitUntil), so no page ever waits on it. The
 *     platform dedupes per network and device, so redirects and reloads count
 *     once.
 *
 * Kept in sync by hand with apps/web/src/lib/referral.ts (cookie names and the
 * code shape) — this file runs on the edge and cannot import that server-only
 * module.
 */
const REF_COOKIE = "lucent_ref"
const VISITOR_COOKIE = "lucent_vid"
const REF_CODE = /^[A-Za-z0-9]{6,12}$/
const SIXTY_DAYS = 60 * 24 * 60 * 60
const ONE_YEAR = 365 * 24 * 60 * 60

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
}

const countClick = async (input: {
  code: string
  ip: string
  visitorId: string
  landing: string
  referrer: string | null
}) => {
  const base = process.env.PLATFORM_INTERNAL_URL
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!base || !secret) return
  try {
    const pepper = await sha256(`ip-hash:${secret}`)
    const ipHash = input.ip && input.ip !== "unknown" ? await sha256(`${pepper}:${input.ip}`) : null
    await fetch(`${base}/api/internal/affiliate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "click",
        code: input.code,
        ip_hash: ipHash,
        visitor_id: input.visitorId,
        landing: input.landing,
        referrer: input.referrer,
      }),
      signal: AbortSignal.timeout(4000),
    })
  } catch {
    // A click that could not be counted is a statistic, never an error page.
  }
}

export default function proxy(request: NextRequest, event: NextFetchEvent) {
  const response = intl(request)

  const raw = request.nextUrl.searchParams.get("ref")
  if (!raw || !REF_CODE.test(raw)) return response

  const code = raw.toUpperCase()
  const secure = process.env.NODE_ENV === "production"

  let visitorId = request.cookies.get(VISITOR_COOKIE)?.value
  if (!visitorId || !/^[0-9a-f-]{36}$/i.test(visitorId)) {
    visitorId = crypto.randomUUID()
    response.cookies.set(VISITOR_COOKIE, visitorId, {
      path: "/",
      maxAge: ONE_YEAR,
      httpOnly: true,
      sameSite: "lax",
      secure,
    })
  }

  if (!request.cookies.get(REF_COOKIE)?.value) {
    response.cookies.set(REF_COOKIE, JSON.stringify({ c: code, t: Date.now() }), {
      path: "/",
      maxAge: SIXTY_DAYS,
      httpOnly: true,
      sameSite: "lax",
      secure,
    })
  }

  let referrer: string | null = null
  try {
    const from = request.headers.get("referer")
    referrer = from ? new URL(from).host : null
  } catch {
    referrer = null
  }

  event.waitUntil(
    countClick({
      code,
      ip: (request.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim(),
      visitorId,
      landing: request.nextUrl.pathname,
      referrer,
    })
  )
  return response
}

export const config = {
  // Skip API routes, Next.js internals, Vercel internals, static files, and
  // extensionless metadata image routes (which must not be locale-redirected)
  // (\\. — a literal dot, i.e. a file name. Written "\." in a JS string the
  // backslash vanished, the pattern became "any character", and the locale
  // middleware ran on "/" alone: every other address typed without /en or
  // /ar answered 500.)
  matcher: "/((?!api|trpc|_next|_vercel|opengraph-image|apple-icon|.*\\..*).*)",
}
