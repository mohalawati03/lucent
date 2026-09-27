import "server-only"

/**
 * PayPal at the checkout (founder, 2026-09-27) — the marketing site's twin of
 * the platform's apps/app/src/lib/billing/paypal.ts (the platform verifies
 * and settles, this side creates and captures). KEEP THE TWO IN STEP: the
 * peg, the order shape and the capture reading must agree, or the amount a
 * visitor approves and the amount a commission is calculated on drift apart.
 * The environment decides everything.
 * While PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET are absent PayPal simply does
 * not exist — no button renders, and a route reached by hand says payments
 * are unavailable. PAYPAL_ENV=live points at the live API; anything else is
 * the sandbox, so a key pasted by mistake can never take real money.
 *
 * CURRENCY. PayPal does not settle in Omani rial, so every PayPal charge is
 * made in US dollars at the Central Bank of Oman's fixed peg — 1 OMR is
 * 2.6008 USD, and has been since 1986 — rounded to the cent. What reached
 * Lucent comes back per capture (gross, PayPal's fee, net, all in USD), and
 * the net converted back at the same peg is the figure a referral commission
 * is calculated on.
 *
 * SERVER-ONLY: it reads the client secret.
 */

export const paypalConfigured = (): boolean =>
  Boolean(process.env.PAYPAL_CLIENT_ID && process.env.PAYPAL_CLIENT_SECRET)

const apiBase = (): string =>
  process.env.PAYPAL_ENV === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com"

/** The peg: 1 OMR = 2.6008 USD. */
export const USD_PER_OMR = 2.6008

/** Integer baisa → integer US cents at the peg (half away from zero). */
export const baisaToUsdCents = (baisa: number): number => Math.round((baisa * USD_PER_OMR) / 10)

/** Integer US cents → integer baisa at the peg. */
export const usdCentsToBaisa = (cents: number): number => Math.round((cents * 10) / USD_PER_OMR)

export const usdFromCents = (cents: number): string => (cents / 100).toFixed(2)

const cents = (value: unknown): number | null => {
  if (typeof value !== "string" && typeof value !== "number") return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 100) : null
}

let cachedToken: { value: string; expiresAt: number } | null = null

