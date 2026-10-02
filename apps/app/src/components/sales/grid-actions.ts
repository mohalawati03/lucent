"use server"

import { revalidatePath } from "next/cache"

import { hasProductRole, getSessionUser } from "@/lib/auth"
import { getOrgContext } from "@/lib/org"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The availability grid's reads and moves (0059, 0062), for both sides of it.
 * The developer's go through their four definer doors and nothing else; the
 * office's read its own tables under its own RLS and move through
 * set_unit_availability. Either way every move is logged by the database.
 */

export type GridUnit = {
  id: string
  unitNumber: string
  floor: number | null
  type: string
  bedrooms: number | null
  areaSqm: number | null
  availability: "available" | "reserved" | "sold"
  priceBaisa: number | null
}

export type GridChange = {
  unitNumber: string
  from: string
  to: string
  kind: string
  who: string | null
  note: string | null
  at: string
}

export type GridSnapshot = { units: GridUnit[]; changes: GridChange[] }

type GridRow = {
  unit_id: string
  unit_number: string
  floor: number | null
  unit_type: string
  bedrooms: number | null
  area_sqm: number | null
  availability: GridUnit["availability"]
  asking_price_baisa: number | null
}

export async function loadGrid(buildingId: string, side: "developer" | "office"): Promise<GridSnapshot | null> {
  const supabase = await createServerSupabase()

  if (side === "developer") {
    const [grid, changes] = await Promise.all([
      supabase.rpc("developer_grid", { p_building_id: buildingId }),
      supabase.rpc("developer_recent_changes", { p_building_id: buildingId }),
    ])
    if (grid.error) return null
    return {
      units: ((grid.data ?? []) as GridRow[]).map((r) => ({
        id: r.unit_id,
        unitNumber: r.unit_number,
        floor: r.floor,
        type: r.unit_type,
        bedrooms: r.bedrooms,
        areaSqm: r.area_sqm == null ? null : Number(r.area_sqm),
        availability: r.availability,
        priceBaisa: r.asking_price_baisa == null ? null : Number(r.asking_price_baisa),
      })),
      changes: ((changes.data ?? []) as {
        unit_number: string
        from_status: string
        to_status: string
        changed_by_kind: string
        changed_by_name: string | null
        note: string | null
        created_at: string
      }[])
        .slice(0, 30)
        .map((c) => ({
          unitNumber: c.unit_number,
          from: c.from_status,
          to: c.to_status,
          kind: c.changed_by_kind,
          who: c.changed_by_name,
          note: c.note,
          at: c.created_at,
        })),
    }
  }

  const user = await getSessionUser()
  if (!user || !hasProductRole(user, "property", "staff")) return null
  const [unitsRes, listingsRes, logRes] = await Promise.all([
    supabase
      .from("units")
      .select("id, unit_number, floor, type, bedrooms, area_sqm, availability")
      .eq("building_id", buildingId)
      .is("deleted_at", null)
      .order("floor", { ascending: true, nullsFirst: true })
      .order("unit_number", { ascending: true }),
    supabase
      .from("unit_sale_listings")
      .select("unit_id, asking_price_baisa")
      .is("deleted_at", null)
      .in("status", ["for_sale", "under_offer"]),
    supabase
      .from("unit_availability_log")
      .select("from_status, to_status, changed_by_kind, changed_by, note, created_at, developer_id, units!inner(unit_number, building_id)")
      .eq("units.building_id", buildingId)
      .order("created_at", { ascending: false })
      .limit(30),
  ])
  const prices = new Map(((listingsRes.data ?? []) as { unit_id: string; asking_price_baisa: number }[]).map((l) => [l.unit_id, Number(l.asking_price_baisa)]))
  type LogRow = {
    from_status: string
    to_status: string
    changed_by_kind: string
    changed_by: string | null
    note: string | null
    created_at: string
    units: { unit_number: string } | null
  }
  const log = (logRes.data ?? []) as unknown as LogRow[]
  const who = new Map<string, string>()
  const ids = [...new Set(log.map((l) => l.changed_by).filter((x): x is string => Boolean(x)))]
  if (ids.length > 0) {
    const [usersRes, membersRes] = await Promise.all([
      supabase.from("users").select("id, name").in("id", ids),
      supabase.from("developer_members").select("portal_user_id, name").in("portal_user_id", ids),
    ])
    for (const u of (usersRes.data ?? []) as { id: string; name: string }[]) who.set(u.id, u.name)
    for (const m of (membersRes.data ?? []) as { portal_user_id: string; name: string | null }[])
      if (m.name) who.set(m.portal_user_id, m.name)
  }
  return {
    units: ((unitsRes.data ?? []) as {
      id: string
      unit_number: string
      floor: number | null
      type: string
      bedrooms: number | null
      area_sqm: number | null
      availability: GridUnit["availability"]
    }[])
      .filter((u) => !["billboard", "parking", "antenna", "atm", "vending"].includes(u.type))
      .map((u) => ({
        id: u.id,
        unitNumber: u.unit_number,
        floor: u.floor,
        type: u.type,
        bedrooms: u.bedrooms,
        areaSqm: u.area_sqm == null ? null : Number(u.area_sqm),
        availability: u.availability,
        priceBaisa: prices.get(u.id) ?? null,
      })),
    changes: log.map((l) => ({
      unitNumber: l.units?.unit_number ?? "–",
      from: l.from_status,
      to: l.to_status,
      kind: l.changed_by_kind,
      who: l.changed_by ? who.get(l.changed_by) ?? null : null,
      note: l.note,
      at: l.created_at,
    })),
  }
}

export async function moveUnit(
  unitId: string,
  status: "available" | "reserved" | "sold",
  note: string | null,
  side: "developer" | "office"
): Promise<{ ok: boolean; error?: "stays" | "server" }> {
  const supabase = await createServerSupabase()
  if (side === "office") {
    const org = await getOrgContext()
    if (org?.isReadOnly) return { ok: false, error: "server" }
  }
  const { error } =
    side === "developer"
      ? await supabase.rpc("developer_set_availability", {
          p_unit_id: unitId,
          p_status: status,
          p_note: note?.trim().slice(0, 500) || null,
        })
      : await supabase.rpc("set_unit_availability", {
          p_unit_id: unitId,
          p_status: status,
          p_note: note?.trim().slice(0, 500) || null,
        })
  if (error) {
    if (/stays sold/i.test(error.message)) return { ok: false, error: "stays" }
    console.error("[grid:move]", error.message)
    return { ok: false, error: "server" }
  }
  revalidatePath(side === "developer" ? "/developer" : "/sales")
  return { ok: true }
}
