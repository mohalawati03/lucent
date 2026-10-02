"use server"

import { createHash } from "node:crypto"
import type { EmailOtpType } from "@supabase/supabase-js"
import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { z } from "zod"

import { getOrgContext } from "@/lib/org"
import { createAdminClient } from "@/lib/supabase/admin"
import { createServerSupabase } from "@/lib/supabase/server"

export type AcceptErrorCode =
  | "invalidInput"
  | "invalid"
  | "accountExists"
  | "rateLimited"
  | "server"

export type AcceptState =
  | { status: "idle" }
  | { status: "error"; code: AcceptErrorCode }

const schema = z.object({
  token: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(160),
  // §15: staff sign in with a password. A floor, not a policy — the real policy
  // lives with the auth provider; this only refuses the obviously too short.
  password: z.string().min(8).max(200),
})

/** sha256 hex of the raw token — the only form the database ever stored. */
const hashToken = (token: string): string =>
  createHash("sha256").update(token, "utf8").digest("hex")

// Best-effort per-instance rate limit on acceptance, mirroring the login form.
const WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS = 10
const MAX_KEYS = 500
const attempts = new Map<string, number[]>()

const isRateLimited = (key: string): boolean => {
  const now = Date.now()
  const recent = (attempts.get(key) ?? []).filter((at) => now - at < WINDOW_MS)
  if (recent.length >= MAX_ATTEMPTS) {
    attempts.set(key, recent)
    return true
  }
  if (!attempts.has(key) && attempts.size >= MAX_KEYS) attempts.clear()
  recent.push(now)
  attempts.set(key, recent)
  return false
}

type InvitationRow = {
  email: string
  role: string
  product: string | null
  org_id: string
  invited_by: string | null
  accepted_at: string | null
  revoked_at: string | null
  expires_at: string
}

/**
 * Redeem a team invitation (§8.12, §15). Runs entirely server-side under the
 * service role, because public.accept_invitation is service_role only by design
 * and is the one writer of public.users. The steps, in order:
 *
 *   1. resolve the invitation by the token's sha256 (the raw token is never
 *      stored), and prove it is open, unexpired, an OFFICE role, and belongs to
 *      THIS workspace host — not another office's link opened on this domain.
 *   2. create the auth identity with the chosen password, its email fixed to the
 *      invited address (accept_invitation binds redemption to that address).
 *   3. accept_invitation(token_hash, new_user_id, name) — row-locks the
 *      invitation, matches the email, and writes the users row.
 *   4. grant the property role the invitation named. accept_invitation creates
 *      none by design; the grant is an explicit, audited step here, attributed
 *      to the inviter (granted_by = invited_by). Under service_role the
 *      attribution trigger stands aside, so that attribution holds.
 *   5. sign the new colleague in and land them in the workspace.
 *
 * Every refusal the database can raise — a spent, revoked or expired token, a
 * mismatched email, a read-only organisation — surfaces as a plain outcome.
 */
