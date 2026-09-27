import "server-only"

import { createAdminClient } from "@/lib/supabase/admin"

import { usdCentsToBaisa, type PayPalOrderState } from "./paypal"

/**
 * What a subscription payment actually netted Lucent (0047's
 * subscription_settlements) — the figure a referral commission is calculated
 * on. Recorded against the payment reference the invoice was marked paid
 * with, so a caller never needs the invoice id.
 *
 *   PayPal reports its fee per capture, in USD: the net is exact, converted
 *          at the peg.
 *   Tap    reports no per-charge fee: the net is an ESTIMATE from Lucent's
 *          Tap pricing — TAP_FEE_PERCENT (e.g. "2.5") and TAP_FEE_FIXED_BAISA
 *          (e.g. "100") — which the admin can correct on the commission before
 *          paying it. With neither set, the estimate is the gross.
 *
 * Never throws and never fails the payment that has already happened: a
 * database without 0047 answers "not there" and the call is a log line.
 */
export type Settlement = {
  provider: "tap" | "paypal"
  netBaisa: number
  estimate: boolean
  currency: string
  grossMinor: number | null
  netMinor: number | null
}

export const paypalSettlement = (order: PayPalOrderState): Settlement => ({
  provider: "paypal",
  netBaisa: usdCentsToBaisa(order.netCents ?? order.grossCents ?? 0),
  estimate: order.netCents === null,
  currency: "USD",
  grossMinor: order.grossCents,
  netMinor: order.netCents,
})

export const tapSettlement = (grossBaisa: number): Settlement => {
  const percent = Number(process.env.TAP_FEE_PERCENT ?? "0")
  const fixed = Number(process.env.TAP_FEE_FIXED_BAISA ?? "0")
  const fee =
    (Number.isFinite(percent) && percent > 0 ? Math.round((grossBaisa * percent) / 100) : 0) +
    (Number.isFinite(fixed) && fixed > 0 ? Math.round(fixed) : 0)
  return {
    provider: "tap",
    netBaisa: Math.max(0, grossBaisa - fee),
    estimate: true,
    currency: "OMR",
    grossMinor: grossBaisa,
    netMinor: Math.max(0, grossBaisa - fee),
  }
}

export const recordSettlement = async (reference: string, settlement: Settlement): Promise<void> => {
  try {
    const admin = createAdminClient()
    const { error } = await admin.rpc("record_subscription_settlement", {
      p_reference: reference,
      p_provider: settlement.provider,
      p_net_baisa: settlement.netBaisa,
      p_net_is_estimate: settlement.estimate,
      p_currency: settlement.currency,
      p_gross_minor: settlement.grossMinor,
      p_net_minor: settlement.netMinor,
    })
    if (error && error.code !== "42883" && error.code !== "PGRST202") {
      console.error("[billing:settlement]", reference, error.message)
    }
  } catch (caught) {
    console.error("[billing:settlement]", reference, caught)
  }
}
