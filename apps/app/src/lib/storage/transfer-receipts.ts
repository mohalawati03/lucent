import type { SupabaseClient } from "@supabase/supabase-js"

import { createServerSupabase } from "@/lib/supabase/server"

import { SIGNED_URL_TTL_SECONDS } from "./limits"

/**
 * Server-side plumbing for tenant bank-transfer receipt images (§8.5, §15). The
 * mirror of lib/storage/maintenance-photos, and for the same reason: the writer is
 * a TENANT, who has no app.current_org_id(). So the private bucket created in 0020
 * is scoped by an object-key convention keyed on the portal helpers —
 *
 *   ${org_id}/${tenant_id}/${uuid}.jpg
 *
 * — and the storage RLS admits a write only under the caller's own org_id/tenant_id
 * prefix, and a read to the same tenant OR to the office (staff+) under its own org
 * prefix, which is what backs the signed-URL minting in the confirmation queue.
 * Every call below runs under the CALLER's session (createServerSupabase carries
 * the request cookies), so that RLS is the real gate; the service role is never
 * used on any client-reachable path (§14 rule 9). Uploads arrive already
 * compressed by the client and are content-sniffed, size-capped and EXIF-stripped
 * in the server action before they reach putTransferReceipt.
 */

/** The private bucket created in migration 0020. Never public (§15). */
export const TRANSFER_RECEIPT_BUCKET = "transfer-receipts"

/**
 * The object key for one receipt. The first two segments — org_id then tenant_id —
 * are what the storage RLS in 0020 matches against app.portal_org_ids() and
 * app.tenant_ids_for_current_user(). The last segment is a fresh uuid, so a
 * re-submission writes a new object rather than overwriting an earlier proof.
 */
export const transferReceiptKey = (
  orgId: string,
  tenantId: string,
  objectId: string
): string => `${orgId}/${tenantId}/${objectId}.jpg`

/**
 * Upload one already-validated JPEG under the caller's session, so the storage
 * INSERT policy — org_id/tenant_id prefix — admits or refuses it. upsert:false: the
 * key is fresh per submission, and a collision means a caller is replaying.
 */
export const putTransferReceipt = async (
  supabase: SupabaseClient,
  key: string,
  body: Buffer
): Promise<{ ok: boolean; error?: string }> => {
  const { error } = await supabase.storage.from(TRANSFER_RECEIPT_BUCKET).upload(key, body, {
    contentType: "image/jpeg",
    upsert: false,
    cacheControl: "3600",
  })
  return error ? { ok: false, error: error.message } : { ok: true }
}

/** Remove objects the caller wrote, to clean up after a failed submission. */
export const removeTransferReceipts = async (
  supabase: SupabaseClient,
  keys: readonly string[]
): Promise<void> => {
  if (keys.length === 0) return
  await supabase.storage.from(TRANSFER_RECEIPT_BUCKET).remove([...keys])
}

/** Mint one short-lived signed URL for a stored receipt key (§15). Null on miss. */
export const signTransferReceipt = async (
  key: string,
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<string | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.storage
    .from(TRANSFER_RECEIPT_BUCKET)
    .createSignedUrl(key, ttl)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

/**
 * One round trip that signs a whole list of receipt keys, keyed by the key each
 * submission row stores. The confirmation queue maps its rows through this once
 * rather than minting per row (§13, no N+1). A key the caller may not read simply
 * does not appear in the map.
 */
export const signTransferReceipts = async (
  keys: readonly (string | null | undefined)[],
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<Map<string, string>> => {
  const out = new Map<string, string>()
  const unique = [...new Set(keys.filter((k): k is string => Boolean(k)))]
  if (unique.length === 0) return out

  const supabase = await createServerSupabase()
  const { data } = await supabase.storage
    .from(TRANSFER_RECEIPT_BUCKET)
    .createSignedUrls(unique, ttl)
  if (!data) return out

  data.forEach((row, index) => {
    if (row.signedUrl && !row.error) out.set(unique[index], row.signedUrl)
  })
  return out
}
