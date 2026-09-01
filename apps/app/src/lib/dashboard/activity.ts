import type { NotificationRow } from "@/lib/notifications/types"
import { createServerSupabase } from "@/lib/supabase/server"

/**
 * The Overview's activity feed (#11-12, "activity reads as a timeline").
 *
 * WHY NOTIFICATIONS AND NOT audit_log. Both exist. `public.audit_log` is
 * manager-only and its rows are filtered per entity type by
 * app.can_read_audit_entity, so a staff member would meet an empty timeline and
 * a manager would meet a list whose shape changes row by row.
 * `public.notifications` is SELF-scoped by notifications_self_select: every role
 * has one, it already carries a bilingual title and body, a read flag and an
 * entity to click through to, and a member can only ever see their own rows. So
 * the timeline is honest for everybody without a single new grant, policy or
 * migration.
 *
 * A plain RLS-scoped read under the caller's own session — no org filter is
 * passed and none is needed; the policy is the boundary (§4). A failure returns
 * an empty list, so the widget goes quiet rather than taking the page down.
 */
export const getActivityFeed = async (limit = 6): Promise<NotificationRow[]> => {
  const supabase = await createServerSupabase()
  const { data, error } = await supabase
    .from("notifications")
    .select(
      "id, type, title_en, title_ar, body_en, body_ar, entity_type, entity_id, read_at, created_at"
    )
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error) {
    console.error("[dashboard:activity]", error.message)
    return []
  }
  return (data ?? []) as NotificationRow[]
}
