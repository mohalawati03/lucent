import "server-only"

import { createClient } from "@supabase/supabase-js"

import type { CheckoutRequest } from "@/lib/checkout/schema"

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
 */
export async function recordCheckoutRequest(
  request: CheckoutRequest,
  locale: string
): Promise<void> {
  const row = {
    office_name: request.officeName,
    contact_name: request.contactName,
    email: request.email,
    phone: request.phone,
    plan_cycle: request.plan,
    units: request.units,
    locale: locale === "ar" ? "ar" : "en",
    status: "requested",
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  if (!url || !key) {
    console.warn("[checkout] Supabase env vars missing — request logged only:", row)
    return
  }

  try {
    const supabase = createClient(url, key, { auth: { persistSession: false } })
    // No .select() — the anon role gets INSERT only, a read-back would fail.
    const { error } = await supabase.from("checkout_requests").insert(row)
    if (error) {
      // e.g. 42P01 while the migration hasn't landed — degrade gracefully.
      console.error("[checkout] insert failed:", error.code, error.message, row)
    }
  } catch (caught) {
    console.error("[checkout] insert threw:", caught, row)
  }
}
