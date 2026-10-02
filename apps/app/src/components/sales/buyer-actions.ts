"use server"

import { revalidatePath } from "next/cache"

import { hasProductRole, requireProductRole } from "@/lib/auth"
import { omrToBaisa } from "@/lib/format"
import { getOrgContext } from "@/lib/org"
import { ACTIVITY_KINDS, BUYER_SOURCES, BUYER_STATUSES, OUTCOMES } from "@/lib/sales/vocab"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The customer record's acts (0060). Any staff member files and works a
 * customer — it is the office's shared list, the one the founder's page says
 * "today lives in the manager's phone". The database keeps the agent a
 * colleague and the history append-only.
 */

export type BuyerResult =
  | { ok: true; id?: string }
  | { ok: false; error: "readOnly" | "invalid" | "server"; fields?: string[] }


const gate = async () => {
  const user = await requireProductRole("property", "staff")
  const org = await getOrgContext()
  return { user, isManager: hasProductRole(user, "property", "manager"), readOnly: Boolean(org?.isReadOnly) }
}

const text = (fd: FormData, name: string, max: number): string | null => {
  const value = String(fd.get(name) ?? "").trim()
  return value === "" ? null : value.slice(0, max)
}

const list = (fd: FormData, name: string, max: number): string[] =>
  fd
    .getAll(name)
    .flatMap((v) => String(v).split(","))
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, max)
    .map((v) => v.slice(0, 80))

const readBuyer = (fd: FormData) => {
  const fields: string[] = []
  const name = text(fd, "name", 200)
  if (!name) fields.push("name")
  const min = String(fd.get("budget_min_omr") ?? "").trim()
  const max = String(fd.get("budget_max_omr") ?? "").trim()
  const minB = min === "" ? null : omrToBaisa(min)
  const maxB = max === "" ? null : omrToBaisa(max)
  if (min !== "" && minB == null) fields.push("budget_min_omr")
  if (max !== "" && maxB == null) fields.push("budget_max_omr")
  if (minB != null && maxB != null && minB > maxB) fields.push("budget_max_omr")
  const beds = String(fd.get("bedrooms_min") ?? "").trim()
  const bedsN = beds === "" ? null : Number(beds)
  if (bedsN != null && !(Number.isInteger(bedsN) && bedsN >= 0 && bedsN <= 20)) fields.push("bedrooms_min")
  const purpose = String(fd.get("purpose") ?? "live") === "invest" ? "invest" : "live"
  const sourceRaw = String(fd.get("source") ?? "office")
  const source = (BUYER_SOURCES as readonly string[]).includes(sourceRaw) ? sourceRaw : "office"
  const agent = String(fd.get("agent_user_id") ?? "").trim()
  return {
    fields,
    row: {
      name,
      phone: text(fd, "phone", 40),
      email: text(fd, "email", 200),
      purpose,
      wants_types: list(fd, "wants_types", 16),
      areas: list(fd, "areas", 20),
      budget_min_baisa: minB,
      budget_max_baisa: maxB,
      bedrooms_min: bedsN,
      source,
      agent_user_id: agent === "" ? null : agent,
      notes: text(fd, "notes", 4000),
    },
  }
}

export async function createBuyer(_prev: BuyerResult | null, fd: FormData): Promise<BuyerResult> {
  const { user, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const { fields, row } = readBuyer(fd)
  if (fields.length > 0) return { ok: false, error: "invalid", fields }
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("buyers")
    .insert({ org_id: user.orgId, ...row, agent_user_id: row.agent_user_id ?? user.id })
    .select("id")
    .single()
  if (error || !data) {
    console.error("[buyers:create]", error?.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/buyers")
  return { ok: true, id: data.id as string }
}

export async function updateBuyer(buyerId: string, _prev: BuyerResult | null, fd: FormData): Promise<BuyerResult> {
  const { readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const { fields, row } = readBuyer(fd)
  if (fields.length > 0) return { ok: false, error: "invalid", fields }
  const statusRaw = String(fd.get("status") ?? "active")
  const status = (BUYER_STATUSES as readonly string[]).includes(statusRaw) ? statusRaw : "active"
  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("buyers")
    .update({ ...row, status, updated_at: new Date().toISOString() })
    .eq("id", buyerId)
  if (error) {
    console.error("[buyers:update]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath(`/buyers/${buyerId}`)
  revalidatePath("/buyers")
  return { ok: true, id: buyerId }
}

export async function addBuyerActivity(buyerId: string, _prev: BuyerResult | null, fd: FormData): Promise<BuyerResult> {
  const { user, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const kindRaw = String(fd.get("kind") ?? "note")
  const kind = (ACTIVITY_KINDS as readonly string[]).includes(kindRaw) ? kindRaw : "note"
  const outcomeRaw = String(fd.get("outcome") ?? "")
  const outcome = (OUTCOMES as readonly string[]).includes(outcomeRaw) ? outcomeRaw : null
  const body = text(fd, "body", 2000)
  const listing = String(fd.get("listing_id") ?? "").trim()
  if (!body && !outcome) return { ok: false, error: "invalid", fields: ["body"] }
  const supabase = await createServerSupabase()
  const { error } = await supabase.from("buyer_activities").insert({
    org_id: user.orgId,
    buyer_id: buyerId,
    kind,
    outcome,
    body,
    listing_id: /^[0-9a-f-]{36}$/i.test(listing) ? listing : null,
  })
  if (error) {
    console.error("[buyers:activity]", error.message)
    return { ok: false, error: "server" }
  }
  // An outcome of "bought" closes the customer as won.
  if (outcome === "bought") {
    await supabase.from("buyers").update({ status: "won", updated_at: new Date().toISOString() }).eq("id", buyerId)
  }
  revalidatePath(`/buyers/${buyerId}`)
  return { ok: true, id: buyerId }
}

export async function removeBuyer(buyerId: string): Promise<BuyerResult> {
  const { user, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("buyers")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", buyerId)
  if (error) {
    console.error("[buyers:remove]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/buyers")
  return { ok: true }
}

/** Settle or reopen one commission share (manager). */
export async function setCommissionStatus(commissionId: string, collected: boolean): Promise<BuyerResult> {
  const { isManager, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  if (!isManager) return { ok: false, error: "invalid" }
  const supabase = await createServerSupabase()
  const { error } = await supabase.rpc("set_commission_status", {
    p_commission_id: commissionId,
    p_status: collected ? "collected" : "pending",
  })
  if (error) {
    console.error("[commissions:status]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/commissions")
  return { ok: true }
}
