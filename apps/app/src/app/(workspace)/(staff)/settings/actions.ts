"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

import {
  brandingSchema,
  inviteSchema,
  numberingSchema,
  orgProfileSchema,
  type BrandingFieldErrors,
  type BrandingState,
  type CurrencyState,
  type InviteState,
  type NumberingFieldErrors,
  type NumberingState,
  type OfficeRole,
  type OrgProfileFieldErrors,
  type OrgProfileState,
} from "@/components/settings/schema"
import { DEFAULT_CANVAS } from "@/components/theme/contrast"
import { hasProductRole, requireProductRole } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { sendInviteEmail, type InviteDelivery } from "@/lib/notifications/invite-email"
import { getOrgContext, stampOrgRevision } from "@/lib/org"
import { isCurrencyCode } from "@/lib/settings/currency"
import {
  MAX_LOGO_BYTES,
  ORG_LOGO_BUCKET,
  orgLogoKey,
  orgLogoWideKey,
  sniffLogoMime,
} from "@/lib/settings/logo"
import { forgetOrg } from "@/lib/supabase/org-lookup"
import { createServerSupabase } from "@/lib/supabase/server"

/** Empty text becomes NULL; a stored NULL reads cleaner than an empty string. */
const nullable = (value: string): string | null => {
  const trimmed = value.trim()
  return trimmed === "" ? null : trimmed
}

const fieldErrorsFrom = <K extends string>(
  issues: readonly { path: readonly PropertyKey[]; message: string }[]
): Partial<Record<K, string>> => {
  const out: Partial<Record<K, string>> = {}
  for (const issue of issues) {
    const first = issue.path[0]
    if (typeof first !== "string") continue
    const key = first as K
    if (!out[key]) out[key] = issue.message
  }
  return out
}

// ── organisation profile (owner only, §2) ────────────────────────────────────

/**
 * Edit the office's profile — names, registration numbers, contact details and
 * defaults. Owner only: the shared organisation row is the owner's surface
 * (§2), and RLS (organizations_owner_update) enforces it a second time. Only
 * the columns the 0006 client grant allows are written — slug, custom_domain
 * and every billing column are unreachable both here and at the database. The
 * logo and brand colours moved to their own Branding tab (saveBranding below).
 */
export async function saveOrganisation(
  _prev: OrgProfileState,
  formData: FormData
): Promise<OrgProfileState> {
  const user = await requireProductRole("property", "staff")
  // Owner is the real gate; requireProductRole above only proves membership so
  // the redirect target is sensible. A manager or staff who posts here is refused.
  if (!hasProductRole(user, "property", "owner")) {
    return { ok: false, formError: "forbidden" }
  }
  // No step-up here: the page gate went with it (see the note on the branding
  // page). Owner + RLS + writable-workspace remain, and organizations_owner_update
  // is still the real boundary. The gateway credential actions keep theirs.
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "readOnly" }

  const parsed = orgProfileSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom<keyof OrgProfileFieldErrors & string>(parsed.error.issues) }
  }
  const values = parsed.data

  const supabase = await createServerSupabase()

  const { error } = await supabase
    .from("organizations")
    .update({
      name_en: values.name_en,
      name_ar: nullable(values.name_ar),
      cr_number: nullable(values.cr_number),
      vat_number: nullable(values.vat_number),
      phone: nullable(values.phone),
      email: nullable(values.email),
      address: nullable(values.address),
      governorate: nullable(values.governorate),
      default_language: values.default_language,
      timezone: nullable(values.timezone),
    })
    .eq("id", user.orgId)
  if (error) {
    console.error("[settings:org]", error.message)
    return { ok: false, formError: "server" }
  }

  // The host→org cache holds this row for up to a minute and the sidebar reads
  // the office's name from it, so an office that renames itself would keep
  // seeing the old name on every page until the TTL expired. Both halves:
  // forgetOrg clears this runtime's copy, the stamp reaches the proxy's.
  forgetOrg(user.orgId)
  await stampOrgRevision()
  revalidatePath("/settings/organisation")
  revalidatePath("/", "layout")
  return { ok: true }
}

// ── ledger currency (owner only, while the books are still empty) ────────────

