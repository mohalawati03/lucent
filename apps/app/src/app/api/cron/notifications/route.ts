import { NextResponse } from "next/server"

import { runDailyDigest } from "@/lib/notifications/digest"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The daily notification job (§8.13), driven by Vercel cron. It does two things,
 * in order and both idempotent:
 *
 *   1. public.generate_notifications() — the SECURITY DEFINER sweep (0024) that
 *      writes one in-app notification per recipient for each of the seven
 *      triggers. Safe to re-run: dedupe_key + a partial unique index catch every
 *      row it already wrote.
 *
 *   2. runDailyDigest() — one aggregated email per user of their unread,
 *      un-emailed notifications, respecting each user's per-type preferences.
 *      Safe to re-run: a notification carries emailed_at once its digest cycle
 *      succeeds and is never emailed again.
 *
 * So the whole route is safe to call repeatedly, which is what makes the Vercel
 * cron fallback (and a manual re-trigger) harmless.
 *
 * Protected by CRON_SECRET exactly as the other cron routes: Vercel sends it as a
 * bearer token and without a match the endpoint refuses. It runs org-wide, so it
 * uses the service role (generate_notifications is revoked from every client
 * role) and lives outside the workspace's org-scoped surfaces by design.
 *
 * Configure in apps/app/vercel.json:
 *   { "crons": [{ "path": "/api/cron/notifications", "schedule": "0 6 * * *" }] }
 * and set CRON_SECRET (and RESEND_API_KEY for real email) in the environment.
 */
export const dynamic = "force-dynamic"

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const supabase = createAdminClient()

  const { data: generated, error } = await supabase.rpc("generate_notifications")
  if (error) {
    console.error("[cron:notifications]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // 0064: the owner's warning before a per-unit rate rises (once per owner per
  // coming 1st). Best-effort beside the sweep above: a failure here is logged
  // and the digest still goes out.
  const { data: billingNotices, error: billingError } = await supabase.rpc("generate_billing_notices")
  if (billingError) console.error("[cron:notifications:billing]", billingError.message)

  try {
    const digest = await runDailyDigest(supabase)
    return NextResponse.json({ ok: true, generated, billingNotices: billingNotices ?? null, digest })
  } catch (cause) {
    console.error("[cron:notifications:digest]", (cause as Error).message)
    // Generation already succeeded and is idempotent; report the digest failure
    // without pretending the whole run failed, and the next run retries the mail.
    return NextResponse.json({ ok: false, generated, digest: "failed" }, { status: 500 })
  }
}

export const GET = run
export const POST = run
