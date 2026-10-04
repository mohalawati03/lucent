import { NextResponse } from "next/server"

import type { Locale } from "@/i18n/config"
import { flushAdminNotifications } from "@/lib/billing/admin-notify"
import {
  buildDunningEmail,
  subscriptionEndedEmail,
  type DunningStage,
} from "@/lib/billing/emails"
import { loadBillingMessages, orgDisplayName, orgOwnerRecipients } from "@/lib/billing/dispatch"
import { listDemoOrgIds } from "@/lib/demo-orgs"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The daily dunning + grace sweep (§11). A failed payment opens a 14-day grace
 * (public.mark_subscription_past_due, 0027). This cron walks that window:
 *
 *   • escalating reminders on grace days 0, 3 and 7,
 *   • a final warning on day 10 (the "manual call" flag), and
 *   • at day 14, public.run_billing_grace_sweep() drops the org to read_only —
 *     data fully visible, nothing editable, never locked out, never deleted. The
 *     same sweep ends a free week that ran out (0071) and queues the founder's
 *     day-5 and day-7 reminders, which leave by email at the end of this run. That
 *     one state change is all it takes: app.org_is_writable() (0006) already
 *     refuses every write for read_only, so the whole customer app flips with no
 *     extra work.
 *
 * The read-only flip is authoritative and idempotent (an org already read_only is
 * no longer past_due, so it is not touched again). Reminders are best-effort and
 * paced by the once-daily schedule. CRON_SECRET-guarded, service-role; email
 * degrades to a no-op without RESEND_API_KEY.
 *
 * Configure in apps/app/vercel.json:
 *   { "path": "/api/cron/billing-grace", "schedule": "0 3 * * *" }
 */
export const dynamic = "force-dynamic"

const DAY = 86_400_000
const GRACE_DAYS = 14

type PastDueRow = {
  id: string
  name_en: string
  name_ar: string
  default_language: string | null
  grace_period_ends_at: string
}

/** Which reminder, if any, grace-day `n` triggers. */
const stageForDay = (n: number): DunningStage | null =>
  n === 0 || n === 3 || n === 7 ? "reminder" : n === 10 ? "final" : null

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const supabase = createAdminClient()
  const channel = resolveEmailChannel()
  const now = Date.now()

  // 1. Reminders for orgs currently inside a grace window.
  const { data: pastDueData, error: pdErr } = await supabase
    .from("organizations")
    .select("id, name_en, name_ar, default_language, grace_period_ends_at")
    .eq("subscription_status", "past_due")
    .not("grace_period_ends_at", "is", null)

  if (pdErr) {
    console.error("[cron:billing-grace]", pdErr.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  const pastDue = (pastDueData as PastDueRow[] | null) ?? []
  let reminded = 0

  // Demo offices are never dunned (0043/0046) — nobody real is behind them.
  const demoOrgIds = await listDemoOrgIds(supabase)

  for (const org of pastDue) {
    if (demoOrgIds.has(org.id)) continue
    const graceEnd = new Date(org.grace_period_ends_at).getTime()
    const graceStart = graceEnd - GRACE_DAYS * DAY
    const dayNumber = Math.floor((now - graceStart) / DAY)
    const stage = stageForDay(dayNumber)
    if (!stage) continue

    const daysLeft = Math.max(0, Math.ceil((graceEnd - now) / DAY))
    const fallbackLocale: Locale = org.default_language === "ar" ? "ar" : "en"
    const recipients = await orgOwnerRecipients(supabase, org.id, fallbackLocale)

    for (const r of recipients) {
      const messages = await loadBillingMessages(r.locale)
      const email = buildDunningEmail(r.locale, messages, {
        orgName: orgDisplayName(org, r.locale),
        stage,
        daysLeft,
        graceEndsAt: org.grace_period_ends_at,
      })
      const result = await channel.send({ to: r.email, ...email })
      if (result.ok && !result.skipped) reminded += 1
    }
  }

  // 2. The authoritative day-14 transition to read_only.
  const { data: flipped, error: sweepErr } = await supabase.rpc("run_billing_grace_sweep")
  if (sweepErr) {
    console.error("[cron:billing-grace:sweep]", sweepErr.message)
    return NextResponse.json({ ok: false, reminded }, { status: 500 })
  }

  // 3. Requested cancellations whose paid term has now ended (0041). The RPC
  // does the cancelling — refund window, retention deadline, audit row, all
  // 0027's cancel_subscription — and hands back the ids so the owners can be
  // told their subscription has ended as they asked. Pre-0041 the function is
  // simply not there (42883 / PGRST202): log and skip, never fail the sweep
  // that already ran above.
  let cancelled = 0
  let cancellationNoticed = 0
  const { data: sweepData, error: cancelErr } = await supabase.rpc(
    "run_pending_cancellation_sweep"
  )
  if (cancelErr) {
    if (cancelErr.code === "42883" || cancelErr.code === "PGRST202") {
      console.info("[cron:billing-grace] cancellation sweep not deployed (pre-0041); skipped")
    } else {
      console.error("[cron:billing-grace:cancellations]", cancelErr.message)
    }
  } else {
    const cancelledIds =
      ((sweepData as { cancelled_org_ids?: string[] } | null)?.cancelled_org_ids ?? []).filter(
        (id): id is string => typeof id === "string"
      )
    cancelled = cancelledIds.length

    for (const orgId of cancelledIds) {
      if (demoOrgIds.has(orgId)) continue
      const { data: orgRow } = await supabase
        .from("organizations")
        .select("id, name_en, name_ar, default_language, current_period_end")
        .eq("id", orgId)
        .maybeSingle()
      const org = orgRow as {
        id: string
        name_en: string
        name_ar: string
        default_language: string | null
        current_period_end: string | null
      } | null
      if (!org) continue

      const fallbackLocale: Locale = org.default_language === "ar" ? "ar" : "en"
      const recipients = await orgOwnerRecipients(supabase, org.id, fallbackLocale)
      for (const r of recipients) {
        const messages = await loadBillingMessages(r.locale)
        const email = subscriptionEndedEmail(r.locale, messages, {
          orgName: orgDisplayName(org, r.locale),
          endedOn: org.current_period_end,
        })
        const result = await channel.send({ to: r.email, ...email })
        if (result.ok && !result.skipped) cancellationNoticed += 1
      }
    }
  }

  // The free-week reminders the sweep queued (0071), to the founder now —
  // the morning of their day — rather than on the next hourly flush.
  const alerts = await flushAdminNotifications()

  return NextResponse.json({
    ok: true,
    channel: channel.name,
    live: channel.live,
    reminded,
    movedToReadOnly: flipped,
    cancelled,
    cancellationNoticed,
    alerts,
  })
}

export const GET = run
export const POST = run
