"use server"

import { revalidatePath } from "next/cache"

import { hasProductRole, requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The owner's three subscription acts (§11): renew early, schedule a
 * cancellation, resume before it lands. Each one is a thin wrapper around an
 * owner-session RPC that re-checks the owner role and the org INSIDE the
 * function (guarded on app.current_org_id() + app.has_org_role('owner')), so
 * the checks here exist to give refusals names the office can read, exactly as
 * settings/actions.ts does — the database is the boundary.
 *
 * NO 2FA STEP-UP, deliberately: these RPCs guard themselves, and the branding
 * page's history (its note on the removed gate) taught what a step-up in front
 * of an owner surface costs. RLS and the in-function owner test remain.
 *
 * GRACEFUL PRE-MIGRATION DEGRADATION: the three RPCs arrive with 0041, and
 * this code ships first. A missing function comes back as Postgres 42883 or
 * PostgREST PGRST202; both map to the quiet "not available yet" outcome rather
 * than an error toast, because nothing is wrong — the founder simply has not
 * applied the migration.
 */

export type SubscriptionActionResult =
  | { ok: true }
  | { ok: false; error: "forbidden" | "readOnly" | "unavailable" | "server" }

/** The two spellings of "that function is not there yet". */
const rpcMissing = (error: { code?: string | null }): boolean =>
  error.code === "42883" || error.code === "PGRST202"

/**
 * The shared gate, saveNumbering's shape: membership first (so the redirect
 * target is sensible), then the owner test, then the writable-workspace test.
 * Returns the refusal to hand back, or null to proceed.
 */
const ownerGate = async (opts: { allowReadOnly?: boolean } = {}): Promise<SubscriptionActionResult | null> => {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "owner")) {
    return { ok: false, error: "forbidden" }
  }
  const org = await getOrgContext()
  // Paying is how a read-only office gets out (a free week that ran out, a
  // lapsed renewal), so the invoice door alone stays open while read-only. The
  // demo office stays shut either way: the RPC refuses to invoice it.
  if (org?.isReadOnly && !(opts.allowReadOnly && !org.isDemo)) return { ok: false, error: "readOnly" }
  return null
}

/**
 * Ask the billing engine for this period's renewal invoice ahead of the cron
 * (§11) — an owner who wants to settle early, or a past_due office reaching
 * for the invoice the email pointed at. Idempotent inside the RPC: asking
 * twice does not issue twice.
 */
export async function generateRenewalInvoice(): Promise<SubscriptionActionResult> {
  const refused = await ownerGate({ allowReadOnly: true })
  if (refused) return refused

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("owner_generate_renewal_invoice")

  if (error) {
    if (rpcMissing(error)) return { ok: false, error: "unavailable" }
    console.error("[settings:subscription:renew]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath("/settings/subscription")
  return { ok: true }
}

/**
 * Schedule the subscription to end at the current period's close (§11). Not a
 * deletion and not immediate: access continues to the period end, the data is
 * retained 90 days after, and resumeSubscription below undoes it any time
 * before then — all of which the dialog says before this is called. The
 * optional reason is for the founder's ears, never required.
 */
export async function requestCancellation(
  reason: string | null
): Promise<SubscriptionActionResult> {
  const refused = await ownerGate()
  if (refused) return refused

  const trimmed = (reason ?? "").trim()
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("request_subscription_cancellation", {
    p_reason: trimmed === "" ? null : trimmed.slice(0, 1000),
  })

  if (error) {
    if (rpcMissing(error)) return { ok: false, error: "unavailable" }
    console.error("[settings:subscription:cancel]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath("/settings/subscription")
  return { ok: true }
}

/** Undo a scheduled cancellation before the period ends — nothing was lost. */
export async function resumeSubscription(): Promise<SubscriptionActionResult> {
  const refused = await ownerGate()
  if (refused) return refused

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("resume_subscription")

  if (error) {
    if (rpcMissing(error)) return { ok: false, error: "unavailable" }
    console.error("[settings:subscription:resume]", error.message)
    return { ok: false, error: "server" }
  }

  revalidatePath("/settings/subscription")
  return { ok: true }
}
