import { NextResponse, type NextRequest } from "next/server"

import { missingPublicEnv } from "@/lib/env"
import { hasModule, moduleForPath } from "@/lib/modules"
import {
  ADMIN_PATH_PREFIX,
  ORG_CONTEXT_HEADER,
  ORG_REVISION_COOKIE,
  PARTNERS_PATH_PREFIX,
  REQUEST_PATH_HEADER,
  demoSandboxOf,
  encodeOrgContext,
  isAdminHost,
  isDemoHost,
  isPartnersHost,
  parseOrgRevision,
  resolveDemoOrg,
  resolveOrgByHost,
} from "@/lib/supabase/org-lookup"
import { createProxySupabase } from "@/lib/supabase/proxy"
import { setupRequiredResponse } from "@/lib/setup-page"

/**
 * Next 16 renamed middleware.ts to proxy.ts. Two jobs, in this order:
 *
 * 1. Refresh the Supabase session, so a server component never has to.
 * 2. Resolve {slug}.lucentsuite.com (or a custom domain) to an organisation
 *    and hand it downstream as a request header.
 *
 * No authorisation happens here. A signed-out user reaching a protected page is
 * redirected by requireSessionUser() in the staff shell or requirePortalSession()
 * in the portals, and what they may read is decided by RLS, a check in the
 * proxy would be a third place to keep in sync.
 */
