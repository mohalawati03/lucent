import { NextResponse } from "next/server"

import type { Locale } from "@/i18n/config"
import { buildInvoiceEmail } from "@/lib/billing/emails"
import { loadBillingMessages, orgDisplayName, orgOwnerRecipients } from "@/lib/billing/dispatch"
import { publicEnv } from "@/lib/env"
import { listDemoOrgIds } from "@/lib/demo-orgs"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * The renewal-invoice cron (§11): 30 days before an org's renewal, generate ONE
 * invoice (one line per active product, priced by the 0064 meter: the bracket or
 * agreed rate within the 25 / 250 OMR monthly minimum and maximum, an annual
 * term ten months for twelve) and email the owner.
 * Runs daily; each day it sweeps the orgs whose renewal falls inside the next
 * 30 days and issues any that have not been issued yet.
 *
 * Idempotent two ways: it skips an org that already has a live invoice for the
 * period BEFORE calling generation, and public.generate_subscription_invoice()
 * itself refuses a duplicate and returns the existing id — so a re-run neither
 * double-bills nor double-emails. The invoice NUMBER is assigned by the 0003
 * sequence trigger, race-safe under concurrent generation.
 *
 * CRON_SECRET-guarded and service-role (generation is revoked from client roles);
 * email degrades to a logging no-op without RESEND_API_KEY, exactly like the
 * notifications digest.
 *
 * Configure in apps/app/vercel.json:
 *   { "path": "/api/cron/subscription-invoices", "schedule": "0 2 * * *" }
 */
export const dynamic = "force-dynamic"

const DAY = 86_400_000

type OrgRow = {
  id: string
  slug: string
  name_en: string
  name_ar: string
  default_language: string | null
  current_period_end: string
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
  const channel = resolveEmailChannel()

  const now = new Date()
  const windowEnd = new Date(now.getTime() + 30 * DAY)

  // Orgs whose renewal lands inside the next 30 days. read_only and past_due orgs
  // are still billed — the invoice is how they clear the balance and come back.
  // Orgs with a pending cancellation are NOT: their term is ending on purpose,
  // and request_subscription_cancellation (0041) voided the queued renewal.
  const baseQuery = () =>
    supabase
      .from("organizations")
      .select("id, slug, name_en, name_ar, default_language, current_period_end")
      .in("subscription_status", ["active", "past_due", "read_only"])
      .not("current_period_end", "is", null)
      .gte("current_period_end", now.toISOString())
      .lte("current_period_end", windowEnd.toISOString())

  let { data: orgData, error: orgErr } = await baseQuery().eq(
    "cancel_at_period_end",
    false
  )

  if (orgErr?.code === "42703") {
    // Pre-0041 tolerance: cancel_at_period_end is not deployed yet, so no org
    // can be pending-cancel — the unfiltered query is the same set of rows.
    console.info("[cron:subscription-invoices] cancel_at_period_end not deployed; unfiltered sweep")
    ;({ data: orgData, error: orgErr } = await baseQuery())
  }

  if (orgErr) {
    console.error("[cron:subscription-invoices]", orgErr.message)
    return NextResponse.json({ ok: false }, { status: 500 })
  }

  // A demo office is never billed (0043/0046): the template and every
  // visitor's copy carry a subscription only so their pages look real.
  const demoOrgIds = await listDemoOrgIds(supabase)
  const orgs = ((orgData as OrgRow[] | null) ?? []).filter((org) => !demoOrgIds.has(org.id))
  let generated = 0
  let emailed = 0

  for (const org of orgs) {
    const periodStart = org.current_period_end.slice(0, 10)
    const fallbackLocale: Locale = org.default_language === "ar" ? "ar" : "en"

    // Idempotency guard before generation: never a second invoice for the period.
    const { data: existing } = await supabase
      .from("subscription_invoices")
      .select("id")
      .eq("org_id", org.id)
      .eq("period_start", periodStart)
      .neq("status", "void")
      .maybeSingle()
    if (existing) continue

    const { data: invoiceId, error: genErr } = await supabase.rpc(
      "generate_subscription_invoice",
      { p_org_id: org.id, p_period_start: periodStart }
    )
    if (genErr) {
      console.error(`[cron:subscription-invoices] generate ${org.id}`, genErr.message)
      continue
    }
    if (!invoiceId) continue // no active product to bill
    generated += 1

    // Notify the owner(s). The notice links the org's own Subscription tab —
    // the owner-facing page where the invoice, its PDF and the pay/renew acts
    // all live; email still degrades to no-op without a key.
    const { data: inv } = await supabase
      .from("subscription_invoices")
      .select("invoice_number, total_baisa, due_at")
      .eq("id", invoiceId)
      .maybeSingle()
    const invoice = inv as InvoiceRow | null
    if (!invoice) continue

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
    ok: true,
    channel: channel.name,
    live: channel.live,
    orgsConsidered: orgs.length,
    generated,
    emailed,
  })
}

export const GET = run
export const POST = run
