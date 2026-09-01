import type { SupabaseClient } from "@supabase/supabase-js"

import { createServerSupabase } from "@/lib/supabase/server"

import { MAX_MAINTENANCE_PHOTOS, SIGNED_URL_TTL_SECONDS } from "./limits"

/**
 * Server-side plumbing for tenant maintenance photos (§10, §15). The mirror of
 * lib/storage/cheque-images, with one difference that decides the whole shape:
 * the writer here is a TENANT, who has no app.current_org_id(). So the private
 * bucket created in 0021 is scoped by an object-key convention keyed on the
 * portal helpers instead —
 *
 *   ${org_id}/${tenant_id}/${request_id}/${n}.jpg
 *
 * — and the storage RLS admits a write only under the caller's own
 * org_id/tenant_id prefix. Every call below runs under the CALLER's session
 * (createServerSupabase carries the request cookies), so that RLS is the real
 * gate; the service role is never used on any of these client-reachable paths
 * (§14 rule 9). Uploads arrive already compressed by the client and are
 * content-sniffed, size-capped and EXIF-stripped in the server action before
 * they reach putMaintenancePhoto.
 */

/** The private bucket created in migration 0021. Never public (§15). */
export const MAINTENANCE_PHOTO_BUCKET = "maintenance-photos"

/** Re-exported for server callers; the value lives in limits.ts so the client
    form can read it without importing this server-only module. */
export { MAX_MAINTENANCE_PHOTOS }

/**
 * The object key for one photo. The first two segments — org_id then tenant_id —
 * are what the storage RLS in 0021 matches against app.portal_org_ids() and
 * app.tenant_ids_for_current_user(), and the third pins it to one request, which
 * is what attach_maintenance_photos re-checks before it stamps photo_urls.
 */
export const maintenancePhotoKey = (
  orgId: string,
  tenantId: string,
  requestId: string,
  index: number
): string => `${orgId}/${tenantId}/${requestId}/${index}.jpg`

/**
 * Upload one already-validated JPEG under the caller's session, so the storage
 * INSERT policy — org_id/tenant_id prefix, product still writable — admits or
 * refuses it. upsert:false: keys are fresh per request, and a collision means a
 * caller is replaying, not replacing.
 */
export const putMaintenancePhoto = async (
  supabase: SupabaseClient,
  key: string,
  body: Buffer
): Promise<{ ok: boolean; error?: string }> => {
  const { error } = await supabase.storage.from(MAINTENANCE_PHOTO_BUCKET).upload(key, body, {
    contentType: "image/jpeg",
    upsert: false,
    cacheControl: "3600",
  })
  return error ? { ok: false, error: error.message } : { ok: true }
}

/** Remove objects the caller wrote, to clean up after a failed submission. */
export const removeMaintenancePhotos = async (
  supabase: SupabaseClient,
  keys: readonly string[]
): Promise<void> => {
  if (keys.length === 0) return
  await supabase.storage.from(MAINTENANCE_PHOTO_BUCKET).remove([...keys])
}

/**
 * Mint short-lived signed URLs for a request's stored photo keys (§15: signed
 * URLs only, never a public bucket). One round trip for the whole set. A key the
 * caller may not read simply does not appear in the result, so a missing or
 * cross-scope photo degrades to nothing rather than failing the page.
 */
export const signMaintenancePhotos = async (
  keys: readonly string[],
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<Map<string, string>> => {
  const out = new Map<string, string>()
  const unique = [...new Set(keys.filter(Boolean))]
  if (unique.length === 0) return out

  const supabase = await createServerSupabase()
  const { data } = await supabase.storage
    .from(MAINTENANCE_PHOTO_BUCKET)
    .createSignedUrls(unique, ttl)
  if (!data) return out

  data.forEach((row, index) => {
    if (row.signedUrl && !row.error) out.set(unique[index], row.signedUrl)
  })
  return out
}
