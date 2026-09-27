import "server-only"

import { createTranslator } from "next-intl"

import type { Locale } from "@/i18n/config"
import { formatDate, formatMoney } from "@/lib/format"

import type { BillingCycle } from "./pricing"

/**
 * The subscription-billing emails (§11, §8.13): the renewal invoice notice and
 * the dunning reminders. Copy goes through i18n like every other user-facing
 * string (§14 rule 3, incl. emails) — the caller loads messages/{locale}.json and
 * these builders resolve the "billing.email" namespace, so an invoice mailed to
 * an Arabic office reads in Arabic with Western numerals. They return the
 * {subject, html, text} shape the NotificationChannel sends; the channel itself
 * (lib/notifications/channel.ts) degrades to a logging no-op without RESEND_API_KEY.
 */

export type Messages = Record<string, unknown>

type LooseTranslator = (key: string, values?: Record<string, string | number>) => string

const dir = (locale: Locale) => (locale === "ar" ? "rtl" : "ltr")

const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;"
  )

const shell = (locale: Locale, heading: string, paragraphs: string[]): string =>
  `<div dir="${dir(locale)}" style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#111">` +
  `<h2 style="font-size:18px;margin:0 0 12px">${escapeHtml(heading)}</h2>` +
  paragraphs.map((p) => `<p style="margin:0 0 10px">${p}</p>`).join("") +
  `</div>`

export type EmailContent = { subject: string; html: string; text: string }

/**
 * The renewal-invoice notice, mailed 30 days before renewal. Carries the invoice
 * number, the total (baisa → OMR through lib/format), the due date and a link to
 * the PDF on Lucent letterhead.
 */
export const buildInvoiceEmail = (
  locale: Locale,
  messages: Messages,
  input: { orgName: string; invoiceNumber: string; totalBaisa: number; dueAt: string | null; url: string | null }
): EmailContent => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "billing.email.invoice",
  }) as unknown as LooseTranslator

  const total = formatMoney(input.totalBaisa, locale)
  const due = formatDate(input.dueAt, locale)
  const subject = t("subject", { number: input.invoiceNumber })
  const heading = t("greeting", { org: input.orgName })
  const body = t("body", { number: input.invoiceNumber, total, due })
  const link = input.url
    ? `<p style="margin:14px 0"><a href="${escapeHtml(input.url)}" style="color:#3C4FA6">${escapeHtml(t("viewButton"))}</a></p>`
    : ""
  const closing = t("closing")

  const html = shell(locale, heading, [escapeHtml(body), link, escapeHtml(closing)].filter(Boolean))
  const text = `${heading}\n\n${body}\n${input.url ? `${t("viewButton")}: ${input.url}\n` : ""}\n${closing}`
  return { subject, html, text }
}

export type DunningStage = "reminder" | "final"

/**
 * A dunning reminder (grace days 0/3/7) or the final warning (day 10, before the
 * day-14 read-only drop). `daysLeft` is how many days of grace remain; the copy
 * warns that the account moves to read-only — never locked out, never deleted —
 * at the end of the window (§11).
 */
export const buildDunningEmail = (
  locale: Locale,
  messages: Messages,
  input: { orgName: string; stage: DunningStage; daysLeft: number; graceEndsAt: string | null }
): EmailContent => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "billing.email.reminder",
  }) as unknown as LooseTranslator

  const ends = formatDate(input.graceEndsAt, locale)
  const subject = t(input.stage === "final" ? "finalSubject" : "subject")
  const heading = t("greeting", { org: input.orgName })
  const body = t("body", { days: input.daysLeft, ends })
  const warn = t(input.stage === "final" ? "finalWarning" : "warning")
  const closing = t("closing")

  const html = shell(locale, heading, [escapeHtml(body), escapeHtml(warn), escapeHtml(closing)])
  const text = `${heading}\n\n${body}\n${warn}\n\n${closing}`
  return { subject, html, text }
}

// ── the checkout seam ─────────────────────────────────────────────────────────
// A checkout request is a form submission from the marketing site: an office
// asking to subscribe, before any org row exists. Two mails come out of it —
// the founder's heads-up (below, English only: internal mail for one reader)
// and the customer's confirmation (buildCheckoutConfirmationEmail, EN+AR
// through the same billing.email i18n pattern as every other customer mail).
// The builders only build; dispatch stays with sendAdminNotification /
// processNewCheckoutRequests in ./dispatch.ts, behind the NotificationChannel
// that no-ops without RESEND_API_KEY.

