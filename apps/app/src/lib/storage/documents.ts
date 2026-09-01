import type { SupabaseClient } from "@supabase/supabase-js"

import { MAX_IMAGE_BYTES, SIGNED_URL_TTL_SECONDS } from "./limits"
import { sniffJpeg, stripJpegMetadata } from "./sniff"

import { createServerSupabase } from "@/lib/supabase/server"

/**
 * Serving office documents to a portal user, always through a short-lived signed
 * URL and never a public one (§15: "Serve documents through short-lived signed
 * URLs only, never a public bucket"). The signing runs under the CALLER's
 * session, so an object outside their scope is refused a URL rather than merely
 * hidden. The tenant reaches this only after documents_tenant_portal_select
 * (0006) has already proven the metadata row is theirs and visible_to_tenant.
 */

/**
 * The private bucket office documents live in. documents.file_url is stored as
 * `${bucket}/${key}` (the seed writes `documents/${orgId}/...`), matching how the
 * office-upload surface will write it. The demo bucket is intentionally empty —
 * the seed inserts metadata with no bytes behind it — so signing degrades to
 * null there, and the portal shows the document with its download unavailable
 * rather than a broken link.
 */
export const DOCUMENTS_BUCKET = "documents"

/**
 * Turn a stored documents.file_url into a bucket-relative object key. The stored
 * value leads with the bucket name; the storage API wants only what follows it.
 */
const objectKey = (fileUrl: string): string =>
  fileUrl.startsWith(`${DOCUMENTS_BUCKET}/`)
    ? fileUrl.slice(DOCUMENTS_BUCKET.length + 1)
    : fileUrl

/**
 * A short-lived signed URL for one document object, or null when it cannot be
 * signed (missing bytes, or outside the caller's scope). Never throws, so a
 * missing file degrades to an unavailable download instead of failing the page.
 */
export const signDocument = async (
  fileUrl: string,
  ttl: number = SIGNED_URL_TTL_SECONDS
): Promise<string | null> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.storage
    .from(DOCUMENTS_BUCKET)
    .createSignedUrl(objectKey(fileUrl), ttl)
  if (error || !data?.signedUrl) return null
  return data.signedUrl
}

/**
 * The two document types the office may attach as an invoice: a photographed or
 * scanned image, and the PDF a supplier actually emails. The store's bucket
 * (0022) accepts exactly these two MIME types; anything else is refused here,
 * before it reaches storage, by content sniff (§15: validate by content, not
 * extension). A JPEG is EXIF-stripped so a phone capture does not leak its GPS
 * tag (§15); a PDF carries no such camera metadata and is stored as received.
 * The multipart content-type header and the filename extension are never trusted.
 */
export type PreparedInvoice = { mime: "image/jpeg" | "application/pdf"; body: Buffer; ext: "jpg" | "pdf" }

/** A PDF's magic number: the literal "%PDF-" (25 50 44 46 2D). */
const sniffPdf = (buf: Buffer): boolean =>
  buf.length >= 5 &&
  buf[0] === 0x25 &&
  buf[1] === 0x50 &&
  buf[2] === 0x44 &&
  buf[3] === 0x46 &&
  buf[4] === 0x2d

/**
 * Validate one uploaded invoice by size and content. Returns the sniffed MIME,
 * the (metadata-stripped for JPEG) bytes and the extension, or null when the
 * bytes are neither a JPEG nor a PDF or exceed the ceiling. MAX_IMAGE_BYTES is
 * the shared 5 MiB store ceiling, mirrored on the bucket in 0022.
 */
export const prepareInvoice = (buf: Buffer): PreparedInvoice | null => {
  if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return null
  if (sniffJpeg(buf)) return { mime: "image/jpeg", body: stripJpegMetadata(buf), ext: "jpg" }
  if (sniffPdf(buf)) return { mime: "application/pdf", body: buf, ext: "pdf" }
  return null
}

/**
 * The office documents bucket accepts exactly what an office attaches to a
 * record: a scanned or photographed page, or the PDF that arrived by email.
 * Any entity's upload rides the same validation as an expense invoice — the
 * 5 MiB ceiling and the JPEG/PDF content sniff mirrored on the bucket (0022) —
 * so the generic name is an alias, not a second code path.
 */
export const prepareDocument = prepareInvoice

/**
 * The object key for one office document. The FIRST path segment is the org_id,
 * which the storage RLS in 0022 matches against app.current_org_id(); the fresh
 * uuid means a re-upload writes a new object rather than overwriting an earlier
 * one. The stored documents.file_url is this key prefixed with the bucket.
 */
export const documentKey = (
  orgId: string,
  entityType: string,
  entityId: string,
  objectId: string,
  ext: "jpg" | "pdf"
): string => `${orgId}/${entityType}/${entityId}/${objectId}.${ext}`

/** The expense-invoice key, kept as the named shape the expenses surface uses. */
export const expenseInvoiceKey = (
  orgId: string,
  expenseId: string,
  objectId: string,
  ext: "jpg" | "pdf"
): string => documentKey(orgId, "expense", expenseId, objectId, ext)

/**
 * Upload one already-validated invoice under the caller's session, so the storage
 * INSERT policy — org_id prefix, staff+ — admits or refuses it. upsert:false: the
 * key is fresh per upload, so a collision means a caller is replaying.
 */
export const putDocument = async (
  supabase: SupabaseClient,
  key: string,
  body: Buffer,
  contentType: string
): Promise<{ ok: boolean; error?: string }> => {
  const { error } = await supabase.storage.from(DOCUMENTS_BUCKET).upload(key, body, {
    contentType,
    upsert: false,
    cacheControl: "3600",
  })
  return error ? { ok: false, error: error.message } : { ok: true }
}

/** Remove objects the caller wrote, to clean up after a failed attachment. */
export const removeDocuments = async (
  supabase: SupabaseClient,
  keys: readonly string[]
): Promise<void> => {
  if (keys.length === 0) return
  await supabase.storage.from(DOCUMENTS_BUCKET).remove([...keys])
}

/** The stored file_url (bucket-prefixed) for an object key: `documents/${key}`. */
export const documentFileUrl = (key: string): string => `${DOCUMENTS_BUCKET}/${key}`