const accessToken = async (): Promise<string> => {
  if (cachedToken && cachedToken.expiresAt > Date.now()) return cachedToken.value
  const id = process.env.PAYPAL_CLIENT_ID
  const secret = process.env.PAYPAL_CLIENT_SECRET
  if (!id || !secret) throw new Error("PayPal is not configured")

  const response = await fetch(`${apiBase()}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  })
  const body = (await response.json().catch(() => null)) as {
    access_token?: string
    expires_in?: number
  } | null
  if (!response.ok || !body?.access_token) {
    throw new Error(`PayPal token failed (${response.status})`)
  }
  cachedToken = {
    value: body.access_token,
    // A minute's margin so a token never expires mid-request.
    expiresAt: Date.now() + Math.max(60, (body.expires_in ?? 300) - 60) * 1000,
  }
  return body.access_token
}

const call = async (path: string, init: { method: string; body?: unknown; requestId?: string }) => {
  const token = await accessToken()
  const response = await fetch(`${apiBase()}${path}`, {
    method: init.method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      // PayPal's idempotency key: a retried create or capture returns the
      // first answer instead of making a second order or taking money twice.
      ...(init.requestId ? { "PayPal-Request-Id": init.requestId } : {}),
      Prefer: "return=representation",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  })
  const body = (await response.json().catch(() => null)) as Record<string, unknown> | null
  return { ok: response.ok, status: response.status, body }
}

export interface PayPalOrderInput {
  amountBaisa: number
  description: string
  /** Echoed back on the order and every capture: what this payment is FOR. */
  customId: string
  /** A human handle shown in PayPal's dashboard (the invoice number, a slug). */
  referenceId?: string
  returnUrl: string
  cancelUrl: string
  /** Idempotency: the same key never creates a second order. */
  requestId: string
  locale?: "en" | "ar"
}

/** Create an order and return where to send the payer to approve it. */
export const createPayPalOrder = async (
  input: PayPalOrderInput
): Promise<{ id: string; approveUrl: string; usdCents: number }> => {
  const usdCents = baisaToUsdCents(input.amountBaisa)
  const { ok, status, body } = await call("/v2/checkout/orders", {
    method: "POST",
    requestId: input.requestId,
    body: {
      intent: "CAPTURE",
      purchase_units: [
        {
          reference_id: (input.referenceId ?? input.customId).slice(0, 256),
          custom_id: input.customId.slice(0, 127),
          description: input.description.slice(0, 127),
          amount: { currency_code: "USD", value: usdFromCents(usdCents) },
        },
      ],
      payment_source: {
        paypal: {
          experience_context: {
            brand_name: "Lucent",
            shipping_preference: "NO_SHIPPING",
            user_action: "PAY_NOW",
            return_url: input.returnUrl,
            cancel_url: input.cancelUrl,
          },
        },
      },
    },
  })
  const links = (body?.links as { rel?: string; href?: string }[] | undefined) ?? []
  const approveUrl = links.find((l) => l.rel === "payer-action" || l.rel === "approve")?.href
  const id = typeof body?.id === "string" ? body.id : null
  if (!ok || !id || !approveUrl) {
    throw new Error(`PayPal order failed (${status}): ${JSON.stringify(body?.details ?? body?.message ?? "")}`)
  }
  return { id, approveUrl, usdCents }
}

/** An order as the settlement code needs it. */
export interface PayPalOrderState {
  orderId: string
  status: string
  /** The money moved: the order is COMPLETED and its capture COMPLETED. */
  completed: boolean
  customId: string | null
  referenceId: string | null
  captureId: string | null
  grossCents: number | null
  feeCents: number | null
  netCents: number | null
}

const readOrder = (orderId: string, body: Record<string, unknown> | null): PayPalOrderState => {
  const unit = ((body?.purchase_units as Record<string, unknown>[] | undefined) ?? [])[0] ?? {}
  const captures =
    (((unit.payments as Record<string, unknown> | undefined)?.captures as Record<string, unknown>[] | undefined) ??
      [])
  const capture = captures.find((c) => c.status === "COMPLETED") ?? captures[0]
  const breakdown = (capture?.seller_receivable_breakdown as Record<string, { value?: string }> | undefined) ?? {}
  const status = typeof body?.status === "string" ? body.status : "UNKNOWN"
  return {
    orderId,
    status,
    completed: status === "COMPLETED" && capture?.status === "COMPLETED",
    customId:
      typeof unit.custom_id === "string"
        ? unit.custom_id
        : typeof capture?.custom_id === "string"
          ? (capture.custom_id as string)
          : null,
    referenceId: typeof unit.reference_id === "string" ? unit.reference_id : null,
    captureId: typeof capture?.id === "string" ? (capture.id as string) : null,
    grossCents: cents(breakdown.gross_amount?.value ?? (capture?.amount as { value?: string } | undefined)?.value),
    feeCents: cents(breakdown.paypal_fee?.value),
    netCents: cents(breakdown.net_amount?.value),
  }
}

const ORDER_ID = /^[A-Za-z0-9_-]{6,64}$/

export const getPayPalOrder = async (orderId: string): Promise<PayPalOrderState> => {
  if (!ORDER_ID.test(orderId)) throw new Error("malformed PayPal order id")
  const { ok, status, body } = await call(`/v2/checkout/orders/${orderId}`, { method: "GET" })
  if (!ok) throw new Error(`PayPal order read failed (${status})`)
  return readOrder(orderId, body)
}

/**
 * Take the money for an approved order. Idempotent: capturing twice returns
 * the first capture (PayPal's own idempotency key, and an already-captured
 * order is read back rather than treated as a failure).
 */
export const capturePayPalOrder = async (orderId: string): Promise<PayPalOrderState> => {
  if (!ORDER_ID.test(orderId)) throw new Error("malformed PayPal order id")
  const { ok, status, body } = await call(`/v2/checkout/orders/${orderId}/capture`, {
    method: "POST",
    requestId: `capture-${orderId}`,
    body: {},
  })
  if (ok) return readOrder(orderId, body)
  const issue = ((body?.details as { issue?: string }[] | undefined) ?? [])[0]?.issue
  if (status === 422 && issue === "ORDER_ALREADY_CAPTURED") return getPayPalOrder(orderId)
  throw new Error(`PayPal capture failed (${status}): ${issue ?? ""}`)
}
