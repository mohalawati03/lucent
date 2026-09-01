import type { SupabaseClient } from "@supabase/supabase-js"

import { createServerSupabase } from "@/lib/supabase/server"

import {
  CHEQUE_IMAGE_BUCKET,
  SIGNED_URL_TTL_SECONDS,
  thumbKeyFor,
} from "./limits"

/**
 * Server-side plumbing for cheque images (§8.2, §15). Every function here runs
 * under the CALLER's session (createServerSupabase carries the request cookies),
 * so the storage RLS in 0013 — org-scoped by the object's first path segment and
 * gated on the property manager role — is what actually admits or refuses each
 * read and write. The service role is never used on any client-reachable path
 * (§14 rule 9). Uploads arrive here already compressed by the client and are
 * validated (content-sniffed, size-capped, EXIF-stripped) in the server action
 * before they are handed to putChequeImage.
 */

/**
 * Mint a short-lived signed URL for one object key (§15: "Serve documents
 * through short-lived signed URLs only, never a public bucket"). Returns null
 * rather than throwing so a missing image degrades to a placeholder in the UI
 * instead of failing the page. The signing itself is checked against the SELECT
 * storage policy, so a caller from another office is refused a URL, not merely
 * hidden from it.
 */
export const signChequeImage = async (
  key: string,
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<string | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.storage
    .from(CHEQUE_IMAGE_BUCKET)
    .createSignedUrl(key, ttl)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

/** The thumbnail URL for a stored full-image key. */
export const signChequeThumb = (
  fullKey: string,
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<string | null> => signChequeImage(thumbKeyFor(fullKey), ttl)

/**
 * One round trip that signs the thumbnails for a whole list of cheques, keyed by
 * the full-image key each row stores on cheques.image_url. A list view maps its
 * rows' image_url values through this once rather than minting per row (§13, no
 * N+1). Rows without an image simply do not appear in the map.
 */
export const signChequeThumbs = async (
  fullKeys: readonly (string | null | undefined)[],
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<Map<string, string>> => {
  const out = new Map<string, string>()
  const keys = [...new Set(fullKeys.filter((k): k is string => Boolean(k)))]
  if (keys.length === 0) return out

  const supabase = await createServerSupabase()
  const { data } = await supabase.storage
    .from(CHEQUE_IMAGE_BUCKET)
    .createSignedUrls(keys.map(thumbKeyFor), ttl)
  if (!data) return out

  data.forEach((row, index) => {
    if (row.signedUrl && !row.error) out.set(keys[index], row.signedUrl)
  })
  return out
}

/**
 * Upload one already-validated JPEG variant, overwriting any object at the same
 * key (upsert): the paths are fixed per cheque, so a re-upload replaces the old
 * image rather than leaving an orphan. The caller passes its own session client
 * so the same identity that was role-checked owns the write.
 */
export const putChequeImage = async (
  supabase: SupabaseClient,
  key: string,
  body: Buffer
): Promise<{ ok: boolean; error?: string }> => {
  const { error } = await supabase.storage
    .from(CHEQUE_IMAGE_BUCKET)
    .upload(key, body, {
      contentType: "image/jpeg",
      upsert: true,
      cacheControl: "3600",
    })
  return error ? { ok: false, error: error.message } : { ok: true }
}

/**
 * Remove both variants for a cheque. The image bytes are genuinely deleted to
 * free the storage quota (§8.2) — the cheque ROW is never hard-deleted (§7), but
 * an image is not financial history, and a fresh image simply overwrites the
 * fixed key next time.
 */
export const removeChequeImageObjects = async (
  supabase: SupabaseClient,
  fullKey: string
): Promise<{ ok: boolean; error?: string }> => {
  const { error } = await supabase.storage
    .from(CHEQUE_IMAGE_BUCKET)
    .remove([fullKey, thumbKeyFor(fullKey)])
  return error ? { ok: false, error: error.message } : { ok: true }
}
