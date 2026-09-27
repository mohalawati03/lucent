import { cookies, headers } from "next/headers"
import { notFound } from "next/navigation"
import { cache } from "react"

import type { Locale } from "@/i18n/config"
import {
  ORG_CONTEXT_HEADER,
  ORG_REVISION_COOKIE,
  ORG_REVISION_MAX_AGE_S,
  REQUEST_PATH_HEADER,
  decodeOrgContext,
  demoSandboxOf,
  isDemoHost,
  parseOrgRevision,
  resolveDemoOrg,
  resolveOrgByHost,
} from "@/lib/supabase/org-lookup"
import type { OrgContext } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

export type { OrgContext }

/**
 * The organisation this request belongs to, resolved from the host by the
 * proxy. Cached per request so the layout, the locale resolver and every
 * component that renders the office's name share one decoded object rather
 * than parsing the header each time.
 *
 * The proxy header is the fast path, not the only path. When a server action
 * ends in `redirect()`, Next answers the action POST with a 303 and renders the
 * target page inside that same response — a render whose `headers()` are the
 * browser's original request headers, not the proxy-modified ones, so
 * `x-lucent-org` is absent (the browser never sends it; the proxy strips forged
 * copies). Without a fallback every redirect target resolved org=null and
 * `requireOrgContext` turned every form save, sign-in and sign-out into the
 * not-found page. So when the header is missing we resolve the org directly
 * from the Host header via the same 60-second-cached lookup the proxy uses.
 * (`REQUEST_PATH_HEADER` is also absent in those renders; `getRequestPath`
 * callers already tolerate null.)
 */
export const getOrgContext = cache(async (): Promise<OrgContext | null> => {
  const requestHeaders = await headers()
  const fromProxy = decodeOrgContext(requestHeaders.get(ORG_CONTEXT_HEADER))
  if (fromProxy) return fromProxy

  // x-forwarded-host FIRST, then Host. In the action-redirect render the
  // synthetic request's Host is the server's own binding (localhost:<port> in
  // dev, the deployment host on Vercel) — the tenant host survives only in
  // x-forwarded-host, which Next itself writes from the original request (and
  // which the platform sets on every proxied request in production). Trusting
  // it is no widening: a client able to forge x-forwarded-host can equally
  // forge Host, and this context only selects branding/chrome — every data
  // read still runs under the caller's session and RLS, never off this header.
  const forwardedHost = requestHeaders.get("x-forwarded-host")

  // Same revision stamp the proxy honours (ORG_REVISION_COOKIE), read here so
  // this fallback path cannot serve the pre-save copy either: the render that
  // follows a save-then-redirect is exactly the render an owner is watching for
  // the new colour.
  const jar = await cookies()
  const host = forwardedHost ?? requestHeaders.get("host")
  const revision = parseOrgRevision(jar.get(ORG_REVISION_COOKIE)?.value)

  // The demo host has no office of its own (0046): the same answer the proxy
  // gives — the visitor's private copy from their verified session, or the
  // template on the role picker — so a demo save that ends in redirect()
  // renders the visitor's copy, not the not-found page.
  if (isDemoHost(host)) {
    const supabase = await createServerSupabase()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    return resolveDemoOrg(demoSandboxOf(user), revision)
  }

  return resolveOrgByHost(host, revision)
})

/**
 * Announce that this organisation's row has just been written, so the next
 * request repaints instead of waiting out a cache.
 *
 * Call it from every action that changes something the chrome renders — the
 * brand colours, the logo, the office name, the ledger currency. The value is
 * just the moment of the write; the whole design is documented on
 * ORG_REVISION_COOKIE in org-lookup.ts, and the short version is that the
 * proxy's host→org cache lives in another runtime and the browser is the only
 * courier that reaches it.
 *
 * Failing to set the cookie must never fail a save that has already committed:
 * the row is written by the time this runs, and the worst a lost stamp costs is
 * the sixty seconds of staleness we had before it existed.
 */
export const stampOrgRevision = async (): Promise<void> => {
  try {
    const jar = await cookies()
    jar.set(ORG_REVISION_COOKIE, String(Date.now()), {
      path: "/",
      maxAge: ORG_REVISION_MAX_AGE_S,
      sameSite: "lax",
      // No secret, nothing to steal, and nothing granted by holding it — see the
      // note on the constant. httpOnly would only make it harder to debug.
      httpOnly: false,
      secure: process.env.NODE_ENV === "production",
    })
  } catch (error) {
    console.error("[org:revision]", error instanceof Error ? error.message : error)
  }
}

/**
 * An unknown subdomain is a URL that does not exist, not an error. Anyone can
 * type one, and telling them which slugs are real would be a free customer list.
 */
export const requireOrgContext = async (): Promise<OrgContext> => {
  const org = await getOrgContext()
  if (!org) notFound()
  return org
}

/**
 * The one way the office's name is chosen. It follows the reader, not the
 * organisation's default language: the login page used to pick the default and
 * every shell behind it picked the reader's, so an Arabic-reading manager in an
 * English-default office was greeted by two different names in one session.
 */
export const orgDisplayName = (org: OrgContext, locale: Locale): string =>
  locale === "ar" ? org.nameAr : org.nameEn

/**
 * The path the browser asked for, so a redirect to sign in can come back to it.
 * Reading it here keeps the proxy's header names in the module that already
 * owns them; lib/auth.ts reached past this façade to import the name itself.
 */
export const getRequestPath = async (): Promise<string | null> => {
  const requestHeaders = await headers()
  return requestHeaders.get(REQUEST_PATH_HEADER)
}
