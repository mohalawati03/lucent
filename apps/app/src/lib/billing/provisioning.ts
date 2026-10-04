import "server-only"

import { publicEnv } from "@/lib/env"
import { resolveEmailChannel } from "@/lib/notifications/channel"
import { createAdminClient } from "@/lib/supabase/admin"
import { RESERVED_SUBDOMAINS } from "@/lib/supabase/org-lookup"

import {
  loadBillingMessages,
  looseCheckoutRequest,
  sendAdminNotification,
} from "./dispatch"
import { flushAdminNotifications } from "./admin-notify"
import { adminPaymentEvent, buildWorkspaceInviteEmail } from "./emails"
import { capturePayPalOrder, getPayPalOrder, paypalConfigured } from "./paypal"
import { planPriceBaisa, type BillingCycle, type Plan } from "./pricing"
import { paypalSettlement, recordSettlement, tapSettlement, type Settlement } from "./settlement"
import { listRecentCharges, tapConfigured } from "./subscription-tap"

/**
 * A paid checkout request becomes a live organisation (§11). This module is the
 * ONE caller of public.provision_subscription (0041) and both doors go through
 * it: the payment webhook (auto: true — the money already moved, so a taken
 * subdomain is worked around rather than bounced) and the admin's Provision
 * dialog (auto: false — the admin chose that slug on purpose, so a taken one
 * comes back as a named refusal for the dialog to say).
 *
 * Everything commercial happens inside the RPC, atomically and idempotently:
 * organisation + settings + product + paid first invoice + the owner
 * invitation whose raw token exists in readable form exactly once, in this
 * function's hands. What happens OUT here is the part SQL cannot do — the
 * invitation email, and the founder's heads-up — and neither may fail the
 * provisioning that already committed: the org exists whether or not the mail
 * left, so both are logged best-effort.
 *
 * SERVICE CLIENT throughout: the webhook has no session, and the admin action
 * has already proven admin + aal2 before calling in. Runs pre-0041 without
 * throwing — a missing RPC resolves to the quiet 'unavailable' code, exactly
 * the record-request.ts degradation contract.
 */

const SLUG_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/

/** The two spellings of "that function is not there yet" (pre-0041). */
const rpcMissing = (error: { code?: string | null }): boolean =>
  error.code === "42883" || error.code === "PGRST202"

/**
 * An office name folded into a candidate subdomain: latin letters and digits
 * survive, every other run becomes one hyphen. An Arabic-only name folds to
 * nothing — the caller then fails with slugInvalid and a human picks one.
 */
const slugify = (name: string): string | null => {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 63)
    .replace(/-+$/g, "")
  return SLUG_RE.test(slug) && slug.length >= 2 ? slug : null
}

const slugFormatOk = (slug: string): boolean =>
  slug.length >= 2 && slug.length <= 63 && SLUG_RE.test(slug)

export type ProvisionFailureCode =
  | "notFound"
  | "notRequested"
  | "slugInvalid"
  | "slugTaken"
  | "ownerEmailMissing"
  /** 0071: this email has already had its free week. */
  | "trialUsed"
  | "unavailable"
  | "server"

export type ProvisionOutcome =
  | { ok: true; already: true; orgId: string }
  | { ok: true; already: false; orgId: string; slug: string; emailed: boolean }
  | { ok: false; code: ProvisionFailureCode }

export type ProvisionInput = {
  requestId: string
  /** The admin's chosen slug; wins over the request's own requested_slug. */
  slugOverride?: string | null
  /** The gateway's charge id, recorded on the first (paid) invoice. */
  paymentReference?: string | null
  /**
   * true: the payment webhook is calling and the customer already paid, so a
   * taken slug tries -2…-9 before failing. false: an admin chose the slug in a
   * dialog, and a taken one must come back as 'slugTaken' for the dialog to say.
   */
  auto: boolean
  /** Admin-dialog overrides; the request row's own values otherwise. */
  plan?: Plan | null
  cycle?: BillingCycle | null
  /**
   * 0071: the free week — no money moved, no invoice, read-only after seven
   * days unless the first invoice is paid. Never with a paymentReference.
   */
  trial?: boolean | null
  ownerEmail?: string | null
  officeName?: string | null
  /**
   * What the payment netted Lucent (0047), recorded against paymentReference
   * once the organisation exists — the figure a referral commission is
   * calculated on. "tap" asks for the estimate from Lucent's Tap pricing on
   * the invoice this provisioning issues; a PayPal caller passes the exact
   * settlement PayPal reported. Omitted (an admin provisioning a bank
   * transfer by hand): the invoice is taken at face value.
   */
  settlement?: Settlement | "tap"
}

