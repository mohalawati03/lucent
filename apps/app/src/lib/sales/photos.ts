/**
 * Listing photos (0059): the public 'unit-photos' bucket, keys of the form
 * ${org_id}/${unit_id}/${uuid}.jpg. Public on purpose — the listings site shows
 * them to anyone — so a URL here is a plain public object URL, never signed.
 * Client-safe: reads only the public Supabase URL.
 */

export const UNIT_PHOTOS_BUCKET = "unit-photos"

/** How many photos one property may carry. */
export const MAX_UNIT_PHOTOS = 20

export const unitPhotoKey = (orgId: string, unitId: string, id: string) => `${orgId}/${unitId}/${id}.jpg`

export const unitPhotoUrl = (path: string | null | undefined): string | null => {
  if (!path) return null
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!base) return null
  return `${base.replace(/\/$/, "")}/storage/v1/object/public/${UNIT_PHOTOS_BUCKET}/${path
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`
}
