import { notFound, redirect } from "next/navigation"
import { cache } from "react"

import { getRequestPath } from "@/lib/org"
import { safeReturnPath } from "@/lib/preferences"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The server-side gate for Lucent's own level-1 admin surface (spec §11, §4).
 *
 * Two things it deliberately does NOT do: it never touches the service-role key
 * (that key never reaches anything a browser can reach), and it never widens a
 * customer policy. Authority is read the same way every other surface reads it —
 * through the caller's own session and the RLS on public.platform_admins — so a
 * page that forgot this guard still cannot cross an org line, because the
 * database will not let the admin's token do so without a support/impersonation
 * row. This is defence in depth on top of RLS, not a replacement for it.
 */

export type PlatformAdmin = { userId: string; email: string }

/**
 * The signed-in platform admin, or null. Reads public.platform_admins under the
 * caller's own session: the self-select policy (0026) returns exactly the
 * caller's own row, so this can never answer about anyone else. The `app`
 * schema's is_platform_admin() is off the Data API by design, so the check runs
 * against the public table instead.
 */
const readAdminSession = cache(async (): Promise<{ signedIn: boolean; admin: PlatformAdmin | null }> => {
  const supabase = await createServerSupabase()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { signedIn: false, admin: null }

  const { data } = await supabase
    .from("platform_admins")
    .select("user_id, is_active")
    .eq("user_id", user.id)
    .maybeSingle()

  if (!data || data.is_active !== true) return { signedIn: true, admin: null }
  return { signedIn: true, admin: { userId: user.id, email: user.email ?? "" } }
})

export const getPlatformAdmin = async (): Promise<PlatformAdmin | null> => (await readAdminSession()).admin

/**
 * Whether the caller has cleared 2FA this session. Spec line 898/906 requires a
 * platform admin to hold 2FA before the surface opens, so the ENFORCEMENT is
 * real: aal2 or nothing. What is STUBBED is the enrolment flow — the screen that
 * walks an admin through adding a TOTP factor — which is a later step; until it
 * lands, an admin without an aal2 session is blocked here rather than waved
 * through. Supabase reports the assurance level from the verified session, which
 * the browser cannot forge.
 */
export const platformTwoFactorSatisfied = cache(async (): Promise<boolean> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (error || !data) return false
  return data.currentLevel === "aal2"
})

export type AdminGate =
  | { ok: true; admin: PlatformAdmin }
  | { ok: false; reason: "two_factor_required" }

/**
 * The gate every admin route calls. A SIGNED-IN non-admin is given a plain 404
 * — the surface does not announce itself to people who may not use it. A
 * visitor with no session at all is sent to the host's own sign-in page and
 * brought back afterwards: that page is already public on this host, so the
 * redirect reveals nothing, and the founder opening the field map from a
 * phone's home screen meets the door instead of "page not found". An admin
 * who has not cleared 2FA is refused with a reason the layout renders as a
 * block, not a silent pass.
 */
export const requirePlatformAdmin = async (): Promise<AdminGate> => {
  const { signedIn, admin } = await readAdminSession()
  if (!signedIn) {
    const back = safeReturnPath(await getRequestPath(), "/")
    redirect(back === "/" ? "/login" : `/login?next=${encodeURIComponent(back)}`)
  }
  if (!admin) notFound()

  if (!(await platformTwoFactorSatisfied())) {
    return { ok: false, reason: "two_factor_required" }
  }
  return { ok: true, admin }
}

export type ImpersonationContext = {
  sessionId: string
  targetOrgId: string
  targetUserId: string | null
  reason: string
  expiresAt: string
}

/**
 * The caller's own active, non-expired impersonation, or null. Reads
 * public.impersonation_sessions under the caller's session; the self-select
 * policy (0026) admits only rows where admin_user_id = auth.uid() AND the caller
 * is still a platform admin, so a revoked admin sees nothing and no token can
 * read another admin's session. This is what the banner and the act-as context
 * are built from.
 */
export const getActiveImpersonation = cache(async (): Promise<ImpersonationContext | null> => {
  const supabase = await createServerSupabase()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from("impersonation_sessions")
    .select("id, target_org_id, target_user_id, reason, expires_at")
    .is("ended_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  if (!data) return null
  return {
    sessionId: data.id,
    targetOrgId: data.target_org_id,
    targetUserId: data.target_user_id,
    reason: data.reason,
    expiresAt: data.expires_at,
  }
})
