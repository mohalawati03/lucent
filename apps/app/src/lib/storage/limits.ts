/**
 * Shared limits and the object-key convention for cheque images (§8.2, §15).
 * Pure constants and path helpers with no side effects and no server-only
 * imports, so both the client compressor and the server upload/signing helpers
 * read the same numbers. Change a limit here and it moves in one place.
 */

/** The private bucket created in migration 0013. Never public (§15). */
export const CHEQUE_IMAGE_BUCKET = "cheque-images"

/**
 * How many photos a tenant may attach to one maintenance request (§10). Lives
 * here, beside the other limits, so the client form and the server action/RPC
 * read one number without the form pulling in the server-only storage module.
 * Mirrored by the ceiling in public.attach_maintenance_photos (0021).
 */
export const MAX_MAINTENANCE_PHOTOS = 6

/**
 * Hard ceiling on any single stored object, mirrored on storage.buckets
 * (file_size_limit) in 0013 so the store itself refuses an oversize upload even
 * if a caller bypasses the server action. The client compressor lands far under
 * this; the cap is a security ceiling, not the expected size (§15 "cap file
 * size").
 */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

/**
 * A soft ceiling on the raw file the browser will even try to decode, so a
 * mistaken 60 MB RAW does not lock up the tab inside createImageBitmap before
 * compression can shrink it. Purely a client guard; the server never sees the
 * original.
 */
export const MAX_SOURCE_BYTES = 25 * 1024 * 1024

/** Long-edge ceilings for the two JPEG variants the client produces (§8.2, §13). */
export const FULL_MAX_DIMENSION = 1600
export const THUMB_MAX_DIMENSION = 320

/** JPEG quality per variant. The store accepts image/jpeg only (0013). */
export const FULL_JPEG_QUALITY = 0.72
export const THUMB_JPEG_QUALITY = 0.6

/**
 * Signed-URL lifetime, seconds. Short-lived (§15): the URL is minted server-side
 * at render time and the browser fetches it immediately, so five minutes is
 * ample for a load while keeping a copied link useless within the hour.
 */
export const SIGNED_URL_TTL_SECONDS = 300

/** Rendered thumbnail box, for next/image explicit dimensions (§13). */
export const THUMB_RENDER_WIDTH = 96
export const THUMB_RENDER_HEIGHT = 60

export type ChequeImagePaths = { full: string; thumb: string }

/**
 * The object keys for a cheque's two variants. The FIRST path segment is the
 * org_id, which the storage RLS in 0013 matches against app.current_org_id():
 * `${orgId}/${chequeId}/{full,thumb}.jpg`. Fixed names mean a re-upload
 * overwrites in place rather than accumulating orphans, and the thumb key is
 * always derivable from the full key stored on cheques.image_url.
 */
export const chequeImagePaths = (
  orgId: string,
  chequeId: string
): ChequeImagePaths => ({
  full: `${orgId}/${chequeId}/full.jpg`,
  thumb: `${orgId}/${chequeId}/thumb.jpg`,
})

/** The stored key is the full-variant key; the thumbnail sits beside it. */
export const thumbKeyFor = (fullKey: string): string =>
  fullKey.replace(/\/full\.jpg$/, "/thumb.jpg")
