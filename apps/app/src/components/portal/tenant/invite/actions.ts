"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The office-side tenant portal invitation (§8.12, §10, §15). A tenant is invited
 * to their portal from their detail page, mirroring the staff invite in
 * property/settings but for the tenant_portal role: it names the tenant as the
 * linked entity, so accept_invitation binds tenants.portal_user_id to whoever
 * redeems it, and it is addressed to the tenant's own email, because redemption
 * binds to that address and nothing else.
 *
 * Everything goes through public.create_invitation, which mints the token
 * server-side, stores only its sha256, and returns the raw token EXACTLY ONCE.
 * Who may invite is enforced by the function (app.can_reach_portal_invitation →
 * property manager) and by requireProductRole here; the org and the same-org
 * check on the linked tenant are taken inside the function, never the client
 * (§15). Email dispatch is step 12, so until then the raw link is returned to the
 * office to share by hand — the one moment the token exists in readable form.
 */

export type TenantInviteState =
  | { ok: true; link: string; email: string }
  | { ok: false; error: "noEmail" | "readOnly" | "gone" | "server" }

/** Build the shareable acceptance link for a freshly minted token. */
const inviteLink = async (token: string): Promise<string> =>
  `${requestOrigin(await headers())}/invite/${token}`

const revalidate = (tenantId: string) => {
  revalidatePath(`/tenants/${tenantId}`)
}

export async function inviteTenantToPortal(tenantId: string): Promise<TenantInviteState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, error: "readOnly" }

  const supabase = await createServerSupabase()

  // The invitation is redeemed by the tenant's email and by nothing else, so a
  // tenant with no email on file cannot be invited. Say so plainly rather than
  // let create_invitation refuse it with a raw check_violation.
  const { data: tenant } = await supabase
    .from("tenants")
    .select("email")
    .eq("id", tenantId)
    .is("deleted_at", null)
    .maybeSingle()

  const email = (tenant as { email: string | null } | null)?.email?.trim()
  if (!tenant) return { ok: false, error: "gone" }
  if (!email) return { ok: false, error: "noEmail" }

  const { data, error } = await supabase.rpc("create_invitation", {
    p_role: "tenant_portal",
    p_email: email,
    p_linked_entity_id: tenantId,
  })
  if (error || !data?.[0]?.token) {
    console.error("[tenant-invite:create]", error?.message)
    return { ok: false, error: "server" }
  }

  revalidate(tenantId)
  return { ok: true, link: await inviteLink(data[0].token as string), email }
}

/**
 * Resend a tenant portal invitation. A token is stored only as its sha256, so the
 * original can never be re-shown; resending REVOKES the old invitation and mints
 * a fresh one for the same tenant and email, which is also the only safe answer
 * to a token that may have leaked. Returns the new link to share.
 */
export async function resendTenantPortalInvite(
  invitationId: string
): Promise<TenantInviteState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, error: "readOnly" }

  const supabase = await createServerSupabase()

  const { data: existing } = await supabase
    .from("invitations")
    .select("email, role, linked_entity_id")
    .eq("id", invitationId)
    .maybeSingle()

  const inv = existing as
    | { email: string | null; role: string; linked_entity_id: string | null }
    | null
  if (!inv || inv.role !== "tenant_portal" || !inv.email || !inv.linked_entity_id) {
    return { ok: false, error: "gone" }
  }

  // Revoke the old token first: the new one supersedes it, and leaving the old
  // one live would mean two working links for one seat.
  const { error: revErr } = await supabase
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", invitationId)
  if (revErr) {
    console.error("[tenant-invite:resend:revoke]", revErr.message)
    return { ok: false, error: "server" }
  }

  const { data, error } = await supabase.rpc("create_invitation", {
    p_role: "tenant_portal",
    p_email: inv.email,
    p_linked_entity_id: inv.linked_entity_id,
  })
  if (error || !data?.[0]?.token) {
    console.error("[tenant-invite:resend:create]", error?.message)
    return { ok: false, error: "server" }
  }

  revalidate(inv.linked_entity_id)
  return { ok: true, link: await inviteLink(data[0].token as string), email: inv.email }
}

/**
 * Revoke a tenant portal invitation. Revocation is terminal by design
 * (invitations_manager_update refuses a spent or revoked row), which is what
 * makes it the right response to a leaked token.
 */
export async function revokeTenantPortalInvite(
  invitationId: string,
  tenantId: string
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", invitationId)
  if (error) {
    console.error("[tenant-invite:revoke]", error.message)
    return { ok: false }
  }
  revalidate(tenantId)
  return { ok: true }
}

/**
 * Remove a tenant's portal access (0066): the tenant can no longer sign in to
 * read their tenancy, and a unit whose tenancy has ended can then be archived
 * (an active portal login is one of the archive's hard blocks). Manager only;
 * the database checks again, and the tenants audit trail records it. A fresh
 * invitation restores access.
 */
export async function removeTenantPortalAccess(tenantId: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("revoke_tenant_portal", { p_tenant_id: tenantId })
  if (error) {
    console.error("[tenant-invite:remove-access]", error.message)
    return { ok: false }
  }
  revalidate(tenantId)
  return { ok: true }
}
