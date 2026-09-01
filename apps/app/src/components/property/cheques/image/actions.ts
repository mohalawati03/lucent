"use server"

import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"
import { MAX_IMAGE_BYTES, chequeImagePaths } from "@/lib/storage/limits"
import { sniffJpeg, stripJpegMetadata } from "@/lib/storage/sniff"
import {
  putChequeImage,
  removeChequeImageObjects,
} from "@/lib/storage/cheque-images"

/**
 * The image capture and removal actions for a cheque (§8.2, §15). Both follow
 * the step-3 action shape: role guard (manager+, the cheque surface after 0011)
 * → read-only check → validate → mutate under the caller's session → revalidate.
 * The org_id in the storage path is taken from the SESSION (user.orgId), never
 * from the client (§15), so a forged form field cannot write into another
 * office's prefix even before the storage RLS gets a say. The cheque UPDATE that
 * links the image records itself in the audit log via the 0006 trigger.
 */

export type ChequeImageState = {
  ok: boolean
  message?:
    | "invalid"
    | "readOnly"
    | "tooLarge"
    | "notImage"
    | "notFound"
    | "server"
  /** The stored full-image key on success, for an optimistic client preview. */
  key?: string
}

const readBuffer = async (
  value: FormDataEntryValue | null
): Promise<Buffer | null> => {
  if (!(value instanceof File) || value.size === 0) return null
  return Buffer.from(await value.arrayBuffer())
}

/**
 * Store the two compressed variants for a cheque and point cheques.image_url at
 * the full key. The client sends both variants already compressed; the server
 * still re-checks each: size against MAX_IMAGE_BYTES, type by content sniff (not
 * extension), and strips any residual JPEG metadata before the bytes are written
 * (§15). A re-upload overwrites the fixed keys, so replacing an image never
 * leaves an orphan.
 */
export async function uploadChequeImage(
  chequeId: string,
  _prev: ChequeImageState,
  formData: FormData
): Promise<ChequeImageState> {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const fullRaw = await readBuffer(formData.get("full"))
  const thumbRaw = await readBuffer(formData.get("thumb"))
  if (!fullRaw || !thumbRaw) return { ok: false, message: "invalid" }

  for (const buf of [fullRaw, thumbRaw]) {
    if (buf.byteLength > MAX_IMAGE_BYTES) return { ok: false, message: "tooLarge" }
    if (!sniffJpeg(buf)) return { ok: false, message: "notImage" }
  }

  const supabase = await createServerSupabase()

  // Confirm the cheque is one this caller may see and is live. RLS would refuse
  // the link update anyway, but this turns a cross-org or stale id into a clean
  // notFound rather than storing bytes the update then fails to reference.
  const { data: cheque } = await supabase
    .from("cheques")
    .select("id")
    .eq("id", chequeId)
    .is("deleted_at", null)
    .maybeSingle()
  if (!cheque) return { ok: false, message: "notFound" }

  const full = stripJpegMetadata(fullRaw)
  const thumb = stripJpegMetadata(thumbRaw)
  const paths = chequeImagePaths(user.orgId, chequeId)

  const putFull = await putChequeImage(supabase, paths.full, full)
  if (!putFull.ok) {
    console.error("[cheque-image:upload:full]", putFull.error)
    return { ok: false, message: "server" }
  }
  const putThumb = await putChequeImage(supabase, paths.thumb, thumb)
  if (!putThumb.ok) {
    console.error("[cheque-image:upload:thumb]", putThumb.error)
    return { ok: false, message: "server" }
  }

  const { error } = await supabase
    .from("cheques")
    .update({ image_url: paths.full })
    .eq("id", chequeId)
    .is("deleted_at", null)
  if (error) {
    console.error("[cheque-image:upload:link]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/cheques")
  revalidatePath(`/cheques/${chequeId}`)
  return { ok: true, key: paths.full }
}

/**
 * Remove a cheque's image: delete both objects to reclaim quota (§8.2) and clear
 * cheques.image_url. The cheque row itself is untouched, so no financial history
 * is lost (§7).
 */
export async function removeChequeImage(
  chequeId: string
): Promise<ChequeImageState> {
  await requireProductRole("property", "manager")
  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  const supabase = await createServerSupabase()
  const { data: cheque } = await supabase
    .from("cheques")
    .select("id, image_url")
    .eq("id", chequeId)
    .is("deleted_at", null)
    .maybeSingle()
  if (!cheque) return { ok: false, message: "notFound" }

  const key = (cheque as { image_url: string | null }).image_url
  if (key) await removeChequeImageObjects(supabase, key)

  const { error } = await supabase
    .from("cheques")
    .update({ image_url: null })
    .eq("id", chequeId)
    .is("deleted_at", null)
  if (error) {
    console.error("[cheque-image:remove]", error.message)
    return { ok: false, message: "server" }
  }

  revalidatePath("/cheques")
  revalidatePath(`/cheques/${chequeId}`)
  return { ok: true }
}
