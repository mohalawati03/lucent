import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

import type {
  CheckoutSession,
  CheckoutSessionInput,
  Currency,
  PaymentProvider,
  PaymentProviderFactory,
  PaymentStatus,
  ProviderCredentials,
  RefundResult,
  WebhookResult,
} from "../types"

/**
 * ── TAP adapter (tap.company) ────────────────────────────────────────────────
 *
 * Tap covers most of the GCC and is multi-currency. It is the one adapter where
 * the minor-unit exponent MATTERS: OMR/KWD/BHD carry 3 decimals (1000 minor
 * units to the major unit) while AED/SAR/QAR carry 2 (100). The caller always
 * hands us `amountMinorUnits` already scaled for `input.currency`; this adapter
 * converts to Tap's DECIMAL major-unit amount on the way out and back to minor
 * units on the way in, per currency — it never assumes 1000.
 *
 * The whole file is server-only: it holds one organisation's Tap SECRET API key
 * (credentials.secretKey, `sk_test_…`/`sk_live_…`), read from the injected
 * credentials alone with no env fallback and no Lucent account. Card data never
 * touches our servers — createCheckoutSession returns Tap's HOSTED payment-page
 * URL (PCI SAQ-A) and the browser goes there.
 *
 * Documented shapes this adapter codes to (Tap API v2; sandbox-verified shapes,
 * with the assumptions each block calls out):
 *
 *   • Charges     POST   https://api.tap.company/v2/charges
 *   • Retrieve    GET    https://api.tap.company/v2/charges/{charge_id}
 *   • Refunds     POST   https://api.tap.company/v2/refunds
 *   • Auth        Authorization: Bearer {secretKey}
 *   • Webhook     Tap POSTs the charge object and signs it with a `hashstring`
 *                 header = HMAC-SHA256 over a canonical field digest, keyed by
 *                 the merchant SECRET key (see verifyWebhook).
 */

const TAP_API_BASE = "https://api.tap.company/v2"

/**
 * Minor-unit exponent per currency — the whole reason Tap is not a passthrough.
 * OMR/KWD/BHD are 3-decimal (÷/×1000), AED/SAR/QAR are 2-decimal (÷/×100). This
 * mirrors organizations.currency_exponent; there is no hardcoded 1000 anywhere
 * in the money path below.
 */
const CURRENCY_EXPONENT: Record<Currency, number> = {
  OMR: 3,
  KWD: 3,
  BHD: 3,
  AED: 2,
  SAR: 2,
  QAR: 2,
}

const SUPPORTED = ["OMR", "AED", "SAR", "QAR", "KWD", "BHD"] as const

/** Map a Tap charge/refund status to our lifecycle. Tap's charge states:
 *  INITIATED, IN_PROGRESS, ABANDONED, CANCELLED, FAILED, DECLINED, RESTRICTED,
 *  CAPTURED, VOID, TIMEDOUT, UNKNOWN (and REFUNDED on a fully-refunded charge). */
export const tapStatusToPaymentStatus = (status: string): PaymentStatus => {
  switch (String(status).toUpperCase()) {
    case "CAPTURED":
      return "paid"
    case "REFUNDED":
      return "refunded"
    case "FAILED":
    case "DECLINED":
    case "RESTRICTED":
      return "failed"
    case "CANCELLED":
    case "VOID":
      return "cancelled"
    case "ABANDONED":
    case "TIMEDOUT":
    case "EXPIRED":
      return "expired"
    default:
      // INITIATED, IN_PROGRESS, UNKNOWN, anything new → not yet terminal.
      return "pending"
  }
}

/**
 * Integer minor units → Tap's fixed-decimal major-unit string, e.g.
 * (300000, "OMR") → "300.000", (1050, "AED") → "10.50", (5, "AED") → "0.05".
 * Built by string padding on the integer so no float rounding is ever involved.
 */