export async function acceptInvitation(
  _prev: AcceptState,
  formData: FormData
): Promise<AcceptState> {
  const requestHeaders = await headers()
  const ip = (requestHeaders.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()

  const parsed = schema.safeParse({
    token: formData.get("token"),
    name: formData.get("name"),
    password: formData.get("password"),
  })
  if (!parsed.success) return { status: "error", code: "invalidInput" }
  const { token, name, password } = parsed.data

  if (isRateLimited(`invite:${ip}`)) return { status: "error", code: "rateLimited" }

  const org = await getOrgContext()
  if (!org) return { status: "error", code: "server" }

  const tokenHash = hashToken(token)
  const admin = createAdminClient()

  const { data: invRow } = await admin
    .from("invitations")
    .select("email, role, product, org_id, invited_by, accepted_at, revoked_at, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  const inv = invRow as InvitationRow | null

  // One generic answer for every "cannot be redeemed" case: a live token in the
  // wrong workspace, a spent one, or one that never existed all look the same to
  // someone probing, and none of them names another office's invitation.
  // 'owner' joined the office roles with 0041: provisioning mints that
  // invitation into an organisation where nobody exists yet, and this same
  // name-and-password form is how the owner takes their seat.
  const unusable =
    !inv ||
    inv.org_id !== org.id ||
    inv.accepted_at !== null ||
    inv.revoked_at !== null ||
    new Date(inv.expires_at).getTime() <= Date.now() ||
    (inv.role !== "staff" && inv.role !== "manager" && inv.role !== "owner")
  if (unusable || !inv) return { status: "error", code: "invalid" }

  // The identity, with its email fixed to the invited address. If one already
  // exists for that address, this is not the new-hire path: send them to sign in
  // rather than silently attaching to an account we did not just create.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: inv.email,
    password,
    email_confirm: true,
  })
  if (createErr || !created?.user) {
    const message = createErr?.message?.toLowerCase() ?? ""
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return { status: "error", code: "accountExists" }
    }
    console.error("[invite:createUser]", createErr?.message)
    return { status: "error", code: "server" }
  }
  const userId = created.user.id

  const { error: acceptErr } = await admin.rpc("accept_invitation", {
    p_token_hash: tokenHash,
    p_user_id: userId,
    p_name: name,
  })
  if (acceptErr) {
    // Undo the identity we just minted so a failed redemption leaves nothing
    // behind and the token stays usable.
    await admin.auth.admin.deleteUser(userId).catch(() => {})
    console.error("[invite:accept]", acceptErr.message)
    return { status: "error", code: "invalid" }
  }

  // The role the invitation named. For staff and manager, accept_invitation
  // deliberately creates none and this is the explicit grant, attributed to the
  // inviter; a failure here is not fatal to sign-in (the colleague can be given
  // a role on the team screen), so it is logged rather than rolled back. An
  // OWNER's ('property', 'owner') row is written by accept_invitation ITSELF
  // (0041) — in a freshly provisioned organisation there is nobody to grant it
  // — so repeating it here would only raise a duplicate.
  if (inv.role === "staff" || inv.role === "manager") {
    const { error: roleErr } = await admin.from("user_product_roles").insert({
      org_id: inv.org_id,
      user_id: userId,
      product: inv.product ?? "property",
      role: inv.role,
      granted_by: inv.invited_by,
    })
    if (roleErr) console.error("[invite:grantRole]", roleErr.message)
  }

  // Establish the session in this browser with the password they just set.
  const supabase = await createServerSupabase()
  const { error: signInErr } = await supabase.auth.signInWithPassword({
    email: inv.email,
    password,
  })
  if (signInErr) {
    // The account exists and the invite is redeemed; they can simply sign in.
    redirect("/login?next=%2F")
  }

  redirect("/")
}

const tenantSchema = z.object({ token: z.string().min(1).max(200) })

/**
 * Redeem a TENANT portal invitation (§10, §15). A tenant is passwordless: §15
 * puts portal users on magic links, not passwords, so this path differs from the
 * office one above in three ways —
 *
 *   1. the invitation must be a `tenant_portal` one for THIS host's org;
 *   2. the auth identity is created with NO password (email_confirm only), so it
 *      can only ever be entered by a magic link;
 *   3. sign-in is established WITHOUT sending an email (email dispatch is step
 *      12): admin.generateLink mints a one-time magic token server-side and
 *      verifyOtp consumes it into a session cookie in the same request. The
 *      invitation link the office shared is itself the one bearer credential;
 *      redeeming it should not demand a second email the system cannot yet send.
 *
 * accept_invitation binds tenants.portal_user_id to the new identity, matches the
 * invited email, refuses a spent, revoked or expired token, and refuses to evict
 * a live portal identity — all already enforced in 0006; this surfaces the
 * outcomes. On success the tenant lands in their portal.
 */