/**
 * Set the office's ledger currency.
 *
 * The honesty rule this implements, and the reason it is not just another field
 * on the form above: money is stored as an INTEGER of minor units against
 * organizations.currency + currency_exponent, and the integer carries no
 * currency of its own. Relabel the row after one payment exists and the same
 * 500000 that meant 500.000 OMR silently means 5,000.00 AED — on every screen,
 * on receipts already printed, on statements already sent. So the currency is
 * changeable exactly while the office has recorded NOTHING, and frozen after.
 *
 * Nothing here is the authority. public.set_org_currency() (migration 0033) is:
 * it re-reads the owner role and the org from the session, re-runs the
 * emptiness test inside the writing transaction, and derives the exponent from
 * the code by ISO 4217 rather than accepting one. This action's job is to give
 * the refusals names the office can read.
 */
export async function saveCurrency(
  _prev: CurrencyState,
  formData: FormData
): Promise<CurrencyState> {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "owner")) {
    return { ok: false, formError: "forbidden" }
  }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "readOnly" }

  const code = formData.get("currency")
  if (!isCurrencyCode(code)) return { ok: false, formError: "currencyInvalid" }

  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("set_org_currency", { p_currency: code })

  if (error) {
    // 23514 is the named refusal the function raises when the ledger is not
    // empty — the one case the office can actually act on, so it gets its own
    // sentence rather than "something went wrong".
    if (error.code === "23514" || /already has money recorded/i.test(error.message)) {
      return { ok: false, formError: "currencyLocked" }
    }
    console.error("[settings:currency]", error.message)
    return { ok: false, formError: "server" }
  }

  forgetOrg(user.orgId)
  await stampOrgRevision()
  revalidatePath("/settings/organisation")
  // Every money figure in the workspace is formatted against this code, so the
  // whole shell re-renders, not just this tab.
  revalidatePath("/", "layout")
  return { ok: true, currency: code }
}

// ── branding (owner only, §6) ────────────────────────────────────────────────

/**
 * Edit the office's logo and brand colours, from the dedicated Branding tab.
 * The same gates as saveOrganisation — owner and writable workspace — because it
 * writes the same organisations row; RLS (organizations_owner_update) enforces
 * the owner rule a second time. There is NO step-up here: the 2FA gate that once
 * stood in front of branding was removed with the page gate, because it walled
 * the founder off from the one screen they asked for three times, and it was
 * never the boundary — the owner test and RLS are.
 *
 * A colour change re-themes the workspace: the root layout injects
 * organizations.primary_color/accent_color as CSS custom properties on every
 * request, and every component reads the properties rather than a colour. The
 * repaint is immediate, not eventual — see the invalidation note at the end of
 * this function.
 */