export const minorToDecimalString = (
  amountMinorUnits: number,
  currency: Currency
): string => {
  if (!Number.isInteger(amountMinorUnits)) {
    throw new Error("tap adapter: amountMinorUnits must be an integer")
  }
  const exp = CURRENCY_EXPONENT[currency]
  const sign = amountMinorUnits < 0 ? "-" : ""
  const digits = String(Math.abs(amountMinorUnits)).padStart(exp + 1, "0")
  if (exp === 0) return sign + digits
  const whole = digits.slice(0, digits.length - exp)
  const frac = digits.slice(digits.length - exp)
  return `${sign}${whole}.${frac}`
}

/**
 * Tap's decimal major-unit amount → integer minor units, per currency, WITHOUT
 * floating point: split on the dot, pad/truncate the fraction to the currency's
 * exponent, and assemble as an integer. (10.5, "AED") → 1050; ("1.000", "OMR")
 * → 1000; ("300", "OMR") → 300000. This is the figure that becomes p_amount_baisa
 * in record_online_payment, so it must be exact.
 */
export const decimalToMinorUnits = (
  amount: string | number,
  currency: Currency
): number => {
  const exp = CURRENCY_EXPONENT[currency]
  const raw = String(amount).trim()
  if (!/^-?\d+(\.\d+)?$/.test(raw)) {
    throw new Error("tap adapter: unparseable amount")
  }
  const negative = raw.startsWith("-")
  const [whole, fracRaw = ""] = raw.replace(/^-/, "").split(".")
  const frac = fracRaw.padEnd(exp, "0").slice(0, exp)
  const minor = BigInt(whole) * BigInt(10 ** exp) + BigInt(frac || "0")
  const value = Number(negative ? -minor : minor)
  if (!Number.isSafeInteger(value)) {
    throw new Error("tap adapter: amount out of safe integer range")
  }
  return value
}

type TapCharge = {
  id?: string
  status?: string
  amount?: string | number
  currency?: string
  transaction?: { url?: string; created?: string | number }
  reference?: { transaction?: string; order?: string; payment?: string; gateway?: string }
  metadata?: Record<string, string>
}

/**
 * Rebuild Tap's signed digest and HMAC it. Tap signs a canonical, fixed-order
 * field string (NOT the raw body), so we parse the charge, reconstruct the
 * digest and compare our HMAC-SHA256 to the `hashstring` header.
 *
 * ASSUMPTION (documented, re-verify against the org's Tap dashboard): the digest
 * ordering is
 *   x_id{id}x_amount{amount}x_currency{currency}x_gateway_reference{ref.gateway}
 *   x_payment_reference{ref.payment}x_status{status}x_created{transaction.created}
 * with `amount` formatted to the currency's decimal count, HMAC keyed by the
 * merchant secret key, hex-encoded. Tap has historically varied this slightly by
 * account; the field list and key seam are isolated here so a correction is a
 * one-line change.
 */
export const buildTapHashDigest = (charge: TapCharge): string => {
  const currency = String(charge.currency ?? "").toUpperCase() as Currency
  const amount = SUPPORTED.includes(currency)
    ? minorToDecimalString(decimalToMinorUnits(charge.amount ?? 0, currency), currency)
    : String(charge.amount ?? "")
  return (
    `x_id${charge.id ?? ""}` +
    `x_amount${amount}` +
    `x_currency${charge.currency ?? ""}` +
    `x_gateway_reference${charge.reference?.gateway ?? ""}` +
    `x_payment_reference${charge.reference?.payment ?? ""}` +
    `x_status${charge.status ?? ""}` +
    `x_created${charge.transaction?.created ?? ""}`
  )
}

/** The signature Tap sends alongside the digest. */
export const signTapHashDigest = (digest: string, secretKey: string): string =>
  createHmac("sha256", secretKey).update(digest, "utf8").digest("hex")

/** Constant-time hex compare that never throws on a length/shape mismatch. */
const hexEqual = (a: string, b: string): boolean => {
  if (!a || !b || a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"))
  } catch {
    return false
  }
}

