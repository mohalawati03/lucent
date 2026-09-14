import "server-only"

/**
 * The one seam between the OWNER's subscription surface and Tap Payments —
 * Lucent's OWN Tap account, never the org-gateway credential machinery in
 * lib/payments (that stack charges tenants with the OFFICE's keys; this file
 * charges the office with OURS). Modeled on the marketing site's checkout
 * gateway (apps/web/src/lib/checkout/gateway.ts): mode is decided by the
 * environment alone. While TAP_SECRET_KEY is absent the surface runs in STUB
 * mode — the Pay-online buttons never render and a route reached by hand
 * redirects back with a quiet notice — and the day the founder adds the key,
 * everything below goes live with no code change.
 *
 * SERVER-ONLY: it reads TAP_SECRET_KEY, so it must never be imported from a
 * "use client" module — only from Server Components, Server Actions and route
 * handlers.
 */

export const tapConfigured = (): boolean => Boolean(process.env.TAP_SECRET_KEY)

/**
 * Integer baisa → Tap's decimal OMR amount, 3 places, by string padding so no
 * float rounding is ever involved — the same construction the org-gateway Tap
 * adapter uses. Subscription money is contractually OMR (§7, §11); there is no
 * currency argument on purpose.
 */
export const baisaToOmrDecimal = (baisa: number): string => {
  if (!Number.isInteger(baisa) || baisa < 0) {
    throw new Error("subscription-tap: amount must be a non-negative integer of baisa")
  }
  const digits = String(baisa).padStart(4, "0")
  return `${digits.slice(0, -3)}.${digits.slice(-3)}`
}

export interface SubscriptionChargeInput {
  /** Integer baisa — converted to a 3-decimal OMR figure at the boundary. */
  amountBaisa: number
  /** Shown on the Tap page and the office's card statement. */
  description: string
  customer: {
    name: string
    email: string
  }
  /** Where Tap sends the owner after the charge resolves (the return route). */
  redirectUrl: string
  /** Carried to reconciliation: {kind:'subscription_invoice', invoice_id, org_id}. */
  metadata: Record<string, string>
}

/** The slice of Tap's charge response this surface needs. */
interface TapChargeResponse {
  id?: string
  status?: string
  transaction?: { url?: string }
  errors?: { code?: string; description?: string }[]
}

/**
 * Create a Tap charge for a subscription invoice and return the hosted payment
 * URL. Throws when the gateway declines or the network fails — the pay route
 * catches, logs, and sends the owner back with the calm failure notice;
 * nothing here ever reaches the browser except the redirect URL.
 */
export async function createSubscriptionCharge(
  input: SubscriptionChargeInput
): Promise<{ url: string }> {
  const key = process.env.TAP_SECRET_KEY
  if (!key) {
    // Callers branch on tapConfigured() first, so reaching this line is a
    // programming error, not a runtime condition.
    throw new Error("createSubscriptionCharge called while the gateway is in stub mode")
  }

  const response = await fetch("https://api.tap.company/v2/charges", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      // Tap takes a decimal amount in the transaction currency. Subscription
      // invoicing is contractually OMR (3 decimals), never a converted figure.
      amount: Number(baisaToOmrDecimal(input.amountBaisa)),
      currency: "OMR",
      description: input.description,
      customer: {
        first_name: input.customer.name.slice(0, 64) || "Customer",
        email: input.customer.email,
      },
      // src_all lets the hosted page offer every method enabled on the Tap
      // account (cards, mada, Apple Pay) without us enumerating them.
      source: { id: "src_all" },
      redirect: { url: input.redirectUrl },
      metadata: input.metadata,
    }),
  })

  const charge = (await response.json().catch(() => null)) as TapChargeResponse | null

  const url = charge?.transaction?.url
  if (!response.ok || !url) {
    throw new Error(
      `Tap subscription charge failed (${response.status}): ${
        charge?.errors?.[0]?.description ?? "no transaction url in response"
      }`
    )
  }

  return { url }
}

/** What the return route needs to know about a finished charge. */
export interface RetrievedSubscriptionCharge {
  /** Tap's terminal CAPTURED state — anything else is not a payment. */
  captured: boolean
  status: string
  /** The metadata createSubscriptionCharge attached, echoed back. */
  metadata: Record<string, string>
}

