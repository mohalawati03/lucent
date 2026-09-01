import { baisaToOmr } from "@/lib/checkout/plan"

/**
 * The one seam between the checkout and Tap Payments. SERVER-ONLY: it reads
 * TAP_SECRET_KEY, so it must never be imported from a "use client" module —
 * only from Server Components and Server Actions.
 *
 * Mode is decided by the environment alone: while TAP_SECRET_KEY is absent
 * the checkout runs in STUB mode (an honest "payments open soon" card that
 * records the request instead of charging). The day the founder adds the key
 * to the environment, gatewayMode() flips to "live" and the checkout page's
 * already-written branch calls createCharge() below — no code change, no
 * redeploy beyond the env var.
 */

export type GatewayMode = "live" | "stub"

export function gatewayMode(): GatewayMode {
  return process.env.TAP_SECRET_KEY ? "live" : "stub"
}

export interface ChargeInput {
  /** Integer baisa — converted to a 3-decimal OMR figure at the boundary. */
  amountBaisa: number
  /** Shown on the Tap page and the customer's statement. */
  description: string
  customer: {
    name: string
    email: string
    /** Canonical "+968XXXXXXXX" from the details schema. */
    phone: string
  }
  /** Where Tap sends the customer after the charge resolves. */
  redirectUrl: string
  /** Carried through to reconciliation — plan cycle, units, locale. */
  metadata: Record<string, string>
}

/** The slice of Tap's charge response the checkout needs. */
interface TapChargeResponse {
  id?: string
  status?: string
  transaction?: { url?: string }
  errors?: { code?: string; description?: string }[]
}

/**
 * Create a Tap charge and return the hosted payment URL to redirect the
 * customer to. Throws when the gateway declines or the network fails — the
 * calling action catches, logs, and shows the calm retry note; nothing here
 * ever reaches the browser except the redirect URL.
 */
export async function createCharge(input: ChargeInput): Promise<{ url: string }> {
  const key = process.env.TAP_SECRET_KEY
  if (!key) {
    // Callers branch on gatewayMode() first, so reaching this line is a
    // programming error, not a runtime condition.
    throw new Error("createCharge called while the gateway is in stub mode")
  }

  const response = await fetch("https://api.tap.company/v2/charges", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      // Tap takes a decimal amount in the transaction currency. Invoicing
      // is contractually OMR (3 decimals), never a converted figure.
      amount: Number(baisaToOmr(input.amountBaisa)),
      currency: "OMR",
      description: input.description,
      customer: {
        first_name: input.customer.name,
        email: input.customer.email,
        phone: {
          country_code: "968",
          number: input.customer.phone.replace(/^\+968/, ""),
        },
      },
      // src_all lets the hosted page offer every method enabled on the
      // Tap account (cards, mada, Apple Pay) without us enumerating them.
      source: { id: "src_all" },
      redirect: { url: input.redirectUrl },
      metadata: input.metadata,
    }),
  })

  const charge = (await response.json().catch(() => null)) as TapChargeResponse | null

  const url = charge?.transaction?.url
  if (!response.ok || !url) {
    throw new Error(
      `Tap charge failed (${response.status}): ${
        charge?.errors?.[0]?.description ?? "no transaction url in response"
      }`
    )
  }

  return { url }
}