/** True when the slug is free as far as a direct probe can tell; null when the
 *  probe itself failed (the RPC's own check then stays the arbiter). */
const probeAvailable = async (slug: string): Promise<boolean | null> => {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("organizations")
    .select("id")
    .eq("slug", slug)
    .maybeSingle()
  if (error) {
    console.warn(`[billing:provision] slug probe failed for ${slug}: ${error.message}`)
    return null
  }
  return data === null
}

export const provisionCheckoutRequest = async (
  input: ProvisionInput
): Promise<ProvisionOutcome> => {
  const admin = createAdminClient()

  // The request row under the service client — the admin queue reads it under
  // a session, but the webhook has none. A read failure here is the pre-0038
  // "table is not there" case and resolves to the quiet unavailable outcome.
  const { data: rowData, error: rowErr } = await admin
    .from("checkout_requests")
    .select("*")
    .eq("id", input.requestId)
    .maybeSingle()

  if (rowErr) {
    console.error(`[billing:provision] checkout_requests unavailable: ${rowErr.message}`)
    return { ok: false, code: "unavailable" }
  }
  if (!rowData) {
    console.error(`[billing:provision] no checkout request ${input.requestId}`)
    return { ok: false, code: "notFound" }
  }

  const request = looseCheckoutRequest(rowData as Record<string, unknown>)

  // Idempotency the cheap way first; the RPC re-checks under a row lock, so a
  // concurrent retry that slips past this read still resolves to {already}.
  if (request.status === "provisioned" && request.provisionedOrgId) {
    return { ok: true, already: true, orgId: request.provisionedOrgId }
  }
  if (request.status !== "requested") {
    console.error(
      `[billing:provision] request ${input.requestId} is '${request.status}', not provisionable`
    )
    return { ok: false, code: "notRequested" }
  }

  const officeName =
    input.officeName?.trim() || request.officeName?.trim() || request.name.trim()
  const ownerEmail = (input.ownerEmail ?? request.email ?? "").trim().toLowerCase()
  if (!ownerEmail) {
    console.error(`[billing:provision] request ${input.requestId} carries no owner email`)
    return { ok: false, code: "ownerEmailMissing" }
  }
  // A request from before the flat plans names no plan; every office then
  // was a rental one (0071's backfill reads the same).
  const plan: Plan = input.plan ?? request.plan ?? "rental"
  if (!input.plan && !request.plan) {
    console.warn(`[billing:provision] request ${input.requestId} names no plan; provisioning it as rental`)
  }
  const cycle: BillingCycle = input.cycle ?? request.cycle
  // A payment reference means money moved: never a free week, whatever the row says.
  const trial = !input.paymentReference && (input.trial ?? request.trial)
  // The automatic doors either carry a payment or provision a free week the
  // visitor asked for. Neither: nobody paid, and nothing opens.
  if (input.auto && !input.paymentReference && !trial) {
    console.error(`[billing:provision] request ${input.requestId} carries no payment and asked for no free week`)
    return { ok: false, code: "notRequested" }
  }
  const locale = request.locale

  // ── the slug ────────────────────────────────────────────────────────────────
  const base =
    input.slugOverride?.trim().toLowerCase() ||
    request.requestedSlug ||
    (officeName ? slugify(officeName) : null)

  if (!base || !slugFormatOk(base) || RESERVED_SUBDOMAINS.has(base)) {
    console.error(
      `[billing:provision] request ${input.requestId}: no usable slug (base ${base ?? "none"})`
    )
    return {
      ok: false,
      code: base && RESERVED_SUBDOMAINS.has(base) ? "slugTaken" : "slugInvalid",
    }
  }

  // The webhook path works around a taken base with -2…-9 (the customer PAID;
  // bouncing them over a name collision would be absurd). The admin path never
  // does — the admin typed that slug and gets told the truth instead.
  const candidates = input.auto
    ? [base, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${base.slice(0, 61)}-${n}`)]
    : [base]

  let provisioned: { org_id: string; invite_token: string | null; already: boolean } | null =
    null

  for (const candidate of candidates) {
    // A probe hit skips the RPC round-trip; a probe failure lets the RPC decide.
    if ((await probeAvailable(candidate)) === false) continue

    const { data, error } = await admin.rpc("provision_subscription", {
      p_request_id: input.requestId,
      p_slug: candidate,
      // name_en = name_ar = the office name as given: checkout collects ONE
      // name and the owner refines both spellings later in settings/organisation.
      p_name_en: officeName,
      p_name_ar: officeName,
      p_owner_email: ownerEmail,
      p_plan: plan,
      p_cycle: cycle,
      p_language: locale,
      p_payment_reference: input.paymentReference ?? null,
      p_trial: trial,
    })

    if (!error) {
      provisioned = data as { org_id: string; invite_token: string | null; already: boolean }
      break
    }
    if (rpcMissing(error)) {
      console.error(
        `[billing:provision] provision_subscription not deployed (pre-0041); request ${input.requestId} left standing`
      )
      return { ok: false, code: "unavailable" }
    }
    if (error.hint === "trial_used") {
      console.warn(`[billing:provision] request ${input.requestId}: ${ownerEmail} has had its free week`)
      return { ok: false, code: "trialUsed" }
    }
    if (error.code === "23505") {
      // unique_violation: taken, or claimed in the race window after the probe.
      console.warn(`[billing:provision] slug ${candidate} taken: ${error.message}`)
      continue
    }
    console.error(`[billing:provision] request ${input.requestId}: ${error.message}`)
    return { ok: false, code: "server" }
  }

  if (!provisioned) {
    console.error(
      `[billing:provision] request ${input.requestId}: every candidate slug for '${base}' is taken`
    )
    return { ok: false, code: "slugTaken" }
  }

  const orgId = provisioned.org_id
  if (provisioned.already) {
    // A webhook retry that lost the race to a concurrent first call: the org
    // exists and the first call already sent the invitation. Nothing to redo.
    return { ok: true, already: true, orgId }
  }

  // ── what the payment netted Lucent (0047) — best-effort, never fails ────────
  if (input.settlement && input.paymentReference) {
    await recordSettlement(
      input.paymentReference,
      input.settlement === "tap"
        ? tapSettlement(planPriceBaisa(plan, cycle))
        : input.settlement
    )
  }

  // ── the slug the org actually got ───────────────────────────────────────────
  // Read back rather than inferred from the loop: the row is the truth.
  const { data: orgRow } = await admin
    .from("organizations")
    .select("slug")
    .eq("id", orgId)
    .maybeSingle()
  const slug = (orgRow as { slug: string } | null)?.slug ?? base

  // ── the owner invitation email — best-effort, never fails provisioning ──────
  const { protocol, rootDomain } = publicEnv()
  let emailed = false
  if (provisioned.invite_token) {
    const inviteUrl = `${protocol}://${slug}.${rootDomain}/invite/${provisioned.invite_token}`
    try {
      const messages = await loadBillingMessages(locale)
      const email = buildWorkspaceInviteEmail(locale, messages, {
        orgName: officeName,
        slug,
        inviteUrl,
        plan,
        cycle,
        trialEndsAt: trial ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString() : null,
      })
      const channel = resolveEmailChannel()
      const result = await channel.send({ to: ownerEmail, ...email })
      emailed = channel.live && result.ok && !result.skipped
      if (!emailed) {
        // The raw token existed exactly once and it was in that mail. The org
        // stands either way; the recovery is an explicit admin re-invite.
        console.warn(
          `[billing:provision] owner invitation for ${slug} (${ownerEmail}) did not leave; re-invite from the admin surface`
        )
      }
    } catch (caught) {
      console.error(`[billing:provision] invitation email for ${slug} threw`, caught)
    }
  }

  // ── the founder's heads-up, through the same channel as every other event ───
  try {
    await sendAdminNotification(
      adminPaymentEvent({
        orgName: officeName,
        event: trial ? "Free week started" : "Workspace provisioned",
        amountBaisa: trial ? null : planPriceBaisa(plan, cycle),
        invoiceNumber: null,
        occurredAt: new Date().toISOString(),
        detail:
          `${slug}.${rootDomain} · owner ${ownerEmail} · ${plan} · ${cycle}` +
          (trial ? " · free week, no payment taken — set the decision call" : "") +
          (input.paymentReference ? ` · ref ${input.paymentReference}` : "") +
          (emailed ? "" : " · INVITATION EMAIL NOT SENT"),
      })
    )
  } catch (caught) {
    console.error("[billing:provision] founder notification threw", caught)
  }

  // A referred client just subscribed: the referral programme's own alerts
  // (0047) go out now rather than on the next sweep.
  await flushAdminNotifications()

  return { ok: true, already: false, orgId, slug, emailed }
}

