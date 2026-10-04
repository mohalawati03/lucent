import { NextResponse } from "next/server"

import { flushAdminNotifications } from "@/lib/billing/admin-notify"
import { processNewCheckoutRequests } from "@/lib/billing/dispatch"
import {
  sweepCapturedCheckoutCharges,
  sweepFreeWeekRequests,
  sweepPayPalCheckouts,
} from "@/lib/billing/provisioning"

/**
 * The hourly checkout sweep, two acts through one CRON_SECRET-guarded door:
 *
 * 1. NOTIFY — mail the founder every checkout request they have not been told
 *    about yet and stamp notified_at so the next run does not repeat it. The
 *    whole of that logic lives in processNewCheckoutRequests (lib/billing/
 *    dispatch), including every degradation: no ADMIN_NOTIFY_EMAIL, the table
 *    not there (0038 unapplied), notified_at missing (0041 unapplied).
 *
 * 2. PROVISION BACKSTOP — sweepCapturedCheckoutCharges (lib/billing/
 *    provisioning) lists the last 72 hours of Tap charges and provisions any
 *    CAPTURED checkout payment whose request is still standing. This is the
 *    retrying caller /api/internal/provision was designed for: the success
 *    page's nudge fires once and Tap has no webhook registered, so without
 *    this sweep a nudge lost in transit would leave a paid request unserved.
 *    It degrades on its own (no TAP_SECRET_KEY, a Tap failure) to a note and
 *    never breaks the notify act. The free week has its own backstop
 *    (0071): a no-card request still standing is provisioned the same way.
 *
 * Configure in apps/app/vercel.json:
 *   { "path": "/api/cron/checkout-notify", "schedule": "0 * * * *" }
 */
export const dynamic = "force-dynamic"

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const notify = await processNewCheckoutRequests()
  const provision = await sweepCapturedCheckoutCharges()
  // PayPal's backstop (0047), and any of Lucent's own notifications whose
  // email has not left yet — each degrades to a note on its own.
  const paypal = await sweepPayPalCheckouts()
  const freeWeek = await sweepFreeWeekRequests()
  const alerts = await flushAdminNotifications()
  return NextResponse.json({
    ok: notify.ok && provision.ok && paypal.ok && freeWeek.ok,
    notify,
    provision,
    paypal,
    freeWeek,
    alerts,
  })
}

export const GET = run
export const POST = run
