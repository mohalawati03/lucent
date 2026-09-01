import { NextResponse } from "next/server"

import { allowShareRequest, clientKeyFromHeaders } from "@/lib/share/rate-limit"
import { byteaToBuffer, parsePaymentReference } from "@/lib/payments/gateway/checkout"
import { decryptSecret } from "@/lib/payments/gateway/crypto"
import { getProvider } from "@/lib/payments/gateway/registry"
import type { WebhookResult } from "@/lib/payments/gateway/types"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The generic payment webhook (§8.5.1), one endpoint for every provider:
 *
 *   POST /api/payments/webhook/{provider}?connection={connectionId}
 *
 * The connection id in the query is how a provider's single, dashboard
 * -configured webhook URL identifies which org's merchant account is talking —
 * the org owner sets it when they connect. It is a uuid, not tenant-enumerable,
 * and it only NAMES a connection; the signature is what authenticates the call.
 *
 * Every §8.5.1 webhook rule is enforced here, in order:
 *   1. RATE LIMITED per IP and, once resolved, per org (reusing the share
 *      limiter). A spray of callbacks cannot become a load amplifier.
 *   2. SIGNATURE VERIFICATION IS MANDATORY. The raw body is verified against the
 *      connection's decrypted webhook secret before anything else is trusted; an
 *      unverified callback is logged and rejected, never processed "just once".
 *   3. CREDIT-FIRST, then REPLAY/AUDIT. The contract is credited through
 *      public.record_online_payment, which is IDEMPOTENT on the gateway session,
 *      so a replayed or retried webhook returns the SAME payment and never
 *      double-credits. The payment_webhook_events row (unique on
 *      (provider, external_event_id)) is UPSERTED as an audit + reconciliation
 *      marker AFTER the credit resolves — it is deliberately no longer the
 *      double-credit guard, so a crash (or a provider retry) between the marker
 *      and the credit can no longer strand a paid tenant uncredited.
 *   4. AMOUNT + CURRENCY are verified against the stored ledger inside
 *      record_online_payment before a contract is credited — an amount from
 *      outside is never trusted. A TRANSIENT RPC failure (deadlock/timeout)
 *      returns a non-2xx so the provider RETRIES (the retry re-credits
 *      idempotently); a genuine mismatch (check_violation) is flagged for
 *      reconciliation and acknowledged so the provider stops.
 *
 * It NEVER logs the full payload and NEVER stores a PAN/CVV/full card number:
 * only a safe parsed projection (event id, session id, status, amount, currency)
 * is written to payment_webhook_events. All gateway work is server-side; the
 * response is returned promptly (a couple of queries and one RPC — no slow work
 * on this path).
 */
export const runtime = "nodejs"
export const dynamic = "force-dynamic"

type Params = { params: Promise<{ provider: string }> }

/** The safe, card-free projection stored as payload_json. */
const safeProjection = (r: Extract<WebhookResult, { verified: true }>) => ({
  event_id: r.eventId,
  session_id: r.sessionId,
  status: r.status,
  amount_minor_units: r.amountMinorUnits,
  currency: r.currency,
})

