"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { getOrgContext } from "@/lib/org"
import { getPortalContext } from "@/lib/portal/tenant-context"
import { createServerSupabase } from "@/lib/supabase/server"
import { MAX_IMAGE_BYTES } from "@/lib/storage/limits"
import { sniffJpeg, stripJpegMetadata } from "@/lib/storage/sniff"
import {
  MAX_MAINTENANCE_PHOTOS,
  maintenancePhotoKey,
  putMaintenancePhoto,
  removeMaintenancePhotos,
} from "@/lib/storage/maintenance-photos"

/**
 * Raise a maintenance request from the tenant portal (§10). The write is the
 * tenant's own, under their session, so maintenance_requests_tenant_portal_insert
 * (0006) is the real gate: it pins every workflow column and proves the unit and
 * the tenant belong to the same organisation as the row (the security-round fix),
 * and app.portal_product_is_writable refuses a read-only office. This action
 * supplies only the fields §10 lets a tenant say — title, description, priority —
 * and attaches any photos through the two-step storage path (upload under the
 * tenant's prefix, then public.attach_maintenance_photos stamps the keys), because
 * the insert policy pins photo_urls to '{}' and a tenant may not write a raw URL
 * array itself.
 *
 * The tenant, org and UNIT all come from the resolved portal context, never from
 * the client (§15): the request is raised against the tenant's current unit, so a
 * forged unit_id in the form is not read at all. The policy would refuse a foreign
 * unit anyway; taking it from the context means it is never even a question.
 */

export type SubmitState = {
  ok: boolean
  message?: "invalidInput" | "noUnit" | "readOnly" | "photoRejected" | "server"
}

const schema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional().or(z.literal("")),
  priority: z.enum(["low", "normal", "urgent"]),
})

export async function submitMaintenanceRequest(
  _prev: SubmitState,
  formData: FormData
): Promise<SubmitState> {
  const context = await getPortalContext()
  if (!context) return { ok: false, message: "server" }

  const org = await getOrgContext()
  if (org?.isReadOnly) return { ok: false, message: "readOnly" }

  // The request is raised against the tenant's current unit; without one there
  // is nothing to report a fault on.
  if (!context.unit) return { ok: false, message: "noUnit" }
  const { id: unitId } = context.unit
  const orgId = context.tenant.orgId
  const tenantId = context.tenant.id

  const parsed = schema.safeParse({
    title: formData.get("title"),
    description: formData.get("description") ?? "",
    priority: formData.get("priority") ?? "normal",
  })
  if (!parsed.success) return { ok: false, message: "invalidInput" }
  const { title, description, priority } = parsed.data

  // Validate photos before writing anything: size, and type by content sniff (not
  // extension). Bytes are EXIF-stripped again server-side even though the client
  // compressor already re-encoded through a canvas (§15).
  const files = formData.getAll("photo").filter((v): v is File => v instanceof File && v.size > 0)
  if (files.length > MAX_MAINTENANCE_PHOTOS) return { ok: false, message: "photoRejected" }
  const photos: Buffer[] = []
  for (const file of files) {
    if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: "photoRejected" }
    const buf = Buffer.from(await file.arrayBuffer())
    if (!sniffJpeg(buf)) return { ok: false, message: "photoRejected" }
    photos.push(stripJpegMetadata(buf))
  }

  const supabase = await createServerSupabase()

  const { data: inserted, error: insertErr } = await supabase
    .from("maintenance_requests")
    .insert({
      org_id: orgId,
      unit_id: unitId,
      tenant_id: tenantId,
      title,
      description: description ? description : null,
      priority,
    })
    .select("id")
    .single()

  if (insertErr || !inserted) {
    console.error("[portal:maintenance:insert]", insertErr?.message)
    return { ok: false, message: "server" }
  }
  const requestId = (inserted as { id: string }).id

  // Attach photos, if any. A failure here does not undo the request — the fault
  // is reported, which is the point — it just leaves it without images and logs.
  if (photos.length > 0) {
    const keys: string[] = []
    let uploadOk = true
    for (let i = 0; i < photos.length; i++) {
      const key = maintenancePhotoKey(orgId, tenantId, requestId, i)
      const put = await putMaintenancePhoto(supabase, key, photos[i])
      if (!put.ok) {
        console.error("[portal:maintenance:photo]", put.error)
        uploadOk = false
        break
      }
      keys.push(key)
    }

    if (uploadOk && keys.length > 0) {
      const { error: attachErr } = await supabase.rpc("attach_maintenance_photos", {
        p_request_id: requestId,
        p_keys: keys,
      })
      if (attachErr) {
        console.error("[portal:maintenance:attach]", attachErr.message)
        await removeMaintenancePhotos(supabase, keys)
      }
    } else if (keys.length > 0) {
      await removeMaintenancePhotos(supabase, keys)
    }
  }

  revalidatePath("/portal/maintenance")
  return { ok: true }
}
