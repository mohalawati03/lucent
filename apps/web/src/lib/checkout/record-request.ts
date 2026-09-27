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
 * Returns the row's id when the full-shaped insert lands, so the caller can
 * stamp it into Tap's charge metadata (request_id) and the provisioner can
 * find its way back to this exact row. The id is minted HERE with
 * randomUUID rather than read back — the anon role gets INSERT only, so a
 * .select() would fail — which is why migration 0041 re-issues the anon
 * grant to name the id column. Until that migration lands, the shaped
 * insert errors on the ungranted new columns; the retry below falls back
 * to the legacy row (exactly the seven columns 0038 granted anon) so a
 * stale schema still captures the lead, and returns null because the id
 * it minted never reached a row.
 *
 * NEITHER shape names status. Postgres column-level INSERT privilege
 * rejects any insert naming an ungranted column, and status is in neither
 * 0038's nor 0041's anon grant — the column's default fills in
 * 'requested', and that default-filled row is what the RLS WITH CHECK
 * evaluates.
 */
export async function recordCheckoutRequest(
  request: CheckoutRequest,
  locale: string,
  extras: RequestExtras = {}
): Promise<string | null> {
  const legacyRow = {
    office_name: request.officeName,
    contact_name: request.contactName,
    email: request.email,
    phone: request.phone,
    plan_cycle: request.plan,
    units: request.units,
    locale: locale === "ar" ? "ar" : "en",
  }
  const id = extras.id ?? crypto.randomUUID()
  const row = { id, requested_slug: request.subdomain, ...legacyRow }
  // 0047's four columns, only when there is something to put in them — a
  // plain request stays the 0041 shape and so keeps working on a database
  // that predates 0047.
  const extended = {
    ...row,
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
    if (Object.keys(extended).length > Object.keys(row).length) {
      const { error: extendedError } = await supabase.from("checkout_requests").insert(extended)
      if (!extendedError) return id
      // 42703/42501 before 0047: fall back to the 0041 shape below.
      console.warn("[checkout] 0047-shaped insert failed:", extendedError.code, extendedError.message)
    }
    const { error } = await supabase.from("checkout_requests").insert(row)
    if (!error) {
      return id
    }
    // e.g. 42703/42501 while 0041 hasn't landed — the new columns (or the
    // re-issued grant naming them) don't exist yet. Log, then retry once
    // with the legacy shape: exactly the seven columns 0038 granted anon.
    console.error("[checkout] insert failed:", error.code, error.message, row)
    const { error: legacyError } = await supabase
      .from("checkout_requests")
      .insert(legacyRow)
    if (legacyError) {
      console.error(
        "[checkout] legacy-shape insert failed too:",
        legacyError.code,
        legacyError.message,
        legacyRow
      )
    }
  } catch (caught) {
    console.error("[checkout] insert threw:", caught, row)
  }
  return null
}
