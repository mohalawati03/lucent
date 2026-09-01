"use server"

import { revalidatePath } from "next/cache"

import { hasProductRole, requireProductRole } from "@/lib/auth"
import { isStepUpSatisfied } from "@/lib/auth/step-up"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The two toggles that need no crypto and therefore no definer RPC: enabling a
 * connection and choosing the default. The scout confirmed the owner UPDATE
 * policy plus the column grant on (display_name, is_enabled, is_default) already
 * admit exactly these writes from the owner's own session (0006), so RLS is the
 * real boundary — the requireProductRole/owner check here is defence in depth,
 * matching the organisation and numbering pages. Every credential write (connect,
 * rotate, remove, verify) goes through the core owner-only actions in
 * lib/payments/gateway/actions.ts instead; nothing here ever touches a secret.
 */

const ensureOwner = async (): Promise<{ ok: true } | { ok: false }> => {
  const user = await requireProductRole("property", "manager")
  if (!hasProductRole(user, "property", "owner")) return { ok: false }
  // §16: owner-only gateway state changes require a stepped-up session too.
  if (!(await isStepUpSatisfied())) return { ok: false }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }
  return { ok: true }
}

/** Enable or disable a connection. A gateway ships disabled and collects nothing
 *  until the owner turns it on here; disabling it hides the tenant pay-online
 *  surface again at once. */
export async function setGatewayEnabled(
  provider: string,
  enabled: boolean
): Promise<{ ok: boolean }> {
  if (!(await ensureOwner()).ok) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("payment_gateway_connections")
    .update({ is_enabled: enabled })
    .eq("provider", provider)
  if (error) {
    console.error("[gateway:enable]", error.message)
    return { ok: false }
  }
  revalidatePath("/settings/gateways")
  return { ok: true }
}

/**
 * Make one connection the org default. The partial unique index
 * (…_one_default_idx where is_default) allows only one, so clear every default
 * first, then set the chosen one — both writes under the owner's own session.
 */
export async function setGatewayDefault(
  provider: string
): Promise<{ ok: boolean }> {
  if (!(await ensureOwner()).ok) return { ok: false }

  const supabase = await createServerSupabase()

  const { error: clearErr } = await supabase
    .from("payment_gateway_connections")
    .update({ is_default: false })
    .eq("is_default", true)
  if (clearErr) {
    console.error("[gateway:default:clear]", clearErr.message)
    return { ok: false }
  }

  const { error } = await supabase
    .from("payment_gateway_connections")
    .update({ is_default: true })
    .eq("provider", provider)
  if (error) {
    console.error("[gateway:default:set]", error.message)
    return { ok: false }
  }
  revalidatePath("/settings/gateways")
  return { ok: true }
}
