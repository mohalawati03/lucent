"use server"

import { revalidatePath } from "next/cache"

import { requireSessionUser } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * SAVED LIST VIEWS — "Overdue in Al Khuwair", named once and returned to in one
 * click — persisted in the table that already exists for exactly this.
 *
 * ── why saved_views and not a new table ─────────────────────────────────────
 * 0034 ships `saved_views` for the workspace scope selector, and it was written
 * with this step in mind: `scope_type` already admits 'custom' ("reserved for
 * filter-bag views a later step may save; nothing writes it yet") and there is
 * already a `filters jsonb` column, granted for insert, update and select, with
 * the same per-user RLS. So a list view is one row:
 *
 *     scope_type = 'custom'
 *     name       = what the person called it
 *     filters    = { list: "units", query: "status=vacant&building=…" }
 *     is_active  = false          ← never the workspace scope; see below
 *
 * A view is the QUERY STRING, named. Nothing is interpreted here: the bar hands
 * over the URL it produced and gets the same URL back, so a filter added to a
 * page next month is savable the day it ships without a migration.
 *
 * ── is_active is deliberately never set ─────────────────────────────────────
 * `is_active` is the SCOPE SELECTOR's state — the one building or owner the
 * whole workspace is narrowed to, restored on the next visit, and unique per
 * user by a partial index. A list view is a filter on ONE page, not a scope, so
 * it never claims that row. Which view is "on" is read from the URL instead,
 * where the truth already is.
 *
 * ── the RLS story ───────────────────────────────────────────────────────────
 * Untouched. Every statement runs under the caller's session; saved_views_self_*
 * (0034) restricts each of them to the caller's own rows in their own org while
 * they hold a property role, and building_id/owner_id are left null here, which
 * app.parent_in_current_org admits by construction. Nothing in this file could
 * widen what its caller may see even if it tried to.
 *
 * ── failure is soft, except where a person asked for an artifact ────────────
 * Saving and deleting REPORT failure, because there the person asked for a name
 * to exist and would otherwise believe it does. An office whose database does
 * not carry 0034 gets "that could not be saved", never a crashed list.
 */

const MAX_NAME = 80
/** A query string longer than this is not a view anybody named on purpose. */
const MAX_QUERY = 800

/** The lists allowed to own views. One today; it grows as lists adopt the bar. */
const LISTS = new Set(["units"])

const uuidish = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Postgres' unique_violation: this person already has a view with that name. */
const isDuplicate = (error: { code?: string } | null) => error?.code === "23505"

export async function saveListView(
  list: string,
  name: string,
  query: string
): Promise<{ ok: boolean; id?: string; reason?: "duplicate" }> {
  try {
    const user = await requireSessionUser()
    const trimmed = name.trim()
    if (!LISTS.has(list)) return { ok: false }
    if (trimmed.length === 0 || trimmed.length > MAX_NAME) return { ok: false }
    if (query.length > MAX_QUERY) return { ok: false }

    // Re-serialised rather than stored raw: whatever arrives is parsed as a
    // query string and written back as one, so nothing but key=value pairs can
    // reach the column.
    const clean = new URLSearchParams(query)
    clean.delete("after")
    clean.delete("before")

    const supabase = await createServerSupabase()
    const { data, error } = await supabase
      .from("saved_views")
      .insert({
        org_id: user.orgId,
        user_id: user.id,
        name: trimmed,
        scope_type: "custom",
        filters: { list, query: clean.toString() },
        is_active: false,
      })
      .select("id")
      .single()

    if (error) {
      if (isDuplicate(error)) return { ok: false, reason: "duplicate" }
      throw error
    }

    revalidatePath(`/${list}`)
    return { ok: true, id: (data as { id: string }).id }
  } catch (error) {
    console.error("[list-view:save]", (error as Error).message)
    return { ok: false }
  }
}

/**
 * Delete one of the caller's own list views. Constrained to `custom` rows, so
 * this can never reach the workspace scope row or a header saved view even if
 * it is handed their id.
 */
export async function deleteListView(id: string): Promise<{ ok: boolean }> {
  try {
    await requireSessionUser()
    if (!uuidish.test(id)) return { ok: false }

    const supabase = await createServerSupabase()
    const { data, error } = await supabase
      .from("saved_views")
      .delete()
      .eq("id", id)
      .eq("scope_type", "custom")
      .select("id")
    if (error) throw error
    if (!data || data.length === 0) return { ok: false }

    revalidatePath("/units")
    return { ok: true }
  } catch (error) {
    console.error("[list-view:delete]", (error as Error).message)
    return { ok: false }
  }
}
