"use server"

import { randomUUID } from "crypto"
import { headers } from "next/headers"
import { revalidatePath } from "next/cache"
import { z } from "zod"

import { hasProductRole, requireProductRole } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { omrToBaisa } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { readAttributes } from "@/lib/sales/attributes"
import { MAX_UNIT_PHOTOS, UNIT_PHOTOS_BUCKET, unitPhotoKey } from "@/lib/sales/photos"
import { MAX_IMAGE_BYTES } from "@/lib/storage/limits"
import { sniffJpeg, stripJpegMetadata } from "@/lib/storage/sniff"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The sales module's office acts (0059–0062). Every one names the role it needs
 * so a refusal has a word the UI can show; the database re-checks all of it
 * (agent-only edits, own-office ids, manager-only completion and settlement).
 */

export type SalesResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? object : { data: T }))
  | { ok: false; error: "forbidden" | "readOnly" | "invalid" | "notYours" | "server"; fields?: string[] }

const gate = async (needManager = false) => {
  const user = await requireProductRole("property", "staff")
  const isManager = hasProductRole(user, "property", "manager")
  if (needManager && !isManager) return { user, isManager, refusal: { ok: false as const, error: "forbidden" as const } }
  const org = await getOrgContext()
  if (org?.isReadOnly) return { user, isManager, refusal: { ok: false as const, error: "readOnly" as const } }
  return { user, isManager, refusal: null }
}

const text = (fd: FormData, name: string, max: number): string | null => {
  const value = String(fd.get(name) ?? "").trim()
  return value === "" ? null : value.slice(0, max)
}

const percent = (fd: FormData, name: string): number | null | undefined => {
  const raw = String(fd.get(name) ?? "").trim()
  if (raw === "") return null
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined
}

const UNIT_TYPES = ["apartment", "villa", "shop", "office", "warehouse", "room", "land", "building", "farm"] as const

// ── a new listing ────────────────────────────────────────────────────────────

const listingTerms = (fd: FormData) => {
  const price = omrToBaisa(String(fd.get("asking_price_omr") ?? ""))
  const commission = percent(fd, "commission_percent")
  const share = percent(fd, "listing_share_percent")
  const fields: string[] = []
  if (price == null || price <= 0) fields.push("asking_price_omr")
  if (commission === undefined) fields.push("commission_percent")
  if (share === undefined) fields.push("listing_share_percent")
  return {
    fields,
    row: {
      asking_price_baisa: price ?? 0,
      commission_percent: commission ?? null,
      listing_share_percent: share ?? 50,
      title_en: text(fd, "title_en", 140),
      title_ar: text(fd, "title_ar", 140),
      description_en: text(fd, "description_en", 4000),
      description_ar: text(fd, "description_ar", 4000),
      published: String(fd.get("published") ?? "") === "on",
      notes: text(fd, "notes", 4000),
    },
  }
}

/**
 * List a property for sale. Either a unit the office already holds (mode
 * "unit") or a property on its own — a villa, a plot, a farm, a whole
 * building — created here as a standalone site holding one unit (mode
 * "standalone"). Staff list for themselves; a manager may name the agent.
 */