export async function saveBranding(
  _prev: BrandingState,
  formData: FormData
): Promise<BrandingState> {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "owner")) {
    return { ok: false, formError: "forbidden" }
  }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "readOnly" }

  const parsed = brandingSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom<keyof BrandingFieldErrors & string>(parsed.error.issues) }
  }
  const values = parsed.data

  const supabase = await createServerSupabase()

  // Logo, before the row update so logo_url can be set in the same write. The
  // file is content-sniffed (not by extension) and size-capped (§15); the upload
  // runs under the owner's own session, so the org-logos storage RLS in 0017
  // admits it. SVG is refused by sniffLogoMime returning null.
  let logoUrl: string | null | undefined // undefined = leave as is
  const removeLogo = formData.get("remove_logo") === "1"
  const file = formData.get("logo")

  if (removeLogo) {
    logoUrl = null
    await supabase.storage.from(ORG_LOGO_BUCKET).remove([orgLogoKey(user.orgId)])
  } else if (file instanceof File && file.size > 0) {
    if (file.size > MAX_LOGO_BYTES) return { ok: false, formError: "logoTooLarge" }
    const bytes = Buffer.from(await file.arrayBuffer())
    const mime = sniffLogoMime(bytes)
    if (!mime) return { ok: false, formError: "logoType" }

    const key = orgLogoKey(user.orgId)
    const { error: upErr } = await supabase.storage
      .from(ORG_LOGO_BUCKET)
      .upload(key, bytes, { contentType: mime, upsert: true, cacheControl: "3600" })
    if (upErr) {
      console.error("[settings:logo]", upErr.message)
      return { ok: false, formError: "logoUpload" }
    }
    const { data: pub } = supabase.storage.from(ORG_LOGO_BUCKET).getPublicUrl(key)
    // Cache-bust so a replaced logo is not served stale from the CDN edge.
    logoUrl = `${pub.publicUrl}?t=${Date.now()}`
  }

  const payload: Record<string, unknown> = {
    primary_color: values.primary_color,
    accent_color: values.accent_color,
  }
  if (logoUrl !== undefined) payload.logo_url = logoUrl

  // The wide lockup (founder note 48) — the same manners as the square mark
  // above (content-sniffed, size-capped, uploaded under the owner's own
  // session against the 0019 policies; its own fixed object key, so neither
  // asset can overwrite the other) — but handled only when the row can
  // actually carry the column. logo_wide_url arrives with 0039, and the probe
  // below is the same feature detection background_color runs: on an older
  // database it errors, the wide file is set aside UNTOUCHED — not uploaded,
  // so no orphan object sits in the bucket pointing at a column that is not
  // there — and the rest of the save lands exactly as it always did. Nothing
  // 400s; the field wakes the moment 0039 is applied, with no code change.
  const removeWideLogo = formData.get("remove_logo_wide") === "1"
  const wideFile = formData.get("logo_wide")
  if (removeWideLogo || (wideFile instanceof File && wideFile.size > 0)) {
    const probe = await supabase
      .from("organizations")
      .select("logo_wide_url")
      .eq("id", user.orgId)
      .maybeSingle()
    if (!probe.error) {
      if (removeWideLogo) {
        payload.logo_wide_url = null
        await supabase.storage
          .from(ORG_LOGO_BUCKET)
          .remove([orgLogoWideKey(user.orgId)])
      } else if (wideFile instanceof File) {
        if (wideFile.size > MAX_LOGO_BYTES) {
          return { ok: false, formError: "logoWideTooLarge" }
        }
        const bytes = Buffer.from(await wideFile.arrayBuffer())
        const mime = sniffLogoMime(bytes)
        if (!mime) return { ok: false, formError: "logoWideType" }

        const key = orgLogoWideKey(user.orgId)
        const { error: upErr } = await supabase.storage
          .from(ORG_LOGO_BUCKET)
          .upload(key, bytes, { contentType: mime, upsert: true, cacheControl: "3600" })
        if (upErr) {
          console.error("[settings:logo-wide]", upErr.message)
          return { ok: false, formError: "logoWideUpload" }
        }
        const { data: pub } = supabase.storage.from(ORG_LOGO_BUCKET).getPublicUrl(key)
        // Cache-bust, exactly as the square mark's URL is.
        payload.logo_wide_url = `${pub.publicUrl}?t=${Date.now()}`
      }
    }
  }

  // The white-label ground (founder note 30) — written only when the row can
  // actually carry it. The column and its grants arrive with 0037, and this
  // probe is the feature detection: it asks the caller's own session for the
  // one column, so "column not deployed" (or grant absent) comes back as an
  // error and the payload simply omits it — the save still lands the colours
  // it always landed. The feature activates the moment 0037 is applied, with
  // no code change here. The wool default is stored as NULL, not as its
  // current hex, so a future move of the default ground cascades to every
  // office that never chose one.
  if (values.background_color !== undefined) {
    const probe = await supabase
      .from("organizations")
      .select("background_color")
      .eq("id", user.orgId)
      .maybeSingle()
    if (!probe.error) {
      payload.background_color =
        values.background_color.toLowerCase() === DEFAULT_CANVAS.toLowerCase()
          ? null
          : values.background_color
    }
  }

  const { error } = await supabase
    .from("organizations")
    .update(payload)
    .eq("id", user.orgId)
  if (error) {
    console.error("[settings:branding]", error.message)
    return { ok: false, formError: "server" }
  }

  // THE two lines that make "saving re-themes the whole app" true rather than
  // nearly true. Without them the owner saves a new colour, the form morphs the
  // live page correctly through morphTheme — and then router.refresh() pulls the
  // OLD palette straight back over it, because the layout paints --org-* from a
  // host→org cache that still holds the row as it was up to a minute ago.
  //
  // forgetOrg clears the copy in THIS runtime. It cannot touch the proxy's copy,
  // which is the one the layout actually reads, because the proxy runs in the
  // middleware runtime with its own module instance and its own Map. That copy
  // is invalidated by the revision cookie the stamp leaves on this response: the
  // browser carries it to the next request and the proxy refetches on sight of
  // a stamp newer than what it holds.
  forgetOrg(user.orgId)
  await stampOrgRevision()
  revalidatePath("/settings/branding")
  revalidatePath("/", "layout")
  return { ok: true }
}

