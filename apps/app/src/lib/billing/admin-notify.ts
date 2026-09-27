import "server-only"

import { publicEnv } from "@/lib/env"
import { createAdminClient } from "@/lib/supabase/admin"

import { sendAdminNotification } from "./dispatch"
import { adminNotificationEmail } from "./emails"

/**
 * Email every one of Lucent's own notifications (0047's admin_notifications)
 * that has not been emailed yet, and stamp it. The same rows are the admin
 * surface's notification centre, so the founder sees each event twice over:
 * in the inbox, and in the bell.
 *
 * Called right after the events that create notifications (a partner
 * signing up, a referral attaching, a client being provisioned) and from the
 * hourly sweep, which catches anything a request could not send. Quiet in
 * every degraded state: no ADMIN_NOTIFY_EMAIL, no mail key (the channel is a
 * logging no-op — rows are then left unstamped so a later run with a key
 * still delivers them), or a database without 0047.
 */
export const flushAdminNotifications = async (): Promise<{ sent: number; note?: string }> => {
  if (!process.env.ADMIN_NOTIFY_EMAIL) return { sent: 0, note: "ADMIN_NOTIFY_EMAIL not set" }

  try {
    const admin = createAdminClient()
    const { data, error } = await admin
      .from("admin_notifications")
      .select("id, title_en, body_en, link")
      .is("emailed_at", null)
      .order("created_at", { ascending: true })
      .limit(25)
    if (error) return { sent: 0, note: "admin_notifications unavailable" }

    const { protocol, rootDomain } = publicEnv()
    let sent = 0
    for (const row of (data ?? []) as {
      id: string
      title_en: string
      body_en: string | null
      link: string | null
    }[]) {
      const url = row.link ? `${protocol}://admin.${rootDomain}${row.link}` : null
      const result = await sendAdminNotification(
        adminNotificationEmail({ title: row.title_en, body: row.body_en, url })
      )
      if (!result.ok || result.skipped) continue
      const { error: stampError } = await admin
        .from("admin_notifications")
        .update({ emailed_at: new Date().toISOString() })
        .eq("id", row.id)
      if (!stampError) sent += 1
    }
    return { sent }
  } catch (caught) {
    console.error("[admin:notify]", caught)
    return { sent: 0, note: "flush failed" }
  }
}
