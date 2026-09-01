"use server"

import { randomUUID } from "crypto"
import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import {
  documentFileUrl,
  documentKey,
  prepareDocument,
  putDocument,
  removeDocuments,
} from "@/lib/storage/documents"

import {
  DOCUMENT_CATEGORIES,
  UPLOAD_ENTITY_TYPES,
  detailPath,
  isUuid,
  type DocumentCategory,
  type UploadEntityType,
} from "./schema"

/**
 * The office documents surface (§8, §15), mirroring the RLS in 0006 exactly:
 *
 *   upload      staff+   documents_staff_insert; visibility flags stay at
 *                        their false defaults — the guard_document_visibility
 *                        trigger refuses a staff insert that shares.
 *   share       manager+ the same trigger makes flipping visible_to_tenant /
 *                        visible_to_owner a manager decision (§2: disclosure
 *                        is not data entry), so the action gates manager too.
 *   delete      manager+ soft delete via update; documents_staff_update pins
 *                        deleted_at null on both sides, so staff CANNOT delete
 *                        and only documents_manager_update can set the stamp.
 *
 * Every statement runs under the caller's session — the row policies and the
 * trigger are the real gate; these role checks only keep the server honest
 * about what the database would refuse anyway. documents carries no audit
 * trigger (it is audit-exempt by design), so nothing here writes audit rows.
 */

export type DocumentUploadState = {
  ok: boolean
  message?: "invalid" | "invalidFile" | "readOnly" | "server"
}

const parseTarget = (
  formData: FormData
): { entityType: UploadEntityType; entityId: string } | null => {
  const entityType = String(formData.get("entity_type") ?? "")
  const entityId = String(formData.get("entity_id") ?? "")
  if (!(UPLOAD_ENTITY_TYPES as readonly string[]).includes(entityType)) return null
  if (!isUuid(entityId)) return null
  return { entityType: entityType as UploadEntityType, entityId }
}

export async function uploadDocument(
  formData: FormData
): Promise<DocumentUploadState> {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const target = parseTarget(formData)
  if (!target) return { ok: false, message: "invalid" }

  const rawCategory = String(formData.get("category") ?? "other")
  const category: DocumentCategory = (
    DOCUMENT_CATEGORIES as readonly string[]
  ).includes(rawCategory)
    ? (rawCategory as DocumentCategory)
    : "other"

  const file = formData.get("file")
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, message: "invalidFile" }
  }

  // Content sniff + 5 MiB ceiling (§15), the same validation the bucket
  // enforces in 0022: a JPEG is EXIF-stripped, a PDF stored as received,
  // anything else refused before it touches storage.
  const prepared = prepareDocument(Buffer.from(await file.arrayBuffer()))
  if (!prepared) return { ok: false, message: "invalidFile" }

  const supabase = await createServerSupabase()
  const key = documentKey(
    user.orgId,
    target.entityType,
    target.entityId,
    randomUUID(),
    prepared.ext
  )
  const put = await putDocument(supabase, key, prepared.body, prepared.mime)
  if (!put.ok) {
    console.error("[documents:upload]", put.error)
    return { ok: false, message: "server" }
  }

  // Flags are left at their false defaults: a document is private until a
  // manager shares it (0006). documents_staff_insert also re-proves the parent
  // entity is in the caller's org.
  const { error } = await supabase.from("documents").insert({
    org_id: user.orgId,
    entity_type: target.entityType,
    entity_id: target.entityId,
    file_url: documentFileUrl(key),
    file_name: file.name.slice(0, 200) || `document.${prepared.ext}`,
    file_size: prepared.body.length,
    mime_type: prepared.mime,
    category,
    uploaded_by: user.id,
  })
  if (error) {
    console.error("[documents:metadata]", error.message)
    await removeDocuments(supabase, [key])
    return { ok: false, message: "server" }
  }

  revalidatePath(detailPath(target.entityType, target.entityId))
  return { ok: true }
}

type MutationTarget = {
  documentId: string
  /** The detail page the card is mounted on, for revalidation. */
  entityType: UploadEntityType
  entityId: string
}

const validTarget = (t: MutationTarget): boolean =>
  isUuid(t.documentId) &&
  isUuid(t.entityId) &&
  (UPLOAD_ENTITY_TYPES as readonly string[]).includes(t.entityType)

/**
 * Share or un-share one document with a portal audience. Manager+ — the
 * guard_document_visibility trigger (0006) refuses this for anyone below
 * manager, so the gate here mirrors the database rather than inventing one.
 */
export async function setDocumentVisibility(
  target: MutationTarget,
  audience: "tenant" | "owner",
  visible: boolean
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly || !validTarget(target)) return { ok: false }

  const column = audience === "tenant" ? "visible_to_tenant" : "visible_to_owner"

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("documents")
    .update({ [column]: visible })
    .eq("id", target.documentId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle()

  if (error || !data) {
    if (error) console.error("[documents:visibility]", error.message)
    return { ok: false }
  }

  revalidatePath(detailPath(target.entityType, target.entityId))
  return { ok: true }
}

/**
 * Soft delete, manager+ (0006: the staff update policy pins deleted_at null on
 * both sides, so only documents_manager_update can set the stamp). Paired with
 * restore for the Undo toast (§8.16). The object's bytes stay in the bucket,
 * exactly as a replaced expense invoice's do.
 */
export async function softDeleteDocument(
  target: MutationTarget
): Promise<{ ok: boolean }> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly || !validTarget(target)) return { ok: false }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("documents")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", target.documentId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle()

  if (error || !data) {
    if (error) console.error("[documents:delete]", error.message)
    return { ok: false }
  }

  revalidatePath(detailPath(target.entityType, target.entityId))
  return { ok: true }
}

export async function restoreDocument(
  target: MutationTarget
): Promise<{ ok: boolean }> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly || !validTarget(target)) return { ok: false }

  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("documents")
    .update({ deleted_at: null, deleted_by: null })
    .eq("id", target.documentId)
    .select("id")
    .maybeSingle()

  if (error || !data) {
    if (error) console.error("[documents:restore]", error.message)
    return { ok: false }
  }

  revalidatePath(detailPath(target.entityType, target.entityId))
  return { ok: true }
}
