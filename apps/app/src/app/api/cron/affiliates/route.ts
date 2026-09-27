import { NextResponse } from "next/server"

import { flushAdminNotifications } from "@/lib/billing/admin-notify"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The referral programme's daily step (0047): every pending commission whose
 * one-month hold has passed becomes ready for payout — unless its partner is
 * suspended or its office has cancelled, which wait for a human — and Lucent
 * is told about each one, in the notification centre and by email.
 *
 * Protected by CRON_SECRET exactly as the other cron routes.
 */
export const dynamic = "force-dynamic"

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const { data, error } = await createAdminClient().rpc("affiliate_promote_eligible")
  if (error && error.code !== "42883" && error.code !== "PGRST202") {
    console.error("[cron:affiliates]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }
  const alerts = await flushAdminNotifications()
  return NextResponse.json({ ok: true, promoted: data ?? 0, alerts })
}

export const GET = run
export const POST = run
