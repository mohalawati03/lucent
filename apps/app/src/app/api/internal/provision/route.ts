import { createHash, timingSafeEqual } from "node:crypto"
import { NextResponse } from "next/server"

import { getPayPalOrder, paypalConfigured } from "@/lib/billing/paypal"
import { provisionCheckoutRequest, type ProvisionOutcome } from "@/lib/billing/provisioning"
import { paypalSettlement } from "@/lib/billing/settlement"
import {
  retrieveSubscriptionCharge,
  tapConfigured,
} from "@/lib/billing/subscription-tap"

/**
 * The provisioning webhook (§11): the marketing site's checkout, having taken
 * the customer's money through Lucent's Tap account, calls here with the
 * charge id and this route turns the paid request into a live organisation.
 * Server-to-server only — apps/web reaches it at PLATFORM_INTERNAL_URL with
 * PROVISION_WEBHOOK_SECRET as a bearer, and the same secret lives in both
 * apps' environments.
 *
 * THE FREE WEEK (0071) has no payment to verify: the caller sends
 * {trial_request_id}, and only a standing request that itself asked for a
 * free week opens anything — provision_subscription allows one per email
 * address, and the owner's invitation goes to that address, so the office
 * opens only for whoever reads that inbox.
 *
 * NOTHING IN THE BODY IS TRUSTED. The caller sends only {tap_id}; the charge
 * is retrieved from Tap under OUR secret key, and only a CAPTURED charge whose
 * metadata carries a request_id provisions anything. So a forged or replayed
 * call can at worst re-provision a request that a genuine payment already
 * provisioned — which is a no-op, because provision_subscription is idempotent
 * under its row lock and returns {already} for a second call.
 *
 * THE RETRY STORY: the site's success page nudges here exactly once, and the
 * hourly checkout-notify cron backstops it — sweepCapturedCheckoutCharges
 * (lib/billing/provisioning) lists the last 72 hours of Tap charges and
 * provisions any CAPTURED checkout payment whose request is still standing.
 * Status codes are still chosen for a retrying caller: 5xx means "try again
 * later" (secrets not configured, the 0041 RPC not deployed yet, a transient
 * failure), because money has moved and the provisioning must not be dropped —
 * and when the one-shot nudge eats such an answer, the cron sweep is what
 * actually comes back. 4xx and the ok:false 200s are terminal, each with its
 * reason in the log.
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Constant-time bearer comparison. Both sides are hashed first so the
 * comparison length never depends on either input — timingSafeEqual demands
 * equal lengths, and bailing early on a length mismatch would leak it.
 */
const secretMatches = (auth: string | null, secret: string): boolean => {
  const presented = auth?.startsWith("Bearer ") ? auth.slice(7) : ""
  const a = createHash("sha256").update(presented, "utf8").digest()
  const b = createHash("sha256").update(secret, "utf8").digest()
  return timingSafeEqual(a, b)
}

export const POST = async (request: Request) => {
  const secret = process.env.PROVISION_WEBHOOK_SECRET
  if (!secret) {
    // Not an auth failure: the seam is simply not configured yet. 503 tells
    // the site's retry logic to come back once the founder sets the secret.
    console.error("[internal:provision] PROVISION_WEBHOOK_SECRET not set")
    return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 })
  }
  if (!secretMatches(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as {
    tap_id?: unknown
    paypal_order_id?: unknown
    trial_request_id?: unknown
  } | null

  // ── the free week (0071): the request row must ask for one itself ──────────
  const freeWeekId = typeof body?.trial_request_id === "string" ? body.trial_request_id : ""
  if (freeWeekId) {
    const outcome = await provisionCheckoutRequest({ requestId: freeWeekId, auto: true })
    return answer(outcome, freeWeekId, "free week")
  }

  // ── PayPal (0047): the order, from PayPal itself — never the caller's word ──
  const paypalOrderId = typeof body?.paypal_order_id === "string" ? body.paypal_order_id : ""
  if (paypalOrderId) {
    if (!paypalConfigured()) {
      console.error("[internal:provision] PayPal not configured; cannot verify the order")
      return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 })
    }
    let order
    try {
      order = await getPayPalOrder(paypalOrderId)
    } catch (caught) {
      console.error(`[internal:provision] PayPal read failed for ${paypalOrderId}`, caught)
      return NextResponse.json({ ok: false, error: "retrieve_failed" }, { status: 502 })
    }
    if (!order.completed) {
      console.error(`[internal:provision] refused: PayPal order ${paypalOrderId} is ${order.status}, not COMPLETED`)
      return NextResponse.json({ ok: false, error: "not_captured" }, { status: 409 })
    }
    if (!order.customId) {
      console.error(`[internal:provision] refused: PayPal order ${paypalOrderId} carries no request id`)
      return NextResponse.json({ ok: false, error: "no_request_id" }, { status: 400 })
    }
    const outcome = await provisionCheckoutRequest({
      requestId: order.customId,
      auto: true,
      paymentReference: order.captureId ?? order.orderId,
      settlement: paypalSettlement(order),
    })
    return answer(outcome, order.customId, `PayPal ${paypalOrderId}`)
  }

  if (!tapConfigured()) {
    console.error("[internal:provision] TAP_SECRET_KEY not set; cannot verify the charge")
    return NextResponse.json({ ok: false, error: "not_configured" }, { status: 503 })
  }

  const tapId = typeof body?.tap_id === "string" ? body.tap_id : ""
  if (!tapId) {
    console.error("[internal:provision] refused: body carries no tap_id")
    return NextResponse.json({ ok: false, error: "bad_request" }, { status: 400 })
  }

  // The charge, from Tap itself — never from the caller's say-so.
  let charge
  try {
    charge = await retrieveSubscriptionCharge(tapId)
  } catch (caught) {
    console.error(`[internal:provision] retrieve failed for ${tapId}`, caught)
    return NextResponse.json({ ok: false, error: "retrieve_failed" }, { status: 502 })
  }

  if (!charge.captured) {
    // DECLINED/CANCELLED land here too; a charge that becomes CAPTURED later
    // is picked up by the hourly cron's Tap sweep, which provisions it without
    // anyone having to call this route again.
    console.error(`[internal:provision] refused: charge ${tapId} is ${charge.status}, not CAPTURED`)
    return NextResponse.json({ ok: false, error: "not_captured" }, { status: 409 })
  }

  const requestId = charge.metadata.request_id
  if (!requestId) {
    console.error(`[internal:provision] refused: charge ${tapId} carries no request_id metadata`)
    return NextResponse.json({ ok: false, error: "no_request_id" }, { status: 400 })
  }

  const outcome = await provisionCheckoutRequest({
    requestId,
    auto: true,
    paymentReference: tapId,
    settlement: "tap",
  })
  return answer(outcome, requestId, `charge ${tapId}`)
}

/**
 * Retryable refusals answer 5xx so the paid provisioning is never dropped;
 * terminal ones answer 200 ok:false — retrying cannot change them, and the log
 * line above each is the founder's pointer.
 */
const answer = (outcome: ProvisionOutcome, requestId: string, payment: string) => {
  if (outcome.ok) {
    return NextResponse.json(
      outcome.already ? { ok: true, already: true } : { ok: true },
      { status: 200 }
    )
  }
  if (outcome.code === "unavailable" || outcome.code === "server") {
    return NextResponse.json({ ok: false, error: outcome.code }, { status: 503 })
  }
  console.error(`[internal:provision] request ${requestId} (${payment}) not provisioned: ${outcome.code}`)
  return NextResponse.json({ ok: false, error: outcome.code }, { status: 200 })
}
