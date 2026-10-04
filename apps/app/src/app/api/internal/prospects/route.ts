import { createHash, timingSafeEqual } from "node:crypto"
import { after, NextResponse } from "next/server"

import { flushAdminNotifications } from "@/lib/billing/admin-notify"
import { createAdminClient } from "@/lib/supabase/admin"
import { alertFounderOnWhatsApp } from "@/lib/whatsapp-alert"

/**
 * The marketing site's demo-request form (0052), server to server, behind the
 * same shared secret as /api/internal/provision and /api/internal/affiliate.
 *
 * The enquiry is filed by public.prospect_submit — a lead due tomorrow, in the
 * admin's pipeline — and the founder is told at once: the notification row is
 * written in the same call, and flushed to email here, so a web lead reaches
 * an inbox AND the CRM in the same second. A WhatsApp message follows once the
 * visitor has their answer (lib/whatsapp-alert.ts, dormant until configured).
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const secretMatches = (auth: string | null, secret: string): boolean => {
  const presented = auth?.startsWith("Bearer ") ? auth.slice(7) : ""
  const a = createHash("sha256").update(presented, "utf8").digest()
  const b = createHash("sha256").update(secret, "utf8").digest()
  return timingSafeEqual(a, b)
}

const FIELDS = [
  "name",
  "office_name",
  "phone",
  "email",
  "area",
  "unit_count",
  // 0071: the plan the visitor asked about; "interest" is an older form's word for it
  "plan_interest",
  "interest",
  "current_system",
  "message",
  "source",
  "locale",
  "source_page",
] as const

export const POST = async (request: Request) => {
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!secret) return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 })
  if (!secretMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 })

  // Only the named fields travel on, each as text; the database validates
  // and trims every one of them again.
  const payload: Record<string, string> = {}
  for (const field of FIELDS) {
    const value = body[field]
    if (typeof value === "string" || typeof value === "number") payload[field] = String(value).slice(0, 2000)
  }

  const admin = createAdminClient()
  const { data, error } = await admin.rpc("prospect_submit", { p: payload })
  if (error) {
    const invalid = error.code === "23514"
    if (!invalid) console.error("[internal:prospects]", error.message)
    return NextResponse.json(
      { ok: false, error: invalid ? "invalid" : "server" },
      { status: invalid ? 422 : 500 }
    )
  }

  const result = data as { id: string; duplicate: boolean }
  if (!result.duplicate) {
    await flushAdminNotifications()
    after(() => alertFounderOnWhatsApp(payload))
  }
  return NextResponse.json({ ok: true, duplicate: result.duplicate })
}
