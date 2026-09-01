import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import type {
  CheckoutSession,
  CheckoutSessionInput,
  PaymentProvider,
  PaymentProviderFactory,
  PaymentStatus,
  ProviderCredentials,
  RefundResult,
  WebhookResult,
} from "../types"

/**
 * ── THAWANI adapter (§8.5) ───────────────────────────────────────────────────
 *
 * Oman's gateway. Thawani denominates in BAISA, which is exactly our money rep
 * (1 OMR = 1000 baisa), so amountMinorUnits passes STRAIGHT THROUGH with no
 * ×100 / ÷100 conversion anywhere in this file. supportedCurrencies is OMR only.
 *
 * The provider is constructed from ONE org's decrypted credentials and reads its
 * keys from that argument alone — there is no env fallback and no Lucent account;
 * money settles to the org's own Thawani wallet (§8.5.1). Card data never touches
 * our servers: createCheckoutSession returns a redirect to Thawani's HOSTED
 * checkout (PCI SAQ-A), and verifyWebhook only ever returns a card-free
 * projection.
 *
 * ── credentials this adapter reads (ProviderCredentials) ─────────────────────
 *   secretKey       required — Thawani secret API key, sent as the `thawani-api-key`
 *                   header on every server call. NEVER logged.
 *   publishableKey  required for the redirect — Thawani publishable key, appended
 *                   to the hosted-checkout URL as `?key=…` so the browser can open
 *                   the session.
 *   environment     optional — "uat" | "sandbox" selects the UAT host; anything
 *                   else (default) is production.
 *   baseUrl         optional — explicit host override (wins over `environment`),
 *                   for a pinned sandbox during integration testing.
 *
 * ── shapes coded against (Thawani Checkout API v1) + ASSUMPTIONS TO VERIFY ────
 * Coded to Thawani's documented sandbox shapes. Points marked [ASSUMPTION] must
 * be confirmed against a live merchant's sandbox before go-live (the founder has
 * no merchant credentials yet, so none of this is exercised end-to-end):
 *
 *   • Base hosts: UAT https://uatcheckout.thawani.om, prod https://checkout.thawani.om.
 *   • Create session:  POST /api/v1/checkout/session, header `thawani-api-key`,
 *     body { client_reference_id, products:[{name,quantity,unit_amount in baisa}],
 *     success_url, cancel_url, metadata }. Response { success, code, data:{ session_id } }.
 *   • Hosted redirect: `{base}/pay/{session_id}?key={publishableKey}`.
 *   • Retrieve session: GET /api/v1/checkout/session/{session_id}; data.payment_status
 *     ∈ {paid, unpaid, cancelled}.
 *   • [ASSUMPTION] Idempotency: an `idempotency-key` header is sent on create so a
 *     retried create returns the same session. If Thawani ignores it, our own
 *     client_reference_id (unique per intent) is the dedup key.
 *   • [ASSUMPTION] Webhook signature: Thawani's public docs do not fix a single
 *     HMAC scheme, so this adapter verifies an HMAC-SHA256 of the RAW body under
 *     the connection's webhook secret, hex, sent in the `thawani-signature`
 *     header (falling back to `x-thawani-signature`). Confirm the exact header
 *     name and digest encoding against the merchant dashboard's webhook settings;
 *     the verification MATH (hmac-sha256 over the raw bytes, timing-safe compare)
 *     is the load-bearing part and changing the header name is a one-line edit.
 *   • [ASSUMPTION] Webhook body: { event_type, event_id|id, data:{ session_id,
 *     client_reference_id, payment_status, total_amount in baisa, currency } }.
 *   • [ASSUMPTION] Refund: POST /api/v1/refunds { payment_id, reason, amount? };
 *     the payment id is resolved from the session's `data.payment_id`. Thawani may
 *     support full refunds only — a partial `amount` (baisa) is sent when given.
 */

const UAT_BASE = "https://uatcheckout.thawani.om"
const PROD_BASE = "https://checkout.thawani.om"
const CALL_TIMEOUT_MS = 15_000

class ThawaniProvider implements PaymentProvider {
  readonly id = "thawani"
  readonly supportedCurrencies = ["OMR"] as const

  constructor(private readonly credentials: ProviderCredentials) {}

