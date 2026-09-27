import { createHash, timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"

import { flushAdminNotifications } from "@/lib/billing/admin-notify"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The marketing site's two referral calls (0047), server to server, behind the
 * same shared secret as /api/internal/provision:
 *
 *   click   — a visit arrived at lucentsuite.com/?ref=CODE. Counted by
 *             public.affiliate_record_click, which dedupes per network and
 *             device and caps a single network, so a reload loop counts once.
 *   attach  — a checkout request reached payment with a partner's code. The
 *             referral exists from this moment (the partner sees it on their
 *             next refresh), with the self-referral and fraud checks run in
 *             SQL where the partner's own details live.
 *
 * Addresses arrive already hashed with a pepper both apps derive from the
 * shared secret, so no address is ever stored. Every answer is quiet: the
 * site treats a failure as "the provisioning trigger will attach it later
 * from the request row".
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const secretMatches = (auth: string | null, secret: string): boolean => {
  const presented = auth?.startsWith("Bearer ") ? auth.slice(7) : ""
  const a = createHash("sha256").update(presented, "utf8").digest()
  const b = createHash("sha256").update(secret, "utf8").digest()
  return timingSafeEqual(a, b)
}

const text = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, max) : null

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const CODE = /^[A-Za-z0-9]{6,12}$/

export const POST = async (request: Request) => {
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 })
  if (!secretMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const code = text(body?.code, 12)
  if (!code || !CODE.test(code)) return NextResponse.json({ ok: false, error: "bad_code" }, { status: 400 })

  const admin = createAdminClient()

  if (body?.action === "click") {
    const { data, error } = await admin.rpc("affiliate_record_click", {
      p_code: code,
      p_ip_hash: text(body.ip_hash, 128),
      p_visitor: text(body.visitor_id, 64),
      p_landing: text(body.landing, 300),
      p_referrer: text(body.referrer, 200),
    })
    if (error) {
      console.error("[internal:affiliate:click]", error.message)
      return NextResponse.json({ ok: false }, { status: 200 })
    }
    return NextResponse.json({ ok: true, counted: data === true })
  }

  if (body?.action === "attach") {
    const requestId = text(body.request_id, 36)
    if (!requestId || !UUID.test(requestId)) {
      return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 })
    }
    const touched = text(body.touched_at, 40)
    const { data, error } = await admin.rpc("affiliate_attach_checkout", {
      p_request: requestId,
      p_code: code,
      p_source: body.source === "code" ? "code" : "link",
      p_touched_at: touched && !Number.isNaN(Date.parse(touched)) ? touched : null,
      p_ip_hash: text(body.ip_hash, 128),
      p_visitor: text(body.visitor_id, 64),
    })
    if (error) {
      console.error("[internal:affiliate:attach]", error.message)
      return NextResponse.json({ ok: false }, { status: 200 })
    }
    // A new referral (or a flagged one) is news for the founder right now.
    await flushAdminNotifications()
    return NextResponse.json({ ok: true, result: data })
  }

  return NextResponse.json({ ok: false, error: "bad_action" }, { status: 400 })
}