/**
 * The founder's heads-up when a new checkout request lands. Deliberately
 * English-only and outside the i18n tree: this is internal mail to
 * ADMIN_NOTIFY_EMAIL, not customer-facing copy. The total is computed by the
 * CALLER through lib/billing/pricing so this builder can never disagree with
 * the ledger's arithmetic.
 */
export const adminNewCheckoutRequest = (input: {
  name: string
  email: string | null
  phone: string | null
  officeName: string | null
  cycle: BillingCycle
  units: number
  totalBaisa: number
  requestedAt: string | null
}): EmailContent => {
  const who = input.officeName?.trim() || input.name
  const subject = `New Lucent checkout request: ${who}`
  const heading = "New checkout request"
  const contact = [input.email, input.phone].filter(Boolean).join(" · ")
  const per = input.cycle === "annual" ? "per year" : "per month"
  const lines = [
    `${input.name}${input.officeName?.trim() ? ` · ${input.officeName.trim()}` : ""}`,
    contact,
    `Plan: ${input.cycle} · ${input.units} units · ${formatMoney(input.totalBaisa, "en")} ${per}`,
    `Received: ${formatDate(input.requestedAt, "en")}`,
    "Review it on the admin Subscribers page.",
  ].filter(Boolean)

  const html = shell("en", heading, lines.map(escapeHtml))
  const text = `${heading}\n\n${lines.join("\n")}`
  return { subject, html, text }
}

/**
 * The founder's heads-up on a payment event — a renewal paid, a renewal that
 * failed, a mid-term add invoiced. English-only internal mail, same as above.
 * `event` is a short human label; the Tap gateway is stubbed until
 * TAP_SECRET_KEY exists, so today's callers are the billing crons, and the
 * gateway's webhook handler joins them when the keys arrive.
 */
/**
 * One of Lucent's own notifications (0047's admin_notifications) as an email
 * to the founder: the title, the line beneath it, and a link straight to the
 * admin page it concerns. English, like every founder-facing mail.
 */
export const adminNotificationEmail = (input: {
  title: string
  body: string | null
  url: string | null
}): EmailContent => {
  const paragraphs = [
    input.body ? escapeHtml(input.body) : "",
    input.url
      ? `<a href="${escapeHtml(input.url)}" style="color:#1f3b73">Open in the admin surface</a>`
      : "",
  ].filter(Boolean)
  return {
    subject: `Lucent · ${input.title}`,
    html: shell("en", input.title, paragraphs),
    text: [input.title, "", input.body ?? "", input.url ?? ""].filter((l) => l !== null).join("\n"),
  }
}

export const adminPaymentEvent = (input: {
  orgName: string
  event: string
  amountBaisa: number | null
  invoiceNumber: string | null
  occurredAt: string | null
  detail?: string | null
}): EmailContent => {
  const subject = `Lucent payment event: ${input.event} · ${input.orgName}`
  const heading = `Payment event · ${input.orgName}`
  const lines = [
    `Event: ${input.event}`,
    input.amountBaisa === null ? "" : `Amount: ${formatMoney(input.amountBaisa, "en")}`,
    input.invoiceNumber ? `Invoice: ${input.invoiceNumber}` : "",
    `When: ${formatDate(input.occurredAt, "en")}`,
    input.detail?.trim() ?? "",
  ].filter(Boolean)

  const html = shell("en", heading, lines.map(escapeHtml))
  const text = `${heading}\n\n${lines.join("\n")}`
  return { subject, html, text }
}

/**
 * The customer's "we received your request" confirmation, mailed after a
 * checkout request is submitted. EN+AR through the billing.email.checkout
 * namespace, exactly like the invoice and dunning mail. Deliberately carries NO
 * computed amount: pricing conversation happens with the team before any
 * invoice is issued, so no figure here can ever contradict the ledger. Builder
 * only — dispatch is left to the same seam as the rest of billing mail.
 */
