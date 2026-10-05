"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import { getPlatformAdmin, platformTwoFactorSatisfied } from "@/lib/admin"
import {
  provisionCheckoutRequest,
  type ProvisionFailureCode,
} from "@/lib/billing/provisioning"
import { isPlan, type BillingCycle } from "@/lib/billing/pricing"
import { publicEnv } from "@/lib/env"
import { forgetOrg } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

import type { ProductKey, SubscriptionStatus } from "./data"

/**
 * The write layer for the admin surface (§11, §16). Every mutation is a call to
 * a backbone definer RPC (0026, hardened in 0029) over the Data API as the
 * signed-in admin: the RPC re-asserts `app.is_platform_admin()` AND
 * `app.session_is_aal2()`, refuses a blank reason, and writes the audit row
 * itself, so the DATABASE is the real lock and nothing here re-implements
 * authority or the trail.
 *
 * Each action still re-checks aal2 up front, so the app layer matches the DB
 * layer: a direct server-action call from an authenticated aal1 admin is turned
 * away here with a `twoFactor` code before the RPC is ever reached, rather than
 * relying only on the rendered layout gate (which a direct action call skips).
 * Defence in depth — the DB guard is what makes the bypass impossible, this is
 * what makes the failure legible.
 */

export type ActionResult = { ok: boolean; error?: string }

const requireReason = (reason: string): string | null => {
  const trimmed = reason.trim()
  return trimmed === "" ? null : trimmed
}

/** The authority gate every mutating action shares: aal2 or refuse. */
const requireStepUp = async (): Promise<ActionResult | null> => {
  if (!(await platformTwoFactorSatisfied())) return { ok: false, error: "twoFactor" }
  return null
}

const revalidateOrg = (orgId: string) => {
  revalidatePath("/admin/organizations")
  revalidatePath(`/admin/organizations/${orgId}`)
  revalidatePath("/admin")
}

/** Suspend → drop to read_only (data stays visible, nothing editable). */
export async function suspendOrganization(
  orgId: string,
  reason: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const r = requireReason(reason)
  if (!r) return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_suspend_organization", {
    p_org_id: orgId,
    p_reason: r,
  })
  if (error) return { ok: false, error: error.message }

  revalidateOrg(orgId)
  return { ok: true }
}

/** Reactivate → back to active. */
export async function reactivateOrganization(
  orgId: string,
  reason: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const r = requireReason(reason)
  if (!r) return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_reactivate_organization", {
    p_org_id: orgId,
    p_reason: r,
  })
  if (error) return { ok: false, error: error.message }

  revalidateOrg(orgId)
  return { ok: true }
}

/** The one-click product enable/disable — writes org_products.status. */
export async function setProductStatus(
  orgId: string,
  product: ProductKey,
  status: SubscriptionStatus,
  reason: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const r = requireReason(reason)
  if (!r) return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_set_product_status", {
    p_org_id: orgId,
    p_product: product,
    p_status: status,
    p_reason: r,
  })
  if (error) return { ok: false, error: error.message }

  revalidateOrg(orgId)
  return { ok: true }
}

/**
 * Create an organisation and land on its detail page. The slug is validated by
 * the organisations CHECK constraint, so a bad or duplicate slug comes back as
 * the RPC's error rather than being guessed at here.
 */
export async function createOrganization(
  formData: FormData
): Promise<ActionResult> {
  const nameEn = String(formData.get("nameEn") ?? "").trim()
  const nameAr = String(formData.get("nameAr") ?? "").trim()
  const slug = String(formData.get("slug") ?? "")
    .trim()
    .toLowerCase()
  const language = String(formData.get("language") ?? "en") === "ar" ? "ar" : "en"

  const blocked = await requireStepUp()
  if (blocked) return blocked

  if (!nameEn || !nameAr || !slug) return { ok: false, error: "fields" }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("admin_create_organization", {
    p_name_en: nameEn,
    p_name_ar: nameAr,
    p_slug: slug,
    p_default_language: language,
  })
  if (error) return { ok: false, error: error.message }

  revalidatePath("/admin/organizations")
  revalidatePath("/admin")
  const id = typeof data === "string" ? data : null
  redirect(id ? `/admin/organizations/${id}` : "/admin/organizations")
}