export const POST = async (request: Request, { params }: Params) => {
  const { provider } = await params
  const ip = clientKeyFromHeaders(request.headers)

  // 1a. Per-IP brake, before any work.
  if (!allowShareRequest(`wh:ip:${ip}`)) {
    return NextResponse.json({ ok: false }, { status: 429 })
  }

  const factory = getProvider(provider)
  if (!factory) {
    return NextResponse.json({ ok: false, error: "unknown provider" }, { status: 404 })
  }

  const url = new URL(request.url)
  const connectionId = url.searchParams.get("connection")
  if (!connectionId) {
    return NextResponse.json({ ok: false, error: "missing connection" }, { status: 400 })
  }

  const admin = createAdminClient()

  // Resolve the connection this callback names: it must exist, match the URL's
  // provider, be enabled, and carry a webhook secret. Anything else is refused
  // without revealing which.
  const { data: conn, error: connErr } = await admin
    .from("payment_gateway_connections")
    .select("id, org_id, provider, currency, is_enabled, webhook_secret_encrypted")
    .eq("id", connectionId)
    .maybeSingle()
  if (
    connErr ||
    !conn ||
    conn.provider !== provider ||
    !conn.is_enabled ||
    !conn.webhook_secret_encrypted
  ) {
    return NextResponse.json({ ok: false, error: "no connection" }, { status: 400 })
  }

  const orgId = conn.org_id as string

  // 1b. Per-org brake now that we know the org.
  if (!allowShareRequest(`wh:org:${orgId}`)) {
    return NextResponse.json({ ok: false }, { status: 429 })
  }

  const raw = Buffer.from(await request.arrayBuffer())

  // Decrypt the signing secret (fail-closed: a missing master key throws here and
  // the callback is refused rather than processed unverified).
  let secret: string
  try {
    secret = decryptSecret(byteaToBuffer(conn.webhook_secret_encrypted as string))
  } catch (error) {
    console.error("[webhook:secret]", provider, (error as Error).message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // 2. MANDATORY signature verification.
  let result: WebhookResult
  try {
    result = factory.create({}).verifyWebhook(raw, request.headers, secret)
  } catch (error) {
    // A throwing adapter (or a malformed body) is treated as unverified: logged,
    // recorded as unverified, and rejected. Never processed.
    console.error("[webhook:verify]", provider, (error as Error).message)
    result = { verified: false, reason: "verify threw" }
  }

  if (!result.verified) {
    await admin
      .from("payment_webhook_events")
      .insert({
        org_id: orgId,
        provider,
        external_event_id: `unverified:${crypto.randomUUID()}`,
        payload_json: { rejected: true },
        signature_verified: false,
        error: result.reason.slice(0, 500),
      })
      .then(() => undefined, () => undefined)
    return NextResponse.json({ ok: false, error: "signature" }, { status: 400 })
  }

  // The event is now signature-verified. §8.5.1's replay guarantee is preserved,
  // but the double-credit guard is record_online_payment's session-idempotency —
  // NOT this event row. So we CREDIT FIRST (idempotent on gateway_session_id) and
  // record/UPSERT the payment_webhook_events row as an audit + reconciliation
  // marker only AFTER the credit resolves. That closes the silent hole where the
  // marker was written first and a crash-or-retry before crediting hit the unique
  // key, returned a 200 "duplicate", and never credited a tenant who had paid.

  // Only a settled payment credits a contract. Other terminal states are recorded
  // as processed (nothing is owed to the ledger) and acknowledged.
  if (result.status !== "paid") {
    await recordEvent(admin, {
      orgId,
      provider,
      result,
      processedAt: new Date().toISOString(),
    })
    return NextResponse.json({ ok: true, credited: false, status: result.status })
  }

  // The contract to credit comes from OUR reference, which the provider echoed
  // inside the now-verified payload. It must belong to this connection's org.
  const ref = parsePaymentReference(result.reference)
  if (!ref || ref.orgId !== orgId) {
    // A verified 'paid' event we cannot attribute: record it UNRESOLVED (processed_at
    // stays null) so the daily reconciliation surfaces it, and reject.
    await recordEvent(admin, { orgId, provider, result, error: "reference mismatch" })
    return NextResponse.json({ ok: false, error: "reference" }, { status: 400 })
  }

  // CREDIT through the webhook-safe RPC: it re-verifies currency against the
  // organisation and rejects overpayment (never trusting the outside amount), and
  // is IDEMPOTENT on the gateway session — a retry re-crediting the same session
  // returns the SAME payment with no double-credit, which is exactly what makes
  // crediting before the marker safe.
  const { data: credited, error: rpcErr } = await admin.rpc("record_online_payment", {
    p_org_id: orgId,
    p_contract_id: ref.contractId,
    p_amount_baisa: result.amountMinorUnits,
    p_currency: result.currency,
    p_gateway_session_id: result.sessionId,
    p_external_event_id: result.eventId,
    p_gateway_status: result.status,
  })

  if (rpcErr) {
    // Record the event UNRESOLVED (processed_at stays null) with the reason, so the
    // daily reconciliation surfaces it whichever branch we take next.
    await recordEvent(admin, { orgId, provider, result, error: rpcErr.message })

    // A business rejection (currency mismatch, overpayment, unknown contract — all
    // raised as check_violation / SQLSTATE 23514) will NEVER succeed on retry: ack
    // so the provider stops hammering, and leave the row flagged for a human.
    if (rpcErr.code === "23514") {
      return NextResponse.json({ ok: true, credited: false, flagged: true })
    }
    // Anything else is treated as TRANSIENT (deadlock, timeout, dropped
    // connection): return non-2xx so the provider RETRIES. The retry re-credits
    // idempotently and then stamps this row processed — no double-credit, no hole.
    console.error("[webhook:credit]", provider, rpcErr.code ?? "", rpcErr.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  const paymentId =
    Array.isArray(credited) && credited[0]?.payment_id ? credited[0].payment_id : null

  // Record the event as PROCESSED, after a successful credit. On a genuine
  // duplicate this upserts the pre-existing row (the credit already returned the
  // same payment), so the event acks 200 and never double-credits.
  await recordEvent(admin, {
    orgId,
    provider,
    result,
    processedAt: new Date().toISOString(),
    paymentId,
  })

  return NextResponse.json({ ok: true, credited: true })
}

/**
 * Upsert the audit/reconciliation record for a verified event, keyed by the unique
 * (provider, external_event_id). Written AFTER crediting, it is a record of what
 * happened — not the double-credit guard (record_online_payment's session
 * idempotency is). A processed row carries processed_at (+ payment_id); an
 * unresolved one carries an error and a null processed_at for reconciliation. All
 * failures are swallowed: the credit is the source of truth and must not be undone
 * by a bookkeeping write.
 */
const recordEvent = async (
  admin: ReturnType<typeof createAdminClient>,
  rec: {
    orgId: string
    provider: string
    result: Extract<WebhookResult, { verified: true }>
    processedAt?: string | null
    paymentId?: string | null
    error?: string | null
  }
): Promise<void> => {
  await admin
    .from("payment_webhook_events")
    .upsert(
      {
        org_id: rec.orgId,
        provider: rec.provider,
        external_event_id: rec.result.eventId,
        payload_json: safeProjection(rec.result),
        signature_verified: true,
        processed_at: rec.processedAt ?? null,
        payment_id: rec.paymentId ?? null,
        error: rec.error ? rec.error.slice(0, 500) : null,
      },
      { onConflict: "provider,external_event_id" }
    )
    .then(() => undefined, () => undefined)
}
