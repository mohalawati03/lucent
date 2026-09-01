"use server"

import { headers } from "next/headers"

import { requestOrigin } from "@/lib/env"
import { getOrgContext } from "@/lib/org"
import {
  createOnlineCheckout,
  loadEnabledConnection,
  NoEnabledGatewayError,
} from "@/lib/payments/gateway/checkout"
import type { Currency } from "@/lib/payments/gateway/types"
import { getPortalContext } from "@/lib/portal/tenant-context"
import { allowShareRequest, clientKeyFromHeaders } from "@/lib/share/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * Start an online (card) payment against one of the tenant's own unpaid charges
 * (§8.5). Lucent is never in the money path: the checkout settles to the org's
 * OWN merchant account, reached only through createOnlineCheckout, which requires
 * an enabled, decrypted connection or throws NoEnabledGatewayError (there is no
 * platform account to fall back to).
 *
 * Everything money-shaped is derived server-side under the tenant's own RLS,
 * never trusted from the client — exactly like the bank-transfer submission
 * (step 8):
 *   - the charge is looked up under rent_charges_tenant_portal_select, so a
 *     foreign or cross-org id simply does not resolve;
 *   - the amount is the charge's OUTSTANDING (baisa = the org currency's minor
 *     units), and the contract and org are read off the row, not the form.
 * The success/cancel URLs carry only a status flag and no enumerable id: the
 * unguessable reference token that identifies the payment travels to the provider
 * inside createOnlineCheckout, and the webhook — not this redirect — is what
 * credits the ledger. On return the tenant sees a status banner and their charge
 * list already reflects whatever the webhook has settled.
 */

export type StartCheckoutResult =
  | { ok: true; redirectUrl: string }
  | {
      ok: false
      message: "readOnly" | "noCharge" | "unavailable" | "rateLimited" | "server"
    }

type ChargeRow = {
  id: string
  contract_id: string
  org_id: string
  amount_baisa: number | string
  amount_paid_baisa: number | string
  status: string
}

const num = (v: number | string | null | undefined): number => {
  const n = Number(v ?? 0)
  return Number.isFinite(n) ? n : 0
}

export async function startOnlineCheckout(
  chargeId: string
): Promise<StartCheckoutResult> {
  const context = await getPortalContext()
  if (!context) return { ok: false, message: "server" }

  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  // §8.5.1: a payment endpoint is rate-limited per IP AND per org, mirroring the
  // webhook route's two-bucket brake (lib/share/rate-limit). The per-IP brake runs
  // before any DB work; the per-org brake runs once the charge resolves the org.
  const hdrs = await headers()
  const ip = clientKeyFromHeaders(hdrs)
  if (!allowShareRequest(`pay:ip:${ip}`)) {
    return { ok: false, message: "rateLimited" }
  }

  const id = String(chargeId ?? "").trim()
  if (!id) return { ok: false, message: "noCharge" }

  const supabase = await createServerSupabase()

  // The charge under the tenant's own RLS: not theirs ⇒ does not resolve, so no
  // foreign or cross-org id can be paid, and contract/org come off the row.
  const { data } = await supabase
    .from("rent_charges")
    .select("id, contract_id, org_id, amount_baisa, amount_paid_baisa, status")
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  const charge = data as ChargeRow | null
  if (!charge) return { ok: false, message: "noCharge" }

  const outstanding = Math.max(0, num(charge.amount_baisa) - num(charge.amount_paid_baisa))
  if (outstanding <= 0 || charge.status === "paid" || charge.status === "waived") {
    return { ok: false, message: "noCharge" }
  }

  // Per-org brake now that the charge has resolved the org it belongs to.
  if (!allowShareRequest(`pay:org:${charge.org_id}`)) {
    return { ok: false, message: "rateLimited" }
  }

  // credentials_encrypted is off every client grant, so the connection is read
  // (and later decrypted inside createOnlineCheckout) under the admin client. The
  // tenant has already been authorised against the charge above; this only turns
  // that authorised intent into a provider redirect.
  const admin = createAdminClient()
  const connection = await loadEnabledConnection(admin, charge.org_id)
  if (!connection) return { ok: false, message: "unavailable" }

  const origin = requestOrigin(hdrs)

  try {
    const result = await createOnlineCheckout(admin, {
      orgId: charge.org_id,
      contractId: charge.contract_id,
      amountMinorUnits: outstanding,
      currency: connection.currency as Currency,
      successUrl: `${origin}/portal/pay?checkout=success`,
      cancelUrl: `${origin}/portal/pay?checkout=cancelled`,
      customer: { name: context.tenant.nameEn },
    })
    return { ok: true, redirectUrl: result.redirectUrl }
  } catch (error) {
    if (error instanceof NoEnabledGatewayError) {
      return { ok: false, message: "unavailable" }
    }
    // The step-14 adapters ship as stubs, so createCheckoutSession may throw
    // "not implemented" until a real adapter lands — surface it as a soft failure,
    // never a crash, and never with any amount charged.
    console.error("[portal:pay-online]", (error as Error).message)
    return { ok: false, message: "server" }
  }
}