/**
 * Start a time-boxed, audited impersonation of one of the organisation's users
 * and hand the admin's browser off to that organisation's own host, where the
 * workspace resolves the live session, stands the admin in for the target user
 * and wears the impersonation banner. The reason and the owner notification are
 * the RPC's doing (0026); this only routes.
 *
 * The cross-host redirect is what makes the act-as real: the impersonation is
 * only honoured on a request whose resolved host IS the target org, so the
 * admin has to leave admin.* for {slug}.*. (The auth cookie must be readable on
 * the sibling subdomain for this to complete — a proxy/cookie-domain concern the
 * backbone owns.)
 */
export async function startImpersonation(
  orgId: string,
  slug: string,
  reason: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const r = requireReason(reason)
  if (!r) return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("start_impersonation", {
    p_reason: r,
    p_target_org_id: orgId,
  })
  if (error) return { ok: false, error: error.message }

  const requestHeaders = await headers()
  const host = requestHeaders.get("host") ?? ""
  const proto =
    requestHeaders.get("x-forwarded-proto")?.split(",")[0].trim() ??
    publicEnv().protocol

  // admin.<root>[:port] → <slug>.<root>[:port]. The reserved admin label is the
  // only first segment on this host, so swapping it lands on the target org.
  const targetHost = host.replace(/^admin\./, `${slug}.`)
  redirect(`${proto}://${targetHost}/`)
}

// ── the checkout-request lifecycle (0041) ────────────────────────────────────

/** The two spellings of "that function is not there yet" (pre-0041). */
const rpcMissing = (error: { code?: string | null }): boolean =>
  error.code === "42883" || error.code === "PGRST202"

/**
 * The gate for the two actions below that leave the session client:
 * provisioning runs under the SERVICE client (the webhook path shares the
 * module and has no session), so unlike the RPC-backed actions above, the
 * database cannot re-assert who is asking — this check IS the lock, not just
 * the legible half of one. Admin roster AND aal2, the same bar the layout
 * gate holds.
 */
const requireAdminStepUp = async (): Promise<ActionResult | null> => {
  if (!(await getPlatformAdmin())) return { ok: false, error: "forbidden" }
  if (!(await platformTwoFactorSatisfied())) return { ok: false, error: "twoFactor" }
  return null
}

export type SlugAvailability =
  | { state: "available" }
  | { state: "format" | "reserved" | "taken" }
  | { state: "unknown" }

/**
 * The Provision dialog's live availability hint, through the same
 * public.subdomain_is_available() the checkout form and the provisioning RPC
 * use — one list of reserved names, one arbiter. Session client (the function
 * is anon-executable by design); pre-0041 the RPC is not there and the hint
 * quietly says nothing rather than blocking the dialog.
 */
export async function checkSubdomainAvailability(
  slug: string
): Promise<SlugAvailability> {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("subdomain_is_available", {
    p_slug: slug.trim().toLowerCase(),
  })
  if (error || !data) return { state: "unknown" }

  const result = data as { available?: boolean; reason?: string | null }
  if (result.available === true) return { state: "available" }
  return result.reason === "format" || result.reason === "reserved" || result.reason === "taken"
    ? { state: result.reason }
    : { state: "unknown" }
}

export type ProvisionRequestResult =
  | { ok: true; orgId: string; slug: string; emailed: boolean; already: boolean }
  | {
      ok: false
      error:
        | "forbidden"
        | "twoFactor"
        | "fields"
        | "slugTaken"
        | "slugInvalid"
        | "notRequested"
        | "trialUsed"
        | "unavailable"
        | "server"
    }

const PROVISION_ERROR: Record<
  ProvisionFailureCode,
  Extract<ProvisionRequestResult, { ok: false }>["error"]
> = {
  notFound: "server",
  notRequested: "notRequested",
  slugInvalid: "slugInvalid",
  slugTaken: "slugTaken",
  ownerEmailMissing: "fields",
  trialUsed: "trialUsed",
  unavailable: "unavailable",
  server: "server",
}