export async function acceptTenantInvitation(
  _prev: AcceptState,
  formData: FormData
): Promise<AcceptState> {
  const requestHeaders = await headers()
  const ip = (requestHeaders.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()

  const parsed = tenantSchema.safeParse({ token: formData.get("token") })
  if (!parsed.success) return { status: "error", code: "invalidInput" }
  const { token } = parsed.data

  if (isRateLimited(`invite:${ip}`)) return { status: "error", code: "rateLimited" }

  const org = await getOrgContext()
  if (!org) return { status: "error", code: "server" }

  const tokenHash = hashToken(token)
  const admin = createAdminClient()

  const { data: invRow } = await admin
    .from("invitations")
    .select("email, role, product, org_id, invited_by, accepted_at, revoked_at, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  const inv = invRow as InvitationRow | null

  // One generic answer for every "cannot be redeemed" case, naming no other
  // office's invitation. A tenant path only redeems a tenant_portal token.
  const unusable =
    !inv ||
    inv.org_id !== org.id ||
    inv.accepted_at !== null ||
    inv.revoked_at !== null ||
    new Date(inv.expires_at).getTime() <= Date.now() ||
    inv.role !== "tenant_portal"
  if (unusable || !inv) return { status: "error", code: "invalid" }

  // The identity, passwordless, its email fixed to the invited address. If one
  // already exists for that address the tenant has likely already accepted, so
  // send them to sign in rather than attaching to an account we did not just mint.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: inv.email,
    email_confirm: true,
  })
  if (createErr || !created?.user) {
    const message = createErr?.message?.toLowerCase() ?? ""
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return { status: "error", code: "accountExists" }
    }
    console.error("[tenant-accept:createUser]", createErr?.message)
    return { status: "error", code: "server" }
  }
  const userId = created.user.id

  const { error: acceptErr } = await admin.rpc("accept_invitation", {
    p_token_hash: tokenHash,
    p_user_id: userId,
  })
  if (acceptErr) {
    // Undo the identity we just minted so a failed redemption leaves nothing
    // behind and the token stays usable.
    await admin.auth.admin.deleteUser(userId).catch(() => {})
    console.error("[tenant-accept:accept]", acceptErr.message)
    return { status: "error", code: "invalid" }
  }

  // Sign the tenant in without an email: mint a one-time magic token under the
  // service role and verify it into a session cookie here. The link the office
  // shared was the consent; this turns it into a session.
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: inv.email,
  })
  const hashedToken = linkData?.properties?.hashed_token
  if (linkErr || !hashedToken) {
    // The account exists and the invite is redeemed; fall back to the sign-in
    // page rather than leaving them stranded.
    console.error("[tenant-accept:generateLink]", linkErr?.message)
    redirect("/login?next=%2Fportal")
  }

  const supabase = await createServerSupabase()
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: hashedToken,
    type: (linkData?.properties?.verification_type as EmailOtpType) ?? "magiclink",
  })
  if (verifyErr) {
    console.error("[tenant-accept:verifyOtp]", verifyErr.message)
    redirect("/login?next=%2Fportal")
  }

  redirect("/portal")
}

const ownerSchema = z.object({ token: z.string().min(1).max(200) })

/**
 * Redeem an OWNER (landlord) portal invitation (§9, §15). A landlord is
 * passwordless: §15 puts portal users on magic links, not passwords, so this
 * path mirrors the tenant one above —
 *
 *   1. the invitation must be an `owner_portal` one for THIS host's org;
 *   2. the auth identity is created with NO password (email_confirm only), so it
 *      can only ever be entered by a magic link;
 *   3. sign-in is established WITHOUT sending an email (email dispatch is step
 *      12): admin.generateLink mints a one-time magic token server-side and
 *      verifyOtp consumes it into a session cookie in the same request. The
 *      invitation link the office shared is itself the one bearer credential.
 *
 * accept_invitation binds owners.portal_user_id to the new identity, matches the
 * invited email, refuses a spent, revoked or expired token, and refuses to evict
 * a live portal identity (the anti-seizure guard raises unique_violation; a live
 * seat must be revoked then re-invited) — all already enforced in 0006; this
 * surfaces the outcomes. On success the landlord lands in their portfolio.
 */
