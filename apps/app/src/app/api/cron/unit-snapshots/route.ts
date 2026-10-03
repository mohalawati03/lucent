import { NextResponse } from "next/server"

import type { Locale } from "@/i18n/config"
import { buildInvoiceEmail } from "@/lib/billing/emails"
import { loadBillingMessages, orgDisplayName, orgOwnerRecipients } from "@/lib/billing/dispatch"
import { publicEnv } from "@/lib/env"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The unit meter's nightly job (§11, the October 2026 price list, 0064), run at
 * 00:00 Muscat time. In order, because each step reads what the last one wrote:
 *
 *   1. EVERY night: public.run_unit_archive_rules() — sold units whose rule has
 *      come due (the last instalment cleared, the paperwork grace of a sale paid
 *      in full, 60 days on an uncollected sale, or the 1st after the office
 *      stopped managing it) are archived, unless a guard still holds them. It
 *      runs first so a unit due on the 1st is archived BEFORE that 1st's count.
 *   2. On the 1st (2nd and 3rd as a catch-up): public.take_unit_snapshot() —
 *      one count per office per Muscat month, active and archived apart (0027,
 *      idempotent by a per-office, per-month guard).
 *   3. Right after the count: public.run_midterm_billing() — an annual term
 *      whose count rose owes the increase for the months left; over 20 OMR it
 *      is invoiced now (idempotent per office per month), and the owners are
 *      told the same way a renewal invoice tells them.
 *   4. Then public.run_ramp_credits() (0066) — an annual term in a ramp-up
 *      month banks that month's saving, credited at its renewal (once per
 *      office per month).
 *
 * Protected by CRON_SECRET exactly as the other cron routes. It runs estate-wide,
 * so it uses the service role (every one of these is a billing job).
 *
 * WHEN (0053, the refund policy's promise): Vercel's cron speaks UTC, so it runs
 * every day at 20:00 UTC — midnight in Muscat.
 *
 * Configure in apps/app/vercel.json:
 *   { "path": "/api/cron/unit-snapshots", "schedule": "0 20 * * *" }  // 00:00 Muscat
 */
export const dynamic = "force-dynamic"

/** The day of the month in Muscat at this instant (UTC+4, no daylight saving). */
const muscatDay = (now: Date) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Muscat", day: "numeric" }).format(now))

type OrgRow = {
  id: string
  slug: string
  name_en: string
  name_ar: string
  default_language: string | null
}

type InvoiceRow = {
  invoice_number: string
  total_baisa: number | string
  due_at: string | null
}

const run = async (request: Request) => {
  const secret = process.env.CRON_SECRET
  const auth = request.headers.get("authorization")
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 })
  }

  const supabase = createAdminClient()

  // 1. The archive rules, nightly. A failure here must not cost the 1st its
  //    count, so it is reported and the job goes on.
  const { data: archived, error: rulesError } = await supabase.rpc("run_unit_archive_rules")
  if (rulesError) console.error("[cron:unit-snapshots:archive-rules]", rulesError.message)

  if (muscatDay(new Date()) > 3) {
    return NextResponse.json({ ok: !rulesError, archived: archived ?? null, counted: "not the start of a Muscat month" })
  }

  // 2. The count.
  const { data: inserted, error } = await supabase.rpc("take_unit_snapshot")
  if (error) {
    console.error("[cron:unit-snapshots]", error.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // 3. Annual additions, and the owners told of any invoice it raised.
  const { data: raised, error: midtermError } = await supabase.rpc("run_midterm_billing")
  if (midtermError) {
    console.error("[cron:unit-snapshots:midterm]", midtermError.message)
    return NextResponse.json({ ok: false, archived, inserted }, { status: 500 })
  }

  // 4. An annual ramp-up's monthly saving, banked for the renewal. Reported,
  //    never fatal: the credit is idempotent and the next morning retries it.
  const { data: credits, error: creditError } = await supabase.rpc("run_ramp_credits")
  if (creditError) console.error("[cron:unit-snapshots:ramp-credits]", creditError.message)

  const invoices = (raised as { invoice_id: string; org_id: string }[] | null) ?? []
  const channel = resolveEmailChannel()
  let emailed = 0
  for (const { invoice_id: invoiceId, org_id: orgId } of invoices) {
    const [{ data: orgData }, { data: invoiceData }] = await Promise.all([
      supabase
        .from("organizations")
        .select("id, slug, name_en, name_ar, default_language")
        .eq("id", orgId)
        .maybeSingle(),
      supabase
        .from("subscription_invoices")
        .select("invoice_number, total_baisa, due_at")
        .eq("id", invoiceId)
        .maybeSingle(),
    ])
    const org = orgData as OrgRow | null
    const invoice = invoiceData as InvoiceRow | null
    if (!org || !invoice) continue

    const fallbackLocale: Locale = org.default_language === "ar" ? "ar" : "en"
    const recipients = await orgOwnerRecipients(supabase, org.id, fallbackLocale)
    for (const r of recipients) {
      const messages = await loadBillingMessages(r.locale)
      const email = buildInvoiceEmail(r.locale, messages, {
        orgName: orgDisplayName(org, r.locale),
        invoiceNumber: invoice.invoice_number,
        totalBaisa: Number(invoice.total_baisa),
        dueAt: invoice.due_at,
        url: `${publicEnv().protocol}://${org.slug}.${publicEnv().rootDomain}/settings/subscription`,
      })
      const result = await channel.send({ to: r.email, ...email })
      if (result.ok && !result.skipped) emailed += 1
    }
  }

  return NextResponse.json({
    ok: !rulesError,
    archived: archived ?? null,
    inserted,
    midtermInvoices: invoices.length,
    rampCredits: credits ?? null,
    emailed,
  })
}

export const GET = run
export const POST = run