class TapProvider implements PaymentProvider {
  readonly id = "tap"
  readonly supportedCurrencies = SUPPORTED

  private readonly secretKey: string

  constructor(credentials: ProviderCredentials) {
    // Keys come from the injected, per-org decrypted bundle ALONE — no env, no
    // Lucent account. An empty secret is refused at call time, not silently used.
    this.secretKey = credentials.secretKey ?? ""
  }

  private headers(): Record<string, string> {
    if (!this.secretKey) {
      throw new Error("tap adapter: missing secretKey")
    }
    return {
      Authorization: `Bearer ${this.secretKey}`,
      "Content-Type": "application/json",
    }
  }

  async createCheckoutSession(input: CheckoutSessionInput): Promise<CheckoutSession> {
    if (!this.supportedCurrencies.includes(input.currency)) {
      throw new Error(`tap adapter: unsupported currency ${input.currency}`)
    }

    // Convert OUR minor units to Tap's decimal major-unit amount for THIS
    // currency's exponent. This is the outbound half of the no-cross-exponent
    // rule: OMR 300000 → 300.000, AED 1050 → 10.50.
    const amount = Number(minorToDecimalString(input.amountMinorUnits, input.currency))

    const body: Record<string, unknown> = {
      amount,
      currency: input.currency,
      threeDSecure: true,
      // src_all shows every method the merchant has enabled on the hosted page.
      source: { id: "src_all" },
      redirect: { url: input.successUrl },
      // OUR reference is echoed back in the webhook under reference.transaction /
      // metadata.reference; idempotencyKey rides in metadata for traceability.
      // ASSUMPTION: Tap has no server-side idempotency header — the real
      // double-credit guard is record_online_payment's session idempotency.
      reference: { transaction: input.reference, order: input.reference },
      metadata: {
        reference: input.reference,
        idempotency_key: input.idempotencyKey,
        cancel_url: input.cancelUrl,
      },
      customer: {
        first_name: input.customer?.name?.slice(0, 64) || "Customer",
        ...(input.customer?.email ? { email: input.customer.email } : {}),
      },
    }

    const res = await fetch(`${TAP_API_BASE}/charges`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      // Never surface the response body (may echo request fields); status only.
      throw new Error(`tap adapter: create charge failed (${res.status})`)
    }
    const charge = (await res.json()) as TapCharge
    const sessionId = charge.id
    const redirectUrl = charge.transaction?.url
    if (!sessionId || !redirectUrl) {
      throw new Error("tap adapter: charge response missing id or redirect url")
    }
    return { sessionId, redirectUrl }
  }

  verifyWebhook(raw: Buffer, headers: Headers, secret: string): WebhookResult {
    // MANDATORY verification: any failure returns { verified:false, reason } and
    // is never thrown, so the route logs and rejects rather than crashing.
    const provided = headers.get("hashstring") ?? headers.get("hashString") ?? ""
    if (!provided) return { verified: false, reason: "missing hashstring header" }
    if (!secret) return { verified: false, reason: "missing webhook secret" }

    let charge: TapCharge
    try {
      charge = JSON.parse(raw.toString("utf8")) as TapCharge
    } catch {
      return { verified: false, reason: "unparseable body" }
    }

    let expected: string
    try {
      expected = signTapHashDigest(buildTapHashDigest(charge), secret)
    } catch {
      return { verified: false, reason: "digest build failed" }
    }
    if (!hexEqual(provided.toLowerCase(), expected)) {
      return { verified: false, reason: "signature mismatch" }
    }

    const chargeId = charge.id
    const currencyRaw = String(charge.currency ?? "").toUpperCase()
    if (!chargeId) return { verified: false, reason: "missing charge id" }
    if (!SUPPORTED.includes(currencyRaw as Currency)) {
      return { verified: false, reason: "unsupported currency" }
    }
    const currency = currencyRaw as Currency

    // OUR reference, echoed back. Prefer metadata.reference, fall back to the
    // transaction reference we set on the charge.
    const reference =
      charge.metadata?.reference ?? charge.reference?.transaction ?? ""
    if (!reference) return { verified: false, reason: "missing reference" }

    let amountMinorUnits: number
    try {
      amountMinorUnits = decimalToMinorUnits(charge.amount ?? 0, currency)
    } catch {
      return { verified: false, reason: "unparseable amount" }
    }

    const status = tapStatusToPaymentStatus(String(charge.status ?? ""))

    return {
      verified: true,
      // A single charge is POSTed once per status transition; keying the replay
      // id on charge id + status keeps a genuine retry of the SAME state a
      // duplicate while INITIATED→CAPTURED remain distinct. record_online_payment
      // is additionally idempotent on the session (charge id), so no path can
      // double-credit.
      eventId: `${chargeId}:${status}`,
      sessionId: chargeId,
      reference,
      status,
      amountMinorUnits,
      currency,
    }
  }

