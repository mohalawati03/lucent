"use server"

import { headers } from "next/headers"
import { revalidatePath } from "next/cache"

import { requireProductRole } from "@/lib/auth"
import { requestOrigin } from "@/lib/env"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The office's side of the developer portal (0062), manager only: who the
 * developers are, which projects each one shares, and who logs in for them.
 * A login is a 'developer_portal' invitation — minted by
 * public.create_invitation (the token exists in readable form only in the
 * link returned here, once) and redeemed by the invited address alone.
 */

export type DeveloperResult =
  | { ok: true; id?: string; link?: string }
  | { ok: false; error: "readOnly" | "invalid" | "server"; fields?: string[] }

const gate = async () => {
  const user = await requireProductRole("property", "manager")
  const org = await getOrgContext()
  return { user, readOnly: Boolean(org?.isReadOnly) }
}

const text = (fd: FormData, name: string, max: number): string | null => {
  const value = String(fd.get(name) ?? "").trim()
  return value === "" ? null : value.slice(0, max)
}

export async function saveDeveloper(
  developerId: string | null,
  _prev: DeveloperResult | null,
  fd: FormData
): Promise<DeveloperResult> {
  const { user, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const name = text(fd, "name_en", 200)
  if (!name) return { ok: false, error: "invalid", fields: ["name_en"] }
  const row = {
    name_en: name,
    name_ar: text(fd, "name_ar", 200),
    phone: text(fd, "phone", 40),
    email: text(fd, "email", 200),
    show_prices: String(fd.get("show_prices") ?? "") === "on",
  }
  const supabase = await createServerSupabase()
  if (developerId) {
    const { error } = await supabase
      .from("developers")
      .update({ ...row, updated_at: new Date().toISOString() })
      .eq("id", developerId)
    if (error) {
      console.error("[developers:update]", error.message)
      return { ok: false, error: "server" }
    }
    revalidatePath("/developers")
    return { ok: true, id: developerId }
  }
  const { data, error } = await supabase
    .from("developers")
    .insert({ org_id: user.orgId, ...row })
    .select("id")
    .single()
  if (error || !data) {
    console.error("[developers:create]", error?.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/developers")
  return { ok: true, id: data.id as string }
}

export async function removeDeveloper(developerId: string): Promise<DeveloperResult> {
  const { user, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("developers")
    .update({ deleted_at: new Date().toISOString(), deleted_by: user.id })
    .eq("id", developerId)
  if (error) {
    console.error("[developers:remove]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/developers")
  return { ok: true }
}

export async function setBuildingShared(
  developerId: string,
  buildingId: string,
  shared: boolean
): Promise<DeveloperResult> {
  const { user, readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const supabase = await createServerSupabase()
  const { error } = shared
    ? await supabase
        .from("developer_buildings")
        .upsert(
          { org_id: user.orgId, developer_id: developerId, building_id: buildingId },
          { onConflict: "developer_id,building_id", ignoreDuplicates: true }
        )
    : await supabase
        .from("developer_buildings")
        .delete()
        .eq("developer_id", developerId)
        .eq("building_id", buildingId)
  if (error) {
    console.error("[developers:share]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/developers")
  return { ok: true }
}

/** Mint a login invitation for one person at the developer; returns the link to share. */
export async function inviteDeveloperLogin(
  developerId: string,
  _prev: DeveloperResult | null,
  fd: FormData
): Promise<DeveloperResult> {
  const { readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const email = text(fd, "email", 200)?.toLowerCase() ?? null
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "invalid", fields: ["email"] }
  const supabase = await createServerSupabase()
  const { data, error } = await supabase.rpc("create_invitation", {
    p_role: "developer_portal",
    p_email: email,
    p_linked_entity_id: developerId,
  })
  const token = (data as { token: string }[] | null)?.[0]?.token
  if (error || !token) {
    console.error("[developers:invite]", error?.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/developers")
  return { ok: true, link: `${requestOrigin(await headers())}/invite/${token}` }
}

export async function revokeDeveloperLogin(memberId: string): Promise<DeveloperResult> {
  const { readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const supabase = await createServerSupabase()
  const { error } = await supabase.from("developer_members").delete().eq("id", memberId)
  if (error) {
    console.error("[developers:revoke]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/developers")
  return { ok: true }
}

/** Whether this developer sees asking prices on the grid — the office's choice. */
export async function setDeveloperShowPrices(developerId: string, show: boolean): Promise<DeveloperResult> {
  const { readOnly } = await gate()
  if (readOnly) return { ok: false, error: "readOnly" }
  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("developers")
    .update({ show_prices: show, updated_at: new Date().toISOString() })
    .eq("id", developerId)
  if (error) {
    console.error("[developers:prices]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath("/developers")
  return { ok: true }
}
