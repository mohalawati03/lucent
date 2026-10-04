import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { isLocale, type Locale } from "@/i18n/config"
import { displayName } from "@/lib/format"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"

import { adminNewCheckoutRequest, type EmailContent, type Messages } from "./emails"
import { isPlan, planPriceBaisa, type Plan } from "./pricing"

/**
 * Shared plumbing for the billing crons: loading a language's message tree once,
 * and resolving an org's owner recipients (§2 gives billing to the org owner).
 * Kept out of the route files so the three crons stay thin and testable.
 */

const messageCache = new Map<Locale, Messages>()

/** messages/{locale}.json, memoised per process. */
export const loadBillingMessages = async (locale: Locale): Promise<Messages> => {
  const cached = messageCache.get(locale)
  if (cached) return cached
  const messages = (await import(`../../../messages/${locale}.json`)).default as Messages
  messageCache.set(locale, messages)
  return messages
}

export type Recipient = { email: string; locale: Locale }

type OwnerRow = { users: { email: string | null; language: string | null } | null }

/**
 * The org owners' email addresses and languages — the people §2 gives the billing
 * relationship to. Runs under the admin (service-role) client because a cron
 * reads across the estate; falls back to the org's default language when a user
 * has none. Addresses without an email are dropped.
 */
export const orgOwnerRecipients = async (
  supabase: SupabaseClient,
  orgId: string,
  fallbackLocale: Locale
): Promise<Recipient[]> => {
  const { data } = await supabase
    .from("user_product_roles")
    .select("users(email, language)")
    .eq("org_id", orgId)
    .eq("role", "owner")

  const rows = (data as OwnerRow[] | null) ?? []
  const seen = new Set<string>()
  const recipients: Recipient[] = []
  for (const row of rows) {
    const email = row.users?.email
    if (!email || seen.has(email)) continue
    seen.add(email)
    recipients.push({
      email,
      locale: isLocale(row.users?.language) ? (row.users!.language as Locale) : fallbackLocale,
    })
  }
  return recipients
}

export type OrgNameRow = { name_en: string; name_ar: string }

export const orgDisplayName = (org: OrgNameRow, locale: Locale): string =>
  displayName(org.name_en, org.name_ar, locale)

// ── founder notifications (checkout + payment events) ────────────────────────

/**
 * Mail one piece of internal content to the founder's inbox. The address comes
 * from ADMIN_NOTIFY_EMAIL (see .env.example); with it unset the call is a
 * quiet skip, and even with it set the mail still leaves through the same
 * NotificationChannel as everything else — which is a logging no-op without
 * RESEND_API_KEY, so nothing is ever sent from dev or CI.
 */
export const sendAdminNotification = async (
  content: EmailContent
): Promise<{ ok: boolean; skipped?: boolean }> => {
  const to = process.env.ADMIN_NOTIFY_EMAIL
  if (!to) {
    console.info(`[billing:admin-notify] ADMIN_NOTIFY_EMAIL not set; skipping: ${content.subject}`)
    return { ok: true, skipped: true }
  }
  const channel = resolveEmailChannel()
  return channel.send({ to, ...content })
}

export type CheckoutRequestCycle = "monthly" | "annual"