export async function acceptOwnerInvitation(
  _prev: AcceptState,
  formData: FormData
): Promise<AcceptState> {
  const requestHeaders = await headers()
  const ip = (requestHeaders.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()

  const parsed = ownerSchema.safeParse({ token: formData.get("token") })
  if (!parsed.success) return { status: "error", code: "invalidInput" }
  const { token } = parsed.data

  if (isRateLimited(`invite:${ip}`)) return { status: "error", code: "rateLimited" }

  const org = await getOrgContext()
  if (!org) return { status: "error", code: "server" }

  const tokenHash = hashToken(token)
  const admin = createAdminClient()

  const { data: invRow } = await admin
    .from("invitations")
    .select("email, role, product, org_id, invited_by, accepted_at, revoked_at, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  const inv = invRow as InvitationRow | null

  // One generic answer for every "cannot be redeemed" case, naming no other
  // office's invitation. An owner path only redeems an owner_portal token.
  const unusable =
    !inv ||
    inv.org_id !== org.id ||
    inv.accepted_at !== null ||
    inv.revoked_at !== null ||
    new Date(inv.expires_at).getTime() <= Date.now() ||
    inv.role !== "owner_portal"
  if (unusable || !inv) return { status: "error", code: "invalid" }

  // The identity, passwordless, its email fixed to the invited address. If one
  // already exists for that address the owner has likely already accepted, so
  // send them to sign in rather than attaching to an account we did not just mint.
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: inv.email,
    email_confirm: true,
  })
  if (createErr || !created?.user) {
    const message = createErr?.message?.toLowerCase() ?? ""
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return { status: "error", code: "accountExists" }
    }
    console.error("[owner-accept:createUser]", createErr?.message)
    return { status: "error", code: "server" }
  }
  const userId = created.user.id

  const { error: acceptErr } = await admin.rpc("accept_invitation", {
    p_token_hash: tokenHash,
    p_user_id: userId,
  })
  if (acceptErr) {
    // Undo the identity we just minted so a failed redemption leaves nothing
    // behind and the token stays usable.
    await admin.auth.admin.deleteUser(userId).catch(() => {})
    console.error("[owner-accept:accept]", acceptErr.message)
    return { status: "error", code: "invalid" }
  }

  // Sign the owner in without an email: mint a one-time magic token under the
  // service role and verify it into a session cookie here. The link the office
  // shared was the consent; this turns it into a session.
  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: inv.email,
  })
  const hashedToken = linkData?.properties?.hashed_token
  if (linkErr || !hashedToken) {
    console.error("[owner-accept:generateLink]", linkErr?.message)
    redirect("/login?next=%2Fowner")
  }

  const supabase = await createServerSupabase()
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: hashedToken,
    type: (linkData?.properties?.verification_type as EmailOtpType) ?? "magiclink",
  })
  if (verifyErr) {
    console.error("[owner-accept:verifyOtp]", verifyErr.message)
    redirect("/login?next=%2Fowner")
  }

  redirect("/owner")
}

const developerSchema = z.object({ token: z.string().min(1).max(200) })

/**
 * Redeem a DEVELOPER portal invitation (0062): the tenant path's shape, for a
 * 'developer_portal' token of THIS host's org. Passwordless; the identity is
 * created for the invited address alone; accept_invitation adds the login to
 * the developer the invitation names; the person lands on the grid.
 */
export async function acceptDeveloperInvitation(
  _prev: AcceptState,
  formData: FormData
): Promise<AcceptState> {
  const requestHeaders = await headers()
  const ip = (requestHeaders.get("x-forwarded-for") ?? "unknown").split(",")[0].trim()

  const parsed = developerSchema.safeParse({ token: formData.get("token") })
  if (!parsed.success) return { status: "error", code: "invalidInput" }
  const { token } = parsed.data

  if (isRateLimited(`invite:${ip}`)) return { status: "error", code: "rateLimited" }

  const org = await getOrgContext()
  if (!org) return { status: "error", code: "server" }

  const tokenHash = hashToken(token)
  const admin = createAdminClient()

  const { data: invRow } = await admin
    .from("invitations")
    .select("email, role, product, org_id, invited_by, accepted_at, revoked_at, expires_at")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  const inv = invRow as InvitationRow | null
  const unusable =
    !inv ||
    inv.org_id !== org.id ||
    inv.accepted_at !== null ||
    inv.revoked_at !== null ||
    new Date(inv.expires_at).getTime() <= Date.now() ||
    (inv.role as string) !== "developer_portal"
  if (unusable || !inv) return { status: "error", code: "invalid" }

  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email: inv.email,
    email_confirm: true,
  })
  if (createErr || !created?.user) {
    const message = createErr?.message?.toLowerCase() ?? ""
    if (message.includes("already") || message.includes("registered") || message.includes("exists")) {
      return { status: "error", code: "accountExists" }
    }
    console.error("[developer-accept:createUser]", createErr?.message)
    return { status: "error", code: "server" }
  }
  const userId = created.user.id

  const { error: acceptErr } = await admin.rpc("accept_invitation", {
    p_token_hash: tokenHash,
    p_user_id: userId,
  })
  if (acceptErr) {
    await admin.auth.admin.deleteUser(userId).catch(() => {})
    console.error("[developer-accept:accept]", acceptErr.message)
    return { status: "error", code: "invalid" }
  }

  const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: inv.email,
  })
  const hashedToken = linkData?.properties?.hashed_token
  if (linkErr || !hashedToken) {
    console.error("[developer-accept:generateLink]", linkErr?.message)
    redirect("/login?next=%2Fdeveloper")
  }

  const supabase = await createServerSupabase()
  const { error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: hashedToken,
    type: (linkData?.properties?.verification_type as EmailOtpType) ?? "magiclink",
  })
  if (verifyErr) {
    console.error("[developer-accept:verifyOtp]", verifyErr.message)
    redirect("/login?next=%2Fdeveloper")
  }

  redirect("/developer")
}