  async createCheckoutSession(input: CheckoutSessionInput): Promise<CheckoutSession> {
    // Thawani settles only in OMR; refuse any other currency before a network call
    // so a misconfigured org can never open a session Thawani would reject.
    if (input.currency !== "OMR") {
      throw new Error(`thawani settles only OMR, not ${input.currency}`)
    }
    assertAmount(input.amountMinorUnits)

    const base = this.baseUrl()
    const secretKey = this.requireKey("secretKey")
    const publishableKey = this.requireKey("publishableKey")

    // unit_amount is in BAISA — the same integer we carry everywhere. No scaling.
    const body = {
      client_reference_id: input.reference,
      mode: "payment",
      products: [
        { name: "Rent payment", quantity: 1, unit_amount: input.amountMinorUnits },
      ],
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
      metadata: pruneUndefined({
        reference: input.reference,
        customer_name: input.customer?.name,
        customer_email: input.customer?.email,
        customer_phone: input.customer?.phone,
      }),
    }

    const json = await this.call(
      `${base}/api/v1/checkout/session`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "thawani-api-key": secretKey,
          // [ASSUMPTION] a retried create with the same key returns the same session.
          "idempotency-key": input.idempotencyKey,
        },
        body: JSON.stringify(body),
      },
      "checkout session"
    )

    if (json.success === false) {
      throw new Error(`thawani checkout rejected: code ${String(json.code ?? "?")}`)
    }
    const sessionId =
      typeof json.data === "object" && json.data
        ? (json.data as Record<string, unknown>).session_id
        : undefined
    if (typeof sessionId !== "string" || !sessionId) {
      throw new Error("thawani checkout: response carried no session_id")
    }

    const redirectUrl = `${base}/pay/${encodeURIComponent(
      sessionId
    )}?key=${encodeURIComponent(publishableKey)}`
    return { sessionId, redirectUrl }
  }

  /**
   * Verify a Thawani webhook. MANDATORY before anything in the body is trusted:
   * an HMAC-SHA256 of the RAW bytes under the connection's webhook secret must
   * match the signature header, timing-safe. Any failure — missing header,
   * mismatch, unparseable body, missing fields, unexpected currency — returns
   * { verified:false, reason }; it NEVER throws and NEVER logs the body. The
   * amount is read as baisa straight into amountMinorUnits (no conversion).
   */
  verifyWebhook(raw: Buffer, headers: Headers, secret: string): WebhookResult {
    const provided =
      headers.get("thawani-signature") ?? headers.get("x-thawani-signature")
    if (!provided) return { verified: false, reason: "missing signature header" }
    if (!secret) return { verified: false, reason: "no webhook secret configured" }

    const expected = createHmac("sha256", secret).update(raw).digest("hex")
    if (!hexEqual(provided.trim(), expected)) {
      return { verified: false, reason: "signature mismatch" }
    }

    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(raw.toString("utf8")) as Record<string, unknown>
    } catch {
      return { verified: false, reason: "malformed webhook body" }
    }

    const data =
      (parsed.data as Record<string, unknown> | undefined) ?? parsed
    const eventId = firstString(parsed.event_id, parsed.id, data.event_id)
    const sessionId = firstString(data.session_id, data.checkout_session, parsed.session_id)
    const reference = firstString(data.client_reference_id, parsed.client_reference_id) ?? ""
    if (!eventId) return { verified: false, reason: "event has no id" }
    if (!sessionId) return { verified: false, reason: "event has no session id" }

    const rawAmount = data.total_amount ?? data.amount
    const amountMinorUnits =
      typeof rawAmount === "number" ? rawAmount : Number(rawAmount)
    // Baisa, integer, non-negative — the settled figure the credit RPC re-checks.
    if (!Number.isInteger(amountMinorUnits) || amountMinorUnits < 0) {
      return { verified: false, reason: "event has no valid amount" }
    }

    const currency = firstString(data.currency, parsed.currency) ?? "OMR"
    if (currency !== "OMR") {
      return { verified: false, reason: `unexpected currency ${currency}` }
    }

    const status = mapThawaniStatus(
      firstString(data.payment_status, parsed.event_type, parsed.status)
    )

    return {
      verified: true,
      eventId,
      sessionId,
      reference,
      status,
      amountMinorUnits,
      currency: "OMR",
    }
  }

  async getPaymentStatus(sessionId: string): Promise<PaymentStatus> {
    const base = this.baseUrl()
    const secretKey = this.requireKey("secretKey")
    const json = await this.call(
      `${base}/api/v1/checkout/session/${encodeURIComponent(sessionId)}`,
      { method: "GET", headers: { "thawani-api-key": secretKey } },
      "payment status"
    )
    const data =
      typeof json.data === "object" && json.data
        ? (json.data as Record<string, unknown>)
        : {}
    return mapThawaniStatus(firstString(data.payment_status))
  }

  /**
   * Refund a paid session, in baisa. Thawani refunds operate on a PAYMENT id, so
   * the session is retrieved first to resolve `data.payment_id` [ASSUMPTION]. When
   * amountMinorUnits is given a partial `amount` (baisa) is sent; otherwise the
   * refund is full.
   */
  async refund(sessionId: string, amountMinorUnits?: number): Promise<RefundResult> {
    if (amountMinorUnits !== undefined) assertAmount(amountMinorUnits)
    const base = this.baseUrl()
    const secretKey = this.requireKey("secretKey")

    const session = await this.call(
      `${base}/api/v1/checkout/session/${encodeURIComponent(sessionId)}`,
      { method: "GET", headers: { "thawani-api-key": secretKey } },
      "refund lookup"
    )
    const sessionData =
      typeof session.data === "object" && session.data
        ? (session.data as Record<string, unknown>)
        : {}
    const paymentId = firstString(sessionData.payment_id, sessionData.invoice)
    if (!paymentId) {
      throw new Error("thawani refund: session has no settled payment to refund")
    }

    const refundBody = pruneUndefined({
      payment_id: paymentId,
      reason: "requested_by_customer",
      // Baisa when partial; omitted for a full refund. [ASSUMPTION] Thawani may
      // support full refunds only.
      amount: amountMinorUnits,
      metadata: {},
    })

    const json = await this.call(
      `${base}/api/v1/refunds`,
      {
        method: "POST",
        headers: { "content-type": "application/json", "thawani-api-key": secretKey },
        body: JSON.stringify(refundBody),
      },
      "refund"
    )
    const data =
      typeof json.data === "object" && json.data
        ? (json.data as Record<string, unknown>)
        : {}
    const refundId = firstString(data.refund_id, data.id) ?? ""
    const refunded = data.amount
    return {
      refundId,
      status: mapRefundStatus(firstString(data.status)),
      amountMinorUnits:
        typeof refunded === "number"
          ? refunded
          : (amountMinorUnits ?? 0),
    }
  }

  // ── internals ──────────────────────────────────────────────────────────────

  /** The host to talk to: an explicit baseUrl wins, then environment, then prod. */
  private baseUrl(): string {
    const explicit = this.credentials.baseUrl
    if (explicit) return explicit.replace(/\/+$/, "")
    const env = (this.credentials.environment ?? "").toLowerCase()
    return env === "uat" || env === "sandbox" ? UAT_BASE : PROD_BASE
  }

  /** Read a required credential from the injected bundle — never an env var, so
   *  there is no path to a platform key. */
  private requireKey(name: "secretKey" | "publishableKey"): string {
    const value = this.credentials[name]
    if (!value) throw new Error(`thawani adapter: missing ${name} credential`)
    return value
  }

  /** One JSON call with a timeout. Errors carry the HTTP status only — never the
   *  body, never the api key — so a secret cannot reach a log. */
  private async call(
    url: string,
    init: RequestInit,
    label: string
  ): Promise<Record<string, unknown>> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS)
    let res: Response
    try {
      res = await fetch(url, { ...init, signal: controller.signal })
    } catch (error) {
      throw new Error(
        `thawani ${label} request failed: ${(error as Error).name}`
      )
    } finally {
      clearTimeout(timer)
    }
    let json: Record<string, unknown>
    try {
      json = (await res.json()) as Record<string, unknown>
    } catch {
      json = {}
    }
    if (!res.ok) {
      throw new Error(`thawani ${label} failed: HTTP ${res.status}`)
    }
    return json
  }
}

