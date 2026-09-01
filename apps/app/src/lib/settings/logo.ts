/**
 * Shared limits and the object-key convention for organisation logos (§6, §8.12,
 * §15). Pure constants and helpers with no server-only imports, so the client
 * field and the server upload read the same numbers.
 */

/** The public bucket created in migration 0017. Branding, not customer data. */
export const ORG_LOGO_BUCKET = "org-logos"

/**
 * Hard ceiling on the stored logo, mirrored on storage.buckets (file_size_limit)
 * in 0017 so the store itself refuses an oversize upload even if a caller
 * bypasses the server action. A logo is small; the cap is a security ceiling
 * (§15 "cap file size"), not the expected size.
 */
export const MAX_LOGO_BYTES = 2 * 1024 * 1024

/**
 * The three raster types accepted. SVG is executable markup and is never taken,
 * so a logo can never carry a script into the login page or a portal (§15).
 * Kept in step with allowed_mime_types on the bucket in 0017.
 */
export const LOGO_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const

export type LogoMime = (typeof LOGO_MIME_TYPES)[number]

/** The accept attribute for the file input, from the same list. */
export const LOGO_ACCEPT = LOGO_MIME_TYPES.join(",")

/**
 * The object key for an office's logo. The FIRST path segment is the org_id,
 * which the storage RLS in 0017 matches against app.current_org_id():
 * `${orgId}/logo`. One fixed name means a re-upload overwrites in place rather
 * than accumulating orphans.
 */
export const orgLogoKey = (orgId: string): string => `${orgId}/logo`

/**
 * The wide lockup's object key (founder note 48), beside the square mark under
 * the same org_id prefix so the 0019 storage RLS covers both without change:
 * `${orgId}/logo-wide`. Its own fixed name, so replacing either asset never
 * touches the other, and a re-upload still overwrites in place.
 */
export const orgLogoWideKey = (orgId: string): string => `${orgId}/logo-wide`

/**
 * Content-based type detection from the leading bytes (§15: "validate MIME type
 * by content inspection, not extension"). The multipart content-type header and
 * the filename extension are never consulted. Returns the canonical MIME or null
 * when the bytes are none of the three accepted types.
 */
export const sniffLogoMime = (buf: Buffer): LogoMime | null => {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg"
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return "image/png"
  }
  // WEBP: "RIFF"????"WEBP"
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp"
  }
  return null
}
