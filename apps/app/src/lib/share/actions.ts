"use server"

import { headers } from "next/headers"

import { requireProductRole, requirePortalOwner } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { isLocale } from "@/i18n/config"
import { resolveLocale } from "@/i18n/locale"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * Minting and revoking shareable-document links (§8.15 point 3), the office/
 * portal side of the mechanism whose DB half is 0023. Every mint goes through
 * public.create_share_link, which mints the token server-side, stores only its
 * sha256, and returns the raw token EXACTLY ONCE — so the raw link is built here,
 * shown once for the office (or landlord) to paste into WhatsApp, and then
 * forgotten. The actual send is the office copying the link; email dispatch is
 * step 12, and this is honest about that.
 *
 * Who may mint is enforced BOTH here (the guard picks the surface's identity) and
 * inside the function (it re-validates the caller may see the exact document), so
 * a forged direct RPC call is refused by the same checks.
 */

export type ShareState =
  | { ok: true; url: string; shareId: string; expiresAt: string }
  | { ok: false; error: "denied" | "server" }

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

const shareUrl = async (token: string): Promise<string> =>
  `${requestOrigin(await headers())}/s/${token}`

/** The office shares a payment receipt (§8.5). Staff+, mirroring the receipt
 *  surface: staff record payments and issue receipts, so they may share one.
 *
 *  THE LANGUAGE IS CHOSEN, NOT INHERITED. This used to stamp the STAFF
 *  member's own locale on the token, so an English-reading office minted an
 *  English receipt for an Arabic-reading tenant and neither of them had a
 *  control anywhere. The person pressing Share is the only one in the system
 *  who knows which language the tenant reads, so the button asks them, and
 *  requestedLocale is what they answered.
 *
 *  It is re-validated HERE with isLocale rather than trusted. A server action
 *  is a public endpoint, so a string arriving from the client is treated
 *  exactly like a query param: anything that is not a locale we ship —
 *  absent, misspelt, hostile — falls back to resolveLocale(), which is
 *  precisely what this function did before there was a choice at all. A
 *  sharer who clicks straight through and a forged call carrying rubbish
 *  both land on today's behaviour.
 *
 *  And it stays a RENDERING choice: it reaches no authorisation decision, it
 *  does not select the document (p_payment_id does, and that comes from the
 *  caller's own authorised surface), and it does not touch expiry.
 */
export async function shareReceipt(
  paymentId: string,
  requestedLocale?: string
): Promise<ShareState> {
  await requireProductRole("property", "staff")
  const locale = isLocale(requestedLocale) ? requestedLocale : await resolveLocale()
  const supabase = await createServerSupabase()

  // Re-sharing SUPERSEDES: the dialog holds only the newest link, so any older
  // still-live link for this same receipt would become invisible and
  // unrevocable from the UI — on a money surface that contradicts "you can
  // revoke the link at any time". So retire the previous live links first,
  // then mint. The SELECT runs under share_links_office_select (manager+,
  // own org): a manager sweeps every prior link; a staff session sees zero
  // rows here (RLS-silent) and simply mints, exactly as before. revoke is the
  // existing definer no-op-safe revoke_share_link.
  const nowIso = new Date().toISOString()
  const { data: prior, error: priorError } = await supabase
    .from("share_links")
    .select("id")
    .eq("kind", "receipt")
    .eq("payment_id", paymentId)
    .is("revoked_at", null)
    .is("deleted_at", null)
    .gt("expires_at", nowIso)
  if (priorError) {
    // Fail closed: minting on top of a sweep we could not run would recreate
    // the invisible-orphan problem this exists to prevent.
    console.error("[share:receipt:sweep]", priorError.message)
    return { ok: false, error: "server" }
  }
  for (const row of prior ?? []) {
    const { error: revokeError } = await supabase.rpc("revoke_share_link", {
      p_id: row.id,
    })
    if (revokeError) {
      console.error("[share:receipt:sweep]", revokeError.message)
      return { ok: false, error: "server" }
    }
  }

  const { data, error } = await supabase.rpc("create_share_link", {
    p_kind: "receipt",
    p_payment_id: paymentId,
    p_locale: locale,
  })
  const token = (data as { token: string }[] | null)?.[0]?.token
  const shareId = (data as { share_id: string }[] | null)?.[0]?.share_id
  if (error || !token || !shareId) {
    console.error("[share:receipt]", error?.message)
    return { ok: false, error: "server" }
  }

  return {
    ok: true,
    url: await shareUrl(token),
    shareId,
    expiresAt: new Date(Date.now() + SEVEN_DAYS_MS).toISOString(),
  }
}

/** The landlord shares their OWN statement from the portal (§9, §8.15). The
 *  owner is resolved from the session, never the client — the id handed to
 *  create_share_link is the resolved owner's, so a landlord can only ever share
 *  a statement that is theirs. building/period narrow within that own scope. */
export async function shareStatement(input: {
  buildingId?: string | null
  from: string
  to: string
  /** The language the RECIPIENT reads, chosen at mint time by the landlord
   *  who is about to send the link. Validated below and never trusted, the
   *  same argument as shareReceipt above; it fell back to the sharer's own
   *  locale before the launcher offered a choice, and still does whenever the
   *  string is missing or is not a locale we ship. */
  locale?: string
}): Promise<ShareState> {
  const owner = await requirePortalOwner()
  const locale = isLocale(input.locale) ? input.locale : await resolveLocale()
  const supabase = await createServerSupabase()

  const { data, error } = await supabase.rpc("create_share_link", {
    p_kind: "statement",
    p_owner_id: owner.id,
    p_building_id: input.buildingId ?? null,
    p_period_from: input.from,
    p_period_to: input.to,
    p_locale: locale,
  })
  const token = (data as { token: string }[] | null)?.[0]?.token
  const shareId = (data as { share_id: string }[] | null)?.[0]?.share_id
  if (error || !token || !shareId) {
    console.error("[share:statement]", error?.message)
    return { ok: false, error: "server" }
  }

  return {
    ok: true,
    url: await shareUrl(token),
    shareId,
    expiresAt: new Date(Date.now() + SEVEN_DAYS_MS).toISOString(),
  }
}

/** Revoke a link from the office side (a receipt link). revoke_share_link is a
 *  no-op for anything the caller may not touch, so this cannot retire another
 *  office's link even if handed its id. */
export async function revokeReceiptShare(shareId: string): Promise<{ ok: boolean }> {
  await requireProductRole("property", "staff")
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("revoke_share_link", { p_id: shareId })
  if (error) {
    console.error("[share:revoke:receipt]", error.message)
    return { ok: false }
  }
  return { ok: true }
}

/** Revoke a link from the portal side (a landlord retiring their own statement
 *  link). Same no-op safety in the function. */
export async function revokeStatementShare(shareId: string): Promise<{ ok: boolean }> {
  await requirePortalOwner()
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("revoke_share_link", { p_id: shareId })
  if (error) {
    console.error("[share:revoke:statement]", error.message)
    return { ok: false }
  }
  return { ok: true }
}