/**
 * The provisioning BACKSTOP, run from the hourly checkout-notify cron: Tap has
 * no webhook registered and the success page's nudge at /api/internal/provision
 * fires exactly once, so a nudge lost to a closed tab or a transient 5xx would
 * otherwise leave a PAID request standing forever. This sweep asks Tap for the
 * last 72 hours of charges, keeps the CAPTURED ones that carry a checkout
 * request_id — and are NOT subscription-invoice renewals, which must never
 * re-enter provisioning — matches them against checkout_requests still in
 * 'requested', and provisions each match through the same idempotent door the
 * nudge uses, so double-firing with the success page is harmless by design.
 *
 * Degradation all the way down: TAP_SECRET_KEY absent is a quiet skip, and a
 * Tap or table failure resolves to a note in the result — the notify sweep
 * this rides beside must never be broken by its backstop.
 */
export const sweepCapturedCheckoutCharges = async (): Promise<{
  ok: boolean
  checked: number
  provisioned: number
  note?: string
}> => {
  if (!tapConfigured()) {
    return { ok: true, checked: 0, provisioned: 0, note: "TAP_SECRET_KEY not set; skipped" }
  }

  let charges
  try {
    const now = Date.now()
    charges = await listRecentCharges({ fromMs: now - 72 * 60 * 60 * 1000, toMs: now })
  } catch (caught) {
    console.error("[billing:provision-sweep] Tap charge list failed", caught)
    return { ok: true, checked: 0, provisioned: 0, note: "tap list failed" }
  }

  const candidates = charges.filter(
    (charge) =>
      charge.status === "CAPTURED" &&
      typeof charge.metadata.request_id === "string" &&
      charge.metadata.request_id !== "" &&
      charge.metadata.kind !== "subscription_invoice"
  )
  if (candidates.length === 0) {
    return { ok: true, checked: 0, provisioned: 0 }
  }

  // One read for all the candidates: only requests still 'requested' are owed
  // anything — provisioned and dismissed ones are settled history.
  const admin = createAdminClient()
  const requestIds = [...new Set(candidates.map((charge) => charge.metadata.request_id))]
  const { data, error } = await admin
    .from("checkout_requests")
    .select("id, status")
    .in("id", requestIds)
    .eq("status", "requested")
  if (error) {
    console.error(`[billing:provision-sweep] checkout_requests unavailable: ${error.message}`)
    return { ok: true, checked: candidates.length, provisioned: 0, note: "checkout_requests unavailable" }
  }

  const open = new Set(
    ((data ?? []) as { id: unknown }[]).map((row) => String(row.id))
  )

  let provisioned = 0
  for (const charge of candidates) {
    const requestId = charge.metadata.request_id
    if (!open.has(requestId)) continue
    // Two captured charges for one request would both resolve to the same org;
    // the first call is enough, so the request leaves the set once taken.
    open.delete(requestId)

    const outcome = await provisionCheckoutRequest({
      requestId,
      auto: true,
      paymentReference: charge.id,
      settlement: "tap",
    })
    if (outcome.ok) {
      if (!outcome.already) provisioned += 1
      console.info(
        `[billing:provision-sweep] charge ${charge.id} → request ${requestId}: ${
          outcome.already ? "already provisioned" : `provisioned org ${outcome.orgId}`
        }`
      )
    } else {
      // provisionCheckoutRequest already logged the specifics; this line ties
      // the refusal back to the charge for hand reconciliation.
      console.error(
        `[billing:provision-sweep] charge ${charge.id} → request ${requestId} not provisioned: ${outcome.code}`
      )
    }
  }

  return { ok: true, checked: candidates.length, provisioned }
}