export const buildCheckoutConfirmationEmail = (
  locale: Locale,
  messages: Messages,
  input: { name: string; officeName: string | null; cycle: BillingCycle; units: number }
): EmailContent => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "billing.email.checkout",
  }) as unknown as LooseTranslator

  const office = input.officeName?.trim() || t("yourOffice")
  const plan = t(input.cycle === "annual" ? "planAnnual" : "planMonthly")
  const subject = t("subject")
  const heading = t("greeting", { name: input.name })
  const body = t("body", { office })
  const planLine = t("planLine", { plan, units: input.units })
  const noPayment = t("noPayment")
  const closing = t("closing")

  const html = shell(locale, heading, [body, planLine, noPayment, closing].map(escapeHtml))
  const text = `${heading}\n\n${body}\n${planLine}\n${noPayment}\n\n${closing}`
  return { subject, html, text }
}

/**
 * The owner's welcome after provisioning: their workspace exists at
 * {slug}.lucentsuite.com and this one link seats them as its owner. Written in
 * the language the customer checked out in (the request row's locale), through
 * billing.email.workspaceInvite like every other customer mail. The link is a
 * one-time credential (the raw invitation token exists in readable form exactly
 * once, at mint), so the copy says not to forward it, and a plain-text copy of
 * the address follows the button for mail clients that strip styled anchors.
 */
export const buildWorkspaceInviteEmail = (
  locale: Locale,
  messages: Messages,
  input: {
    orgName: string
    slug: string
    inviteUrl: string
    cycle: BillingCycle
    units: number
  }
): EmailContent => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "billing.email.workspaceInvite",
  }) as unknown as LooseTranslator

  const subject = t("subject", { org: input.orgName })
  const heading = t("greeting", { org: input.orgName })
  const body = t("body", { org: input.orgName })
  // The workspace address and the plan line hold latin/digits, so both render
  // inside dir="ltr" spans under an RTL shell.
  const addressLine = t("addressLine")
  const planLine = t("planLine", {
    plan: t(input.cycle === "annual" ? "planAnnual" : "planMonthly"),
    units: input.units,
  })
  const expiry = t("expiry")
  const closing = t("closing")

  // The address the office will live at, read off the invite link itself so
  // the email can never name a different host than the one the button opens
  // (lvh.me in development, lucentsuite.com in production).
  let workspaceHost = input.slug
  try {
    workspaceHost = new URL(input.inviteUrl).host
  } catch {
    // A malformed URL still sends a useful mail; the slug alone stands in.
  }

  const button =
    `<a href="${escapeHtml(input.inviteUrl)}" ` +
    `style="display:inline-block;background:#3C4FA6;color:#ffffff;text-decoration:none;` +
    `padding:10px 18px;border-radius:8px;font-size:15px">${escapeHtml(t("acceptButton"))}</a>`
  const linkFallback =
    `<span dir="ltr" style="display:block;padding-top:8px;font-size:12px;color:#555;word-break:break-all">` +
    `${escapeHtml(input.inviteUrl)}</span>`

  const html = shell(locale, heading, [
    escapeHtml(body),
    `${escapeHtml(addressLine)} <span dir="ltr">${escapeHtml(workspaceHost)}</span>`,
    escapeHtml(planLine),
    button + linkFallback,
    escapeHtml(expiry),
    escapeHtml(closing),
  ])
  const text =
    `${heading}\n\n${body}\n${addressLine} ${workspaceHost}\n${planLine}\n\n` +
    `${t("acceptButton")}: ${input.inviteUrl}\n\n${expiry}\n${closing}`
  return { subject, html, text }
}

/**
 * The quiet goodbye when a requested cancellation runs its term and the daily
 * sweep retires the subscription. No sales pitch and no figures: the term the
 * customer paid for is over exactly as they asked, their data stays readable
 * through the retention window, and the door back runs through Lucent.
 */
export const subscriptionEndedEmail = (
  locale: Locale,
  messages: Messages,
  input: { orgName: string; endedOn: string | null }
): EmailContent => {
  const t = createTranslator({
    locale,
    messages,
    namespace: "billing.email.ended",
  }) as unknown as LooseTranslator

  const subject = t("subject")
  const heading = t("greeting", { org: input.orgName })
  const body = t("body", { date: formatDate(input.endedOn, locale) })
  const retention = t("retention")
  const closing = t("closing")

  const html = shell(locale, heading, [body, retention, closing].map(escapeHtml))
  const text = `${heading}\n\n${body}\n${retention}\n\n${closing}`
  return { subject, html, text }
}
