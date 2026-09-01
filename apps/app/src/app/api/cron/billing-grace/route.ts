import { NextResponse } from "next/server"

import type { Locale } from "@/i18n/config"
import { buildDunningEmail, type DunningStage } from "@/lib/billing/emails"
import { loadBillingMessages, orgDisplayName, orgOwnerRecipients } from "@/lib/billing/dispatch"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The daily dunning + grace sweep (§11). A failed payment opens a 14-day grace
 * (public.mark_subscription_past_due, 0027). This cron walks that window:
 *
 *   • escalating reminders on grace days 0, 3 and 7,
 *   • a final warning on day 10 (the "manual call" flag), and
 *   • at day 14, public.run_billing_grace_sweep() drops the org to read_only —
 *     data fully visible, nothing editable, never locked out, never deleted. That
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

  for (const org of pastDue) {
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

  return NextResponse.json({
    ok: true,
    channel: channel.name,
    live: channel.live,
    reminded,
    movedToReadOnly: flipped,
  })
}

export const GET = run
export const POST = run
