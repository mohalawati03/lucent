import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { listDemoOrgIds } from "@/lib/demo-orgs"

import { resolveEmailChannel, type NotificationChannel } from "./channel"
import { emailEnabled, type EmailPrefs } from "./types"

/**
 * The daily email digest (§8.13). One email per user, aggregating the
 * notifications they have not yet read and that have not yet been through a
 * digest cycle, respecting that user's per-type email preferences.
 *
 * Idempotency is by the emailed_at stamp, exactly as generation is idempotent by
 * dedupe_key: a row that has been through a digest cycle carries emailed_at and
 * is never picked again, so re-running the cron the same day (or twice in a
 * minute) sends nothing a second time. A user is stamped only when their cycle
 * SUCCEEDS — a failed send leaves the rows un-stamped so the next run retries
 * them rather than silently dropping the mail.
 *
 * This runs under the service role (the admin client) because it reads every
 * user's address and preferences across the estate; it is a cron job, not a
 * client action.
 */

type DigestRow = {
  id: string
  org_id: string
  user_id: string
  type: string
  title_en: string
  title_ar: string
  created_at: string
  users: {
    email: string | null
    language: string | null
    notification_email_prefs: EmailPrefs | null
  } | null
}

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
  )

/** One digest email's subject and body in the recipient's language. */
const renderDigest = (
  language: "en" | "ar",
  items: { title: string; created_at: string }[]
): { subject: string; html: string; text: string } => {
  const ar = language === "ar"
  const heading = ar ? "إشعارات لوسنت" : "Your Lucent notifications"
  const count = items.length
  const subject = ar
    ? `${heading}: ${count} ${count === 1 ? "إشعار" : "إشعارات"}`
    : `${heading}: ${count} new`

  const lines = items.map((i) => {
    const date = new Date(i.created_at).toLocaleDateString(ar ? "en-GB" : "en-GB")
    return { title: i.title, date }
  })

  const html =
    `<div dir="${ar ? "rtl" : "ltr"}" style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#111">` +
    `<h2 style="font-size:18px;margin:0 0 12px">${escapeHtml(heading)}</h2>` +
    `<ul style="padding-${ar ? "right" : "left"}:18px;margin:0">` +
    lines.map((l) => `<li>${escapeHtml(l.title)} <span style="color:#777">(${l.date})</span></li>`).join("") +
    `</ul></div>`

  const text = `${heading}\n\n` + lines.map((l) => `- ${l.title} (${l.date})`).join("\n")
  return { subject, html, text }
}

export type DigestResult = {
  channel: string
  live: boolean
  usersConsidered: number
  emailsSent: number
  notificationsStamped: number
}

export const runDailyDigest = async (
  supabase: SupabaseClient,
  channel: NotificationChannel = resolveEmailChannel()
): Promise<DigestResult> => {
  // Undigested (emailed_at null) and unread (read_at null): the backlog a person
  // has neither seen in the centre nor been emailed about yet.
  const { data, error } = await supabase
    .from("notifications")
    .select(
      "id, org_id, user_id, type, title_en, title_ar, created_at, users!inner(email, language, notification_email_prefs)"
    )
    .is("emailed_at", null)
    .is("read_at", null)
    .order("created_at", { ascending: true })

  if (error) {
    console.error("[notifications:digest]", error.message)
    throw new Error(error.message)
  }

  const rows = (data ?? []) as unknown as DigestRow[]
  // Demo offices (the template and every visitor's copy) are fictional people
  // at fictional addresses: their backlog is stamped as processed below, but
  // never mailed.
  const demoOrgIds = await listDemoOrgIds(supabase)

  // Group the backlog by recipient.
  const byUser = new Map<string, DigestRow[]>()
  for (const row of rows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, [])
    byUser.get(row.user_id)!.push(row)
  }

  let emailsSent = 0
  let notificationsStamped = 0
  const stampIds: string[] = []

  for (const [, userRows] of byUser) {
    const user = userRows[0].users
    const prefs = user?.notification_email_prefs ?? {}
    const language = user?.language === "ar" ? "ar" : "en"

    // Only the types this user still wants emailed go in the mail; the rest are
    // still marked processed so they do not clog every future scan.
    const emailable = userRows.filter((r) => emailEnabled(prefs, r.type))

    let cycleOk = true
    if (emailable.length > 0 && user?.email && !demoOrgIds.has(userRows[0].org_id)) {
      const { subject, html, text } = renderDigest(
        language,
        emailable.map((r) => ({
          title: language === "ar" ? r.title_ar : r.title_en,
          created_at: r.created_at,
        }))
      )
      const result = await channel.send({ to: user.email, subject, html, text })
      cycleOk = result.ok
      if (result.ok && !result.skipped) emailsSent += 1
    }

    // Stamp the whole considered backlog for this user only when the cycle held.
    if (cycleOk) stampIds.push(...userRows.map((r) => r.id))
  }

  if (stampIds.length > 0) {
    const nowIso = new Date().toISOString()
    // Chunked so a very large backlog does not exceed URL length on the IN filter.
    for (let i = 0; i < stampIds.length; i += 500) {
      const chunk = stampIds.slice(i, i + 500)
      const { error: upErr } = await supabase
        .from("notifications")
        .update({ emailed_at: nowIso })
        .in("id", chunk)
      if (upErr) {
        console.error("[notifications:digest:stamp]", upErr.message)
        break
      }
      notificationsStamped += chunk.length
    }
  }

  return {
    channel: channel.name,
    live: channel.live,
    usersConsidered: byUser.size,
    emailsSent,
    notificationsStamped,
  }
}