// ── numbering (owner only, §8.12) ────────────────────────────────────────────

/**
 * Edit the receipt and contract PREFIXES. Owner only (org_settings_owner_update).
 * The next-number counters are on no client grant and are not sent from here;
 * public.guard_org_numbering() additionally refuses any prefix that would
 * re-issue a number already printed on paper, and that refusal is surfaced.
 */
export async function saveNumbering(
  _prev: NumberingState,
  formData: FormData
): Promise<NumberingState> {
  const user = await requireProductRole("property", "staff")
  if (!hasProductRole(user, "property", "owner")) {
    return { ok: false, formError: "forbidden" }
  }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, formError: "readOnly" }

  const parsed = numberingSchema.safeParse(Object.fromEntries(formData))
  if (!parsed.success) {
    return { ok: false, fieldErrors: fieldErrorsFrom<keyof NumberingFieldErrors & string>(parsed.error.issues) }
  }
  const values = parsed.data

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("org_settings")
    .update({
      receipt_prefix: nullable(values.receipt_prefix),
      contract_prefix: nullable(values.contract_prefix),
    })
    .eq("org_id", user.orgId)

  if (error) {
    // guard_org_numbering raises unique_violation / check_violation when a prefix
    // would re-issue an already-printed number. Say so plainly rather than
    // "something went wrong" (§12).
    if (error.code === "23505" || error.code === "23514") {
      return { ok: false, formError: "numberingClash" }
    }
    console.error("[settings:numbering]", error.message)
    return { ok: false, formError: "server" }
  }

  revalidatePath("/settings/numbering")
  return { ok: true }
}

// ── team: invitations (§8.12, §15) ───────────────────────────────────────────

const PRODUCT = "property"

/** Build the shareable acceptance link for a freshly minted token. */
const inviteLink = async (token: string): Promise<string> =>
  `${requestOrigin(await headers())}/invite/${token}`

/**
 * Invite a colleague by email as manager or staff (§8.12). Goes through
 * public.create_invitation, which mints the token server-side, stores only its
 * sha256, and returns the raw token EXACTLY ONCE. Who may invite is enforced by
 * the function (app.can_reach_invitation): a property manager or the org owner.
 * The org is taken from the session inside the function, never the client (§15).
 *
 * The invitation link is emailed to the invitee through the notifications
 * channel (Resend when RESEND_API_KEY is set). The returned delivery flag says
 * what actually happened — "emailed" or "linkOnly" — so the UI tells the truth
 * in each case; the link itself is returned either way (the raw token exists in
 * readable form only here) so the inviter can also share it by hand.
 */
export async function inviteMember(
  _prev: InviteState,
  formData: FormData
): Promise<InviteState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, error: "readOnly" }

  const parsed = inviteSchema.safeParse({
    email: formData.get("email"),
    role: formData.get("role"),
  })
  if (!parsed.success) return { ok: false, error: "invalidInput" }
  const { email, role } = parsed.data

  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("create_invitation", {
    p_role: role,
    p_email: email,
    p_product: PRODUCT,
  })
  if (error || !data?.[0]?.token) {
    console.error("[settings:invite]", error?.message)
    return { ok: false, error: "server" }
  }

  const link = await inviteLink(data[0].token as string)
  // A demo office invites nobody by email (0046): the link is shown to copy,
  // exactly as when no mail key is configured, and nothing leaves the building.
  const delivery: InviteDelivery = org?.isDemo
    ? "linkOnly"
    : await sendInviteEmail({
        to: email,
        role,
        orgNameEn: org?.nameEn ?? "Lucent",
        orgNameAr: org?.nameAr ?? "لوسنت",
        link,
      })

  revalidatePath("/settings")
  return { ok: true, link, email, role, delivery }
}

