"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"

import { platformTwoFactorSatisfied } from "@/lib/admin"
import { publicEnv } from "@/lib/env"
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