/**
 * The admin's manual door onto the same provisioning path the payment webhook
 * uses. auto: false — the admin chose this slug in the dialog, so a taken one
 * comes back as the named 'slugTaken' refusal instead of being suffixed
 * around. Everything commercial happens inside provision_subscription (0041),
 * atomic and idempotent; the invitation email and founder heads-up ride along
 * in lib/billing/provisioning.
 */
export async function provisionRequest(
  formData: FormData
): Promise<ProvisionRequestResult> {
  const blocked = await requireAdminStepUp()
  if (blocked) return { ok: false, error: blocked.error === "twoFactor" ? "twoFactor" : "forbidden" }

  const requestId = String(formData.get("requestId") ?? "").trim()
  const slug = String(formData.get("slug") ?? "").trim().toLowerCase()
  const officeName = String(formData.get("officeName") ?? "").trim()
  const ownerEmail = String(formData.get("ownerEmail") ?? "").trim()
  const plan = String(formData.get("plan") ?? "")
  const cycle: BillingCycle =
    String(formData.get("cycle") ?? "monthly") === "annual" ? "annual" : "monthly"
  // 0071: the free week, no money moved — or a paid start (a bank transfer)
  const trial = String(formData.get("trial") ?? "") === "on"

  if (!requestId || !slug || !officeName || !ownerEmail || !isPlan(plan)) {
    return { ok: false, error: "fields" }
  }

  const outcome = await provisionCheckoutRequest({
    requestId,
    slugOverride: slug,
    auto: false,
    plan,
    cycle,
    trial,
    ownerEmail,
    officeName,
  })

  if (!outcome.ok) return { ok: false, error: PROVISION_ERROR[outcome.code] }

  revalidatePath("/admin/subscribers")
  revalidatePath("/admin/organizations")
  revalidatePath("/admin")

  return outcome.already
    ? { ok: true, orgId: outcome.orgId, slug: "", emailed: false, already: true }
    : {
        ok: true,
        orgId: outcome.orgId,
        slug: outcome.slug,
        emailed: outcome.emailed,
        already: false,
      }
}

/**
 * Close a request that came to nothing. The RPC (0041) re-asserts platform
 * admin AND aal2 in the database and runs under the SESSION client, so the
 * pre-check here is the legible half of a lock the database holds either way.
 * Idempotent in SQL: dismissing twice is a no-op, dismissing a provisioned
 * request is refused.
 */
export async function dismissCheckoutRequest(
  requestId: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_dismiss_checkout_request", {
    p_request_id: requestId,
  })
  if (error) {
    if (rpcMissing(error)) return { ok: false, error: "unavailable" }
    return { ok: false, error: error.message }
  }

  revalidatePath("/admin/subscribers")
  return { ok: true }
}

/**
 * Record that Lucent received an invoice's money outside the gateway — a bank
 * transfer, usually. public.mark_subscription_invoice_paid (0041) runs under
 * the SESSION client (its guard admits platform admins as authenticated),
 * marks the invoice, and rolls a renewal period forward when the invoice is
 * the queued renewal. The reference is optional — the transfer's slip number
 * when there is one.
 */
export async function markInvoicePaid(
  orgId: string,
  invoiceId: string,
  reference: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const trimmed = reference.trim()
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("mark_subscription_invoice_paid", {
    p_invoice_id: invoiceId,
    p_reference: trimmed === "" ? null : trimmed.slice(0, 200),
  })
  if (error) {
    if (rpcMissing(error)) return { ok: false, error: "unavailable" }
    return { ok: false, error: error.message }
  }

  revalidateOrg(orgId)
  return { ok: true }
}

/** "29.000" or "390" → baisa; null for an empty field; NaN for anything else. */
const omrToBaisa = (raw: string): number | null => {
  const value = raw.trim()
  if (value === "") return null
  if (!/^\d+(\.\d{1,3})?$/.test(value)) return Number.NaN
  const [whole, fraction = ""] = value.split(".")
  const baisa = Number(whole) * 1000 + Number(fraction.padEnd(3, "0"))
  return Number.isSafeInteger(baisa) ? baisa : Number.NaN
}

