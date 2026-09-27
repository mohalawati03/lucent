import "server-only"

import { createHash } from "node:crypto"

/**
 * The referral programme's footprint on the marketing site (0047).
 *
 * A partner's link is lucentsuite.com/?ref=CODE. The proxy stores the FIRST
 * code a browser arrives with for sixty days (first touch wins — a later link
 * never overwrites it) and counts the visit; the checkout reads it back here.
 * A code typed at signup — the common case, since most codes are shared over
 * WhatsApp — is used only when no link came first.
 */

export const REF_COOKIE = "lucent_ref"
export const VISITOR_COOKIE = "lucent_vid"
export const REF_COOKIE_DAYS = 60

export const REF_CODE = /^[A-Za-z0-9]{6,12}$/

export type Referral = {
  code: string
  source: "link" | "code"
  touchedAt: string | null
}

type RefCookie = { c?: unknown; t?: unknown }

/** The first-touch cookie, if it holds a well-formed code. */
export const parseRefCookie = (raw: string | undefined): { code: string; touchedAt: string | null } | null => {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as RefCookie
    if (typeof value.c !== "string" || !REF_CODE.test(value.c)) return null
    const at = typeof value.t === "number" ? new Date(value.t).toISOString() : null
    return { code: value.c.toUpperCase(), touchedAt: at }
  } catch {
    return null
  }
}

/** The link first, then a typed code, then nothing. */
export const resolveReferral = (
  cookieValue: string | undefined,
  typed: string | null | undefined
): Referral | null => {
  const fromLink = parseRefCookie(cookieValue)
  if (fromLink) return { code: fromLink.code, source: "link", touchedAt: fromLink.touchedAt }
  const code = typed?.trim().toUpperCase()
  if (code && REF_CODE.test(code)) return { code, source: "code", touchedAt: null }
  return null
}

/**
 * A visitor's address, hashed with a pepper derived from the secret the two
 * apps already share (PROVISION_WEBHOOK_SECRET), so the platform can compare
 * a checkout's network with a partner's signup network without either app
 * ever storing an address.
 */
export const hashAddress = (ip: string): string | null => {
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!secret || !ip || ip === "unknown") return null
  const pepper = createHash("sha256").update(`ip-hash:${secret}`).digest("hex")
  return createHash("sha256").update(`${pepper}:${ip}`).digest("hex")
}

/**
 * Tell the platform, server to server, that this checkout request came with
 * a partner's code. Fire-safe: a failure only means the provisioning trigger
 * attaches it later from the request row's own referral_code.
 */
export const attachReferral = async (input: {
  requestId: string
  referral: Referral
  ip: string
  visitorId: string | null
}): Promise<void> => {
  const base = process.env.PLATFORM_INTERNAL_URL
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!base || !secret) return
  try {
    await fetch(`${base}/api/internal/affiliate`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "attach",
        request_id: input.requestId,
        code: input.referral.code,
        source: input.referral.source,
        touched_at: input.referral.touchedAt,
        ip_hash: hashAddress(input.ip),
        visitor_id: input.visitorId,
      }),
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    })
  } catch (caught) {
    console.warn("[referral] attach call failed (the provisioning trigger will retry from the row):", caught)
  }
}
