import "server-only"

import { createClient } from "@supabase/supabase-js"

import type { CheckoutRequest } from "@/lib/checkout/schema"
import type { Referral } from "@/lib/referral"

/**
 * What 0047 lets a request row also carry: the partner code it arrived with
 * (the provisioning trigger's fallback when the server-to-server attach never
 * landed) and the PayPal order it is being paid through (the hourly sweep's
 * way back to a payment whose return trip was lost). `id` lets a caller mint
 * the row's id BEFORE creating the gateway order that must name it.
 */
export type RequestExtras = {
  id?: string
  referral?: Referral | null
  paymentProvider?: "tap" | "paypal"
  paymentOrderId?: string | null
}

/**
 * Records a subscribe request in the PLATFORM's Supabase project (the
 * checkout_requests table — created, with its insert-only RLS, by a separate
 * migration). Env vars are the platform project's NEXT_PUBLIC_ pair, shared
 * with apps/app; both are documented in .env.example. This module is only
 * ever imported server-side, so the anon key still never ships in the
 * site's client bundle.
 *
 * DELIBERATELY NEVER THROWS. The table and its policies arrive via another
 * agent's migration and may not exist yet when this ships — and a visitor
 * who has typed their office details must always land on the success state.
 * On any failure (missing env, missing table, outage) the full payload is
 * written to the server log so no request is ever silently lost.
 *
 * Returns the row's id when the insert lands, so the caller can stamp it into
 * Tap's charge metadata (request_id), hand it to the free week's
 * provisioning, and the provisioner can find its way back to this exact row.
 * The id is minted HERE with randomUUID rather than read back — the anon role
 * gets INSERT only, so a .select() would fail.
 *
 * The row never names status. Postgres column-level INSERT privilege rejects
 * any insert naming an ungranted column, and status is not in anon's grant —
 * the column's default fills in 'requested', and that default-filled row is
 * what the RLS WITH CHECK evaluates (0071: it must also name a plan).
 */
export async function recordCheckoutRequest(
  request: CheckoutRequest,
  locale: string,
  extras: RequestExtras = {}
): Promise<string | null> {
  const id = extras.id ?? crypto.randomUUID()
  const row = {
    id,
    requested_slug: request.subdomain,
    office_name: request.officeName,
    contact_name: request.contactName,
    email: request.email,
    phone: request.phone,
    // 0071: the plan the office chose, the cycle, and whether it asked for
    // the free week (the platform provisions that without a payment)
    plan: request.plan,
    plan_cycle: request.cycle,
    trial: request.trial,
    locale: locale === "ar" ? "ar" : "en",
    ...(extras.referral
      ? { referral_code: extras.referral.code, referral_source: extras.referral.source }
      : {}),
    ...(extras.paymentProvider ? { payment_provider: extras.paymentProvider } : {}),
    ...(extras.paymentOrderId ? { payment_order_id: extras.paymentOrderId } : {}),
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    console.warn("[checkout] Supabase env vars missing — request logged only:", row)
    return null
  }

  try {
    const supabase = createClient(url, key, { auth: { persistSession: false } })
    // No .select() — the anon role gets INSERT only, a read-back would fail.
    const { error } = await supabase.from("checkout_requests").insert(row)
    if (!error) return id
    console.error("[checkout] insert failed:", error.code, error.message, row)
  } catch (caught) {
    console.error("[checkout] insert threw:", caught, row)
  }
  return null
}
