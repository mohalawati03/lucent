/**
 * The pluggable payment-gateway contract (§8.5). Every provider — Thawani, Tap,
 * and the six future adapters the registry leaves room for — implements exactly
 * this shape, so the checkout orchestrator, the webhook route and the settings
 * UI never name a provider. Nothing here is provider-specific and nothing here
 * is a Lucent account: an adapter is constructed from ONE organisation's own
 * decrypted credentials (see PaymentProviderFactory.create), and there is no
 * field anywhere in this file for a platform merchant account, because money
 * never passes through Lucent (§8.5.1).
 *
 * These types are shared by server code only; no provider SDK and no secret ever
 * reaches the browser. Card data is handled by the provider's HOSTED checkout
 * (PCI SAQ-A) — the redirectUrl below is the whole of Lucent's involvement with
 * a card.
 */

/**
 * The six GCC currencies, matching public.currency_code (0003). Minor-unit
 * exponents differ — OMR/KWD/BHD are 1000 (3 dp), AED/SAR/QAR are 100 (2 dp) —
 * and live on organizations.currency_exponent; never assume 1000 (§8.5). An
 * amount crossing this boundary is always an integer of MINOR units.
 */
export type Currency = "OMR" | "AED" | "SAR" | "QAR" | "KWD" | "BHD"

/** The lifecycle a provider reports for a checkout session / payment. */
export type PaymentStatus =
  | "pending"
  | "paid"
  | "failed"
  | "cancelled"
  | "refunded"
  | "expired"

/** Input to open a hosted checkout session. `reference` is OUR id for the
 *  payment (unguessable; carries the routing the webhook resolves), and
 *  `idempotencyKey` makes creating the same session twice a no-op at the
 *  provider. Amount is always minor units in `currency`. */
export type CheckoutSessionInput = {
  amountMinorUnits: number
  currency: Currency
  /** Our own payment reference; the provider echoes it back in the webhook. */
  reference: string
  /** Sent to the provider so a retried create returns the same session. */
  idempotencyKey: string
  successUrl: string
  cancelUrl: string
  customer?: { name?: string; email?: string; phone?: string }
}

export type CheckoutSession = {
  sessionId: string
  redirectUrl: string
}

/**
 * The result of verifying a webhook. `verified: false` is the ONLY thing the
 * route may act on for an unsigned or badly-signed callback — it is rejected and
 * logged, never processed (§8.5.1). A verified result carries only the safe,
 * parsed projection the route needs: no PAN, no CVV, no full card number ever
 * appears here or is stored.
 */
export type WebhookResult =
  | {
      verified: true
      /** Provider's unique event id — the replay key with the provider name. */
      eventId: string
      sessionId: string
      /** OUR reference, echoed back by the provider. */
      reference: string
      status: PaymentStatus
      amountMinorUnits: number
      currency: Currency
    }
  | { verified: false; reason: string }

export type RefundResult = {
  refundId: string
  status: "pending" | "succeeded" | "failed"
  amountMinorUnits: number
}

/**
 * A provider bound to one organisation's credentials. Created only through a
 * PaymentProviderFactory.create(credentials); it holds no ambient key and has no
 * env fallback, so a checkout session can only ever be created against the
 * credentials it was handed.
 */
export interface PaymentProvider {
  readonly id: string
  readonly supportedCurrencies: readonly Currency[]

  createCheckoutSession(input: CheckoutSessionInput): Promise<CheckoutSession>

  /** Verify a raw webhook body against the connection's webhook secret. MANDATORY
   *  on every provider — an unverified webhook is rejected, never processed. */
  verifyWebhook(raw: Buffer, headers: Headers, secret: string): WebhookResult

  getPaymentStatus(sessionId: string): Promise<PaymentStatus>

  refund(sessionId: string, amountMinorUnits?: number): Promise<RefundResult>
}

/**
 * The opaque per-provider secret bundle, decrypted from
 * payment_gateway_connections.credentials_encrypted immediately before use and
 * never logged. Each adapter documents which keys it reads.
 */
export type ProviderCredentials = Record<string, string>

/**
 * What the registry stores: a provider's stable id, the currencies it can
 * settle, and the factory that binds it to one org's credentials. The webhook
 * secret is passed separately to verifyWebhook (it lives in its own encrypted
 * column), so the factory takes only the checkout/refund credentials.
 */
export interface PaymentProviderFactory {
  readonly id: string
  readonly supportedCurrencies: readonly Currency[]
  create(credentials: ProviderCredentials): PaymentProvider
}