  async getPaymentStatus(sessionId: string): Promise<PaymentStatus> {
    const res = await fetch(`${TAP_API_BASE}/charges/${encodeURIComponent(sessionId)}`, {
      method: "GET",
      headers: this.headers(),
    })
    if (!res.ok) {
      throw new Error(`tap adapter: retrieve charge failed (${res.status})`)
    }
    const charge = (await res.json()) as TapCharge
    return tapStatusToPaymentStatus(String(charge.status ?? ""))
  }

  async refund(sessionId: string, amountMinorUnits?: number): Promise<RefundResult> {
    // Tap's refund needs the charge's currency to format the amount, and the full
    // amount when none is given, so retrieve the charge first.
    const chargeRes = await fetch(
      `${TAP_API_BASE}/charges/${encodeURIComponent(sessionId)}`,
      { method: "GET", headers: this.headers() }
    )
    if (!chargeRes.ok) {
      throw new Error(`tap adapter: retrieve charge for refund failed (${chargeRes.status})`)
    }
    const charge = (await chargeRes.json()) as TapCharge
    const currencyRaw = String(charge.currency ?? "").toUpperCase()
    if (!SUPPORTED.includes(currencyRaw as Currency)) {
      throw new Error("tap adapter: refund on unsupported currency")
    }
    const currency = currencyRaw as Currency

    const minor =
      amountMinorUnits ?? decimalToMinorUnits(charge.amount ?? 0, currency)
    const amount = Number(minorToDecimalString(minor, currency))

    const res = await fetch(`${TAP_API_BASE}/refunds`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        charge_id: sessionId,
        amount,
        currency,
        reason: "requested_by_customer",
      }),
    })
    if (!res.ok) {
      throw new Error(`tap adapter: refund failed (${res.status})`)
    }
    const refund = (await res.json()) as {
      id?: string
      status?: string
      amount?: string | number
      currency?: string
    }
    const refundId = refund.id ?? ""
    const refundedMinor =
      refund.amount != null ? decimalToMinorUnits(refund.amount, currency) : minor
    return {
      refundId,
      status: mapRefundStatus(String(refund.status ?? "")),
      amountMinorUnits: refundedMinor,
    }
  }
}

/** Tap refund states → our tri-state. PENDING/IN_PROGRESS are not yet settled;
 *  REFUNDED is done; anything else is a failure. */
const mapRefundStatus = (status: string): RefundResult["status"] => {
  switch (status.toUpperCase()) {
    case "REFUNDED":
      return "succeeded"
    case "PENDING":
    case "IN_PROGRESS":
    case "INITIATED":
      return "pending"
    default:
      return "failed"
  }
}

export const tapProvider: PaymentProviderFactory = {
  id: "tap",
  supportedCurrencies: SUPPORTED,
  create: (credentials) => new TapProvider(credentials),
}