export default async function proxy(request: NextRequest) {
  // Before anything touches Supabase. Throwing here returns a 500 with no body,
  // because the proxy runs before any page exists to render the error into, and
  // the browser shows a blank white screen with the reason buried in a JSON
  // blob. An unconfigured deployment has to say so on the page.
  const missing = missingPublicEnv()
  if (missing.length > 0) return setupRequiredResponse(missing)

  const { supabase, applyCookies } = createProxySupabase(request)

  // Refreshes the tokens as a side effect. Nothing may run between creating
  // the client and this call, or the refresh writes cookies nobody collects.
  // The verified user is kept: the demo host resolves its organisation from it.
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const host = request.headers.get("host")
  const path = request.nextUrl.pathname

  // Built after the refresh so it carries the rewritten auth cookies.
  const requestHeaders = new Headers(request.headers)

  // Anything that arrived under our own header names came from the client and
  // is forged. §15: the organisation is derived from the host, never supplied.
  requestHeaders.delete(ORG_CONTEXT_HEADER)
  requestHeaders.delete(REQUEST_PATH_HEADER)
  requestHeaders.set(REQUEST_PATH_HEADER, path + request.nextUrl.search)

  // ── the admin surface, carved off BEFORE any org lookup (§4, §11) ──────────
  //
  // The reserved admin host is Lucent's own level-1 surface. It has no
  // organisation — resolveOrgByHost() already returns null for it (admin is a
  // reserved subdomain) — so it carries no x-lucent-org and never wears customer
  // chrome. An unprefixed path is REDIRECTED under ADMIN_PATH_PREFIX, not
  // rewritten: a rewrite serves the admin page while the browser keeps the bare
  // spelling, so usePathname on the client never matches the routes the server
  // rendered and the rail's active state and the header's page title go dark.
  // The redirect leaves ONE canonical spelling in the address bar, client and
  // server agree on it, admin.host/ and {slug}.host/ still cannot collide on
  // the root page, and the gate lives in app/admin/layout.tsx
  // (requirePlatformAdmin + 2FA), never here: authorisation is decided in one
  // place, against the session and RLS.
  if (isAdminHost(host)) {
    // The surface needs a door. /login and /auth/* are where a session is
    // established — the sign-in page and the code-exchange callback — and no
    // /admin/login or /admin/auth route exists, so rewriting them under the
    // prefix 404s the only way in: an account that exists purely on the
    // platform_admins roster could never hold a session anywhere. They pass
    // through unrewritten; everything else on this host still lands under
    // ADMIN_PATH_PREFIX, and authorisation still lives in the admin layout and
    // the login action's own roster check, never here.
    if (path === "/login" || path.startsWith("/auth/")) {
      const response = NextResponse.next({ request: { headers: requestHeaders } })
      applyCookies(response)
      return response
    }
    if (!path.startsWith(ADMIN_PATH_PREFIX)) {
      const url = request.nextUrl.clone()
      url.pathname = path === "/" ? ADMIN_PATH_PREFIX : `${ADMIN_PATH_PREFIX}${path}`
      // applyCookies on the redirect too: getUser() above may have refreshed
      // the session, and a 307 that drops the rewritten auth cookies would
      // leave the browser holding the stale ones.
      const response = NextResponse.redirect(url)
      applyCookies(response)
      return response
    }
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    applyCookies(response)
    return response
  }

  // ── the partners portal, carved off the same way (the referral programme) ──
  //
  // partners.<root> is the affiliates' own surface: Lucent-branded, no office,
  // and never a door into the property app. Unprefixed paths are REDIRECTED
  // under PARTNERS_PATH_PREFIX for exactly the admin host's reason — one
  // canonical spelling, so client route-matching and server renders agree.
  // Authorisation lives in the partners layout and its actions, never here.
  if (isPartnersHost(host)) {
    // The website's links carry ?lang= so the portal opens in the visitor's language.
    const lang = request.nextUrl.searchParams.get("lang")
    if (lang === "en" || lang === "ar") {
      const url = request.nextUrl.clone()
      url.searchParams.delete("lang")
      if (!url.pathname.startsWith(PARTNERS_PATH_PREFIX)) {
        url.pathname = url.pathname === "/" ? PARTNERS_PATH_PREFIX : `${PARTNERS_PATH_PREFIX}${url.pathname}`
      }
      const response = NextResponse.redirect(url)
      response.cookies.set(DEMO_LANGUAGE_COOKIE, lang, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      })
      applyCookies(response)
      return response
    }
    if (!path.startsWith(PARTNERS_PATH_PREFIX) && !path.startsWith("/api/")) {
      const url = request.nextUrl.clone()
      url.pathname = path === "/" ? PARTNERS_PATH_PREFIX : `${PARTNERS_PATH_PREFIX}${path}`
      const response = NextResponse.redirect(url)
      applyCookies(response)
      return response
    }
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    applyCookies(response)
    return response
  }

  // A customer host may NEVER serve the admin surface or the partners portal:
  // each prefix is reachable only from its own reserved host above. Rewriting
  // to an unrouted path renders the ordinary not-found page rather than
  // revealing that the segment exists.
  if (
    path === ADMIN_PATH_PREFIX ||
    path.startsWith(`${ADMIN_PATH_PREFIX}/`) ||
    path === PARTNERS_PATH_PREFIX ||
    path.startsWith(`${PARTNERS_PATH_PREFIX}/`)
  ) {
    const blocked = request.nextUrl.clone()
    blocked.pathname = "/_lucent_admin_blocked"
    const response = NextResponse.rewrite(blocked, { request: { headers: requestHeaders } })
    applyCookies(response)
    return response
  }

  // The org context carries the brand colours the root layout paints with, and
  // it is resolved from a cache that lives in THIS runtime — one no server action
  // can reach. The revision cookie is how a save gets word across: the reader
  // brings the stamp with them, and a copy older than the stamp is refetched
  // here, so the first navigation after saving is already the new palette.
  // Unstamped requests never pay for it (see resolveOrgByHost).
  const revision = parseOrgRevision(request.cookies.get(ORG_REVISION_COOKIE)?.value)

  // ── the live demo (0046) ───────────────────────────────────────────────────
  //
  // demo.<root> has no office of its own. A visitor who has picked a role
  // carries their private copy's id in the verified user's app_metadata, and
  // that copy is the organisation every page renders; a visitor who has not
  // sees the demo template's branding on the role picker, and nothing else.
  if (isDemoHost(host)) {
    const sandboxId = demoSandboxOf(user)

    // The marketing site's "Live demo" links carry ?lang= so the picker speaks
    // the visitor's language. Arriving that way is a fresh visit, so the
    // device-side preferences a PREVIOUS demo tab left behind (theme, rail,
    // stripes) are cleared: what the founder promised is that nothing from a
    // closed tab survives it.
    const lang = request.nextUrl.searchParams.get("lang")
    if (lang === "en" || lang === "ar") {
      const url = request.nextUrl.clone()
      url.searchParams.delete("lang")
      const response = NextResponse.redirect(url)
      response.cookies.set(DEMO_LANGUAGE_COOKIE, lang, {
        path: "/",
        maxAge: 60 * 60 * 24 * 365,
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
      })
      if (!sandboxId) {
        for (const name of DEMO_RESET_COOKIES) response.cookies.set(name, "", { path: "/", maxAge: 0 })
      }
      applyCookies(response)
      return response
    }

    const toPath = (target: string) => {
      const url = request.nextUrl.clone()
      url.pathname = target
      url.search = ""
      const response = NextResponse.redirect(url)
      applyCookies(response)
      return response
    }

    // Doors a demo has no use for: invitations are never emailed from a demo,
    // two-factor and onboarding belong to real accounts, and the emailed-link
    // callback has no email behind it here.
    if (
      path.startsWith("/invite") ||
      path === "/two-factor" ||
      path.startsWith("/onboarding") ||
      path.startsWith("/auth/")
    ) {
      return toPath(sandboxId ? "/" : "/login")
    }

    const org = await resolveDemoOrg(sandboxId, revision)

    // A session whose copy has already been reaped (the tab was closed, or it
    // outlived its hours): sign the stale session out and start at the picker,
    // which says the demo ended rather than showing an empty office.
    if (sandboxId && !org) {
      await supabase.auth.signOut({ scope: "local" })
      const url = request.nextUrl.clone()
      url.pathname = "/login"
      url.search = "?ended=1"
      const response = NextResponse.redirect(url)
      applyCookies(response)
      return response
    }

    // Everyone who has not picked a role meets the picker. The API routes (the
    // tab's heartbeat) and public share links stay reachable signed-out.
    if (!sandboxId && path !== "/login" && !path.startsWith("/api/") && !path.startsWith("/s/")) {
      return toPath("/login")
    }

    if (org) requestHeaders.set(ORG_CONTEXT_HEADER, encodeOrgContext(org))
    const response = NextResponse.next({ request: { headers: requestHeaders } })
    applyCookies(response)
    return response
  }

  const org = await resolveOrgByHost(host, revision)

  // The other module's pages, reached by a typed or old address (0071): the
  // office's plan hides them in the rail, and the address answers the same —
  // the dashboard, not a locked page.
  const side = moduleForPath(path)
  if (org && side && !hasModule(org.modules, side)) {
    const url = request.nextUrl.clone()
    url.pathname = "/"
    url.search = ""
    const response = NextResponse.redirect(url)
    applyCookies(response)
    return response
  }

  if (org) requestHeaders.set(ORG_CONTEXT_HEADER, encodeOrgContext(org))

  const response = NextResponse.next({ request: { headers: requestHeaders } })
  applyCookies(response)
  return response
}

/**
 * lib/preferences.ts owns these names; they are restated here because that
 * module reads next/headers and must never be pulled into the proxy bundle.
 * KEEP IN SYNC: LANGUAGE_COOKIE, THEME_COOKIE, SIDEBAR_COOKIE, STRIPES_COOKIE.
 */
const DEMO_LANGUAGE_COOKIE = "lucent_language"
const DEMO_RESET_COOKIES = ["lucent_theme", "lucent_sidebar", "table-stripes"] as const

export const config = {
  // Skip Next.js and Vercel internals and anything with a file extension.
  // There is no locale segment to match: language is per user (§5), read from
  // the users row after sign-in, not from the URL.
  matcher: "/((?!_next|_vercel|favicon.ico|.*\\..*).*)",
}