/** A checkout request as this layer reads it, whatever 0038 finally names the columns. */
export type CheckoutRequestRecord = {
  id: string
  name: string
  email: string | null
  phone: string | null
  officeName: string | null
  cycle: CheckoutRequestCycle
  /** 0071: the plan the visitor chose; null on a request from before the flat plans. */
  plan: Plan | null
  /** 0071: a free week asked for — no card, no payment. */
  trial: boolean
  status: string
  /** The language the visitor checked out in — what provisioning stamps on the
   *  org and what the owner-invitation email is written in. */
  locale: Locale
  createdAt: string | null
  notifiedAt: string | null
  /** 0041's lifecycle columns, null on a database that predates them. */
  requestedSlug: string | null
  provisionedOrgId: string | null
  processedAt: string | null
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value : null

/**
 * A deliberately loose reading of a checkout_requests row. The 0038 migration
 * may land after this code does, so instead of pinning one column list (and
 * erroring on any other), each field is resolved from the plausible names in
 * order. Once 0038 is applied and settled, this can collapse to the real
 * column names. The admin Subscribers page reads through the same mapper, so
 * the page and the notifier can never show two different requests.
 */
export const looseCheckoutRequest = (row: Record<string, unknown>): CheckoutRequestRecord => ({
  id: String(row.id ?? ""),
  name: text(row.full_name) ?? text(row.name) ?? text(row.contact_name) ?? "",
  email: text(row.email) ?? text(row.contact_email),
  phone: text(row.phone) ?? text(row.phone_number) ?? text(row.contact_phone),
  officeName:
    text(row.office_name) ?? text(row.office) ?? text(row.company_name) ?? text(row.company),
  cycle:
    (text(row.plan_cycle) ?? text(row.billing_cycle) ?? text(row.cycle)) === "annual"
      ? "annual"
      : "monthly",
  plan: isPlan(row.plan) ? row.plan : null,
  trial: row.trial === true,
  status: text(row.status) ?? "new",
  locale: text(row.locale) === "ar" ? "ar" : "en",
  createdAt: text(row.created_at) ?? text(row.submitted_at) ?? text(row.inserted_at),
  notifiedAt: text(row.notified_at),
  // 0041's lifecycle columns; a pre-0041 row simply carries nulls, which every
  // reader treats as "no slug asked for, nothing processed yet".
  requestedSlug: text(row.requested_slug),
  provisionedOrgId: text(row.provisioned_org_id),
  processedAt: text(row.processed_at),
})

/**
 * The server-side hook for the checkout flow: sweep the checkout requests the
 * founder has not been told about yet, mail each one to ADMIN_NOTIFY_EMAIL,
 * and stamp `notified_at` so the next run does not repeat it.
 *
 * Defensive on every edge: no ADMIN_NOTIFY_EMAIL, no checkout_requests table
 * (0038 unapplied), or no notified_at column all resolve to a quiet no-op with
 * a note, never a throw — safe to call from anywhere. A row is stamped ONLY
 * after a genuine delivery (ok and not skipped), so the dev no-op channel
 * leaves rows unstamped and the first live run picks them all up, exactly the
 * un-stamped-retries contract the notifications digest uses.
 *
 * WIRING is a maintainer decision left open on purpose: the natural home is a
 * CRON_SECRET-guarded route at apps/app/src/app/api/cron/checkout-notify/
 * (mirroring the billing crons), or a direct call at the end of the checkout
 * flow's server action once that lands.
 */
export const processNewCheckoutRequests = async (): Promise<{
  ok: boolean
  checked: number
  notified: number
  note?: string
}> => {
  if (!process.env.ADMIN_NOTIFY_EMAIL) {
    return { ok: true, checked: 0, notified: 0, note: "ADMIN_NOTIFY_EMAIL not set; skipped" }
  }

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from("checkout_requests")
    .select("*")
    .is("notified_at", null)
    .limit(50)

  if (error) {
    // The table is not there yet (0038 unapplied) or notified_at is missing —
    // a quiet skip, so the caller keeps working in every environment.
    console.info(`[billing:admin-notify] checkout_requests unavailable: ${error.message}`)
    return { ok: true, checked: 0, notified: 0, note: "checkout_requests unavailable" }
  }

  const rows = ((data ?? []) as Record<string, unknown>[]).map(looseCheckoutRequest)
  let notified = 0

  for (const row of rows) {
    if (!row.id) continue
    const content = adminNewCheckoutRequest({
      name: row.name,
      email: row.email,
      phone: row.phone,
      officeName: row.officeName,
      cycle: row.cycle,
      plan: row.plan,
      trial: row.trial,
      totalBaisa: row.plan ? planPriceBaisa(row.plan, row.cycle) : null,
      requestedAt: row.createdAt,
    })
    const result = await sendAdminNotification(content)
    if (!result.ok || result.skipped) continue

    const { error: stampErr } = await supabase
      .from("checkout_requests")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", row.id)
    if (!stampErr) notified += 1
  }

  return { ok: true, checked: rows.length, notified }
}