export async function createListing(
  _prev: unknown,
  fd: FormData
): Promise<SalesResult<{ id: string }>> {
  const { user, isManager, refusal } = await gate()
  if (refusal) return refusal

  const mode = String(fd.get("mode") ?? "unit")
  const terms = listingTerms(fd)
  const fields = [...terms.fields]

  let agent = String(fd.get("agent_user_id") ?? "").trim() || user.id
  if (!isManager) agent = user.id

  const supabase = await createServerSupabase()
  let unitId = String(fd.get("unit_id") ?? "").trim()

  if (mode === "standalone") {
    const type = String(fd.get("type") ?? "")
    const name = text(fd, "property_name", 200)
    const area = text(fd, "area", 120)
    if (!(UNIT_TYPES as readonly string[]).includes(type)) fields.push("type")
    if (!name) fields.push("property_name")
    if (!area) fields.push("area")
    const attrs = readAttributes(type, (n) => fd.get(n))
    fields.push(...attrs.invalid.map((k) => `attr_${k}`))
    if (fields.length > 0) return { ok: false, error: "invalid", fields }

    const buildingId = randomUUID()
    const { error: bErr } = await supabase.from("buildings").insert({
      id: buildingId,
      org_id: user.orgId,
      name_en: name,
      name_ar: text(fd, "property_name_ar", 200),
      area,
      governorate: text(fd, "governorate", 120),
      kind: "standalone",
      // its own sale tab works on its unit page too
      sale_enabled: true,
    })
    if (bErr) {
      console.error("[sales:create:site]", bErr.message)
      return { ok: false, error: "server" }
    }
    unitId = randomUUID()
    const bedrooms = Number(fd.get("bedrooms"))
    const bathrooms = Number(fd.get("bathrooms"))
    const areaSqm = Number(String(fd.get("area_sqm") ?? "").replace(/[,\s]/g, ""))
    const { error: uErr } = await supabase.from("units").insert({
      id: unitId,
      org_id: user.orgId,
      building_id: buildingId,
      unit_number: name!.slice(0, 40),
      type,
      bedrooms: Number.isInteger(bedrooms) && bedrooms > 0 ? bedrooms : null,
      bathrooms: Number.isInteger(bathrooms) && bathrooms > 0 ? bathrooms : null,
      area_sqm: Number.isFinite(areaSqm) && areaSqm > 0 ? areaSqm : null,
      attributes: attrs.values,
      status: "vacant",
    })
    if (uErr) {
      console.error("[sales:create:unit]", uErr.message)
      await supabase.from("buildings").update({ deleted_at: new Date().toISOString() }).eq("id", buildingId)
      return { ok: false, error: "server" }
    }
  } else {
    if (!/^[0-9a-f-]{36}$/i.test(unitId)) fields.push("unit_id")
    if (fields.length > 0) return { ok: false, error: "invalid", fields }
  }

  const { data, error } = await supabase
    .from("unit_sale_listings")
    .insert({ org_id: user.orgId, unit_id: unitId, agent_user_id: agent, ...terms.row })
    .select("id")
    .single()
  if (error || !data) {
    console.error("[sales:create:listing]", error?.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/sales")
  return { ok: true, data: { id: data.id as string } }
}

export async function updateListing(
  listingId: string,
  _prev: unknown,
  fd: FormData
): Promise<SalesResult> {
  const { isManager, refusal } = await gate()
  if (refusal) return refusal
  const terms = listingTerms(fd)
  if (terms.fields.length > 0) return { ok: false, error: "invalid", fields: terms.fields }

  const update: Record<string, unknown> = { ...terms.row, updated_at: new Date().toISOString() }
  if (isManager) {
    const agent = String(fd.get("agent_user_id") ?? "").trim()
    update.agent_user_id = agent === "" ? null : agent
  }
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("unit_sale_listings")
    .update(update)
    .eq("id", listingId)
    .select("id")
  if (error) {
    console.error("[sales:update]", error.message)
    return { ok: false, error: "server" }
  }
  // The policy admits only the listing's agent or a manager: no row is "not yours".
  if (!data || data.length === 0) return { ok: false, error: "notYours" }
  revalidatePath(`/sales/${listingId}`)
  revalidatePath("/sales")
  return { ok: true }
}

export async function setListingPublished(listingId: string, published: boolean): Promise<SalesResult> {
  const { refusal } = await gate()
  if (refusal) return refusal
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("unit_sale_listings")
    .update({ published, updated_at: new Date().toISOString() })
    .eq("id", listingId)
    .select("id")
  if (error) {
    console.error("[sales:publish]", error.message)
    return { ok: false, error: "server" }
  }
  if (!data || data.length === 0) return { ok: false, error: "notYours" }
  revalidatePath(`/sales/${listingId}`)
  revalidatePath("/sales")
  return { ok: true }
}

export async function withdrawListing(listingId: string): Promise<SalesResult> {
  const { refusal } = await gate()
  if (refusal) return refusal
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("withdraw_sale_listing", { p_listing_id: listingId })
  if (error) {
    if (/not yours/i.test(error.message)) return { ok: false, error: "notYours" }
    console.error("[sales:withdraw]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath(`/sales/${listingId}`)
  revalidatePath("/sales")
  return { ok: true }
}

/** Complete with the closing agent named (manager): commission split, unit sold. */
export async function completeListingSale(
  listingId: string,
  _prev: unknown,
  fd: FormData
): Promise<SalesResult> {
  const { refusal } = await gate(true)
  if (refusal) return refusal
  const price = omrToBaisa(String(fd.get("sold_price_omr") ?? ""))
  if (price == null || price < 0) return { ok: false, error: "invalid", fields: ["sold_price_omr"] }
  const buyer = String(fd.get("buyer_owner_id") ?? "").trim()
  const closer = String(fd.get("closing_agent_id") ?? "").trim()
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("complete_unit_sale", {
    p_listing_id: listingId,
    p_sold_price_baisa: price,
    p_buyer_owner_id: buyer === "" ? null : buyer,
    p_closing_agent_id: closer === "" ? null : closer,
  })
  if (error) {
    console.error("[sales:complete]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath(`/sales/${listingId}`)
  revalidatePath("/sales")
  revalidatePath("/commissions")
  return { ok: true }
}

// ── availability ─────────────────────────────────────────────────────────────

const availabilitySchema = z.enum(["available", "reserved", "sold"])

export async function setAvailability(
  unitId: string,
  status: string,
  note: string | null
): Promise<SalesResult> {
  const { refusal } = await gate()
  if (refusal) return refusal
  const parsed = availabilitySchema.safeParse(status)
  if (!parsed.success) return { ok: false, error: "invalid" }
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("set_unit_availability", {
    p_unit_id: unitId,
    p_status: parsed.data,
    p_note: note?.trim().slice(0, 500) || null,
  })
  if (error) {
    if (/stays sold/i.test(error.message)) return { ok: false, error: "invalid" }
    console.error("[sales:availability]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/sales")
  revalidatePath(`/units/${unitId}`)
  return { ok: true }
}

// ── photos ───────────────────────────────────────────────────────────────────

/**
 * Add photos to a property. The browser re-encodes each one to a JPEG through
 * a canvas first (no EXIF, no GPS leave the phone); here every file is sniffed
 * as a JPEG, stripped again and capped, then stored under the office's own
 * prefix. The row's insert policy pins the path and the agent rule.
 */
export async function uploadUnitPhotos(unitId: string, fd: FormData): Promise<SalesResult<{ added: number }>> {
  const { user, refusal } = await gate()
  if (refusal) return refusal
  const files = fd.getAll("photo").filter((v): v is File => v instanceof File && v.size > 0)
  if (files.length === 0) return { ok: false, error: "invalid" }

  const supabase = await createServerSupabase()
  const { count } = await supabase
    .from("unit_photos")
    .select("id", { count: "exact", head: true })
    .eq("unit_id", unitId)
  const room = MAX_UNIT_PHOTOS - (count ?? 0)
  if (room <= 0) return { ok: false, error: "invalid" }

  let position = count ?? 0
  let added = 0
  for (const file of files.slice(0, room)) {
    if (file.size > MAX_IMAGE_BYTES) continue
    const buf = Buffer.from(await file.arrayBuffer())
    if (!sniffJpeg(buf)) continue
    const id = randomUUID()
    const key = unitPhotoKey(user.orgId, unitId, id)
    const { error: putErr } = await supabase.storage
      .from(UNIT_PHOTOS_BUCKET)
      .upload(key, stripJpegMetadata(buf), { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" })
    if (putErr) {
      console.error("[sales:photos:upload]", putErr.message)
      continue
    }
    const { error: rowErr } = await supabase
      .from("unit_photos")
      .insert({ id, org_id: user.orgId, unit_id: unitId, path: key, position })
    if (rowErr) {
      console.error("[sales:photos:row]", rowErr.message)
      await supabase.storage.from(UNIT_PHOTOS_BUCKET).remove([key])
      if (/row-level security/i.test(rowErr.message)) return { ok: false, error: "notYours" }
      continue
    }
    position += 1
    added += 1
  }
  revalidatePath(`/units/${unitId}`)
  revalidatePath("/sales", "layout")
  return added > 0 ? { ok: true, data: { added } } : { ok: false, error: "invalid" }
}

export async function deleteUnitPhoto(photoId: string): Promise<SalesResult> {
  const { refusal } = await gate()
  if (refusal) return refusal
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.from("unit_photos").delete().eq("id", photoId).select("path, unit_id")
  if (error) {
    console.error("[sales:photos:delete]", error.message)
    return { ok: false, error: "server" }
  }
  const row = data?.[0] as { path: string; unit_id: string } | undefined
  if (!row) return { ok: false, error: "notYours" }
  await supabase.storage.from(UNIT_PHOTOS_BUCKET).remove([row.path])
  revalidatePath("/sales", "layout")
  return { ok: true }
}

/** Make a photo the cover: it moves to position 0 and the rest follow in order. */
export async function makeCoverPhoto(unitId: string, photoId: string): Promise<SalesResult> {
  const { refusal } = await gate()
  if (refusal) return refusal
  const supabase = await createServerSupabase()
  const { data } = await supabase
    .from("unit_photos")
    .select("id")
    .eq("unit_id", unitId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true })
  const ids = ((data ?? []) as { id: string }[]).map((r) => r.id)
  if (!ids.includes(photoId)) return { ok: false, error: "invalid" }
  const ordered = [photoId, ...ids.filter((id) => id !== photoId)]
  for (const [position, id] of ordered.entries()) {
    const { error } = await supabase
      .from("unit_photos")
      .update({ position, updated_at: new Date().toISOString() })
      .eq("id", id)
    if (error) {
      if (/row-level security|permission/i.test(error.message)) return { ok: false, error: "notYours" }
      console.error("[sales:photos:cover]", error.message)
      return { ok: false, error: "server" }
    }
  }
  revalidatePath("/sales", "layout")
  return { ok: true }
}

// ── sending a property to a customer ─────────────────────────────────────────

/** Record that a property was sent to a customer (the WhatsApp tap itself is the browser's). */
export async function recordShown(buyerId: string, listingId: string): Promise<SalesResult> {
  const { user, refusal } = await gate()
  if (refusal) return refusal
  const supabase = await createServerSupabase()
  const { error } = await supabase.from("buyer_activities").insert({
    org_id: user.orgId,
    buyer_id: buyerId,
    listing_id: listingId,
    kind: "shown",
    body: "WhatsApp",
  })
  if (error) {
    console.error("[sales:shown]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath(`/sales/${listingId}`)
  revalidatePath(`/buyers/${buyerId}`)
  return { ok: true }
}

/** The public page a listing lives at, on this office's own address. */
export async function publicListingUrl(saleNumber: string): Promise<string> {
  return `${requestOrigin(await headers())}/listings/${encodeURIComponent(saleNumber)}`
}