/**
 * Revoke an invitation (§8.12). Revocation is terminal by design
 * (invitations_manager_update USING refuses a spent or revoked row), which is
 * what makes it the right response to a leaked token.
 */
export async function revokeInvitation(id: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
  if (error) {
    console.error("[settings:revoke]", error.message)
    return { ok: false }
  }
  revalidatePath("/settings")
  return { ok: true }
}

/**
 * Resend an invitation. A token is stored only as its sha256, so the original
 * can never be re-shown; resending therefore REVOKES the old invitation and
 * mints a fresh one, which is also the only safe answer to a token that may have
 * leaked. The fresh link is emailed to the invitee (same channel and honesty
 * flag as inviteMember) and returned so the inviter can also share it by hand.
 */
export async function resendInvitation(
  id: string
): Promise<
  { ok: true; link: string; email: string; delivery: InviteDelivery } | { ok: false }
> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }

  const supabase = await createServerSupabase()

  const { data: existing, error: readErr } = await supabase
    .from("invitations")
    .select("email, role")
    .eq("id", id)
    .maybeSingle()
  if (readErr || !existing?.email || !existing.role) return { ok: false }

  const role = existing.role as string
  if (role !== "staff" && role !== "manager") return { ok: false }

  // Revoke the old token first: the new one supersedes it, and leaving the old
  // one live would mean two working links for one seat.
  const { error: revErr } = await supabase
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
  if (revErr) return { ok: false }

  const { data, error } = await supabase.rpc("create_invitation", {
    p_role: role,
    p_email: existing.email as string,
    p_product: PRODUCT,
  })
  if (error || !data?.[0]?.token) {
    console.error("[settings:resend]", error?.message)
    return { ok: false }
  }

  const link = await inviteLink(data[0].token as string)
  const delivery: InviteDelivery = org?.isDemo
    ? "linkOnly"
    : await sendInviteEmail({
        to: existing.email as string,
        role,
        orgNameEn: org?.nameEn ?? "Lucent",
        orgNameAr: org?.nameAr ?? "لوسنت",
        link,
      })

  revalidatePath("/settings")
  return { ok: true, link, email: existing.email as string, delivery }
}

// ── team: members (§8.12) ────────────────────────────────────────────────────

/**
 * Deactivate a colleague without deleting them, so their audit history survives
 * (§8.12, §7). RLS (users_manager_update → app.can_manage_user) decides who may:
 * a manager of every product the colleague holds, or the org owner, and never an
 * org owner unless you are one. Deactivating yourself is refused here so nobody
 * locks themselves out of their own office.
 */
export async function setMemberActive(
  userId: string,
  active: boolean
): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }
  if (userId === user.id) return { ok: false }

  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("users")
    .update({ is_active: active })
    .eq("id", userId)
  if (error) {
    console.error("[settings:member-active]", error.message)
    return { ok: false }
  }
  revalidatePath("/settings")
  return { ok: true }
}

/**
 * Change a colleague's property role between staff and manager. RLS
 * (user_product_roles_manager_* → app.can_grant_product_role) requires the
 * caller to manage the product, and refuses minting an owner from here (that is
 * the owner's own act). Upserts: a colleague who accepted an invite but holds no
 * role row yet gets one; an existing row is updated.
 */
export async function setMemberRole(
  userId: string,
  role: OfficeRole
): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false }
  if (userId === user.id) return { ok: false } // never change your own rung

  const supabase = await createServerSupabase()

  const { data: existing } = await supabase
    .from("user_product_roles")
    .select("id")
    .eq("user_id", userId)
    .eq("product", PRODUCT)
    .maybeSingle()

  const result = existing
    ? await supabase.from("user_product_roles").update({ role }).eq("id", existing.id)
    : await supabase
        .from("user_product_roles")
        .insert({ org_id: user.orgId, user_id: userId, product: PRODUCT, role })

  if (result.error) {
    console.error("[settings:member-role]", result.error.message)
    return { ok: false }
  }
  revalidatePath("/settings")
  return { ok: true }
}