/**
 * The PayPal backstop, beside the Tap one above. The marketing site records
 * the PayPal order id on the checkout request before the payer ever leaves
 * for PayPal, and captures on the way back — so a request still 'requested'
 * with an order id is one whose return trip was lost (a closed tab, a network
 * drop between PayPal and the site). For each: the order is fetched from
 * PayPal under Lucent's own credentials, an APPROVED order the payer never
 * came back from is captured now, and only an order whose custom_id names
 * THIS request provisions anything — the request row is anonymous input and
 * is trusted for nothing but where to look.
 */
export const sweepPayPalCheckouts = async (): Promise<{
  ok: boolean
  checked: number
  provisioned: number
  note?: string
}> => {
  if (!paypalConfigured()) {
    return { ok: true, checked: 0, provisioned: 0, note: "PayPal not configured; skipped" }
  }

  const admin = createAdminClient()
  const { data, error } = await admin
    .from("checkout_requests")
    .select("id, payment_order_id")
    .eq("status", "requested")
    .eq("payment_provider", "paypal")
    .not("payment_order_id", "is", null)
    .gte("created_at", new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString())
    .limit(50)
  if (error) {
    // 42703 before 0047: no request can be a PayPal one yet.
    if (error.code !== "42703") console.error("[billing:paypal-sweep]", error.message)
    return { ok: true, checked: 0, provisioned: 0, note: "checkout_requests unavailable" }
  }

  let provisioned = 0
  const rows = (data ?? []) as { id: string; payment_order_id: string }[]
  for (const row of rows) {
    try {
      let order = await getPayPalOrder(row.payment_order_id)
      if (order.customId !== row.id) {
        console.error(`[billing:paypal-sweep] order ${row.payment_order_id} does not name request ${row.id}; skipped`)
        continue
      }
      if (order.status === "APPROVED") order = await capturePayPalOrder(row.payment_order_id)
      if (!order.completed) continue

      const outcome = await provisionCheckoutRequest({
        requestId: row.id,
        auto: true,
        paymentReference: order.captureId ?? order.orderId,
        settlement: paypalSettlement(order),
      })
      if (outcome.ok && !outcome.already) provisioned += 1
      if (!outcome.ok) {
        console.error(`[billing:paypal-sweep] order ${order.orderId} → request ${row.id} not provisioned: ${outcome.code}`)
      }
    } catch (caught) {
      console.error(`[billing:paypal-sweep] order ${row.payment_order_id}`, caught)
    }
  }
  return { ok: true, checked: rows.length, provisioned }
}

