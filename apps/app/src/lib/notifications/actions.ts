"use server"

import { revalidatePath } from "next/cache"

import { requireSessionUser } from "@/lib/auth"
import { createServerSupabase } from "@/lib/supabase/server"

import { NOTIFICATION_TYPES, type EmailPrefs, type NotificationRow } from "./types"

/**
 * The notification centre's server surface (§8.13). Every read and write here
 * runs under the caller's own session, so RLS (notifications_self_select /
 * notifications_self_update, 0006) is the real boundary — a member can only ever
 * list or mark their own rows, and none of these actions trusts an id or an
 * org from the client beyond what the policy will admit.
 */

/** The reader's most recent notifications, newest first, plus the unread count. */
export const listNotifications = async (
  limit = 30
): Promise<{ items: NotificationRow[]; unread: number }> => {
  const supabase = await createServerSupabase()

  const [listRes, countRes] = await Promise.all([
    supabase
      .from("notifications")
      .select(
        "id, type, title_en, title_ar, body_en, body_ar, entity_type, entity_id, read_at, created_at"
      )
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .is("read_at", null),
  ])

  if (listRes.error) {
    console.error("[notifications:list]", listRes.error.message)
    return { items: [], unread: 0 }
  }
  return {
    items: (listRes.data ?? []) as NotificationRow[],
    unread: countRes.count ?? 0,
  }
}

/** Mark one notification read. RLS refuses ids that are not the caller's own. */
export const markNotificationRead = async (id: string): Promise<{ ok: boolean }> => {
  const supabase = await createServerSupabase()
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .is("read_at", null)
  if (error) {
    console.error("[notifications:markRead]", error.message)
    return { ok: false }
  }
  revalidatePath("/", "layout")
  return { ok: true }
}

/** Mark every unread notification of the caller read. */
export const markAllNotificationsRead = async (): Promise<{ ok: boolean }> => {
  const user = await requireSessionUser()
  const supabase = await createServerSupabase()
  // user_id is pinned so the update matches the self-update policy exactly and
  // never depends on the WHERE alone.
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("read_at", null)
  if (error) {
    console.error("[notifications:markAllRead]", error.message)
    return { ok: false }
  }
  revalidatePath("/", "layout")
  return { ok: true }
}

/**
 * Save which trigger types the caller wants emailed (§8.13, per-user). Only the
 * known type keys are stored, coerced to booleans, so a hand-posted payload
 * cannot smuggle arbitrary jsonb into the column. RLS (users_self_update) pins
 * the write to the caller's own row.
 */
export const updateEmailPrefs = async (
  prefs: EmailPrefs
): Promise<{ ok: boolean }> => {
  const user = await requireSessionUser()
  const supabase = await createServerSupabase()

  const clean: Record<string, boolean> = {}
  for (const type of NOTIFICATION_TYPES) {
    clean[type] = prefs[type] === true
  }

  const { error } = await supabase
    .from("users")
    .update({ notification_email_prefs: clean })
    .eq("id", user.id)
  if (error) {
    console.error("[notifications:prefs]", error.message)
    return { ok: false }
  }
  revalidatePath("/settings/notifications")
  return { ok: true }
}