interface TapRetrieveResponse {
  status?: string
  metadata?: Record<string, string>
}

/**
 * Fetch a charge back from Tap by the tap_id its hosted page appends to the
 * redirect URL. Tap sends DECLINED and CANCELLED customers to the same
 * redirect, so the return route must ask which story it is telling before it
 * marks anything paid. Throws on network/API failure — the caller shows the
 * failure notice rather than crediting on faith.
 */
export async function retrieveSubscriptionCharge(
  tapId: string
): Promise<RetrievedSubscriptionCharge> {
  const key = process.env.TAP_SECRET_KEY
  if (!key) {
    throw new Error("retrieveSubscriptionCharge called while the gateway is in stub mode")
  }

  // tap_id is caller-supplied (a URL param): keep it from becoming a path
  // traversal by allowing only Tap's own charge-id alphabet.
  if (!/^[a-zA-Z0-9_]{1,64}$/.test(tapId)) {
    throw new Error("retrieveSubscriptionCharge: malformed tap_id")
  }

  const response = await fetch(`https://api.tap.company/v2/charges/${tapId}`, {
    headers: { Authorization: `Bearer ${key}` },
    cache: "no-store",
  })
  if (!response.ok) {
    throw new Error(`Tap subscription retrieve failed (${response.status})`)
  }

  const charge = (await response.json().catch(() => null)) as TapRetrieveResponse | null
  if (!charge?.status) {
    throw new Error("Tap subscription retrieve returned no status")
  }

  return {
    captured: charge.status === "CAPTURED",
    status: charge.status,
    metadata: charge.metadata ?? {},
  }
}

/** The slice of a listed charge the provisioning backstop sweep needs. */
export interface ListedSubscriptionCharge {
  id: string
  status: string
  metadata: Record<string, string>
}

interface TapListResponse {
  charges?: { id?: unknown; status?: unknown; metadata?: unknown }[]
  has_more?: boolean
}

/**
 * List the charges on Lucent's own Tap account inside a time window — the raw
 * material for the hourly provisioning backstop, which matches CAPTURED
 * checkout charges against requests still standing. Tap's list endpoint is
 * POST /v2/charges/list with a period.date filter (epoch milliseconds) and
 * starting_after pagination; pages are walked to a hard cap so a runaway
 * account can never wedge a cron. Throws on network/API failure — the caller
 * degrades to a log line, never a crash.
 */
export async function listRecentCharges(input: {
  fromMs: number
  toMs: number
}): Promise<ListedSubscriptionCharge[]> {
  const key = process.env.TAP_SECRET_KEY
  if (!key) {
    throw new Error("listRecentCharges called while the gateway is in stub mode")
  }

  const collected: ListedSubscriptionCharge[] = []
  let startingAfter: string | null = null

  // 10 pages of 50 is far beyond any real hour's checkout traffic; the cap is
  // there so has_more can never loop forever on a misbehaving response.
  for (let page = 0; page < 10; page++) {
    const response = await fetch("https://api.tap.company/v2/charges/list", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        period: { date: { from: input.fromMs, to: input.toMs } },
        limit: 50,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      }),
      cache: "no-store",
    })
    if (!response.ok) {
      throw new Error(`Tap charge list failed (${response.status})`)
    }

    const parsed = (await response.json().catch(() => null)) as TapListResponse | null
    const charges = Array.isArray(parsed?.charges) ? parsed!.charges : null
    if (!charges) {
      throw new Error("Tap charge list returned no charges array")
    }

    for (const charge of charges) {
      // Shape is validated field by field: an entry without a string id is
      // dropped rather than trusted, and metadata is taken only when it is a
      // plain object of the kind createSubscriptionCharge attaches.
      if (typeof charge?.id !== "string" || charge.id === "") continue
      const metadata =
        charge.metadata && typeof charge.metadata === "object" && !Array.isArray(charge.metadata)
          ? (charge.metadata as Record<string, string>)
          : {}
      collected.push({
        id: charge.id,
        status: typeof charge.status === "string" ? charge.status : "",
        metadata,
      })
    }

    if (!parsed?.has_more || charges.length === 0) break
    startingAfter = collected[collected.length - 1]?.id ?? null
    if (!startingAfter) break
  }

  return collected
}