/**
 * The free week's backstop (0071), beside the two payment ones above. The
 * website's no-card signup records the request and nudges
 * /api/internal/provision once; a nudge lost to a closed tab or a transient
 * 5xx would leave the visitor waiting for an invitation that never comes. So
 * every request still 'requested' that asked for a free week in the last 72
 * hours is provisioned here through the same idempotent door. The database
 * allows one free week per email address: a request from an address that
 * has had one is left standing for the founder to see, and not retried.
 */
export const sweepFreeWeekRequests = async (): Promise<{
  ok: boolean
  checked: number
  provisioned: number
  note?: string
}> => {
  const admin = createAdminClient()
  const { data, error } = await admin
    .from("checkout_requests")
    .select("id, email")
    .eq("status", "requested")
    .eq("trial", true)
    .gte("created_at", new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString())
    .limit(50)
  if (error) {
    // 42703 before 0071: no request can ask for a free week yet.
    if (error.code !== "42703") console.error("[billing:free-week-sweep]", error.message)
    return { ok: true, checked: 0, provisioned: 0, note: "checkout_requests unavailable" }
  }

  const rows = (data ?? []) as { id: string; email: string | null }[]
  // The addresses among these that already had their week: asked once, here.
  const emails = [...new Set(rows.map((row) => (row.email ?? "").toLowerCase()).filter(Boolean))]
  const used = new Set<string>()
  if (emails.length > 0) {
    const { data: had } = await admin
      .from("checkout_requests")
      .select("email")
      .eq("status", "provisioned")
      .eq("trial", true)
      .in("email", emails)
    for (const row of (had ?? []) as { email: string | null }[]) used.add((row.email ?? "").toLowerCase())
  }

  let provisioned = 0
  for (const row of rows) {
    if (used.has((row.email ?? "").toLowerCase())) continue
    const outcome = await provisionCheckoutRequest({ requestId: row.id, auto: true })
    if (outcome.ok && !outcome.already) provisioned += 1
    if (!outcome.ok) {
      console.error(`[billing:free-week-sweep] request ${row.id} not provisioned: ${outcome.code}`)
    }
  }
  return { ok: true, checked: rows.length, provisioned }
}