/**
 * The office's plan and cycle (0071), and whether Lucent arranged both sides
 * for it. The module it sees switches at once; the price moves with the next
 * invoice — nothing mid-period. A change of cycle ends any negotiated or old
 * per-unit price. public.admin_set_plan checks every one of these again.
 */
export async function setPlan(
  orgId: string,
  plan: string,
  cycle: string,
  bothModules: boolean,
  reason: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  if (!isPlan(plan)) return { ok: false, error: "plan" }
  if (cycle !== "monthly" && cycle !== "annual") return { ok: false, error: "cycle" }
  const why = reason.trim()
  if (why === "") return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_set_plan", {
    p_org_id: orgId,
    p_plan: plan,
    p_cycle: cycle,
    p_both_modules: bothModules,
    p_reason: why,
  })
  if (error) return { ok: false, error: error.message }

  // the office's rail follows its plan: its cached context must go too
  forgetOrg(orgId)
  revalidateOrg(orgId)
  revalidatePath("/admin/subscribers")
  return { ok: true }
}

/**
 * A negotiated price for one period of the office's cycle (§3.4), or none: an
 * empty price returns the office to its plan's list price. Never without the
 * reason. (The internal floor for reference clients is the dialog's warning,
 * never a rule a client sees.)
 */
export async function setCustomPrice(
  orgId: string,
  priceOmr: string,
  reason: string
): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const priceBaisa = omrToBaisa(priceOmr)
  if (Number.isNaN(priceBaisa)) return { ok: false, error: "price" }
  const why = reason.trim()
  if (priceBaisa !== null && why === "") return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_set_custom_price", {
    p_org_id: orgId,
    p_price_baisa: priceBaisa,
    p_reason: priceBaisa === null ? null : why,
  })
  if (error) return { ok: false, error: error.message }

  revalidateOrg(orgId)
  revalidatePath("/admin/subscribers")
  return { ok: true }
}

/** More days for a free week — and a run-out one back to life (0071). */
export async function extendTrial(orgId: string, days: number, reason: string): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  if (!Number.isInteger(days) || days < 1 || days > 60) return { ok: false, error: "days" }
  const why = reason.trim()
  if (why === "") return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_extend_trial", {
    p_org_id: orgId,
    p_days: days,
    p_reason: why,
  })
  if (error) return { ok: false, error: /has a subscription/.test(error.message) ? "paid" : error.message }

  forgetOrg(orgId)
  revalidateOrg(orgId)
  revalidatePath("/admin/subscribers")
  return { ok: true }
}

/**
 * A yearly subscription refunded inside its first 30 days (0072): it ends now
 * — a refund and continued access exchange for each other (the refund
 * policy) — the refund is recorded as due, and any referral payout on the
 * office is cancelled. The money goes back through the payment provider or
 * by bank transfer, by hand. public.admin_cancel_with_refund checks it all again.
 */
export async function cancelWithRefund(orgId: string, reason: string): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked
  const why = requireReason(reason)
  if (!why) return { ok: false, error: "reason" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_cancel_with_refund", { p_org_id: orgId, p_reason: why })
  if (error) return { ok: false, error: error.hint === "outside_refund_window" ? "window" : error.message }

  // the office's context carries its status: it is read-only from now
  forgetOrg(orgId)
  revalidateOrg(orgId)
  revalidatePath("/admin/subscribers")
  revalidatePath("/admin/affiliates")
  return { ok: true }
}

/** The founder's decision call with a trial office (§3), or none. */
export async function setDecisionCall(orgId: string, day: string): Promise<ActionResult> {
  const blocked = await requireStepUp()
  if (blocked) return blocked

  const value = day.trim()
  if (value !== "" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, error: "date" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("admin_set_decision_call", {
    p_org_id: orgId,
    p_on: value === "" ? null : value,
  })
  if (error) return { ok: false, error: error.message }

  revalidateOrg(orgId)
  revalidatePath("/admin/subscribers")
  return { ok: true }
}
