"use server"

import { revalidatePath } from "next/cache"

import { requireSessionUser } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The scope selector's server surface. Every read and write runs under the
 * caller's own session, so RLS (saved_views_self_* in 0034) is the real
 * boundary: a user only ever touches their own rows, in their own org, and the
 * parent checks in the policies refuse any building or owner reference from
 * outside it — nothing here trusts an id from the client beyond what the
 * policy will admit.
 *
 * Everything fails SOFT. The scope is chrome, not a record: an office whose
 * database does not carry 0034 yet (or a transient failure) must degrade to
 * "the scope simply does not persist", never to a crashed header. Every action
 * catches, logs and answers { ok: false }, and the client keeps its optimistic
 * state or reverts quietly.
 */

export type ScopeKind = "all" | "building" | "owner"

export type ScopeInput = {
  type: ScopeKind
  buildingId?: string | null
  ownerId?: string | null
}

const MAX_NAME = 80

const uuidish = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Normalise a client scope to exactly what the table stores, or null. */
const cleanScope = (
  scope: ScopeInput
): { scope_type: ScopeKind; building_id: string | null; owner_id: string | null } | null => {
  if (scope.type === "building") {
    if (!scope.buildingId || !uuidish.test(scope.buildingId)) return null
    return { scope_type: "building", building_id: scope.buildingId, owner_id: null }
  }
  if (scope.type === "owner") {
    if (!scope.ownerId || !uuidish.test(scope.ownerId)) return null
    return { scope_type: "owner", building_id: null, owner_id: scope.ownerId }
  }
  if (scope.type === "all") {
    return { scope_type: "all", building_id: null, owner_id: null }
  }
  return null
}

/** Deactivate every scope row of the caller. No active row means "All". */
const deactivateAll = async (
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  userId: string
) =>
  supabase
    .from("saved_views")
    .update({ is_active: false })
    .eq("user_id", userId)
    .eq("is_active", true)

/**
 * Persist the header's current scope: rewrite the caller's one implicit
 * (name-less) row in place and make it the active one — or, for "All",
 * simply leave no row active.
 */
export const setScope = async (scope: ScopeInput): Promise<{ ok: boolean }> => {
  try {
    const user = await requireSessionUser()
    const clean = cleanScope(scope)
    if (!clean) return { ok: false }

    const supabase = await createServerSupabase()
    const { error: offError } = await deactivateAll(supabase, user.id)
    if (offError) throw offError

    if (clean.scope_type !== "all") {
      // Update-then-insert against the one name-less row (unique in 0034):
      // PostgREST upsert cannot name a partial index, and two statements under
      // the same unique index are just as race-safe.
      const { data: updated, error: updateError } = await supabase
        .from("saved_views")
        .update({ ...clean, is_active: true })
        .eq("user_id", user.id)
        .is("name", null)
        .select("id")
      if (updateError) throw updateError
      if (!updated || updated.length === 0) {
        const { error: insertError } = await supabase
          .from("saved_views")
          .insert({ org_id: user.orgId, user_id: user.id, ...clean, is_active: true })
        if (insertError) throw insertError
      }
    }

    revalidatePath("/", "layout")
    return { ok: true }
  } catch (error) {
    console.error("[scope:set]", (error as Error).message)
    return { ok: false }
  }
}

/** Make a saved view the active scope. RLS refuses ids that are not the caller's. */
export const activateView = async (id: string): Promise<{ ok: boolean }> => {
  try {
    const user = await requireSessionUser()
    if (!uuidish.test(id)) return { ok: false }

    const supabase = await createServerSupabase()
    const { error: offError } = await deactivateAll(supabase, user.id)
    if (offError) throw offError

    const { data, error } = await supabase
      .from("saved_views")
      .update({ is_active: true })
      .eq("id", id)
      .select("id")
    if (error) throw error
    if (!data || data.length === 0) return { ok: false }

    revalidatePath("/", "layout")
    return { ok: true }
  } catch (error) {
    console.error("[scope:activate]", (error as Error).message)
    return { ok: false }
  }
}

/**
 * Save the current scope as a named view, and make it the active one — saving
 * is a statement of "this is what I look at", so the header keeps showing it.
 */
export const saveView = async (
  name: string,
  scope: ScopeInput
): Promise<{ ok: boolean; id?: string }> => {
  try {
    const user = await requireSessionUser()
    const clean = cleanScope(scope)
    const trimmed = name.trim()
    if (!clean || clean.scope_type === "all") return { ok: false }
    if (trimmed.length === 0 || trimmed.length > MAX_NAME) return { ok: false }

    const supabase = await createServerSupabase()
    const { error: offError } = await deactivateAll(supabase, user.id)
    if (offError) throw offError

    const { data, error } = await supabase
      .from("saved_views")
      .insert({
        org_id: user.orgId,
        user_id: user.id,
        name: trimmed,
        ...clean,
        is_active: true,
      })
      .select("id")
      .single()
    if (error) throw error

    revalidatePath("/", "layout")
    return { ok: true, id: (data as { id: string }).id }
  } catch (error) {
    console.error("[scope:save]", (error as Error).message)
    return { ok: false }
  }
}

/** Rename one of the caller's saved views. */
export const renameView = async (id: string, name: string): Promise<{ ok: boolean }> => {
  try {
    await requireSessionUser()
    const trimmed = name.trim()
    if (!uuidish.test(id) || trimmed.length === 0 || trimmed.length > MAX_NAME) {
      return { ok: false }
    }

    const supabase = await createServerSupabase()
    const { data, error } = await supabase
      .from("saved_views")
      .update({ name: trimmed })
      .eq("id", id)
      .not("name", "is", null)
      .select("id")
    if (error) throw error
    if (!data || data.length === 0) return { ok: false }

    revalidatePath("/", "layout")
    return { ok: true }
  } catch (error) {
    console.error("[scope:rename]", (error as Error).message)
    return { ok: false }
  }
}

/**
 * Delete one of the caller's saved views. If it was the active scope, no row
 * is active afterwards, which the whole surface reads as "All properties".
 */
export const deleteView = async (id: string): Promise<{ ok: boolean }> => {
  try {
    await requireSessionUser()
    if (!uuidish.test(id)) return { ok: false }

    const supabase = await createServerSupabase()
    const { error } = await supabase
      .from("saved_views")
      .delete()
      .eq("id", id)
      .not("name", "is", null)
    if (error) throw error

    revalidatePath("/", "layout")
    return { ok: true }
  } catch (error) {
    console.error("[scope:delete]", (error as Error).message)
    return { ok: false }
  }
}