// ── pure helpers (exported for unit tests) ─────────────────────────────────────

/** Map a Thawani status/event string to our PaymentStatus lifecycle. */
export const mapThawaniStatus = (value: string | undefined): PaymentStatus => {
  switch ((value ?? "").toLowerCase()) {
    case "paid":
    case "success":
    case "succeeded":
    case "checkout.completed":
    case "payment.succeeded":
      return "paid"
    case "cancelled":
    case "canceled":
    case "checkout.cancelled":
      return "cancelled"
    case "failed":
    case "payment.failed":
      return "failed"
    case "expired":
      return "expired"
    case "refunded":
      return "refunded"
    default:
      return "pending"
  }
}

/** Map a Thawani refund status to our RefundResult status. */
export const mapRefundStatus = (
  value: string | undefined
): RefundResult["status"] => {
  switch ((value ?? "").toLowerCase()) {
    case "refunded":
    case "succeeded":
    case "success":
    case "completed":
      return "succeeded"
    case "failed":
    case "declined":
      return "failed"
    default:
      return "pending"
  }
}

/** Timing-safe compare of two hex strings; unequal lengths are unequal without a
 *  short-circuit that leaks length via timing beyond the length itself. */
const hexEqual = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false
  let ba: Buffer
  let bb: Buffer
  try {
    ba = Buffer.from(a, "hex")
    bb = Buffer.from(b, "hex")
  } catch {
    return false
  }
  if (ba.length !== bb.length || ba.length === 0) return false
  return timingSafeEqual(ba, bb)
}

const assertAmount = (n: number): void => {
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`thawani: amount must be a positive integer of baisa, got ${n}`)
  }
}

const firstString = (...values: unknown[]): string | undefined => {
  for (const v of values) {
    if (typeof v === "string" && v.length > 0) return v
  }
  return undefined
}

const pruneUndefined = <T extends Record<string, unknown>>(obj: T): T => {
  const out = {} as Record<string, unknown>
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v
  }
  return out as T
}

export const thawaniProvider: PaymentProviderFactory = {
  id: "thawani",
  supportedCurrencies: ["OMR"],
  create: (credentials) => new ThawaniProvider(credentials),
}
